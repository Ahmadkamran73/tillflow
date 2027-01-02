import { expect, test, type Page } from "@playwright/test";
import { go, scan } from "./axe";
import { addProduct, issueInvoice, saveProduct, setBusinessType, sql } from "./fixtures";
import {
  hydrated,
  makePairingCode,
  openDashboard,
  openTill,
  pairWithCode,
  setMyPin,
  signUpAndEnrol,
  TILL_NAME,
  TILL_PIN,
  superadminEmail,
  uniqueEmail,
  unlockTill,
} from "./helpers";

// Automated WCAG 2.2 AA scan (axe-core) of sign-up, onboarding, the back office, the product
// editor, the till and its dialogs, and billing. Axe finds roughly a third of WCAG problems
// (contrast, names, roles, landmarks, label links, target size). It is NOT a screen-reader pass or
// a 200% zoom pass; keyboard use of the till is in register-keyboard.spec.ts.

test.use({ viewport: { width: 1024, height: 768 } });
test.setTimeout(300_000);

const button = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: typeof name === "string" });
const dialogNamed = (page: Page, name: string | RegExp) =>
  expect(page.getByRole("dialog", { name })).toBeVisible();

test("public pages, and sign-up with errors and after sending", async ({ page }) => {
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

  await go(page, "/signup");
  await hydrated(page);
  await button(page, "Create account").click();
  await expect(page.locator("[aria-invalid=true]").first()).toBeFocused();
  await scan(page, "/signup with errors");

  await page.getByLabel("Business name").fill("Axe sign-up");
  await page.getByLabel("Email").fill(uniqueEmail("axe-signup"));
  await page.getByLabel("Password").fill("Correct-horse-9");
  await page.getByLabel(/I accept the/).check();
  await button(page, "Create account").click();
  const sent = page.getByRole("status").filter({ hasText: "Check your email" });
  await expect(sent).toBeFocused();
  // The title can be missing for a moment while the action's response renders (seen in CI).
  // One that never comes back still fails here.
  await expect(page).toHaveTitle("Create account · Tillflow POS");
  await scan(page, "/signup sent");
});

test("onboarding steps, then the back office in light and dark", async ({ page }) => {
  await signUpAndEnrol(page, uniqueEmail("axe"), "Axe Shop");

  await hydrated(page);
  await scan(page, "onboarding step 1");
  const vat = page.getByLabel("VAT number (optional)");
  await vat.fill("123");
  await button(page, "Next").click();
  await expect(vat).toBeFocused(); // the field at fault, not merely the first one
  await scan(page, "onboarding step 1 with an error");
  await vat.fill("");
  await button(page, "Next").click();
  await scan(page, "onboarding step 2");
  await page.getByText("General / convenience", { exact: true }).click();
  await button(page, "Next").click();
  await scan(page, "onboarding step 3");
  await button(page, "Next").click();
  await scan(page, "onboarding step 4");
  await button(page, "Finish setup").click();
  await expect(page).toHaveURL(/\/dashboard$/);
  const orgId = /\/o\/([0-9a-f-]{36})\//.exec(page.url())![1]!;

  const pages = [
    "dashboard",
    "products",
    "products/new",
    "inventory",
    "customers",
    "customers/new",
    "suppliers",
    "suppliers/new",
    "staff",
    "staff/new",
    "sales",
    "sales/attention",
    "sales/review",
    "shifts",
    "reports",
    "reports/sales-by-day",
    "settings",
    "settings/privacy",
    "settings/details",
    "settings/logo",
    "settings/tills",
    "settings/tenders",
    "settings/vat",
    "settings/pin",
    "settings/discount-limit",
    "settings/refund-limit",
    "settings/business-type",
    "settings/export",
    "billing",
    "products/import",
    "products/categories",
    "products/categories/new",
    "dashboard?range=thisWeek",
  ];
  for (const p of pages) {
    await go(page, `/o/${orgId}/${p}`);
    await scan(page, `light /o/<org>/${p}`);
  }
  await go(page, "/account/data");
  await scan(page, "light /account/data");

  // Dark theme (next-themes keeps it in localStorage).
  await page.evaluate(() => localStorage.setItem("theme", "dark"));
  for (const p of ["dashboard", "products", "products/new", "billing", "settings/privacy"]) {
    await go(page, `/o/${orgId}/${p}`);
    await expect(page.locator("html")).toHaveClass(/dark/);
    await scan(page, `dark /o/<org>/${p}`);
  }
});

test("product editor (general, clothing, café) and the variant and modifier dialogs", async ({
  page,
}) => {
  await signUpAndEnrol(page, uniqueEmail("axe-editor"), "Axe editor");
  const orgId = await openDashboard(page);

  await go(page, `/o/${orgId}/products/new`);
  await hydrated(page);
  await button(page, "Save product").click();
  await expect(page.locator("[aria-invalid=true]").first()).toBeVisible();
  await scan(page, "product editor with errors");
  await addProduct(page, orgId, { name: "Tea bags", price: "12.30" });
  await page.getByRole("link", { name: "Tea bags" }).click();
  await hydrated(page);
  await scan(page, "product editor, editing");

  await setBusinessType(orgId, "clothing");
  await go(page, `/o/${orgId}/products/new`);
  await hydrated(page);
  await page.getByLabel("Name").fill("Tee");
  for (const [field, values] of [
    ["Sizes", ["S", "M"]],
    ["Colours", ["Black", "White"]],
  ] as const) {
    const input = page.getByLabel(field, { exact: true });
    for (const v of values) {
      await input.fill(v);
      await input.press("Enter");
    }
  }
  const table = page.getByRole("table", { name: /Variants/ });
  await scan(page, "product editor, variant matrix");
  for (const v of ["S / Black", "S / White", "M / Black", "M / White"]) {
    await table.getByLabel(`Price (including VAT), ${v}`).fill("20");
  }
  await saveProduct(page);

  await setBusinessType(orgId, "cafe");
  await go(page, `/o/${orgId}/products/modifiers/new`);
  await hydrated(page);
  await page.getByLabel("Group name").fill("Size");
  await page.getByLabel("Minimum choices").fill("1");
  await page.getByLabel("Maximum choices").fill("1");
  await page.getByLabel("Option name").fill("Small");
  await scan(page, "modifier group editor");
  await button(page, "Save group").click();
  await expect(page.getByRole("status")).toHaveText("Group saved.");
  await scan(page, "modifier groups, saved");

  await go(page, `/o/${orgId}/products/new`);
  await hydrated(page);
  await scan(page, "product editor, café with allergens");
  await page.getByLabel("Name").fill("Latte");
  await page.getByLabel("Price (including VAT)").fill("4.50");
  await page.getByRole("group", { name: "Allergens" }).getByLabel("Milk").check();
  await page.getByRole("group", { name: "Modifier groups" }).getByLabel("Size").check();
  await saveProduct(page);

  await openTill(page, orgId);
  await button(page, /^Tee/).click();
  await dialogNamed(page, /Tee/);
  await scan(page, "till: variant dialog");
  await page.keyboard.press("Escape");
  await button(page, /^Latte/).click();
  await dialogNamed(page, /Latte/);
  await scan(page, "till: modifier dialog");
});

test("till: pairing, lock, shift, cart, dialogs, tender and refund, light and dark", async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.print = () => {};
  });
  await signUpAndEnrol(page, uniqueEmail("axe-till"), "Axe till");
  const orgId = await openDashboard(page);
  await addProduct(page, orgId, { name: "Tea bags", price: "12.30" });
  await addProduct(page, orgId, { name: "Whiskey", price: "30", age: true });

  await setMyPin(page, orgId);
  const code = await makePairingCode(page, orgId);
  await go(page, "/register/pair");
  await scan(page, "till: pair page");
  await pairWithCode(page, code);
  await expect(page).toHaveURL(new RegExp(`/register/${orgId}$`));
  await expect(button(page, new RegExp(`^${TILL_NAME}`))).toBeVisible();
  await scan(page, "till: lock screen");
  await button(page, new RegExp(`^${TILL_NAME}`)).click();
  await scan(page, "till: PIN entry");
  await page.getByLabel(`PIN for ${TILL_NAME}`).fill(TILL_PIN);
  await button(page, "Unlock").click();
  await dialogNamed(page, "Open the shift");
  await scan(page, "till: open shift");
  await page.getByLabel(/Float in the drawer/).fill("100");
  await button(page, "Open shift").click();

  await button(page, /^Tea bags/).click();
  await scan(page, "till with a cart");
  await button(page, /^Whiskey/).click();
  await dialogNamed(page, "Age check");
  await scan(page, "till: age check");
  await button(page, "Customer is 18 or over").click();
  await button(page, "Discount on Tea bags").click();
  await scan(page, "till: discount dialog");
  await page.keyboard.press("Escape");

  const pay = () =>
    button(page, /^Pay €/)
      .first()
      .click();
  await pay();
  await scan(page, "tender: choose");
  await button(page, "Card").click();
  await page.getByRole("textbox", { name: /^Card amount/ }).fill("999");
  await button(page, "Approved on terminal").click();
  await expect(page.getByRole("dialog").getByRole("alert")).toBeVisible();
  await scan(page, "tender: card with an error");
  await button(page, "Cash").click();
  await scan(page, "tender: cash");
  await button(page, /^Exact/).click();
  await dialogNamed(page, "Sale complete");
  await scan(page, "sale complete");
  await button(page, "New sale").click();

  await button(page, "Refund").click();
  await dialogNamed(page, "Find the sale");
  await scan(page, "refund: find");
  await page.keyboard.press("Escape");

  await page.evaluate(() => localStorage.setItem("theme", "dark"));
  await page.reload();
  await unlockTill(page);
  await expect(page.locator("html")).toHaveClass(/dark/);
  await button(page, /^Tea bags/).click();
  await scan(page, "dark till");
  await pay();
  await button(page, "Cash").click();
  await scan(page, "dark tender");
});

test.describe("billing", () => {
  test("owner billing with an invoice and when paused, and the admin billing pages", async ({
    page,
  }) => {
    const email = superadminEmail("axe");
    await signUpAndEnrol(page, email, "Axe billing");
    const orgId = await openDashboard(page);
    const inv = await issueInvoice(orgId);

    await go(page, `/o/${orgId}/billing`);
    await expect(page.getByText(inv.reference)).toBeVisible();
    await scan(page, "billing with an invoice");

    await sql`select ops.billing_pause(${orgId}, ${inv.id}, '2099-06-01'::date)`;
    await go(page, `/o/${orgId}/billing`);
    await expect(page.getByText("Read-only until paid")).toBeVisible();
    await scan(page, "billing, paused");

    const [user] = await sql`select id from auth.users where email = ${email}`;
    await sql`insert into platform_admins (user_id) values (${user!.id})`;
    try {
      for (const path of [
        "/superadmin",
        "/superadmin/orgs",
        `/superadmin/orgs/${orgId}`,
        "/superadmin/billing",
        "/superadmin/billing?filter=outstanding",
        "/superadmin/billing?filter=paid",
        "/superadmin/settings",
      ]) {
        await go(page, path);
        await scan(page, path);
      }
      await go(page, `/superadmin/orgs/${orgId}`);
      await page.getByText("Change business type", { exact: true }).click();
      await scan(page, "business, change-type form open");
      await go(page, "/superadmin/billing?filter=outstanding");
      const row = page.getByRole("row").filter({ hasText: inv.reference });
      await row.locator("summary", { hasText: "Mark as paid" }).click();
      await scan(page, "admin billing, mark-as-paid form open");

      await page.evaluate(() => localStorage.setItem("theme", "dark"));
      await go(page, "/superadmin/billing?filter=outstanding");
      await scan(page, "dark admin billing");
    } finally {
      await sql`delete from platform_admins where user_id = ${user!.id}`;
    }
  });
});
