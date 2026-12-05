// @vitest-environment node
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { inWorld, sql, type Ctx, type Shop } from "./helpers";

afterAll(() => sql.end());

const NOT_ALLOWED = ["42501"];
const NOT_FRESH = ["TF003"];
const PENDING = ["22023"];
const nowSec = () => Math.floor(Date.now() / 1000);
const FRESH = { aal: "aal2" as const, amr: [{ method: "totp", timestamp: nowSec() }] };

const request = (ctx: Ctx, shop: Shop, who = shop.owner, id = randomUUID(), session = FRESH) =>
  ctx
    .as(who, () => ctx.sql`select public.request_account_closure(${shop.orgId}, ${id})`, session)
    .then(() => id);

const cancel = (ctx: Ctx, shop: Shop, who = shop.owner) =>
  ctx.as(who, () => ctx.sql`select public.cancel_account_closure(${shop.orgId})`);

/** Makes the 30 days "over" the way time would: only the stored date moves. */
async function makeDue(ctx: Ctx, id: string) {
  await ctx.sql`update account_closures set requested_at = now() - interval '31 days',
                effective_at = now() - interval '1 day' where id = ${id}`;
}

async function rawSale(ctx: Ctx, shop: Shop) {
  const id = randomUUID();
  const at = new Date(Date.now() - 3_600_000).toISOString();
  await ctx.sql`
    insert into sales (id, org_id, register_id, location_id, receipt_seq, mode, completed_at, received_at,
                       priced_as_of, cashier_user_id, items_total_cents, vat_cents, non_vat_cents,
                       cash_rounding_cents, amount_due_cents, client_due_cents)
    values (${id}, ${shop.orgId}, ${shop.registerId}, ${shop.locationId}, 1, 'eat_in', ${at}::timestamptz,
            ${at}::timestamptz, ${at}::timestamptz, ${shop.cashier.userId}, 1230, 230, 0, 0, 1230, 1230)`;
  await ctx.sql`
    insert into sale_lines (id, org_id, sale_id, line_no, kind, name, qty, unit_price_cents, discount_cents,
                            tax_category, tax_rate_bp, net_cents, vat_cents, gross_cents)
    values (${randomUUID()}, ${shop.orgId}, ${id}, 1, 'item', 'Tea', 1, 1230, 0, 'STANDARD', 2300, 1000, 230, 1230)`;
  return id;
}

async function customer(ctx: Ctx, shop: Shop) {
  const id = randomUUID();
  await ctx.sql`insert into customers (id, org_id, name, email, phone) values
                (${id}, ${shop.orgId}, 'Mary Murphy', 'mary@example.com', '0851234567')`;
  return id;
}

describe("requesting and cancelling a closure", () => {
  it("an owner who has just signed in again can ask; the business goes read-only and it is audited", () =>
    inWorld(async (ctx) => {
      const a = ctx.world.a;
      const id = await request(ctx, a);
      const [org] = await ctx.sql`select status from organisations where id = ${a.orgId}`;
      expect(org!.status).toBe("read_only");
      const [c] = await ctx.as(
        a.owner,
        () => ctx.sql`select prior_status, effective_at > now() + interval '29 days' as ok
                        from account_closures where id = ${id}`,
      );
      expect(c).toMatchObject({ prior_status: "trial", ok: true });
      const audit = await ctx.sql`select entity_id from audit_log
         where org_id = ${a.orgId} and action = 'account.closure_requested'`;
      expect(audit).toHaveLength(1);
      expect(audit[0]!.entity_id).toBe(id);
    }));

  it("needs a fresh sign-in", () =>
    inWorld(async (ctx) => {
      const a = ctx.world.a;
      await ctx.denied(
        () =>
          request(ctx, a, a.owner, randomUUID(), {
            aal: "aal2",
            amr: [{ method: "totp", timestamp: nowSec() - 3600 }],
          }),
        NOT_FRESH,
      );
    }));

  it("refuses managers, cashiers, anon, the other shop's owner and a second request", () =>
    inWorld(async (ctx) => {
      const { a, b } = ctx.world;
      await ctx.denied(() => request(ctx, a, a.manager), NOT_ALLOWED);
      await ctx.denied(() => request(ctx, a, a.cashier), NOT_ALLOWED);
      await ctx.denied(() => request(ctx, a, b.owner), NOT_ALLOWED);
      await ctx.denied(
        () =>
          ctx.as(
            null,
            () => ctx.sql`select public.request_account_closure(${a.orgId}, ${randomUUID()})`,
          ),
        NOT_ALLOWED,
      );
      await request(ctx, a);
      await ctx.denied(() => request(ctx, a), PENDING);
    }));

  it("only the owner sees the closure; another shop sees nothing; clients cannot write", () =>
    inWorld(async (ctx) => {
      const { a, b } = ctx.world;
      await request(ctx, a);
      const read = (who: typeof a.owner) =>
        ctx.as(who, () => ctx.sql`select id from account_closures where org_id = ${a.orgId}`);
      expect(await read(a.owner)).toHaveLength(1);
      expect(await read(a.manager)).toHaveLength(0);
      expect(await read(a.cashier)).toHaveLength(0);
      expect(await read(b.owner)).toHaveLength(0);
      await ctx.denied(() =>
        ctx.as(
          a.owner,
          () => ctx.sql`update account_closures set effective_at = now() + interval '90 days'`,
        ),
      );
      await ctx.denied(() => ctx.as(a.owner, () => ctx.sql`delete from account_closures`));
    }));

  it("a pending closure keeps the business read-only even if billing reopens it", () =>
    inWorld(async (ctx) => {
      const a = ctx.world.a;
      await request(ctx, a);
      await ctx.sql`update organisations set status = 'active' where id = ${a.orgId}`;
      const [w] = await ctx.sql`select app.org_writable(${a.orgId}) as w`;
      expect(w!.w).toBe(false);
    }));

  it("cancel puts the business back; others cannot cancel; nothing left to cancel is refused", () =>
    inWorld(async (ctx) => {
      const { a, b } = ctx.world;
      await request(ctx, a);
      await ctx.denied(() => cancel(ctx, a, a.manager), NOT_ALLOWED);
      await ctx.denied(() => cancel(ctx, a, b.owner), NOT_ALLOWED);
      await cancel(ctx, a);
      const [org] = await ctx.sql`select status from organisations where id = ${a.orgId}`;
      expect(org!.status).toBe("trial");
      const [w] = await ctx.sql`select app.org_writable(${a.orgId}) as w`;
      expect(w!.w).toBe(true);
      await ctx.denied(() => cancel(ctx, a), PENDING);
      await request(ctx, a); // a new request is allowed after a cancel
    }));
});

describe("cancel, offline sales and pauses", () => {
  it("cancel keeps a business paused for non-payment even if the pause came during the 30 days", () =>
    inWorld(async (ctx) => {
      const a = ctx.world.a;
      await request(ctx, a);
      await ctx.sql`insert into subscriptions (id, org_id, status, price_cents, paused_at)
                    values (${randomUUID()}, ${a.orgId}, 'paused', 5000, now())`;
      await cancel(ctx, a);
      const [org] = await ctx.sql`select status from organisations where id = ${a.orgId}`;
      expect(org!.status).toBe("read_only");
    }));

  it("accepts a sale made before the request, never one made after", () =>
    inWorld(async (ctx) => {
      const a = ctx.world.a;
      await request(ctx, a);
      const before = new Date(Date.now() - 3_600_000).toISOString();
      const after = new Date(Date.now() + 60_000).toISOString();
      const ok = async (at: string) =>
        (await ctx.sql`select app.org_accepts_at(${a.orgId}, ${at}::timestamptz) as r`)[0]!.r;
      expect(await ok(before)).toBe(true);
      expect(await ok(after)).toBe(false);
    }));

  it("the purge switch does nothing for a role that is not the function owner", () =>
    inWorld(async (ctx) => {
      const a = ctx.world.a;
      await ctx.sql`select set_config('tillflow.purge_org', ${a.orgId}, true)`;
      const as = async (role: string) => {
        await ctx.sql.unsafe(`set local role ${role}`);
        const [r] = await ctx.sql`select app.purge_allowed(${a.orgId}) as r`;
        await ctx.sql.unsafe("reset role");
        return r!.r;
      };
      expect(await as("authenticated")).toBe(false);
    }));

  it("the inner purge functions cannot be called by the jobs role", () =>
    inWorld(async (ctx) => {
      await ctx.denied(async () => {
        await ctx.sql.unsafe("set local role tillflow_ops");
        await ctx.sql`select app._closure_purge(${randomUUID()}, 0)`;
      });
    }));

  it("a platform admin who belongs only to this business keeps their login", () =>
    inWorld(async (ctx) => {
      const a = ctx.world.a;
      const u = a.manager.userId;
      await ctx.sql`insert into auth.users (id, email, instance_id, aud, role)
                    values (${u}, ${u + "@example.com"}, '00000000-0000-0000-0000-000000000000',
                            'authenticated', 'authenticated')`;
      await ctx.sql`insert into platform_admins (user_id) values (${u})`;
      const id = await request(ctx, a);
      await makeDue(ctx, id);
      await ctx.sql`select ops.closure_erase(${id})`;
      expect(await ctx.sql`select id from auth.users where id = ${u}`).toHaveLength(1);
    }));
});

describe("the closure jobs' database functions", () => {
  it("are not callable by signed-in users or anon", () =>
    inWorld(async (ctx) => {
      const a = ctx.world.a;
      await ctx.denied(() => ctx.as(a.owner, () => ctx.sql`select ops.closure_due()`));
      await ctx.denied(() =>
        ctx.as(a.owner, () => ctx.sql`select ops.closure_erase(${randomUUID()})`),
      );
      await ctx.denied(() =>
        ctx.as(null, () => ctx.sql`select ops.closure_purge(${randomUUID()})`),
      );
    }));

  it("do nothing before the 30 days are over, nothing after a cancel", () =>
    inWorld(async (ctx) => {
      const a = ctx.world.a;
      const id = await request(ctx, a);
      expect((await ctx.sql`select ops.closure_due() as r`)[0]!.r).not.toContainEqual(
        expect.objectContaining({ id }),
      );
      expect((await ctx.sql`select ops.closure_erase(${id}) as r`)[0]!.r).toBeNull();
      await makeDue(ctx, id);
      await cancel(ctx, a);
      expect((await ctx.sql`select ops.closure_erase(${id}) as r`)[0]!.r).toBeNull();
    }));

  it("sends the reminder once, in the last 7 days", () =>
    inWorld(async (ctx) => {
      const a = ctx.world.a;
      const id = await request(ctx, a);
      const due = async () =>
        ((await ctx.sql`select ops.closure_reminder_due() as r`)[0]!.r as { id: string }[]).some(
          (x) => x.id === id,
        );
      expect(await due()).toBe(false);
      await ctx.sql`update account_closures set effective_at = now() + interval '6 days' where id = ${id}`;
      expect(await due()).toBe(true);
      expect((await ctx.sql`select ops.closure_reminder_claim(${id}) as r`)[0]!.r).toBe(true);
      expect((await ctx.sql`select ops.closure_reminder_claim(${id}) as r`)[0]!.r).toBe(false);
      expect(await due()).toBe(false);
    }));
});

describe("erasing personal data", () => {
  it("scrubs people and tills, keeps the books, closes the business, touches nobody else", () =>
    inWorld(async (ctx) => {
      const { a, b } = ctx.world;
      const saleId = await rawSale(ctx, a);
      const custId = await customer(ctx, a);
      const bCust = await customer(ctx, b);
      await ctx.sql`insert into suppliers (id, org_id, name, email) values (${randomUUID()}, ${a.orgId}, 'Acme', 'acme@example.com')`;
      const id = await request(ctx, a);
      await makeDue(ctx, id);

      const out = (await ctx.sql`select ops.closure_erase(${id}) as r`)[0]!.r as {
        org_id: string;
        emails: string[];
      };
      expect(out.org_id).toBe(a.orgId);

      const [c] =
        await ctx.sql`select name, email, phone, anonymised_at from customers where id = ${custId}`;
      expect(c).toMatchObject({ name: "Deleted customer", email: null, phone: null });
      expect(c!.anonymised_at).not.toBeNull();
      const [s] = await ctx.sql`select name, email from suppliers where org_id = ${a.orgId}`;
      expect(s).toMatchObject({ name: "Deleted supplier", email: null });
      const members =
        await ctx.sql`select display_name, pin_hash from memberships where org_id = ${a.orgId}`;
      expect(members).toHaveLength(3); // rows stay so audit and sales still point somewhere
      for (const m of members) expect(m).toMatchObject({ display_name: null, pin_hash: null });
      const [reg] =
        await ctx.sql`select device_token_hash from registers where id = ${a.registerId}`;
      expect(reg!.device_token_hash).toBeNull();

      // The books are untouched.
      expect(await ctx.sql`select id from sales where id = ${saleId}`).toHaveLength(1);
      expect(await ctx.sql`select id from sale_lines where sale_id = ${saleId}`).toHaveLength(1);
      const [org] = await ctx.sql`select status from organisations where id = ${a.orgId}`;
      expect(org!.status).toBe("closed");
      expect(
        await ctx.sql`select 1 from audit_log where org_id = ${a.orgId} and action = 'account.closed'`,
      ).toHaveLength(1);

      // Shop B is untouched.
      const [bc] = await ctx.sql`select name, email from customers where id = ${bCust}`;
      expect(bc).toMatchObject({ name: "Mary Murphy", email: "mary@example.com" });
      const [bm] =
        await ctx.sql`select pin_hash from memberships where org_id = ${b.orgId} limit 1`;
      expect(bm!.pin_hash).toBe("argon2-secret");

      // A second run does nothing, and the closure can no longer be cancelled.
      expect((await ctx.sql`select ops.closure_erase(${id}) as r`)[0]!.r).toBeNull();
      await ctx.denied(() => cancel(ctx, a), PENDING);
    }));

  it("deletes the login of someone who belongs to this business only", () =>
    inWorld(async (ctx) => {
      const { a, b } = ctx.world;
      const onlyA = a.manager.userId;
      const shared = a.owner.userId;
      for (const u of [onlyA, shared]) {
        await ctx.sql`insert into auth.users (id, email, instance_id, aud, role)
                      values (${u}, ${u + "@example.com"}, '00000000-0000-0000-0000-000000000000',
                              'authenticated', 'authenticated')`;
      }
      await ctx.sql`insert into memberships (id, org_id, user_id, role) values (${randomUUID()}, ${b.orgId}, ${shared}, 'manager')`;
      const id = await request(ctx, a, a.owner);
      await makeDue(ctx, id);
      await ctx.sql`select ops.closure_erase(${id})`;
      expect(await ctx.sql`select id from auth.users where id = ${onlyA}`).toHaveLength(0);
      expect(await ctx.sql`select id from auth.users where id = ${shared}`).toHaveLength(1);
    }));
});

describe("customer erasure during the 30 days", () => {
  it("an owner can still erase a customer while the closure is pending", () =>
    inWorld(async (ctx) => {
      const a = ctx.world.a;
      const custId = await customer(ctx, a);
      await request(ctx, a);
      await ctx.as(a.owner, () => ctx.sql`select public.anonymise_customer(${a.orgId}, ${custId})`);
      const [c] = await ctx.sql`select name, email from customers where id = ${custId}`;
      expect(c).toMatchObject({ name: "Deleted customer", email: null });
    }));
});

describe("the six-year purge", () => {
  it("is refused while the records are less than six years old, and for a closure not yet erased", () =>
    inWorld(async (ctx) => {
      const a = ctx.world.a;
      await rawSale(ctx, a);
      const id = await request(ctx, a);
      expect((await ctx.sql`select app._closure_purge(${id}, 0) as r`)[0]!.r).toBe(false);
      await makeDue(ctx, id);
      await ctx.sql`select ops.closure_erase(${id})`;
      expect((await ctx.sql`select ops.closure_purge(${id}) as r`)[0]!.r).toBe(false);
      expect(await ctx.sql`select id from sales where org_id = ${a.orgId}`).toHaveLength(1);
    }));

  it("deletes every row of that business and nothing of any other, and the closure record stays", () =>
    inWorld(async (ctx) => {
      const { a, b } = ctx.world;
      await rawSale(ctx, a);
      await rawSale(ctx, b);
      const id = await request(ctx, a);
      await makeDue(ctx, id);
      await ctx.sql`select ops.closure_erase(${id})`;
      expect((await ctx.sql`select app._closure_purge(${id}, 0) as r`)[0]!.r).toBe(true);

      for (const t of [
        "sales",
        "sale_lines",
        "memberships",
        "registers",
        "locations",
        "audit_log",
      ]) {
        const rows = await ctx.sql.unsafe(`select 1 from ${t} where org_id = $1`, [a.orgId]);
        expect(rows, t).toHaveLength(0);
      }
      expect(await ctx.sql`select id from organisations where id = ${a.orgId}`).toHaveLength(0);
      // No table that carries org_id may keep a row of the purged business: the purge finds its
      // tables itself, so this catches any table it cannot reach.
      const tables = await ctx.sql`
        select c.table_schema as s, c.table_name as t
          from information_schema.columns c
          join information_schema.tables x on x.table_schema = c.table_schema
           and x.table_name = c.table_name and x.table_type = 'BASE TABLE'
         where c.column_name = 'org_id' and c.table_schema in ('public', 'ops')
           and c.table_name <> 'account_closures'`;
      expect(tables.length).toBeGreaterThan(40);
      for (const { s, t } of tables) {
        const left = await ctx.sql.unsafe(`select 1 from "${s}"."${t}" where org_id = $1 limit 1`, [
          a.orgId,
        ]);
        expect(left, `${s}.${t}`).toHaveLength(0);
      }
      expect(await ctx.sql`select id from sales where org_id = ${b.orgId}`).toHaveLength(1);
      expect(await ctx.sql`select id from memberships where org_id = ${b.orgId}`).toHaveLength(3);
      const [c] = await ctx.sql`select purged_at from account_closures where id = ${id}`;
      expect(c!.purged_at).not.toBeNull();
      expect((await ctx.sql`select app._closure_purge(${id}, 0) as r`)[0]!.r).toBe(false);
    }));

  it("does not open the append-only tables to anyone else", () =>
    inWorld(async (ctx) => {
      const a = ctx.world.a;
      const sale = await rawSale(ctx, a);
      await ctx.denied(() => ctx.sql`delete from sales where id = ${sale}`);
      await ctx.denied(() => ctx.sql`update sales set vat_cents = 0 where id = ${sale}`);
      await ctx.denied(() => ctx.sql`delete from audit_log where org_id = ${a.orgId}`);
      // Setting the switch by hand only helps for DELETE of that one business, and only in a
      // transaction that already has the right to delete: an UPDATE is still refused.
      await ctx.sql`select set_config('tillflow.purge_org', ${a.orgId}, true)`;
      await ctx.denied(() => ctx.sql`update sales set vat_cents = 0 where id = ${sale}`);
    }));
});

describe("download my data", () => {
  it("returns only the caller's own details, never a PIN hash, and is audited", () =>
    inWorld(async (ctx) => {
      const { a, b } = ctx.world;
      const [r] = await ctx.as(a.manager, () => ctx.sql`select public.export_my_data() as r`);
      const out = r!.r as {
        user_id: string;
        memberships: { business_id: string; role: string; has_till_pin: boolean }[];
      };
      expect(out.user_id).toBe(a.manager.userId);
      expect(out.memberships).toHaveLength(1);
      expect(out.memberships[0]).toMatchObject({
        business_id: a.orgId,
        role: "manager",
        has_till_pin: true,
      });
      const text = JSON.stringify(out);
      expect(text).not.toContain("argon2-secret");
      expect(text).not.toContain(b.orgId);
      expect(text).not.toContain(a.cashier.userId);
      expect(
        await ctx.sql`select 1 from audit_log where org_id = ${a.orgId} and action = 'account.my_data_downloaded'
                      and actor_user_id = ${a.manager.userId}`,
      ).toHaveLength(1);
    }));

  it("is refused to anon", () =>
    inWorld(async (ctx) => {
      await ctx.denied(() => ctx.as(null, () => ctx.sql`select public.export_my_data()`));
    }));

  it("allows five an hour per person in the database itself, not for the next person", () =>
    inWorld(async (ctx) => {
      const { a } = ctx.world;
      const go = (who: typeof a.manager) =>
        ctx.as(who, () => ctx.sql`select public.export_my_data()`);
      // Each call is its own transaction, so each gets its own timestamp.
      for (let i = 0; i < 5; i++) await go(a.manager);
      await ctx.denied(() => go(a.manager), ["54000"]);
      await go(a.owner);
    }));
});
