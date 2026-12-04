import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { openDashboard, openTill, signUpAndEnrol, uniqueEmail } from "./helpers";

// Automated WCAG 2.2 AA scan (axe-core) of the public pages, the back office and the till, in light
// and dark. Axe finds roughly a third of WCAG problems (contrast, names, roles, landmarks, label
// links, target size). It is NOT a screen-reader pass, a 200% zoom pass or a keyboard walk-through:
// those stay on the Phase 3 list in docs/STATUS.md.

test.use({ viewport: { width: 1024, height: 768 } });
test.setTimeout(240_000);

const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

async function scan(page: Page, label: string) {
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const summary = violations.map((v) => ({
    rule: v.id,
    impact: v.impact,
    help: v.help,
    nodes: v.nodes.slice(0, 3).map((n) => n.target.join(" ")),
    count: v.nodes.length,
  }));
  expect(summary, `${label}: ${JSON.stringify(summary, null, 2)}`).toEqual([]);
}

async function go(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
}

test("public pages: home, sign-in, sign-up and the six legal pages", async ({ page }) => {
  for (const path of [
    "/",
    "/login",
    "/signup",
    "/terms",
    "/privacy",
    "/dpa",
    "/sub-processors",
    "/cookies",
    "/accessibility",
  ]) {
    await go(page, path);
    await scan(page, path);
  }
});

test("back office and till, light and dark", async ({ page }) => {
  await signUpAndEnrol(page, uniqueEmail("axe"), "Axe Shop");
  const orgId = await openDashboard(page);

  const pages = [
    "dashboard",
    "products",
    "products/new",
    "inventory",
    "customers",
    "customers/new",
    "suppliers",
    "staff",
    "staff/new",
    "sales",
    "shifts",
    "reports",
    "reports/sales-by-day",
    "settings",
    "settings/privacy",
    "settings/tills",
    "settings/tenders",
    "settings/vat",
    "settings/export",
    "billing",
    "products/import",
  ];
  for (const p of pages) {
    await go(page, `/o/${orgId}/${p}`);
    await scan(page, `light /o/<org>/${p}`);
  }
  await go(page, "/account/data");
  await scan(page, "light /account/data");

  // Dark theme (next-themes keeps it in localStorage).
  await page.evaluate(() => localStorage.setItem("theme", "dark"));
  for (const p of ["dashboard", "products", "settings/privacy"]) {
    await go(page, `/o/${orgId}/${p}`);
    await expect(page.locator("html")).toHaveClass(/dark/);
    await scan(page, `dark /o/<org>/${p}`);
  }
  await page.evaluate(() => localStorage.setItem("theme", "light"));

  await openTill(page, orgId);
  // The till polls the catalogue, so the network is never idle: wait for the screen itself.
  await expect(page.getByRole("button", { name: /^Lock till/ })).toBeVisible();
  await scan(page, "till (light)");
});
