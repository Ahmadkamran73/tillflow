// @vitest-environment node
import { randomUUID } from "node:crypto";
import type postgres from "postgres";
import { afterAll, describe, expect, it } from "vitest";
import { enrolTotp, inWorld, sql, type Actor, type Ctx, type Shop } from "./helpers";

// Adding, editing and removing suppliers on screen. The import is in imports-suppliers.test.ts.
afterAll(() => sql.end());

const WRONG = ["22023"];
const fields = (over: Record<string, unknown> = {}) => ({
  name: "Dairy Direct Ltd",
  email: "orders@dairy.example",
  phone: "021 123 4567",
  vat_number: null,
  address: "1 Main St, Cork",
  notes: "Delivers on Friday",
  ...over,
});
const save = (ctx: Ctx, actor: Actor | null, org: string, id: string, over = {}) =>
  ctx.as(
    actor,
    () =>
      ctx.sql`select public.save_supplier(${org}, ${id}, ${ctx.sql.json(fields(over) as postgres.JSONValue)})`,
  );
const remove = (ctx: Ctx, actor: Actor | null, org: string, id: string) =>
  ctx.as(actor, () => ctx.sql`select public.remove_supplier(${org}, ${id})`);
const create = async (ctx: Ctx, shop: Shop, over = {}) => {
  const id = randomUUID();
  await save(ctx, shop.manager, shop.orgId, id, over);
  return id;
};
const row = async (ctx: Ctx, id: string) =>
  (await ctx.sql`select * from suppliers where id = ${id}`)[0]!;

describe("suppliers on screen", () => {
  it("managers and owners add and edit; fields are trimmed and checked; audit holds no details", () =>
    inWorld(async (ctx) => {
      const { a } = ctx.world;
      const id = randomUUID();
      await save(ctx, a.owner, a.orgId, id, { name: "  Acme  ", email: " A@Acme.example " });
      expect(await row(ctx, id)).toMatchObject({
        org_id: a.orgId,
        name: "Acme",
        email: "a@acme.example",
      });
      await save(ctx, a.manager, a.orgId, id, { name: "Acme Foods", email: null });
      expect(await row(ctx, id)).toMatchObject({ name: "Acme Foods", email: null });
      for (const bad of [
        { name: " " },
        { name: "x".repeat(121) },
        { email: "no" },
        { vat_number: "1" },
      ])
        await ctx.denied(() => save(ctx, a.manager, a.orgId, randomUUID(), bad), WRONG);
      const audit = await ctx.sql`
        select action, before, after from audit_log where entity_id = ${id} order by action`;
      expect(audit.map((r) => r.action)).toEqual(["supplier.created", "supplier.updated"]);
      expect(audit.every((r) => r.before === null && r.after === null)).toBe(true);
    }));

  it("a name is used once per shop, in any case; another shop may use it too", () =>
    inWorld(async (ctx) => {
      const { a, b } = ctx.world;
      await create(ctx, a);
      const other = await create(ctx, a, { name: "Other" });
      await ctx.denied(() => create(ctx, a, { name: "DAIRY direct ltd" }), ["23505"]);
      await ctx.denied(() => save(ctx, a.manager, a.orgId, other), ["23505"]);
      await create(ctx, b);
    }));

  it("removing erases the details and the copy an import kept; the name can be used again", () =>
    inWorld(async (ctx) => {
      const { a } = ctx.world;
      const id = await create(ctx, a);
      const imp = randomUUID();
      await ctx.sql`insert into import_jobs (id, org_id, created_by, type, file_name, total_rows, batch_id)
        values (${imp}, ${a.orgId}, ${a.manager.userId}, 'suppliers', 'f.csv', 1, ${randomUUID()})`;
      await ctx.sql`insert into import_changes (id, org_id, import_id, variant_id, action, before)
        values (${randomUUID()}, ${a.orgId}, ${imp}, ${id}, 'updated', '{"name":"Old name"}')`;
      const neighbour = randomUUID();
      await ctx.sql`insert into import_changes (id, org_id, import_id, variant_id, action, before)
        values (${randomUUID()}, ${a.orgId}, ${imp}, ${neighbour}, 'updated', '{"name":"Kept"}')`;
      await remove(ctx, a.manager, a.orgId, id);
      const gone = await row(ctx, id);
      expect(gone.archived_at).not.toBeNull();
      expect(gone).toMatchObject({
        name: "Deleted supplier",
        email: null,
        phone: null,
        address: null,
        notes: null,
      });
      const [kept] = await ctx.sql`select before from import_changes where variant_id = ${id}`;
      expect(kept!.before).toBeNull();
      const [next] =
        await ctx.sql`select before from import_changes where variant_id = ${neighbour}`;
      expect(next!.before).not.toBeNull(); // only this supplier's
      await ctx.denied(() => save(ctx, a.manager, a.orgId, id), WRONG); // cannot be edited back
      await remove(ctx, a.manager, a.orgId, id); // twice is harmless
      const audit =
        await ctx.sql`select 1 from audit_log where entity_id = ${id} and action = 'supplier.removed'`;
      expect(audit).toHaveLength(1);
      await create(ctx, a);
      await ctx.denied(() => remove(ctx, a.manager, a.orgId, randomUUID()), WRONG);
    }));

  it("cashiers, signed-out callers and another shop can do nothing", () =>
    inWorld(async (ctx) => {
      const { a, b } = ctx.world;
      const id = await create(ctx, a);
      for (const actor of [a.cashier, b.owner, b.manager, null]) {
        await ctx.denied(() => save(ctx, actor, a.orgId, randomUUID(), { name: "New" }));
        await ctx.denied(() => save(ctx, actor, a.orgId, id, { name: "Changed" }));
        await ctx.denied(() => remove(ctx, actor, a.orgId, id));
      }
      // Shop B naming its own business with Shop A's supplier id reaches nothing.
      await ctx.denied(() => save(ctx, b.manager, b.orgId, id, { name: "Changed" }), ["23505"]);
      await ctx.denied(() => remove(ctx, b.manager, b.orgId, id), WRONG);
      // No direct writes, even for the shop's own manager.
      await ctx.denied(() =>
        ctx.as(a.manager, () => ctx.sql`update suppliers set name = 'x' where id = ${id}`),
      );
      await ctx.denied(() =>
        ctx.as(a.manager, () => ctx.sql`delete from suppliers where id = ${id}`),
      );
      expect(await row(ctx, id)).toMatchObject({ name: "Dairy Direct Ltd", archived_at: null });
    }));

  it("needs two-step sign-in once it is on, and a paused business can only remove", () =>
    inWorld(async (ctx) => {
      const { a } = ctx.world;
      const id = await create(ctx, a);
      await ctx.sql`update organisations set status = 'read_only' where id = ${a.orgId}`;
      await ctx.denied(() => save(ctx, a.owner, a.orgId, id), ["TF004"]);
      await remove(ctx, a.owner, a.orgId, id);
      await ctx.sql`update organisations set status = 'active' where id = ${a.orgId}`;
      await enrolTotp(ctx.sql, a.owner);
      await ctx.denied(() =>
        ctx.as(
          a.owner,
          () =>
            ctx.sql`select public.save_supplier(${a.orgId}, ${randomUUID()}, ${ctx.sql.json(fields())})`,
          { aal: "aal1" },
        ),
      );
      const other = await create(ctx, a);
      await ctx.denied(() =>
        ctx.as(a.owner, () => ctx.sql`select public.remove_supplier(${a.orgId}, ${other})`, {
          aal: "aal1",
        }),
      );
    }));
});
