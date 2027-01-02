// @vitest-environment node
import { randomUUID } from "node:crypto";
import type postgres from "postgres";
import { afterAll, describe, expect, it } from "vitest";
import { payload, seedProduct } from "./catalog-helpers";
import { inWorld, sql, type Actor, type Ctx, type Shop } from "./helpers";

// Categories with a VAT rate, and the products that follow them (migration 0078).
afterAll(() => sql.end());

const WRONG = ["22023"];
const json = (ctx: Ctx, v: unknown) => ctx.sql.json(v as postgres.JSONValue);
const save = async (
  ctx: Ctx,
  actor: Actor | null,
  org: string,
  id: string,
  over: Record<string, unknown> = {},
  all = false,
) =>
  (
    await ctx.as(
      actor,
      () =>
        ctx.sql`select public.save_category(${org}, ${id}, ${json(ctx, {
          name: "Phones",
          colour: "#2F6690",
          tax_category: "STANDARD",
          takeaway_tax_category: null,
          ...over,
        })}, ${all}) as n`,
    )
  )[0]!.n as number;
const remove = (ctx: Ctx, actor: Actor | null, org: string, id: string) =>
  ctx.as(actor, () => ctx.sql`select public.remove_category(${org}, ${id})`);
const create = async (ctx: Ctx, shop: Shop, over = {}) => {
  const id = randomUUID();
  await save(ctx, shop.manager, shop.orgId, id, over);
  return id;
};
/** Saves a product as the manager does in the form; returns its id. */
const product = async (
  ctx: Ctx,
  shop: Shop,
  cat: string | null,
  over: Record<string, unknown> = {},
  id = randomUUID(),
) => {
  const p = payload(shop.orgId, shop.locationId);
  const body = {
    ...p,
    product: { ...p.product, id, category_id: cat, vat_from_category: true, ...over },
    variants: p.variants.map((v) => ({ ...v, barcode: null })),
  };
  await ctx.as(shop.manager, () => ctx.sql`select public.save_product(${json(ctx, body)})`);
  return id;
};
const vat = async (ctx: Ctx, id: string) => {
  const [r] = await ctx.sql`
    select tax_category, takeaway_tax_category, vat_from_category from products where id = ${id}`;
  return [r!.tax_category, r!.takeaway_tax_category, r!.vat_from_category];
};

describe("VAT by category", () => {
  it("products follow the category's rate; one with its own rate does not", () =>
    inWorld(async (ctx) => {
      const { a } = ctx.world;
      const cat = await create(ctx, a, { tax_category: "REDUCED" });
      const follows = await product(ctx, a, cat); // the form said STANDARD; the category decides
      const own = await product(ctx, a, cat, { tax_category: "ZERO", vat_from_category: false });
      expect(await vat(ctx, follows)).toEqual(["REDUCED", null, true]);
      expect(await vat(ctx, own)).toEqual(["ZERO", null, false]);

      const before = (await ctx.sql`select updated_at from products where id = ${follows}`)[0]!
        .updated_at;
      expect(await save(ctx, a.owner, a.orgId, cat, { tax_category: "CATERING" })).toBe(1);
      expect(await vat(ctx, follows)).toEqual(["CATERING", "CATERING", true]); // take-away filled in
      expect(await vat(ctx, own)).toEqual(["ZERO", null, false]);
      // The tills fetch what changed since, and the old rate stays known for a late offline sale.
      const after = (await ctx.sql`select updated_at from products where id = ${follows}`)[0]!;
      expect(+after.updated_at).toBeGreaterThanOrEqual(+before);
      const history = await ctx.sql`
        select distinct tax_category from variant_price_history where product_id = ${follows}`;
      expect(history.map((r) => r.tax_category).sort()).toEqual(["CATERING", "REDUCED"]);

      // Renaming changes no rate; "all products" takes the exceptions along too.
      expect(
        await save(ctx, a.manager, a.orgId, cat, { name: "Food", tax_category: "CATERING" }),
      ).toBe(0);
      expect(await save(ctx, a.manager, a.orgId, cat, { tax_category: "STANDARD" }, true)).toBe(2);
      expect(await vat(ctx, own)).toEqual(["STANDARD", null, true]);
      // Taking the category's rate away leaves the products where they are.
      expect(await save(ctx, a.manager, a.orgId, cat, { tax_category: null }, true)).toBe(0);
      expect(await vat(ctx, own)).toEqual(["STANDARD", null, false]);
    }));

  it("a product takes the rate of the category it is moved to, or keeps its rate without one", () =>
    inWorld(async (ctx) => {
      const { a } = ctx.world;
      const phones = await create(ctx, a);
      const books = await create(ctx, a, { name: "Books", tax_category: "ZERO" });
      const unset = await create(ctx, a, { name: "Mixed", tax_category: null });
      const id = await product(ctx, a, phones);
      await ctx.as(
        a.manager,
        () => ctx.sql`update products set category_id = ${books} where id = ${id}`,
      );
      expect(await vat(ctx, id)).toEqual(["ZERO", null, true]);
      // The history trigger sees it, although the statement never named the VAT column.
      const history = await ctx.sql`
        select distinct tax_category from variant_price_history where product_id = ${id}`;
      expect(history.map((r) => r.tax_category).sort()).toEqual(["STANDARD", "ZERO"]);
      await ctx.as(
        a.manager,
        () => ctx.sql`update products set category_id = ${unset} where id = ${id}`,
      );
      expect(await vat(ctx, id)).toEqual(["ZERO", null, false]);
      // A page opened before this existed does not send the flag: the rate it sends counts.
      const old = await product(ctx, a, phones, {
        tax_category: "REDUCED",
        vat_from_category: undefined,
      });
      expect(await vat(ctx, old)).toEqual(["REDUCED", null, false]);
      // Giving a category its first rate leaves the products that are already in it alone.
      const waits = await product(ctx, a, unset);
      expect(await save(ctx, a.manager, a.orgId, unset, { name: "Mixed" })).toBe(0);
      expect((await vat(ctx, waits))[2]).toBe(false);
    }));

  it("checks the input, keeps names unique per shop and writes an audit row", () =>
    inWorld(async (ctx) => {
      const { a, b } = ctx.world;
      const id = await create(ctx, a);
      for (const bad of [{ name: " " }, { name: "x".repeat(61) }, { name: "a\nb" }])
        await ctx.denied(() => save(ctx, a.manager, a.orgId, randomUUID(), bad), WRONG);
      for (const bad of [
        { name: "N", tax_category: "FREE" },
        { name: "N", takeaway_tax_category: "FREE" },
        { name: "N", colour: "red" },
      ])
        await ctx.denied(() => save(ctx, a.manager, a.orgId, randomUUID(), bad), ["23514"]);
      await ctx.denied(() => create(ctx, a), ["23505"]);
      await create(ctx, b); // another shop may use the name
      await save(ctx, a.manager, a.orgId, id, { tax_category: "ZERO" });
      const audit = await ctx.sql`
        select action, actor_user_id, before, after from audit_log
         where entity_id = ${id} order by action`;
      expect(audit.map((r) => r.action)).toEqual(["category.created", "category.updated"]);
      expect(audit[1]).toMatchObject({
        actor_user_id: a.manager.userId,
        before: { tax_category: "STANDARD" },
        after: { tax_category: "ZERO", products_changed: 0 },
      });
    }));

  it("removes only an unused category", () =>
    inWorld(async (ctx) => {
      const { a } = ctx.world;
      const cat = await create(ctx, a);
      const id = await product(ctx, a, cat);
      await ctx.denied(() => remove(ctx, a.manager, a.orgId, cat), ["23503"]);
      await ctx.sql`update products set archived_at = now() where id = ${id}`;
      const child = randomUUID();
      await ctx.sql`insert into categories (id, org_id, name, parent_id)
                    values (${child}, ${a.orgId}, 'Child', ${cat})`;
      await ctx.denied(() => remove(ctx, a.manager, a.orgId, cat), ["23503"]);
      await remove(ctx, a.manager, a.orgId, child);
      await remove(ctx, a.manager, a.orgId, cat);
      expect(await vat(ctx, id)).toEqual(["STANDARD", null, false]);
      await ctx.denied(() => remove(ctx, a.manager, a.orgId, cat), WRONG);
    }));

  it("cashiers, signed-out callers and another shop can do nothing; paused is refused", () =>
    inWorld(async (ctx) => {
      const { a, b } = ctx.world;
      const cat = await create(ctx, a);
      const id = await product(ctx, a, cat);
      for (const actor of [a.cashier, b.owner, b.manager, null]) {
        await ctx.denied(() => save(ctx, actor, a.orgId, cat, { tax_category: "ZERO" }));
        await ctx.denied(() => save(ctx, actor, a.orgId, randomUUID(), { name: "New" }));
        await ctx.denied(() => remove(ctx, actor, a.orgId, cat));
      }
      // Shop B naming its own business with Shop A's category reaches nothing.
      await ctx.denied(() => save(ctx, b.manager, b.orgId, cat, { name: "Mine" }), ["23505"]);
      await ctx.denied(() => remove(ctx, b.manager, b.orgId, cat), WRONG);
      await ctx.denied(() => product(ctx, b, cat)); // nor can its product follow it
      // The rate is not writable around the function, which carries the products along.
      await ctx.denied(() =>
        ctx.as(
          a.manager,
          () => ctx.sql`update categories set tax_category = 'ZERO' where id = ${cat}`,
        ),
      );
      const overview = (actor: Actor) =>
        ctx.as(actor, () => ctx.sql`select * from public.category_overview(${a.orgId})`);
      expect(await overview(a.manager)).toMatchObject([
        { id: cat, tax_category: "STANDARD", products: "1", own_rate: "0" },
      ]);
      for (const actor of [a.cashier, b.owner]) expect(await overview(actor)).toHaveLength(0);
      await ctx.denied(() =>
        ctx.as(null, () => ctx.sql`select * from public.category_overview(${a.orgId})`),
      );

      await ctx.sql`update organisations set status = 'read_only' where id = ${a.orgId}`;
      await ctx.denied(() => save(ctx, a.owner, a.orgId, cat, { tax_category: "ZERO" }), ["TF004"]);
      await ctx.denied(() => remove(ctx, a.owner, a.orgId, cat), ["TF004"]);
      expect(await vat(ctx, id)).toEqual(["STANDARD", null, true]);
    }));

  it("an import without a VAT column follows the category; a given rate wins; undo puts it back", () =>
    inWorld(async (ctx) => {
      const { a } = ctx.world;
      const cat = await create(ctx, a, { name: "Books", tax_category: "ZERO" });
      const existing = await product(ctx, a, cat);
      // Both variants of one product are updated: undo must not put back the half-changed copy.
      const evs = await ctx.sql`select id from variants where product_id = ${existing}`;
      expect(evs).toHaveLength(2);
      await ctx.sql`update variants set sku = 'OLD' where id = ${evs[0]!.id}`;
      await ctx.sql`update variants set sku = 'OLD2' where id = ${evs[1]!.id}`;
      const id = randomUUID();
      await ctx.as(
        a.manager,
        () =>
          ctx.sql`select public.create_import(${a.orgId}, ${id}, 'f.csv', ${Buffer.from("x")}, 5)`,
      );
      await ctx.as(
        a.manager,
        () =>
          ctx.sql`select public.confirm_import(${a.orgId}, ${id}, 'upsert', 'sku', '{"name":"Name"}')`,
      );
      await ctx.sql`select ops.import_begin(${id}, ${a.manager.userId})`;
      const item = (ref: string, sku: string, tax_set: boolean) => ({
        ref,
        rows: [1],
        category: "Books",
        product: {
          id: randomUUID(),
          name: sku,
          tax_category: "STANDARD",
          takeaway_tax_category: null,
          tax_set,
          track_set: false,
          track_stock: true,
        },
        variants: [{ id: randomUUID(), name: "", sku, price_incl_vat_cents: 100, attributes: {} }],
      });
      const items = [
        item("1", "FOLLOWS", false),
        item("2", "GIVEN", true),
        item("3", "OLD", true),
        item("4", "OLD2", true),
        item("5", "AWAY", false),
      ];
      Object.assign(items[4]!.product, { own_vat: true, takeaway_tax_category: "REDUCED" });
      const [r] = await ctx.sql`select ops.import_apply_batch(${json(ctx, {
        import_id: id,
        user_id: a.manager.userId,
        items,
      })}) as r`;
      expect((r!.r as { status: string }[]).map((x) => x.status)).toEqual(Array(5).fill("ok"));
      expect(await vat(ctx, items[4]!.product.id)).toEqual(["STANDARD", "REDUCED", false]);
      expect(await vat(ctx, items[0]!.product.id)).toEqual(["ZERO", null, true]);
      expect(await vat(ctx, items[1]!.product.id)).toEqual(["STANDARD", null, false]);
      expect(await vat(ctx, existing)).toEqual(["STANDARD", null, false]);
      await ctx.sql`select ops.import_finish(${id}, true, 0, '[]'::jsonb, null)`;
      await ctx.as(a.manager, () => ctx.sql`select public.undo_import(${a.orgId}, ${id})`);
      expect(await vat(ctx, existing)).toEqual(["ZERO", null, true]);
    }));

  it("existing products and categories are untouched by default", () =>
    inWorld(async (ctx) => {
      const { a } = ctx.world;
      const { pid } = await seedProduct(ctx, a.orgId);
      expect(await vat(ctx, pid)).toEqual(["STANDARD", null, false]);
    }));
});
