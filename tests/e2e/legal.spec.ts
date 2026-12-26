import { expect, test } from "@playwright/test";
import { config } from "dotenv";
import postgres from "postgres";
import { hydrated, openDashboard, signUpAndEnrol, uniqueEmail } from "./helpers";

config({ path: ".env.local", quiet: true });
const sql = postgres(process.env.DIRECT_URL ?? "", { max: 2, onnotice: () => {} });

const PAGES = [
  ["/terms", "Terms of Service"],
  ["/privacy", "Privacy Policy"],
  ["/dpa", "Data Processing Agreement"],
  ["/sub-processors", "Sub-processors"],
  ["/cookies", "Cookie policy"],
  ["/accessibility", "Accessibility statement"],
] as const;

test("the six legal pages are public, published (no draft banner, indexable) and linked from the home page", async ({
  page,
}) => {
  for (const [path, heading] of PAGES) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
    await expect(page.getByText("DRAFT – for solicitor review")).toHaveCount(0);
    await expect(page.locator('meta[name="robots"][content*="noindex"]')).toHaveCount(0);
    await expect(page.getByText(/\[\[/)).toHaveCount(0); // no placeholder left on screen
  }
  await page.goto("/");
  const footer = page.getByRole("contentinfo");
  for (const [path] of PAGES) {
    await expect(footer.locator(`a[href="${path}"]`)).toBeVisible();
  }
  // No optional cookies exist, so no consent banner is shown.
  await expect(page.getByRole("region", { name: "Cookie choices" })).toHaveCount(0);
});

test("sign-up links to the terms and privacy policy", async ({ page }) => {
  await page.goto("/signup");
  await expect(page.getByRole("link", { name: "Terms of Service" })).toHaveAttribute(
    "href",
    "/terms",
  );
  await expect(page.getByRole("link", { name: "Privacy Policy" })).toHaveAttribute(
    "href",
    "/privacy",
  );
});

test("an owner can download their own data and close then cancel the closure", async ({ page }) => {
  test.setTimeout(120_000); // the first hit on a route compiles it on the dev server
  await signUpAndEnrol(page, uniqueEmail("closure"), "E2E closure shop");
  const orgId = await openDashboard(page);

  const mine = await page.request.get("/api/v1/account/my-data");
  expect(mine.status()).toBe(200);
  const body = await mine.json();
  expect(body.memberships).toHaveLength(1);
  expect(JSON.stringify(body)).not.toContain("pin_hash");
  expect((await page.request.get("/api/v1/account/my-data", { maxRedirects: 0 })).status()).toBe(
    200,
  );

  await page.goto(`/o/${orgId}/settings/privacy`);
  await hydrated(page);

  // Wrong name: nothing happens.
  await page.getByLabel(/Type the business name/).fill("Some other shop");
  await page.getByRole("button", { name: "Close this account" }).click();
  await expect(page.getByText("The name does not match")).toBeVisible();
  await expect(page.locator("p[role=alert]")).toContainText("name does not match");
  await expect(page.getByLabel(/Type the business name/)).toBeFocused();
  expect(
    (await sql`select count(*)::int as n from account_closures where org_id = ${orgId}`)[0]!.n,
  ).toBe(0);

  await hydrated(page);
  await page.getByLabel(/Type the business name/).fill("E2E closure shop");
  await page.getByRole("button", { name: "Close this account" }).click();
  await expect(page.locator("p[role=status]")).toContainText("Closure requested");
  await expect(page.getByRole("region", { name: "Account closure" })).toContainText(
    "will close on",
  );
  expect((await sql`select status from organisations where id = ${orgId}`)[0]!.status).toBe(
    "read_only",
  );

  await hydrated(page);
  await page.getByRole("button", { name: "Cancel the closure" }).click();
  await expect(page.locator("p[role=status]")).toContainText("Closure cancelled");
  await expect(page.getByRole("region", { name: "Account closure" })).toHaveCount(0);
  expect((await sql`select status from organisations where id = ${orgId}`)[0]!.status).not.toBe(
    "read_only",
  );
});

test("a signed-out visitor cannot download personal data", async ({ request }) => {
  expect((await request.get("/api/v1/account/my-data")).status()).toBe(401);
});

test("sign-up needs the terms box ticked and says so", async ({ page }) => {
  await page.goto("/signup");
  await hydrated(page);
  await page.getByLabel("Business name").fill("No Terms Shop");
  await page.getByLabel("Email").fill(uniqueEmail("noterms"));
  await page.getByLabel("Password").fill("Correct-horse-1");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(
    page.getByText("Tick the box to accept the Terms and Privacy Policy."),
  ).toBeVisible();
  await expect(page.getByLabel(/I accept the/)).toHaveAttribute("aria-invalid", "true");
});
