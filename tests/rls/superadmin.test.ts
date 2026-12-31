// @vitest-environment node
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { makeReference } from "@/lib/billing/reference";
import { inWorld, sql, type Actor, type Ctx, type Shop } from "./helpers";

afterAll(() => sql.end());

const NOT_ALLOWED = ["42501"];
const BAD_VALUE = ["22023"];
const AAL2 = { aal: "aal2" as const };
const AAL1 = { aal: "aal1" as const };

async function makeAdmin(ctx: Ctx): Promise<Actor> {
  const admin: Actor = { userId: randomUUID(), role: "owner" };
  await ctx.sql`insert into platform_admins (user_id) values (${admin.userId})`;
  return admin;
}

async function subscription(ctx: Ctx, shop: Shop, status = "trial") {
  await ctx.sql`insert into subscriptions (id, org_id, status, price_cents)
                values (${randomUUID()}, ${shop.orgId}, ${status}, 4900)`;
}

const audit = async (ctx: Ctx, orgId: string, action: string) =>
  (
    await ctx.sql`select count(*)::int as n from audit_log where org_id = ${orgId} and action = ${action}`
  )[0]!.n as number;

/** Every superadmin function, with arguments that would succeed for a real admin. */
function calls(ctx: Ctx, orgId: string): [string, () => Promise<unknown>][] {
  return [
    ["platform", async () => ctx.sql`select public.admin_dashboard()`],
    ["list", async () => ctx.sql`select public.admin_list_orgs('', 10, 0)`],
    ["name", async () => ctx.sql`select public.admin_org_name(${orgId})`],
    ["usage", async () => ctx.sql`select public.admin_org_usage(${orgId})`],
    ["extend", async () => ctx.sql`select public.admin_extend_trial(${orgId}, 7, 'asked nicely')`],
    ["pause", async () => ctx.sql`select public.admin_pause(${orgId}, 'unpaid by phone')`],
    ["endTrial", async () => ctx.sql`select public.admin_end_trial(${orgId}, 'paid up front')`],
    [
      "businessType",
      async () =>
        ctx.sql`select public.admin_set_business_type(${orgId}, 'electronics', '[]', 'owner asked')`,
    ],
    ["dashboard", async () => ctx.sql`select public.admin_view_dashboard(${orgId})`],
    ["sales", async () => ctx.sql`select public.admin_view_sales(${orgId}, 10, null)`],
    ["products", async () => ctx.sql`select public.admin_view_products(${orgId}, 10, 0)`],
    ["staff", async () => ctx.sql`select public.admin_view_staff(${orgId})`],
    ["shifts", async () => ctx.sql`select public.admin_view_shifts(${orgId}, 10)`],
  ];
}

describe("nobody but the superadmin on a two-step session can call anything", () => {
  it("owner, manager, cashier, another shop's owner, an aal1 admin and anon get 42501 from every function", () =>
    inWorld(async (ctx) => {
      const { a, b } = ctx.world;
      await subscription(ctx, a);
      const admin = await makeAdmin(ctx);
      for (const [name, call] of calls(ctx, a.orgId)) {
        const who: [string, Actor | null, { aal: "aal1" | "aal2" }][] = [
          ["owner", a.owner, AAL2],
          ["manager", a.manager, AAL2],
          ["cashier", a.cashier, AAL2],
          ["other shop owner", b.owner, AAL2],
          ["admin at aal1", admin, AAL1],
        ];
        for (const [label, actor, session] of who) {
          await ctx
            .denied(() => ctx.as(actor, call, session), NOT_ALLOWED)
            .catch((e) => {
              throw new Error(`${name} as ${label}: ${(e as Error).message}`);
            });
        }
        await ctx.denied(() => ctx.as(null, call), NOT_ALLOWED);
      }
      // Nothing changed behind the refusals.
      const [o] =
        await ctx.sql`select status, trial_ends_at from organisations where id = ${a.orgId}`;
      expect(o!.status).not.toBe("read_only");
      expect(await audit(ctx, a.orgId, "superadmin.paused")).toBe(0);
      expect(await audit(ctx, a.orgId, "superadmin.viewed")).toBe(0);
    }));

  it("a business owner cannot make themselves a superadmin, read the admin list or write platform_admins", () =>
    inWorld(async (ctx) => {
      const { a } = ctx.world;
      await ctx.denied(
        () =>
          ctx.as(
            a.owner,
            () => ctx.sql`insert into platform_admins (user_id) values (${a.owner.userId})`,
            AAL2,
          ),
        NOT_ALLOWED,
      );
      await ctx.denied(
        () => ctx.as(a.owner, () => ctx.sql`select * from platform_admins`, AAL2),
        NOT_ALLOWED,
      );
      const [r] = await ctx.as(
        a.owner,
        () => ctx.sql`select public.am_i_platform_admin() as r`,
        AAL2,
      );
      expect(r!.r).toBe(false);
    }));
});

describe("superadmin audit rows are not visible to the business", () => {
  it("an owner and a manager read the business's own audit rows but never superadmin.* ones", () =>
    inWorld(async (ctx) => {
      const { a } = ctx.world;
      await subscription(ctx, a);
      const admin = await makeAdmin(ctx);
      await ctx.as(admin, () => ctx.sql`select public.admin_org_usage(${a.orgId})`, AAL2);
      await ctx.as(
        admin,
        () => ctx.sql`select public.admin_pause(${a.orgId}, 'unpaid by phone')`,
        AAL2,
      );
      expect(await audit(ctx, a.orgId, "superadmin.paused")).toBe(1);
      await ctx.as(
        admin,
        () => ctx.sql`select public.admin_unpause(${a.orgId}, 'paid by phone', 7)`,
        AAL2,
      );
      expect(await audit(ctx, a.orgId, "billing.unpaused")).toBe(1); // written, but hidden below
      for (const who of [a.owner, a.manager]) {
        const rows = await ctx.as(
          who,
          () => ctx.sql`select action from audit_log where org_id = ${a.orgId}`,
          AAL2,
        );
        expect(rows.length).toBeGreaterThan(0); // the seeded row is still visible
        expect(
          rows.filter(
            (r) => String(r.action).startsWith("superadmin.") || r.action === "billing.unpaused",
          ),
        ).toHaveLength(0);
      }
    }));
});

describe("what a superadmin reads", () => {
  it("lists businesses with billing status, trial end, last payment and last sync, and filters by name", () =>
    inWorld(async (ctx) => {
      const { a, b } = ctx.world;
      await subscription(ctx, a);
      await ctx.sql`update organisations set name = 'Zebra Superadmin Probe', trial_ends_at = '2099-01-01' where id = ${a.orgId}`;
      await ctx.sql`update registers set last_seen_at = '2026-10-01T10:00:00Z' where id = ${a.registerId}`;
      const admin = await makeAdmin(ctx);
      const list = async (search: string) =>
        (
          await ctx.as(
            admin,
            () => ctx.sql`select public.admin_list_orgs(${search}, 100, 0) as l`,
            AAL2,
          )
        )[0]!.l as Record<string, unknown>[];
      const hit = (await list("zebra superadmin")).find((o) => o.id === a.orgId);
      expect(hit).toBeDefined();
      expect(Object.keys(hit!).sort()).toEqual(
        [
          "billing_status",
          "created_at",
          "id",
          "last_payment_at",
          "last_sync_at",
          "name",
          "org_status",
          "tills",
          "trial_ends_at",
        ].sort(),
      );
      expect(hit!.billing_status).toBe("trial");
      expect(hit!.last_payment_at).toBeNull();
      expect(new Date(hit!.last_sync_at as string).toISOString()).toBe("2026-10-01T10:00:00.000Z");
      expect(hit!.tills).toBe(1);
      expect((await list("zebra superadmin")).find((o) => o.id === b.orgId)).toBeUndefined();
      // LIKE wildcards in the search are text, not patterns.
      expect((await list("%")).find((o) => o.id === a.orgId)).toBeUndefined();
      await ctx.denied(
        () => ctx.as(admin, () => ctx.sql`select public.admin_list_orgs('', 101, 0)`, AAL2),
        BAD_VALUE,
      );
      await ctx.denied(
        () => ctx.as(admin, () => ctx.sql`select public.admin_list_orgs('', 10, -1)`, AAL2),
        BAD_VALUE,
      );
    }));

  it("usage is counts and dates only, and is audited against that business", () =>
    inWorld(async (ctx) => {
      const { a } = ctx.world;
      await subscription(ctx, a);
      const admin = await makeAdmin(ctx);
      const [row] = await ctx.as(
        admin,
        () => ctx.sql`select public.admin_org_usage(${a.orgId}) as u`,
        AAL2,
      );
      const u = row!.u as Record<string, unknown>;
      expect(u.staff).toBe(3);
      expect(u.tills).toBe(1);
      expect(u.sales_30d).toBe(0);
      const text = JSON.stringify(u);
      expect(text).not.toContain("argon2-secret");
      expect(text).not.toContain("@");
      expect(await audit(ctx, a.orgId, "superadmin.viewed")).toBe(1);
      await ctx.denied(
        () => ctx.as(admin, () => ctx.sql`select public.admin_org_usage(${randomUUID()})`, AAL2),
        BAD_VALUE,
      );
    }));

  it("the staff view shows names, roles and kind only: no pin hash, user id or lockout data", () =>
    inWorld(async (ctx) => {
      const { a } = ctx.world;
      const admin = await makeAdmin(ctx);
      const [row] = await ctx.as(
        admin,
        () => ctx.sql`select public.admin_view_staff(${a.orgId}) as s`,
        AAL2,
      );
      const staff = row!.s as Record<string, unknown>[];
      expect(staff).toHaveLength(3);
      for (const m of staff)
        expect(Object.keys(m).sort()).toEqual(["display_name", "role", "till_only"]);
      expect(JSON.stringify(staff)).not.toContain("argon2-secret");
      expect(JSON.stringify(staff)).not.toContain(a.owner.userId);
    }));

  it("every view function audits one superadmin.viewed row per call, against the viewed business only", () =>
    inWorld(async (ctx) => {
      const { a, b } = ctx.world;
      const admin = await makeAdmin(ctx);
      const views = calls(ctx, a.orgId).filter(([n]) =>
        ["dashboard", "sales", "products", "staff", "shifts"].includes(n),
      );
      for (const [, call] of views) await ctx.as(admin, call, AAL2);
      expect(await audit(ctx, a.orgId, "superadmin.viewed")).toBe(views.length);
      expect(await audit(ctx, b.orgId, "superadmin.viewed")).toBe(0);
      const [row] = await ctx.sql`select actor_user_id from audit_log
                                  where org_id = ${a.orgId} and action = 'superadmin.viewed' limit 1`;
      expect(row!.actor_user_id).toBe(admin.userId);
    }));

  it("view paging is bounded", () =>
    inWorld(async (ctx) => {
      const { a } = ctx.world;
      const admin = await makeAdmin(ctx);
      for (const call of [
        () => ctx.sql`select public.admin_view_sales(${a.orgId}, 101, null)`,
        () => ctx.sql`select public.admin_view_sales(${a.orgId}, 0, null)`,
        () => ctx.sql`select public.admin_view_products(${a.orgId}, 101, 0)`,
        () => ctx.sql`select public.admin_view_shifts(${a.orgId}, 101)`,
      ]) {
        await ctx.denied(() => ctx.as(admin, call, AAL2), BAD_VALUE);
      }
    }));
});

describe("what a superadmin changes", () => {
  it("extends only a trial, adds days to the later of the end and now, and audits old and new", () =>
    inWorld(async (ctx) => {
      const { a, b } = ctx.world;
      await subscription(ctx, a);
      await subscription(ctx, b, "active");
      await ctx.sql`update organisations set status = 'active' where id = ${b.orgId}`;
      await ctx.sql`update organisations set trial_ends_at = '2099-01-01T00:00:00Z' where id = ${a.orgId}`;
      const admin = await makeAdmin(ctx);
      await ctx.as(
        admin,
        () => ctx.sql`select public.admin_extend_trial(${a.orgId}, 10, 'asked for more time')`,
        AAL2,
      );
      const [o] = await ctx.sql`select trial_ends_at from organisations where id = ${a.orgId}`;
      expect(new Date(o!.trial_ends_at as Date).toISOString()).toBe("2099-01-11T00:00:00.000Z");
      expect(await audit(ctx, a.orgId, "superadmin.trial_extended")).toBe(1);
      const [log] = await ctx.sql`select before, after from audit_log
                                  where org_id = ${a.orgId} and action = 'superadmin.trial_extended'`;
      expect(log!.after).toMatchObject({ days: 10, note: "asked for more time" });
      // An expired trial restarts from now, not from the past.
      await ctx.sql`update organisations set trial_ends_at = '2020-01-01T00:00:00Z' where id = ${a.orgId}`;
      await ctx.as(
        admin,
        () => ctx.sql`select public.admin_extend_trial(${a.orgId}, 1, 'one more day')`,
        AAL2,
      );
      const [o2] =
        await ctx.sql`select (trial_ends_at > now()) as future from organisations where id = ${a.orgId}`;
      expect(o2!.future).toBe(true);
      // Not on a trial, bad days, short note, unknown business.
      for (const call of [
        () => ctx.sql`select public.admin_extend_trial(${b.orgId}, 7, 'not a trial any more')`,
        () => ctx.sql`select public.admin_extend_trial(${a.orgId}, 0, 'zero days')`,
        () => ctx.sql`select public.admin_extend_trial(${a.orgId}, 91, 'too many days')`,
        () => ctx.sql`select public.admin_extend_trial(${a.orgId}, 7, 'no')`,
        () => ctx.sql`select public.admin_extend_trial(${randomUUID()}, 7, 'no such business')`,
      ]) {
        await ctx.denied(() => ctx.as(admin, call, AAL2), BAD_VALUE);
      }
      expect(await audit(ctx, b.orgId, "superadmin.trial_extended")).toBe(0);
    }));

  it("extends a trial the billing job has not given an end date yet, counting from now", () =>
    inWorld(async (ctx) => {
      const { a } = ctx.world;
      await subscription(ctx, a);
      const admin = await makeAdmin(ctx);
      const [o] = await ctx.sql`select trial_ends_at from organisations where id = ${a.orgId}`;
      expect(o!.trial_ends_at).toBeNull();
      await ctx.as(
        admin,
        () => ctx.sql`select public.admin_extend_trial(${a.orgId}, 5, 'new shop, more time')`,
        AAL2,
      );
      const [r] = await ctx.sql`select (trial_ends_at > now() + interval '4 days 23 hours') as ok
                                from organisations where id = ${a.orgId}`;
      expect(r!.ok).toBe(true);
    }));

  it("changes a business type the owner can no longer change, audited and hidden from the owner", () =>
    inWorld(async (ctx) => {
      const { sql } = ctx;
      const { a, b } = ctx.world;
      const admin = await makeAdmin(ctx);
      const set = (org: string, type: string, note = "picked the wrong one") =>
        ctx.as(
          admin,
          () =>
            sql`select public.admin_set_business_type(${org}, ${type}::business_type,
                  ${sql.json([{ id: randomUUID(), name: "Phones", colour: "#2F6690" }])}, ${note})`,
          AAL2,
        );
      await sql`delete from categories where org_id in (${a.orgId}, ${b.orgId})`;
      await sql`update organisations set business_type = 'restaurant', onboarded_at = now()
                where id in (${a.orgId}, ${b.orgId})`;
      for (const org of [a.orgId, b.orgId]) {
        await sql`insert into categories (id, org_id, name, colour, sort)
                  select gen_random_uuid(), ${org}, name, colour, 1 from app.starter_categories()
                  where business_type = 'restaurant'`;
      }
      // The owner has used the one correction, so the owner is locked out.
      await sql`insert into audit_log (id, org_id, action, entity, before, after)
                values (${randomUUID()}, ${a.orgId}, 'organisation.business_type_changed', 'organisation',
                        '{"business_type":"general"}', '{"business_type":"restaurant"}')`;
      await ctx.denied(
        () =>
          ctx.as(
            a.owner,
            () =>
              sql`select public.set_business_type(${a.orgId}, 'electronics', '[]', ${randomUUID()})`,
            AAL2,
          ),
        ["TF005"],
      );
      await ctx.denied(() => set(a.orgId, "electronics", "no"), BAD_VALUE);
      await ctx.denied(() => set(a.orgId, "restaurant"), BAD_VALUE);
      await ctx.denied(() => set(randomUUID(), "electronics"), BAD_VALUE);
      // Works on a paused business.
      await sql`update organisations set status = 'read_only' where id = ${a.orgId}`;
      await set(a.orgId, "electronics");
      const types = await sql`select business_type from organisations where id = ${a.orgId}`;
      expect(types[0]!.business_type).toBe("electronics");
      const names = await sql`select name from categories where org_id = ${a.orgId}`;
      expect(names.map((r) => r.name)).toEqual(["Phones"]);
      expect(await sql`select 1 from categories where org_id = ${b.orgId}`).toHaveLength(4);
      const [log] = await sql`select actor_user_id, before, after from audit_log
                              where org_id = ${a.orgId} and action = 'superadmin.business_type_changed'`;
      expect(log).toMatchObject({
        actor_user_id: admin.userId,
        before: { business_type: "restaurant" },
        after: { business_type: "electronics", note: "picked the wrong one" },
      });
      const seen = await ctx.as(
        a.owner,
        () => sql`select 1 from audit_log where action = 'superadmin.business_type_changed'`,
        AAL2,
      );
      expect(seen).toHaveLength(0);
      // Not a closed business, nor one still being set up.
      await sql`update organisations set status = 'closed' where id = ${a.orgId}`;
      await ctx.denied(() => set(a.orgId, "cafe"), BAD_VALUE);
      await sql`update organisations set onboarded_at = null where id = ${b.orgId}`;
      await ctx.denied(() => set(b.orgId, "cafe"), BAD_VALUE);
    }));

  it("pauses once, needs a note, and unpause reopens it; both are audited", () =>
    inWorld(async (ctx) => {
      const { a } = ctx.world;
      await subscription(ctx, a);
      const admin = await makeAdmin(ctx);
      await ctx.denied(
        () => ctx.as(admin, () => ctx.sql`select public.admin_pause(${a.orgId}, 'no')`, AAL2),
        BAD_VALUE,
      );
      await ctx.as(
        admin,
        () => ctx.sql`select public.admin_pause(${a.orgId}, 'asked to stop billing')`,
        AAL2,
      );
      const [o] =
        await ctx.sql`select o.status as org, s.status as sub, s.paused_at is not null as paused
                                  from organisations o join subscriptions s on s.org_id = o.id where o.id = ${a.orgId}`;
      expect(o).toMatchObject({ org: "read_only", sub: "paused", paused: true });
      // Already paused: refused, and not audited twice.
      await ctx.denied(
        () =>
          ctx.as(admin, () => ctx.sql`select public.admin_pause(${a.orgId}, 'again please')`, AAL2),
        BAD_VALUE,
      );
      expect(await audit(ctx, a.orgId, "superadmin.paused")).toBe(1);
      await ctx.as(
        admin,
        () => ctx.sql`select public.admin_unpause(${a.orgId}, 'sorted it out', 7)`,
        AAL2,
      );
      const [o2] = await ctx.sql`select status from organisations where id = ${a.orgId}`;
      expect(o2!.status).toBe("active");
      expect(await audit(ctx, a.orgId, "billing.unpaused")).toBe(1);
    }));

  it("a paused business cannot be extended, and a closed one cannot be paused", () =>
    inWorld(async (ctx) => {
      const { a, b } = ctx.world;
      await subscription(ctx, a);
      await subscription(ctx, b);
      await ctx.sql`update organisations set status = 'closed' where id = ${b.orgId}`;
      const admin = await makeAdmin(ctx);
      await ctx.as(
        admin,
        () => ctx.sql`select public.admin_pause(${a.orgId}, 'unpaid by phone')`,
        AAL2,
      );
      await ctx.denied(
        () =>
          ctx.as(
            admin,
            () => ctx.sql`select public.admin_extend_trial(${a.orgId}, 7, 'extend while paused')`,
            AAL2,
          ),
        BAD_VALUE,
      );
      await ctx.denied(
        () =>
          ctx.as(
            admin,
            () => ctx.sql`select public.admin_pause(${b.orgId}, 'close then pause')`,
            AAL2,
          ),
        BAD_VALUE,
      );
    }));

  it("a superadmin has no direct write access to business tables", () =>
    inWorld(async (ctx) => {
      const { a } = ctx.world;
      const admin = await makeAdmin(ctx);
      // The admin is not a member of any shop, so RLS shows and changes nothing.
      const rows = await ctx.as(
        admin,
        () => ctx.sql`select id from products where org_id = ${a.orgId}`,
        AAL2,
      );
      expect(rows).toHaveLength(0);
      const changed = await ctx
        .as(
          admin,
          () =>
            ctx.sql`update organisations set name = 'hijacked' where id = ${a.orgId} returning id`,
          AAL2,
        )
        .catch(() => []);
      expect(changed).toHaveLength(0);
      const [o] = await ctx.sql`select name from organisations where id = ${a.orgId}`;
      expect(o!.name).toBe("Shop A");
    }));
});

async function issueInvoice(ctx: Ctx, shop: Shop) {
  await ctx.sql`select ops.billing_issue_invoice(${ctx.sql.json({
    id: randomUUID(),
    org_id: shop.orgId,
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
  })})`;
}

const savePrice = (ctx: Ctx) =>
  ctx.sql`update platform_settings set price_cents = 4900 where id = 1`;

describe("end trial now (0065)", () => {
  it("is refused while no monthly price is saved, and the helper is not callable by any client role", () =>
    inWorld(async (ctx) => {
      const { a } = ctx.world;
      await subscription(ctx, a);
      const admin = await makeAdmin(ctx);
      await ctx.denied(
        () =>
          ctx.as(
            admin,
            () => ctx.sql`select public.admin_end_trial(${a.orgId}, 'no price yet')`,
            AAL2,
          ),
        BAD_VALUE,
      );
      expect(await audit(ctx, a.orgId, "superadmin.trial_ended")).toBe(0);
      for (const role of ["anon", "authenticated", "service_role", "tillflow_ops"]) {
        const [r] = await ctx.sql`select has_function_privilege(${role},
                                    'app.superadmin_subscription(uuid)', 'execute') as ok`;
        expect(r!.ok, role).toBe(false);
      }
    }));

  it("ends a trial with no invoice now, audits old and new, and hides the row from the business", () =>
    inWorld(async (ctx) => {
      const { a } = ctx.world;
      await subscription(ctx, a);
      await ctx.sql`update organisations set trial_ends_at = '2099-01-01T00:00:00Z' where id = ${a.orgId}`;
      await savePrice(ctx);
      const admin = await makeAdmin(ctx);
      await ctx.as(
        admin,
        () => ctx.sql`select public.admin_end_trial(${a.orgId}, 'paid for the year up front')`,
        AAL2,
      );
      const [o] = await ctx.sql`select status, (trial_ends_at <= now()) as ended
                                from organisations where id = ${a.orgId}`;
      expect(o).toMatchObject({ status: "trial", ended: true });
      const [log] = await ctx.sql`select before, after from audit_log
                                  where org_id = ${a.orgId} and action = 'superadmin.trial_ended'`;
      expect(log!.after).toMatchObject({ note: "paid for the year up front" });
      expect(log!.before).toMatchObject({ trial_ends_at: "2099-01-01T00:00:00+00:00" });
      // The owner reads the business's audit rows but never this one.
      const owner = a.owner;
      const seen = await ctx.as(
        owner,
        () =>
          ctx.sql`select 1 from audit_log where org_id = ${a.orgId} and action = 'superadmin.trial_ended'`,
        AAL2,
      );
      expect(seen).toHaveLength(0);
      // The invoice run now sees a first period starting today.
      const [c] = await ctx.sql`select ops.billing_candidates() as c`;
      expect((c!.c as { org_id: string }[]).some((x) => x.org_id === a.orgId)).toBe(true);
    }));

  it("refuses an active, paused or invoiced business, a short note and an unknown business", () =>
    inWorld(async (ctx) => {
      const { a, b } = ctx.world;
      await subscription(ctx, a);
      await subscription(ctx, b, "active");
      await ctx.sql`update organisations set status = 'active' where id = ${b.orgId}`;
      await savePrice(ctx);
      const admin = await makeAdmin(ctx);
      for (const call of [
        () => ctx.sql`select public.admin_end_trial(${b.orgId}, 'already active here')`,
        () => ctx.sql`select public.admin_end_trial(${a.orgId}, 'no')`,
        () => ctx.sql`select public.admin_end_trial(${randomUUID()}, 'no such business')`,
      ]) {
        await ctx.denied(() => ctx.as(admin, call, AAL2), BAD_VALUE);
      }
      await issueInvoice(ctx, a);
      await ctx.denied(
        () =>
          ctx.as(
            admin,
            () => ctx.sql`select public.admin_end_trial(${a.orgId}, 'second invoice')`,
            AAL2,
          ),
        BAD_VALUE,
      );
      await ctx.sql`update billing_invoices set status = 'void' where org_id = ${a.orgId}`;
      await ctx.as(
        admin,
        () => ctx.sql`select public.admin_pause(${a.orgId}, 'unpaid by phone')`,
        AAL2,
      );
      await ctx.denied(
        () =>
          ctx.as(
            admin,
            () => ctx.sql`select public.admin_end_trial(${a.orgId}, 'while paused')`,
            AAL2,
          ),
        BAD_VALUE,
      );
      expect(await audit(ctx, a.orgId, "superadmin.trial_ended")).toBe(0);
      expect(await audit(ctx, b.orgId, "superadmin.trial_ended")).toBe(0);
    }));
});

describe("trial and pause actions before billing has started (0065)", () => {
  it("extend and pause create the trial subscription the billing job would, with its trial end", () =>
    inWorld(async (ctx) => {
      const { a, b } = ctx.world;
      const admin = await makeAdmin(ctx);
      // No subscription rows yet (no price saved on the platform).
      await ctx.as(
        admin,
        () => ctx.sql`select public.admin_extend_trial(${a.orgId}, 7, 'pilot shop, more time')`,
        AAL2,
      );
      const [s] = await ctx.sql`select status from subscriptions where org_id = ${a.orgId}`;
      expect(s!.status).toBe("trial");
      // The audit row's "before" is the real earlier value (no end date yet), not the stamped one.
      const [log] = await ctx.sql`select before from audit_log
                                  where org_id = ${a.orgId} and action = 'superadmin.trial_extended'`;
      expect(log!.before).toEqual({ trial_ends_at: null });
      // created_at + 14 days (default trial), then + 7.
      const [o] = await ctx.sql`select (trial_ends_at > now() + interval '20 days') as ok
                                from organisations where id = ${a.orgId}`;
      expect(o!.ok).toBe(true);
      await ctx.as(
        admin,
        () => ctx.sql`select public.admin_pause(${b.orgId}, 'unpaid by phone')`,
        AAL2,
      );
      const [p] =
        await ctx.sql`select s.status, o.status as org_status, (o.trial_ends_at is not null) as stamped
                                from subscriptions s join organisations o on o.id = s.org_id
                               where s.org_id = ${b.orgId}`;
      expect(p).toMatchObject({ status: "paused", org_status: "read_only", stamped: true });
    }));

  it("a closed business gets no subscription and is refused", () =>
    inWorld(async (ctx) => {
      const { a } = ctx.world;
      await ctx.sql`update organisations set status = 'closed' where id = ${a.orgId}`;
      await savePrice(ctx);
      const admin = await makeAdmin(ctx);
      for (const call of [
        () => ctx.sql`select public.admin_extend_trial(${a.orgId}, 7, 'closed business')`,
        () => ctx.sql`select public.admin_end_trial(${a.orgId}, 'closed business')`,
        () => ctx.sql`select public.admin_pause(${a.orgId}, 'closed business')`,
      ]) {
        await ctx.denied(() => ctx.as(admin, call, AAL2), BAD_VALUE);
      }
      const rows = await ctx.sql`select 1 from subscriptions where org_id = ${a.orgId}`;
      expect(rows).toHaveLength(0);
    }));
});

describe("the platform dashboard", () => {
  type Point = { from: string; value: number };
  type Dash = {
    cards: Record<string, number>;
    signups_by_week: Point[];
    received_by_month: Point[];
    sales_by_day: Point[];
    newest: Record<string, unknown>[];
    activity: Record<string, unknown>[];
  };
  const read = async (ctx: Ctx, admin: Actor) =>
    (await ctx.as(admin, () => ctx.sql`select public.admin_dashboard() as d`, AAL2))[0]!.d as Dash;
  const last = (s: Point[]) => s[s.length - 1]!.value;

  // Other rows may be in the local database, so every check compares before with after.
  it("counts each business once, sums payments and sales, and leaves QA Test businesses out", () =>
    inWorld(async (ctx) => {
      const { a, b } = ctx.world;
      const admin = await makeAdmin(ctx);
      const base = await read(ctx, admin);
      expect(base.signups_by_week).toHaveLength(12);
      expect(base.received_by_month).toHaveLength(12);
      expect(base.sales_by_day).toHaveLength(30);
      const c0 = base.cards;
      expect(c0.trial! + c0.active! + c0.overdue! + c0.paused!).toBe(c0.businesses);

      // Shop A: overdue, one invoice paid today and one past due, a till seen now, 7 sales today.
      await subscription(ctx, a, "overdue");
      const invoice = async (no: number, period: string, paid: boolean) => {
        const id = randomUUID();
        await ctx.sql`insert into billing_invoices
          (id, org_id, invoice_no, period_start, period_end, amount_ex_vat_cents, vat_rate_bp, vat_cents,
           total_cents, due_on, payment_reference, supplier_name, supplier_address, supplier_vat_number, customer_name)
          values (${id}, ${a.orgId}, ${no}, ${period}, ${period}::date + 27, 4900, 2300, 1127, 6027,
                  '2026-01-01', ${makeReference("0126")}, 'S', 'S', 'S', 'C')`;
        if (paid)
          await ctx.sql`update billing_invoices set status = 'paid', paid_at = now(),
            paid_on = (now() at time zone 'Europe/Dublin')::date, bank_reference = 'SECRET-BANK-REF',
            marked_paid_by = ${admin.userId} where id = ${id}`;
      };
      await invoice(900001, "2026-02-01", true);
      await invoice(900002, "2026-03-01", false);
      await ctx.sql`update registers set last_seen_at = now(), device_token_hash = 'probe-a' where id = ${a.registerId}`;
      const [loc] = await ctx.sql`select id from locations where org_id = ${a.orgId}`;
      await ctx.sql`insert into daily_sales_summary (org_id, location_id, day, dim, key, label, sales_count, gross_cents)
        values (${a.orgId}, ${loc!.id}, (now() at time zone 'Europe/Dublin')::date, 'total', 'all', 'All sales', 7, 123456789),
               (${a.orgId}, ${loc!.id}, (now() at time zone 'Europe/Dublin')::date, 'hour', '10', '10', 7, 123456789)`;
      await ctx.sql`insert into audit_log (id, org_id, actor_user_id, action, entity, after)
        values (${randomUUID()}, ${a.orgId}, ${admin.userId}, 'superadmin.trial_extended', 'organisation', '{"note":"SECRET NOTE"}'),
               (${randomUUID()}, ${a.orgId}, ${admin.userId}, 'superadmin.viewed', 'organisation', null)`;

      const now = await read(ctx, admin);
      const diff = (k: string) => now.cards[k]! - c0[k]!;
      expect(diff("businesses")).toBe(0);
      expect(diff("overdue")).toBe(1);
      expect(diff("trial") + diff("active")).toBe(-1);
      expect(diff("received_month_cents")).toBe(6027);
      expect(diff("unpaid_invoices")).toBe(1);
      expect(diff("unpaid_cents")).toBe(6027);
      expect(diff("past_due_invoices")).toBe(1);
      expect(diff("tills_seen_24h")).toBe(1);
      expect(last(now.received_by_month) - last(base.received_by_month)).toBe(6027);
      expect(last(now.sales_by_day) - last(base.sales_by_day)).toBe(7); // the 'hour' row is not added
      const mine = now.activity.filter((x) => x.org_id === a.orgId);
      expect(mine.map((x) => x.action)).toContain("superadmin.trial_extended");
      expect(mine.map((x) => x.action)).not.toContain("superadmin.viewed");

      // Names, states and times only: no notes, bank references, actors, secrets or one shop's takings.
      expect(Object.keys(mine[0]!).sort()).toEqual(["action", "at", "id", "name", "org_id"]);
      expect(Object.keys(now.newest[0]!).sort()).toEqual(
        ["business_type", "created_at", "id", "last_active_at", "name", "state"].sort(),
      );
      const text = JSON.stringify(now);
      for (const secret of ["SECRET", "probe-a", "argon2-secret", "123456789", admin.userId])
        expect(text).not.toContain(secret);

      // Renamed as one of our test shops, A disappears from every number; B is still counted.
      await ctx.sql`update organisations set name = 'QA Test Probe' where id = ${a.orgId}`;
      const without = await read(ctx, admin);
      expect(without.cards.test_businesses! - c0.test_businesses!).toBe(1);
      expect(without.cards.businesses! - c0.businesses!).toBe(-1);
      expect(without.cards.received_month_cents).toBe(c0.received_month_cents);
      expect(last(without.sales_by_day)).toBe(last(base.sales_by_day));
      expect(JSON.stringify(without)).not.toContain(a.orgId);

      // A paused business is paused, not trial; a closed one is in no card.
      await ctx.sql`update organisations set status = 'read_only' where id = ${b.orgId}`;
      expect((await read(ctx, admin)).cards.paused! - c0.paused!).toBe(1);
      await ctx.sql`update organisations set status = 'closed' where id = ${b.orgId}`;
      const closed = await read(ctx, admin);
      expect(closed.cards.paused).toBe(c0.paused);
      expect(closed.cards.businesses! - c0.businesses!).toBe(-2);
      expect(closed.cards.new_this_month! - c0.new_this_month!).toBe(-2);
    }));

  it("the test-business helper is not callable by a signed-in user", () =>
    inWorld(async (ctx) => {
      await ctx.denied(
        () => ctx.as(ctx.world.a.owner, () => ctx.sql`select app.is_test_business('x')`, AAL2),
        NOT_ALLOWED,
      );
    }));
});
