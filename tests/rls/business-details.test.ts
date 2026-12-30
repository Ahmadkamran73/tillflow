// @vitest-environment node
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { inWorld, sql, type Actor, type Ctx } from "./helpers";

afterAll(() => sql.end());

const details = (over: object = {}) => ({
  name: "Shop A",
  legal_name: "Shop A Trading Ltd",
  vat_registered: true,
  vat_number: "IE6388047V",
  address: "1 Main Street\nDublin",
  eircode: "D02 X285",
  receipt_footer: "Thank you",
  ...over,
});
const save = (ctx: Ctx, who: Actor | null, orgId: string, d: object) =>
  ctx.as(
    who,
    () =>
      ctx.sql`select set_business_details(${orgId}, ${ctx.sql.json(d as never)}, ${randomUUID()})`,
  );
const off = { vat_registered: false, vat_number: null };
/** One completed sale, so the shop has traded. */
const sell = (ctx: Ctx) => {
  const { a } = ctx.world;
  return ctx.sql`
    insert into sales (id, org_id, register_id, location_id, receipt_seq, mode, completed_at, received_at,
                       priced_as_of, cashier_user_id, items_total_cents, vat_cents, non_vat_cents,
                       cash_rounding_cents, amount_due_cents, client_due_cents)
    values (${randomUUID()}, ${a.orgId}, ${a.registerId}, ${a.locationId}, 1, 'eat_in', now(), now(), now(),
            ${a.cashier.userId}, 1230, 230, 0, 0, 1230, 1230)`;
};
/** STANDARD's rate for the shop on a day, as a signed-in member sees it. */
const standard = async (ctx: Ctx, who: Actor, orgId: string, day: string) => {
  const rows = await ctx.as(
    who,
    () => ctx.sql`select rate_bp from org_tax_rates(${orgId}) where code = 'STANDARD'
      and valid_from <= ${day}::date and (valid_to is null or valid_to >= ${day}::date)`,
  );
  return rows.map((r) => r.rate_bp);
};

describe("business details and VAT registration", () => {
  it("an owner saves them; the audit row names the fields, not the values", () =>
    inWorld(async (ctx) => {
      const { a, b } = ctx.world;
      await save(ctx, a.owner, a.orgId, details());
      await save(ctx, a.owner, a.orgId, details()); // nothing changed: no second audit row
      const [org] =
        await ctx.sql`select legal_name, vat_number from organisations where id = ${a.orgId}`;
      expect(org).toEqual({ legal_name: "Shop A Trading Ltd", vat_number: "IE6388047V" });
      const [loc] =
        await ctx.sql`select address, eircode, receipt_footer from locations where org_id = ${a.orgId}`;
      expect(loc!.address).toBe("1 Main Street\nDublin");
      const audit = await ctx.sql`select org_id, before, after from audit_log
        where action = 'organisation.details_changed' and org_id in (${a.orgId}, ${b.orgId})`;
      expect(audit).toHaveLength(1);
      expect(audit[0]!.after.changed).toContain("address");
      expect(JSON.stringify(audit[0])).not.toContain("Main Street");
      const [other] = await ctx.sql`select legal_name from organisations where id = ${b.orgId}`;
      expect(other!.legal_name).not.toBe("Shop A Trading Ltd");
    }));

  it("with no sales yet, turning VAT off makes every rate 0% from today, never before, and for this shop only", () =>
    inWorld(async (ctx) => {
      const { a, b } = ctx.world;
      const [d] = await ctx.sql`select (now() at time zone 'Europe/Dublin')::date::text as today,
        ((now() at time zone 'Europe/Dublin')::date - 1)::text as yesterday`;
      const { today, yesterday } = d as unknown as { today: string; yesterday: string };
      const official = await ctx.sql`select country, code, rate_bp, valid_from, valid_to
        from tax_rates where country = 'IE' order by code, valid_from`;
      const mine = () =>
        ctx.as(
          a.owner,
          () => ctx.sql`select * from org_tax_rates(${a.orgId}) order by code, valid_from`,
        );
      expect([...(await mine())]).toEqual([...official]);

      await save(ctx, a.owner, a.orgId, details());
      await save(ctx, a.owner, a.orgId, details(off));
      expect(await standard(ctx, a.cashier, a.orgId, today)).toEqual([0]);
      expect(await standard(ctx, a.cashier, a.orgId, yesterday)).toEqual([2300]);
      expect(await standard(ctx, b.owner, b.orgId, today)).toEqual([2300]);
      const [n] = await ctx.sql`select vat_number from organisations where id = ${a.orgId}`;
      expect(n!.vat_number).toBe("IE6388047V"); // kept for the receipts of registered days

      // The till and sale sync are given the same rates.
      for (const fn of ["device_feed_meta", "device_sync_meta"]) {
        const [m] = await ctx.sql`select ${ctx.sql.unsafe(`ops.${fn}`)}(${a.tokenHash}) as m`;
        const rates = m!.m.tax_rates as { code: string; rate_bp: number; valid_from: string }[];
        expect(rates.filter((r) => r.valid_from === today).every((r) => r.rate_bp === 0)).toBe(
          true,
        );
        expect(rates.filter((r) => r.valid_from === today)).not.toHaveLength(0);
      }

      // Back on the same day: as if it had never been off.
      await save(ctx, a.owner, a.orgId, details());
      expect(await standard(ctx, a.owner, a.orgId, today)).toEqual([2300]);
    }));

  it("once the shop has sold, a change starts the next day and can be taken back", () =>
    inWorld(async (ctx) => {
      const { a } = ctx.world;
      const [d] = await ctx.sql`select (now() at time zone 'Europe/Dublin')::date::text as today,
        ((now() at time zone 'Europe/Dublin')::date + 1)::text as tomorrow`;
      const { today, tomorrow } = d as unknown as { today: string; tomorrow: string };
      await sell(ctx);
      await save(ctx, a.owner, a.orgId, details(off));
      expect(await standard(ctx, a.owner, a.orgId, today)).toEqual([2300]);
      expect(await standard(ctx, a.owner, a.orgId, tomorrow)).toEqual([0]);
      await save(ctx, a.owner, a.orgId, details());
      expect(await standard(ctx, a.owner, a.orgId, tomorrow)).toEqual([2300]);
    }));

  it("keeps earlier periods: each day has exactly one rate, that of its own status", () =>
    inWorld(async (ctx) => {
      const { a } = ctx.world;
      await ctx.sql`insert into vat_status_changes (org_id, valid_from, registered, changed_by) values
        (${a.orgId}, '2026-06-15', false, ${a.owner.userId}),
        (${a.orgId}, '2026-07-10', true, ${a.owner.userId})`;
      const catering = await ctx.as(
        a.owner,
        () => ctx.sql`select d::date::text as day, array_agg(r.rate_bp) as bp
          from generate_series('2026-06-14'::date, '2026-07-10'::date, '1 day') d
          left join org_tax_rates(${a.orgId}) r on r.code = 'CATERING'
           and r.valid_from <= d::date and (r.valid_to is null or r.valid_to >= d::date)
         group by d order by d`,
      );
      expect(catering.every((r) => r.bp.length === 1)).toBe(true);
      expect(catering.at(0)!.bp).toEqual([1350]);
      expect(catering.slice(1, -1).every((r) => r.bp[0] === 0)).toBe(true);
      expect(catering.at(-1)!.bp).toEqual([900]);
    }));

  it("other shops, staff and visitors cannot change or read them; nobody writes the table", () =>
    inWorld(async (ctx) => {
      const { a, b } = ctx.world;
      for (const who of [a.manager, a.cashier, b.owner, null])
        await ctx.denied(() => save(ctx, who, a.orgId, details()), ["42501"]);
      await save(ctx, a.owner, a.orgId, details(off));
      const read = (who: Actor) => ctx.as(who, () => ctx.sql`select * from vat_status_changes`);
      expect(await read(a.manager)).toHaveLength(1);
      for (const who of [a.cashier, b.owner]) expect(await read(who)).toHaveLength(0);
      expect(
        await ctx.as(b.owner, () => ctx.sql`select * from org_tax_rates(${a.orgId})`),
      ).toHaveLength(0);
      for (const run of [
        () => ctx.sql`insert into vat_status_changes (org_id, valid_from, registered, changed_by)
                      values (${b.orgId}, '2026-01-01', false, ${a.owner.userId})`,
        () => ctx.sql`update vat_status_changes set registered = true`,
        () => ctx.sql`delete from vat_status_changes`,
        () => ctx.sql`select * from app.org_tax_rates(${b.orgId})`,
      ])
        await ctx.denied(() => ctx.as(a.owner, run), ["42501"]);
    }));

  it("refuses bad details and a paused business", () =>
    inWorld(async (ctx) => {
      const { a } = ctx.world;
      for (const bad of [
        { name: " " },
        { vat_registered: null },
        { receipt_footer: "\u001b@" },
        { address: "x".repeat(301) },
      ])
        await ctx.denied(() => save(ctx, a.owner, a.orgId, details(bad)), ["22023"]);
      await ctx.denied(
        () => save(ctx, a.owner, a.orgId, details({ vat_number: "nonsense" })),
        ["23514"],
      );
      await ctx.sql`update organisations set status = 'read_only' where id = ${a.orgId}`;
      await ctx.denied(() => save(ctx, a.owner, a.orgId, details()), ["TF004"]);
      const direct = await ctx.as(
        a.owner,
        () => ctx.sql`update organisations set name = 'x' where id = ${a.orgId} returning id`,
      );
      expect(direct).toHaveLength(0);
    }));
});
