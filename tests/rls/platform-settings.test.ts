// @vitest-environment node
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { inWorld, sql, type Actor, type Ctx } from "./helpers";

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

const logCount = async (ctx: Ctx) =>
  (await ctx.sql`select count(*)::int as n from platform_settings_log`)[0]!.n as number;

describe("platform billing settings (migration 0064)", () => {
  it("starts with a 14-day trial and no price", () =>
    inWorld(async (ctx) => {
      const [s] = await ctx.sql`select ops.billing_settings() as s`;
      expect(s!.s).toEqual({ price_cents: null, trial_days: 14 });
    }));

  it("only a platform admin on a two-step session can read or change them", () =>
    inWorld(async (ctx) => {
      const { a, b } = ctx.world;
      const admin = await makeAdmin(ctx);
      const before = await logCount(ctx); // earlier browser tests may have saved a price
      const calls: [string, () => Promise<unknown>][] = [
        ["read", async () => ctx.sql`select public.admin_billing_settings()`],
        [
          "write",
          async () => ctx.sql`select public.admin_set_billing_settings(1, 14, 'trying it out')`,
        ],
      ];
      for (const [name, call] of calls) {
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
      const [s] = await ctx.sql`select price_cents, trial_days from platform_settings`;
      expect(s).toEqual({ price_cents: null, trial_days: 14 });
      expect(await logCount(ctx)).toBe(before);
    }));

  it("no client can read or write the tables, or call the job's reader", () =>
    inWorld(async (ctx) => {
      const { a } = ctx.world;
      await ctx.denied(
        () => ctx.as(a.owner, () => ctx.sql`select * from platform_settings`, AAL2),
        NOT_ALLOWED,
      );
      await ctx.denied(
        () => ctx.as(a.owner, () => ctx.sql`update platform_settings set price_cents = 1`, AAL2),
        NOT_ALLOWED,
      );
      await ctx.denied(
        () => ctx.as(a.owner, () => ctx.sql`select * from platform_settings_log`, AAL2),
        NOT_ALLOWED,
      );
      await ctx.denied(
        () => ctx.as(a.owner, () => ctx.sql`select ops.billing_settings()`, AAL2),
        NOT_ALLOWED,
      );
    }));

  it("an admin saves a price and trial; the job reads them; the change is logged", () =>
    inWorld(async (ctx) => {
      const admin = await makeAdmin(ctx);
      const before = await logCount(ctx);
      await ctx.as(
        admin,
        () => ctx.sql`select public.admin_set_billing_settings(4900, 14, 'launch price')`,
        AAL2,
      );
      await ctx.as(
        admin,
        () =>
          ctx.sql`select public.admin_set_billing_settings(5900, 30, 'longer trial, new price')`,
        AAL2,
      );
      expect(await logCount(ctx)).toBe(before + 2);
      const [s] = await ctx.sql`select ops.billing_settings() as s`;
      expect(s!.s).toEqual({ price_cents: 5900, trial_days: 30 });
      const [r] = await ctx.as(
        admin,
        () => ctx.sql`select public.admin_billing_settings() as r`,
        AAL2,
      );
      const read = r!.r as {
        history: { old_price_cents: number | null; new_price_cents: number }[];
      };
      expect(read.history[0]).toMatchObject({ old_price_cents: 4900, new_price_cents: 5900 });
      expect(read.history[1]).toMatchObject({ old_price_cents: null, new_price_cents: 4900 });
    }));

  it("refuses bad values and a change that changes nothing", () =>
    inWorld(async (ctx) => {
      const admin = await makeAdmin(ctx);
      const before = await logCount(ctx);
      const bad = [
        "(0, 14, 'free is not allowed')",
        "(99, 14, 'under one euro')",
        "(100001, 14, 'over a thousand euro')",
        "(4900, -1, 'negative trial')",
        "(4900, 366, 'trial too long')",
        "(4900, 14, 'abc')",
        "(null, 14, 'no price here')",
      ];
      for (const args of bad) {
        await ctx.denied(
          () =>
            ctx.as(
              admin,
              () => ctx.sql.unsafe(`select public.admin_set_billing_settings${args}`),
              AAL2,
            ),
          BAD_VALUE,
        );
      }
      await ctx.as(
        admin,
        () => ctx.sql`select public.admin_set_billing_settings(4900, 14, 'first save')`,
        AAL2,
      );
      await ctx.denied(
        () =>
          ctx.as(
            admin,
            () => ctx.sql`select public.admin_set_billing_settings(4900, 14, 'same again')`,
            AAL2,
          ),
        BAD_VALUE,
      );
      expect(await logCount(ctx)).toBe(before + 1);
    }));

  it("the history is append-only and the settings row cannot be deleted", () =>
    inWorld(async (ctx) => {
      const admin = await makeAdmin(ctx);
      await ctx.as(
        admin,
        () => ctx.sql`select public.admin_set_billing_settings(4900, 14, 'first save')`,
        AAL2,
      );
      await ctx.denied(
        () => ctx.sql`update platform_settings_log set note = 'edited'`,
        NOT_ALLOWED,
      );
      await ctx.denied(() => ctx.sql`delete from platform_settings_log`, NOT_ALLOWED);
      await ctx.denied(() => ctx.sql`truncate platform_settings_log`, NOT_ALLOWED);
      await ctx.denied(() => ctx.sql`delete from platform_settings`, NOT_ALLOWED);
    }));
});
