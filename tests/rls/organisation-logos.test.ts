// @vitest-environment node
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { enrolTotp, inWorld, sql, type Actor, type Ctx } from "./helpers";

afterAll(() => sql.end());

/** The start of a PNG: signature, IHDR, width, height; then filler. */
const png = (fill: number, width = 600, height = 300) => {
  const head = Buffer.from("89504e470d0a1a0a0000000d494844520000000000000000", "hex");
  head.writeUInt32BE(width, 16);
  head.writeUInt32BE(height, 20);
  return Buffer.concat([head, Buffer.alloc(80, fill)]);
};
const PNG = png(1);
const PNG2 = png(2);

const setLogo = (ctx: Ctx, who: Actor | null, orgId: string, bytes: Buffer | null) =>
  ctx.as(who, () => ctx.sql`select set_organisation_logo(${orgId}, ${bytes}, ${randomUUID()})`);
const rows = (ctx: Ctx, who: Actor | null) =>
  ctx.as(who, () => ctx.sql`select org_id, bytes, version from organisation_logos`);

describe("organisation_logos", () => {
  it("an owner and a manager save, replace and remove their own shop's logo, audited", () =>
    inWorld(async (ctx) => {
      const { a } = ctx.world;
      await setLogo(ctx, a.owner, a.orgId, PNG);
      const [first] = await rows(ctx, a.manager);
      expect(first!.org_id).toBe(a.orgId);
      expect(PNG.equals(first!.bytes)).toBe(true);

      await setLogo(ctx, a.manager, a.orgId, PNG2);
      const after = await rows(ctx, a.owner);
      expect(after).toHaveLength(1);
      expect(PNG2.equals(after[0]!.bytes)).toBe(true);
      expect(after[0]!.version).not.toBe(first!.version);

      await setLogo(ctx, a.owner, a.orgId, null);
      await setLogo(ctx, a.owner, a.orgId, null); // nothing left to remove: no second audit row
      expect(await rows(ctx, a.owner)).toHaveLength(0);
      const audit = await ctx.sql`
        select action, count(*)::int as n from audit_log
        where org_id = ${a.orgId} and action like 'organisation.logo%' group by action order by action`;
      expect(audit.map((r) => [r.action, r.n])).toEqual([
        ["organisation.logo_changed", 2],
        ["organisation.logo_removed", 1],
      ]);
    }));

  it("another shop, a cashier and a signed-out visitor can neither see nor change it", () =>
    inWorld(async (ctx) => {
      const { a, b } = ctx.world;
      await setLogo(ctx, a.owner, a.orgId, PNG);
      for (const who of [b.owner, b.manager, b.cashier, a.cashier]) {
        expect(await rows(ctx, who)).toHaveLength(0);
        await ctx.denied(() => setLogo(ctx, who, a.orgId, PNG2), ["42501"]);
        await ctx.denied(() => setLogo(ctx, who, a.orgId, null), ["42501"]);
      }
      await ctx.denied(() => rows(ctx, null), ["42501"]);
      await ctx.denied(() => setLogo(ctx, null, a.orgId, PNG2), ["42501"]);
    }));

  it("nobody writes the table directly, not even the owner", () =>
    inWorld(async (ctx) => {
      const { a, b } = ctx.world;
      await setLogo(ctx, a.owner, a.orgId, PNG);
      const direct = [
        () => ctx.sql`insert into organisation_logos (org_id, bytes, version, updated_by)
                      values (${b.orgId}, ${PNG}, 'x', ${a.owner.userId})`,
        () => ctx.sql`update organisation_logos set org_id = ${b.orgId}`,
        () => ctx.sql`delete from organisation_logos`,
      ];
      for (const run of direct) await ctx.denied(() => ctx.as(a.owner, run), ["42501"]);
    }));

  it("refuses what is not a small PNG, and any change while the business is paused", () =>
    inWorld(async (ctx) => {
      const { a } = ctx.world;
      const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg">${" ".repeat(80)}</svg>`);
      await ctx.denied(() => setLogo(ctx, a.owner, a.orgId, svg), ["22023"]);
      const big = Buffer.concat([PNG, Buffer.alloc(307_200)]);
      await ctx.denied(() => setLogo(ctx, a.owner, a.orgId, big), ["23514"]);
      for (const [w, h] of [
        [601, 300],
        [600, 301],
        [0, 300],
        [0xffffffff, 1],
      ]) {
        await ctx.denied(() => setLogo(ctx, a.owner, a.orgId, png(1, w, h)), ["22023"]);
      }
      await ctx.sql`update organisations set status = 'read_only' where id = ${a.orgId}`;
      await ctx.denied(() => setLogo(ctx, a.owner, a.orgId, PNG), ["TF004"]);
    }));

  it("a paired till gets its own shop's logo by its token; clients cannot call the till functions", () =>
    inWorld(async (ctx) => {
      const { a, b } = ctx.world;
      await setLogo(ctx, a.owner, a.orgId, PNG);
      const read = (hash: string) =>
        ctx.asService(
          async () =>
            (
              await ctx.sql`select ops.device_logo(${hash}) as b, ops.device_logo_version(${hash}) as v`
            )[0]!,
        );
      const own = await read(a.tokenHash);
      expect(PNG.equals(own.b)).toBe(true);
      expect(own.v).toBeTruthy();
      for (const hash of [b.tokenHash, "0".repeat(64)]) {
        expect(await read(hash)).toEqual({ b: null, v: null });
      }
      for (const who of [a.owner, null]) {
        await ctx.denied(
          () => ctx.as(who, () => ctx.sql`select ops.device_logo(${a.tokenHash})`),
          ["42501"],
        );
        await ctx.denied(
          () => ctx.as(who, () => ctx.sql`select ops.device_logo_version(${a.tokenHash})`),
          ["42501"],
        );
      }
    }));

  it("someone with two-step verification needs it for this session", () =>
    inWorld(async (ctx) => {
      const { a } = ctx.world;
      await setLogo(ctx, a.owner, a.orgId, PNG);
      await enrolTotp(ctx.sql, a.manager);
      const at = (aal: "aal1" | "aal2") =>
        ctx.as(a.manager, () => ctx.sql`select 1 from organisation_logos`, { aal });
      expect(await at("aal1")).toHaveLength(0);
      expect(await at("aal2")).toHaveLength(1);
      await ctx.denied(
        () =>
          ctx.as(
            a.manager,
            () => ctx.sql`select set_organisation_logo(${a.orgId}, ${PNG2}, ${randomUUID()})`,
            { aal: "aal1" },
          ),
        ["42501"],
      );
    }));

  it("a revoked till gets nothing", () =>
    inWorld(async (ctx) => {
      const { a } = ctx.world;
      await setLogo(ctx, a.owner, a.orgId, PNG);
      await ctx.sql`update registers set device_token_hash = null where id = ${a.registerId}`;
      const [r] = await ctx.asService(() => ctx.sql`select ops.device_logo(${a.tokenHash}) as b`);
      expect(r!.b).toBeNull();
    }));

  it("closing the account freezes the logo, then erases it; the other shop keeps its own", () =>
    inWorld(async (ctx) => {
      const { a, b } = ctx.world;
      await setLogo(ctx, a.owner, a.orgId, PNG);
      await setLogo(ctx, b.owner, b.orgId, PNG2);
      const id = randomUUID();
      await ctx.sql`insert into account_closures (id, org_id, requested_by, prior_status, requested_at, effective_at)
                    values (${id}, ${a.orgId}, ${a.owner.userId}, 'trial', now() - interval '31 days', now() - interval '1 day')`;
      await ctx.denied(() => setLogo(ctx, a.owner, a.orgId, PNG2), ["TF004"]);
      await ctx.sql`select ops.closure_erase(${id})`;
      const left = await ctx.sql`
        select org_id from organisation_logos where org_id in (${a.orgId}, ${b.orgId})`;
      expect(left.map((r) => r.org_id)).toEqual([b.orgId]);
    }));
});
