// @vitest-environment node
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { makeReference } from "@/lib/billing/reference";
import { inWorld, sql, type Actor, type Ctx, type Shop } from "./helpers";

afterAll(() => sql.end());

const NOT_ALLOWED = ["42501"];

/** The seeded users have no login row until a test needs one. */
async function setEmail(ctx: Ctx, actor: Actor, email: string) {
  await ctx.sql`insert into auth.users (id, aud, role, email) values (${actor.userId}, 'authenticated', 'authenticated', ${email})
                 on conflict (id) do update set email = excluded.email`;
}

async function subscription(ctx: Ctx, shop: Shop) {
  await ctx.sql`insert into subscriptions (id, org_id, status, price_cents)
                values (${randomUUID()}, ${shop.orgId}, 'trial', 4900)`;
}

/** Puts a trial end `days` Irish days from the given date (midday, so no DST edge). */
async function trialEndsOn(ctx: Ctx, shop: Shop, date: string) {
  await ctx.sql`update organisations set status = 'trial', trial_ends_at = ${date + "T12:00:00Z"}::timestamptz
                 where id = ${shop.orgId}`;
}

/** The calendar date `n` days from today (UTC). The tests are relative to now: a fixed date goes stale. */
const ymd = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

const candidates = async (ctx: Ctx, today: string, days = 3) =>
  (
    (await ctx.sql`select ops.trial_ending_candidates(${today}::date, ${days}) as r`)[0]!.r as {
      org_id: string;
    }[]
  ).map((r) => r.org_id);

describe("ops.org_owner_emails", () => {
  it("returns only that business's owners, lower-cased", () =>
    inWorld(async (ctx) => {
      const { a, b } = ctx.world;
      await setEmail(ctx, a.owner, "Owner.A@Example.com");
      await setEmail(ctx, b.owner, "owner.b@example.com");
      const [row] = await ctx.sql`select ops.org_owner_emails(${a.orgId}) as r`;
      const r = row!.r as { org_id: string; emails: string[] };
      expect(r.org_id).toBe(a.orgId);
      expect(r.emails).toEqual(["owner.a@example.com"]);
      const [none] = await ctx.sql`select ops.org_owner_emails(${randomUUID()}) as r`;
      expect(none!.r).toBeNull();
    }));

  it("is not callable by a signed-in user, a cashier or anon", () =>
    inWorld(async (ctx) => {
      const { a } = ctx.world;
      for (const who of [a.owner, a.cashier]) {
        await ctx.denied(
          () => ctx.as(who, () => ctx.sql`select ops.org_owner_emails(${a.orgId})`),
          NOT_ALLOWED,
        );
      }
      await ctx.denied(
        () => ctx.as(null, () => ctx.sql`select ops.org_owner_emails(${a.orgId})`),
        NOT_ALLOWED,
      );
    }));
});

describe("trial ending reminder", () => {
  it("lists a trial ending within 3 Irish days, not earlier, later or already over", () =>
    inWorld(async (ctx) => {
      const { a, b } = ctx.world;
      await subscription(ctx, a);
      await subscription(ctx, b);
      await trialEndsOn(ctx, a, ymd(3));
      await trialEndsOn(ctx, b, ymd(10));
      expect(await candidates(ctx, ymd(0))).toContain(a.orgId);
      expect(await candidates(ctx, ymd(0))).not.toContain(b.orgId);
      expect(await candidates(ctx, ymd(-1))).not.toContain(a.orgId); // 4 days away
      expect(await candidates(ctx, ymd(2))).toContain(a.orgId); // a job that was down still catches it
      await ctx.sql`update organisations set trial_ends_at = now() - interval '1 hour' where id = ${a.orgId}`;
      expect(await candidates(ctx, ymd(0))).not.toContain(a.orgId);
    }));

  it("skips a business that is not on trial", () =>
    inWorld(async (ctx) => {
      const { a } = ctx.world;
      await subscription(ctx, a);
      await trialEndsOn(ctx, a, ymd(3));
      await ctx.sql`update subscriptions set status = 'active' where org_id = ${a.orgId}`;
      expect(await candidates(ctx, ymd(0))).not.toContain(a.orgId);
    }));

  it("is claimed exactly once and can be handed back", () =>
    inWorld(async (ctx) => {
      const { a } = ctx.world;
      await subscription(ctx, a);
      await trialEndsOn(ctx, a, ymd(3));
      const claim = async () =>
        (await ctx.sql`select ops.trial_ending_claim(${a.orgId}, 3) as ok`)[0]!.ok;
      expect(await claim()).toBe(true);
      expect(await claim()).toBe(false);
      expect(await candidates(ctx, ymd(0))).not.toContain(a.orgId);
      await ctx.sql`select ops.trial_ending_release(${a.orgId})`;
      expect(await candidates(ctx, ymd(0))).toContain(a.orgId);
      expect(await claim()).toBe(true);
    }));

  it("reminds again when the trial is extended, and release only touches trials", () =>
    inWorld(async (ctx) => {
      const { a } = ctx.world;
      await subscription(ctx, a);
      await trialEndsOn(ctx, a, ymd(3));
      await ctx.sql`select ops.trial_ending_claim(${a.orgId}, 3)`;
      expect(await candidates(ctx, ymd(0))).not.toContain(a.orgId);
      // The reminder was stamped now; extend the trial well past it and move "today" on.
      await ctx.sql`update organisations set trial_ends_at = now() + interval '20 days' where id = ${a.orgId}`;
      expect(
        await candidates(ctx, new Date(Date.now() + 18 * 86_400_000).toISOString().slice(0, 10)),
      ).toContain(a.orgId);
      const claim = async () =>
        (await ctx.sql`select ops.trial_ending_claim(${a.orgId}, 3) as ok`)[0]!.ok;
      expect(await claim()).toBe(true);
      await ctx.sql`update subscriptions set status = 'active' where org_id = ${a.orgId}`;
      await ctx.sql`select ops.trial_ending_release(${a.orgId})`;
      const [row] =
        await ctx.sql`select trial_ending_emailed_at from subscriptions where org_id = ${a.orgId}`;
      expect(row!.trial_ending_emailed_at).not.toBeNull();
    }));

  it("is not callable by a signed-in user", () =>
    inWorld(async (ctx) => {
      const { a } = ctx.world;
      for (const q of [
        () => ctx.sql`select ops.trial_ending_candidates('2026-10-20'::date, 3)`,
        () => ctx.sql`select ops.trial_ending_claim(${a.orgId}, 3)`,
        () => ctx.sql`select ops.trial_ending_release(${a.orgId})`,
      ]) {
        await ctx.denied(() => ctx.as(a.owner, q), NOT_ALLOWED);
      }
    }));

  it("owners cannot write the marker column themselves", () =>
    inWorld(async (ctx) => {
      const { a } = ctx.world;
      await subscription(ctx, a);
      await ctx.denied(
        () =>
          ctx.as(
            a.owner,
            () =>
              ctx.sql`update subscriptions set trial_ending_emailed_at = null where org_id = ${a.orgId}`,
          ),
        NOT_ALLOWED,
      );
    }));
});

describe("ops.import_notify_data", () => {
  it("is empty until the import has finished, then has counts and the uploader only", () =>
    inWorld(async (ctx) => {
      const { a } = ctx.world;
      await setEmail(ctx, a.owner, "Uploader@Example.com");
      const id = randomUUID();
      await ctx.sql`insert into import_jobs (id, org_id, created_by, status, file_name, batch_id,
                                              created_count, updated_count, skipped_count, error_count)
                     values (${id}, ${a.orgId}, ${a.owner.userId}, 'running', 'products.csv', ${randomUUID()},
                             7, 2, 1, 3)`;
      const get = async () =>
        (await ctx.sql`select ops.import_notify_data(${id}) as r`)[0]!.r as Record<
          string,
          unknown
        > | null;
      expect(await get()).toBeNull();
      await ctx.sql`update import_jobs set status = 'done' where id = ${id}`;
      expect(await get()).toMatchObject({
        org_id: a.orgId,
        type: "products",
        status: "done",
        created: 7,
        updated: 2,
        skipped: 4,
        email: "uploader@example.com",
      });
      await ctx.denied(
        () => ctx.as(a.owner, () => ctx.sql`select ops.import_notify_data(${id})`),
        NOT_ALLOWED,
      );
    }));
});

describe("ops.billing_invoice_context", () => {
  it("still returns the invoice and now the resumed_on date", () =>
    inWorld(async (ctx) => {
      const { a } = ctx.world;
      await subscription(ctx, a);

      const invoiceId = randomUUID();
      const [row] = await ctx.sql`select ops.billing_issue_invoice(${ctx.sql.json({
        id: invoiceId,
        org_id: a.orgId,
        period_start: "2026-11-01",
        period_end: "2026-12-01",
        amount_ex_vat_cents: 4900,
        vat_rate_bp: 2300,
        vat_cents: 1127,
        total_cents: 6027,
        due_on: "2026-11-15",
        payment_reference: makeReference("1126"),
        supplier_name: "Tillflow Ltd",
        supplier_address: "1 Main Street, Dublin",
        supplier_vat_number: "IE1234567FA",
      })}) as r`;
      void row;
      // Issuing an invoice clears resumed_on, so set it after.
      await ctx.sql`update subscriptions set resumed_on = '2026-10-20' where org_id = ${a.orgId}`;
      const [ctxRow] = await ctx.sql`select ops.billing_invoice_context(${invoiceId}) as c`;
      const c = ctxRow!.c as { resumed_on: string; invoice: { status: string } };
      expect(c.resumed_on).toBe("2026-10-20");
      expect(c.invoice.status).toBe("issued");
    }));
});
