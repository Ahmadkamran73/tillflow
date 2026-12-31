import { expect, test } from "@playwright/test";
import { config } from "dotenv";
import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { openDashboard, signUpAndEnrol, superadminEmail, uniqueEmail } from "./helpers";

// Needs the local Supabase stack and .env.local. playwright.config.ts lists the logins that may open
// /superadmin (SUPERADMIN_EMAILS); the app must be started by this run to have that list.

config({ path: ".env.local", quiet: true });
const sql = postgres(process.env.DIRECT_URL ?? "", { max: 2, onnotice: () => {} });
test.afterAll(() => sql.end());
test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1024, height: 768 } });
test.setTimeout(240_000);

const PATHS = (orgId: string) => [
  "/superadmin",
  "/superadmin/orgs",
  "/superadmin/billing",
  "/superadmin/settings",
  `/superadmin/orgs/${orgId}`,
  `/superadmin/orgs/${orgId}/view/dashboard`,
  `/superadmin/orgs/${orgId}/view/sales`,
  `/superadmin/orgs/${orgId}/view/products`,
  `/superadmin/orgs/${orgId}/view/staff`,
  `/superadmin/orgs/${orgId}/view/shifts`,
];

test("a normal business owner (two-step) gets 404 from every /superadmin page and action", async ({
  page,
}) => {
  await signUpAndEnrol(page, uniqueEmail("sa-normal"), "E2E superadmin normal");
  const orgId = await openDashboard(page);

  for (const path of PATHS(orgId)) {
    const res = await page.goto(path);
    expect(res?.status(), path).toBe(404);
    // Nothing of the console leaks into the 404.
    await expect(page.getByText("Extend trial")).toHaveCount(0);
    await expect(page.getByText("Read-only view")).toHaveCount(0);
  }
  // A forged action POST is refused too.
  const post = await page.request.post(`/superadmin/orgs/${orgId}`, {
    form: { orgId, note: "pause me please", days: "7" },
    headers: { "next-action": "00".repeat(20) },
  });
  expect(post.status()).toBe(404);
  // The old path is gone.
  expect((await page.goto("/admin/billing"))?.status()).toBe(404);

  const [row] = await sql`select count(*)::int as n from audit_log
                           where org_id = ${orgId} and action like 'superadmin.%'`;
  expect(row!.n).toBe(0);
});

test("both locks are needed: a platform admin not on the email list, and a listed login that is not a platform admin, get 404", async ({
  browser,
}) => {
  for (const [email, admin] of [
    [uniqueEmail("sa-unlisted"), true],
    [superadminEmail("norow"), false],
  ] as const) {
    const context = await browser.newContext();
    const page = await context.newPage();
    // Signed out: the login page, which leads back here after signing in.
    await page.goto("/superadmin");
    await expect(page).toHaveURL(/\/login\?next=%2Fsuperadmin$/);
    await signUpAndEnrol(page, email, "E2E superadmin lock");
    const orgId = await openDashboard(page);
    if (admin) {
      const [user] = await sql`select id from auth.users where email = ${email}`;
      await sql`insert into platform_admins (user_id) values (${user!.id})`;
    }
    for (const path of PATHS(orgId)) {
      expect((await page.goto(path))?.status(), `${path} as ${email}`).toBe(404);
    }
    await context.close();
  }
});

test("the superadmin sees businesses, usage and read-only views, and extend/pause/unpause are audited", async ({
  page,
}) => {
  const email = superadminEmail("admin");
  const bizName = `E2E Zebra ${Date.now()}`;
  await signUpAndEnrol(page, email, bizName);
  const orgId = await openDashboard(page);
  await sql`insert into subscriptions (id, org_id, status, price_cents)
            values (${randomUUID()}, ${orgId}, 'trial', 4900) on conflict (org_id) do nothing`;
  const [user] = await sql`select id from auth.users where email = ${email}`;
  await sql`insert into platform_admins (user_id) values (${user!.id})`;

  // Dashboard: cards, three charts with their numbers, the new business and its activity.
  await page.goto("/superadmin");
  await expect(page.getByRole("heading", { name: "Dashboard", level: 1 })).toBeVisible();
  await expect(
    page.getByRole("link", { name: /^Businesses\s*\d.*New this month: \d/ }),
  ).toBeVisible();
  for (const name of [
    "Sales per day, all shops",
    "New businesses per week",
    "Subscription money per month",
  ]) {
    await expect(page.getByRole("heading", { name, level: 2 })).toBeVisible();
  }
  await page.getByText("Show the numbers: New businesses per week").click();
  await expect(page.getByRole("table", { name: "New businesses per week" })).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Newest businesses" }).getByRole("link", { name: bizName }),
  ).toBeVisible();
  await expect(
    page.getByRole("listitem").filter({ hasText: `Signed up · ${bizName}` }),
  ).toBeVisible();

  // Business list.
  await page.goto(`/superadmin/orgs?q=${encodeURIComponent(bizName)}`);
  await expect(page.getByRole("heading", { name: "Businesses", level: 1 })).toBeVisible();
  await expect(page).toHaveTitle(/Businesses/);
  const row = page.getByRole("row").filter({ hasText: bizName });
  await expect(row).toContainText("Trial");
  await row.getByRole("link", { name: bizName }).click();

  // Usage and actions.
  await expect(page.getByRole("heading", { name: "Usage" })).toBeVisible();
  await expect(page.getByText("Sales, last 30 days")).toBeVisible();

  const before = await sql`select trial_ends_at from organisations where id = ${orgId}`;
  await page.getByText("Extend trial", { exact: true }).first().click();
  await page.getByLabel("Days to add").fill("10");
  await page.getByLabel("Reason (kept in the audit log)").first().fill("owner asked for more time");
  await page.getByRole("button", { name: "Extend the trial" }).click();
  await expect(page.getByText("Trial extended.")).toBeVisible();
  const after = await sql`select trial_ends_at from organisations where id = ${orgId}`;
  expect(new Date(after[0]!.trial_ends_at).getTime()).toBeGreaterThan(
    new Date(before[0]!.trial_ends_at).getTime(),
  );

  await page.getByText("Change business type", { exact: true }).click();
  await page.getByLabel("New business type").selectOption("electronics");
  await page
    .getByRole("group")
    .filter({ hasText: "New business type" })
    .getByLabel("Reason (kept in the audit log)")
    .fill("picked the wrong type");
  await page.getByLabel("The owner agreed, every shift is closed and no table is open").check();
  await page.getByRole("button", { name: "Change the type" }).click();
  await expect(page.getByText("Business type changed.")).toBeVisible();
  expect(
    (await sql`select business_type from organisations where id = ${orgId}`)[0]!.business_type,
  ).toBe("electronics");

  await page.getByText("Pause (read-only)").click();
  await page.getByLabel("Reason (kept in the audit log)").last().fill("unpaid, called the owner");
  await page.getByRole("button", { name: "Pause this business" }).click();
  await expect(page.getByText("Business paused.")).toBeVisible();
  expect((await sql`select status from organisations where id = ${orgId}`)[0]!.status).toBe(
    "read_only",
  );

  await page.getByText("Unpause", { exact: true }).click();
  await page.getByLabel("Reason (kept in the audit log)").last().fill("paid by phone");
  await page.getByRole("button", { name: "Unpause this business" }).click();
  await expect(page.getByText("Business unpaused.")).toBeVisible();

  // Read-only views: banner on every one, and no form or submit control anywhere.
  await page.getByRole("link", { name: "View as owner (read-only)" }).last().click();
  for (const name of ["Dashboard", "Sales", "Products", "Staff", "Shifts"]) {
    await page
      .getByRole("navigation", { name: "Read-only views" })
      .getByRole("link", { name })
      .click();
    await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
    await expect(page.getByRole("note")).toContainText(`Viewing ${bizName} read-only`);
    await expect(page.locator("form")).toHaveCount(0);
    await expect(
      page.locator("main button, main input[type=submit], main [role=button]"),
    ).toHaveCount(0);
  }
  await page.getByRole("link", { name: "Exit read-only view" }).click();
  await expect(page.getByRole("heading", { name: bizName, level: 1 })).toBeVisible();

  // Billing settings: the price is typed in euro, saved as cents, and the change is logged.
  await page.goto("/superadmin/settings");
  await expect(page.getByRole("heading", { name: "Billing settings", level: 1 })).toBeVisible();
  await expect(page.getByLabel("Free trial length (days)")).toHaveValue("14");
  await page.getByLabel("Monthly price, excluding VAT (euro)").fill("49.00");
  await page.getByLabel("Free trial length (days)").fill("21");
  await page.getByLabel("Reason for the change").fill("e2e launch price");
  // Without the confirm box nothing is saved and the box is named as the problem.
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Tick the box to confirm")).toBeVisible();
  await expect(page.getByLabel("Reason for the change")).toHaveValue("e2e launch price");
  await page.getByLabel(/I understand this price applies/).check();
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Billing settings saved.")).toBeVisible();
  await expect(page.getByText("Now: €49.00 a month, 21-day trial.")).toBeVisible();
  const [saved] = await sql`select price_cents, trial_days from platform_settings`;
  expect(saved).toEqual({ price_cents: 4900, trial_days: 21 });
  // A change with nothing new, or a bad price, saves nothing and says so.
  await page.getByLabel("Reason for the change").fill("same again");
  await page.getByLabel(/I understand this price applies/).check();
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Nothing changed")).toBeVisible();
  await page.getByLabel("Monthly price, excluding VAT (euro)").fill("5000");
  await page.getByLabel("Free trial length (days)").fill("");
  await expect(page.getByLabel(/I understand this price applies/)).toBeChecked(); // kept after the last error
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Enter a price from 1.00")).toBeVisible();
  await expect(page.getByLabel("Monthly price, excluding VAT (euro)")).toBeFocused();
  await sql`update platform_settings set price_cents = null, trial_days = 14`; // leave the shared database as found

  // Everything is in that business's audit log, attributed to the admin.
  const log = await sql`select action, actor_user_id from audit_log
                         where org_id = ${orgId} and action like 'superadmin.%' or
                               (org_id = ${orgId} and action = 'billing.unpaused')`;
  const actions = log.map((r) => r.action);
  expect(actions).toEqual(
    expect.arrayContaining([
      "superadmin.trial_extended",
      "superadmin.paused",
      "billing.unpaused",
      "superadmin.viewed",
    ]),
  );
  expect(log.every((r) => r.actor_user_id === user!.id)).toBe(true);
  expect(actions.filter((a) => a === "superadmin.viewed").length).toBeGreaterThanOrEqual(6);
});

test("End trial now issues the first invoice today and the business stays on trial until it is paid", async ({
  page,
}) => {
  const email = superadminEmail("endtrial");
  const bizName = `E2E Yak ${Date.now()}`;
  await signUpAndEnrol(page, email, bizName);
  const orgId = await openDashboard(page);
  // No subscription row on purpose: the button must work before the billing job has started.
  // A saved price is required (the database refuses otherwise); put the shared row back afterwards.
  await sql`update platform_settings set price_cents = 4900 where id = 1`;
  const [user] = await sql`select id from auth.users where email = ${email}`;
  await sql`insert into platform_admins (user_id) values (${user!.id})`;

  await page.goto(`/superadmin/orgs/${orgId}`);
  await page.getByText("End trial now", { exact: true }).click();
  const endTrial = page.locator("details").filter({ hasText: "End trial now" });
  await endTrial.getByLabel("Reason (kept in the audit log)").fill("paid for a year up front");
  // The confirm box is required: the browser refuses to submit without it.
  await page.getByRole("button", { name: "End the trial and invoice" }).click();
  await expect(page.getByText("Trial ended.")).toHaveCount(0);
  await page.getByLabel("I understand the owner is invoiced today").check();
  await page.getByRole("button", { name: "End the trial and invoice" }).click();
  await expect(page.getByText("Trial ended.")).toBeVisible();

  const [o] =
    await sql`select status, (trial_ends_at <= now()) as ended from organisations where id = ${orgId}`;
  expect(o).toMatchObject({ status: "trial", ended: true });
  // The invoice run was queued straight away: the first invoice appears without waiting an hour.
  await expect
    .poll(
      async () =>
        (
          await sql`select period_start::text as start, status from billing_invoices where org_id = ${orgId}`
        )[0] ?? null,
      { timeout: 60_000, intervals: [1_000] },
    )
    .toMatchObject({ status: "issued" });
  const [inv] = await sql`select period_start::text as start,
                                 (now() at time zone 'Europe/Dublin')::date::text as today
                            from billing_invoices where org_id = ${orgId}`;
  expect(inv!.start).toBe(inv!.today);
  const audit = await sql`select count(*)::int as n from audit_log
                           where org_id = ${orgId} and action = 'superadmin.trial_ended'`;
  expect(audit[0]!.n).toBe(1);
  await sql`update platform_settings set price_cents = null where id = 1`;
});
