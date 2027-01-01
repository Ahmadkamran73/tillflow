import { expect, test } from "@playwright/test";
import { hydrated, openDashboard, openTill, signUpAndEnrol, uniqueEmail } from "./helpers";

// Needs the local Supabase stack (`supabase start`) and its .env.local values.

test.use({ viewport: { width: 1024, height: 768 } });
test.setTimeout(120_000);

declare global {
  interface Window {
    __prints: number;
  }
}

test("cash sale: change, rounding line, numbered receipt, browser print, VAT invoice", async ({
  page,
  browser,
}) => {
  // The browser-print fallback: count window.print() calls instead of opening a dialog.
  await page.addInitScript(() => {
    window.__prints = 0;
    window.print = () => {
      window.__prints++;
    };
  });
  await signUpAndEnrol(page, uniqueEmail("receipt"), "E2E receipts");
  const orgId = await openDashboard(page, { vat: "IE6388047V" });

  await page.goto(`/o/${orgId}/products/new`);
  await hydrated(page);
  await page.getByLabel("Name").fill("Tea bags");
  await page.getByLabel("Price (including VAT)").fill("12.34");
  // A scanner types the code and presses Enter: the form must stay open, not submit.
  await page.getByLabel("Barcode").fill("5012345678900");
  await page.getByLabel("Barcode").press("Enter");
  await expect(page).toHaveURL(/\/products\/new$/);
  await expect(page.getByLabel("Barcode")).toHaveValue("5012345678900");
  await page.getByRole("button", { name: "Save product" }).click();
  await expect(page).toHaveURL(/\/products\?saved=1$/);

  await openTill(page, orgId);
  const prints = () => page.evaluate(() => window.__prints);
  const receipt = page.locator("#print-receipt");
  const sell = async () => {
    await page.getByRole("button", { name: /^Tea bags/ }).click();
    await page.getByRole("button", { name: "Pay €12.34" }).first().click();
    await page.getByRole("button", { name: "Cash", exact: true }).click(); // cash due 12.35: 5c rounding
    await page.getByRole("button", { name: "€20.00", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Sale complete" })).toBeVisible();
  };

  await sell();
  await expect(page.getByText("Change due: €7.65")).toBeVisible();
  await expect.poll(prints).toBe(1);
  await expect(receipt).toContainText("IE6388047V");
  await expect(receipt).toContainText("Till 1 · 000001");
  await expect(receipt).toContainText("Tea bags");
  await expect(receipt).toContainText("VAT 23%");
  await expect(receipt).toContainText("Cash rounding");
  await expect(receipt).toContainText("€0.01");

  // Only the receipt is visible when printing.
  await page.emulateMedia({ media: "print" });
  await expect(receipt).toBeVisible();
  await expect(page.getByRole("button", { name: "New sale" })).toBeHidden();
  await page.emulateMedia({ media: null });
  // One sheet of A4 and one length of till roll: the hidden till screen must not add blank pages.
  const pages = async (options: Parameters<typeof page.pdf>[0]) =>
    (await page.pdf(options)).toString("latin1").match(/\/Type\s*\/Page\b(?!s)/g)?.length;
  expect(await pages({ format: "A4" })).toBe(1);
  expect(await pages({ width: "80mm", height: "297mm" })).toBe(1);

  await page.getByRole("button", { name: "Print receipt" }).click();
  await expect.poll(prints).toBe(2);

  // Sequential numbers per till; the second sale becomes a VAT invoice for a business.
  await page.getByRole("button", { name: "New sale" }).click();
  await sell();
  await expect(receipt).toContainText("Till 1 · 000002");
  await page.getByRole("button", { name: "VAT invoice" }).click();
  await page.getByLabel("Business name").fill("Acme Ltd");
  await page.getByLabel("Business address").fill("5 Quay St, Cork");
  await page.getByLabel("Customer VAT number").fill("IE1234567A");
  await page.getByRole("button", { name: "Print invoice" }).click();
  await expect(page.getByRole("alert")).toContainText("Enter a VAT number");
  await page.getByLabel("Customer VAT number").fill("IE1234567T");
  await page.getByRole("button", { name: "Print invoice" }).click();
  await expect.poll(prints).toBe(4);
  await expect(receipt).toContainText("VAT invoice");
  await expect(receipt).toContainText("Acme Ltd");
  await expect(receipt).toContainText("IE1234567T");
  await expect(receipt).toContainText("Till 1 · 000002");

  // The sale is kept: the back office shows the same receipt from the saved rows, and prints it.
  await expect(async () => {
    await page.goto(`/o/${orgId}/sales`);
    await expect(page.getByRole("link", { name: "Till 1 · 000001" })).toBeVisible({
      timeout: 2000,
    });
  }).toPass({ timeout: 30_000 });
  await page.getByRole("link", { name: "Till 1 · 000001" }).click();
  await expect(page.getByRole("heading", { name: "Receipt Till 1 · 000001" })).toBeVisible();
  const saved = page.locator(".print-report");
  for (const text of ["IE6388047V", "Tea bags", "VAT 23%", "€12.35", "€20.00", "€7.65"]) {
    await expect(saved).toContainText(text);
  }
  expect(await pages({ format: "A4" })).toBe(1);
  const savedUrl = new URL(page.url()).pathname;
  await page.goto(`/o/${orgId}/sales?day=2020-01-01`);
  await expect(page.getByText("No sales found.")).toBeVisible();

  // Another shop's owner gets a 404 under this shop's address. Under their own they get the
  // not-found screen (the loading screen has already gone out, so the status is 200), and no sale.
  const other = await (await browser.newContext()).newPage();
  await signUpAndEnrol(other, uniqueEmail("receipt-other"), "E2E other shop");
  const otherOrg = await openDashboard(other);
  expect((await other.goto(savedUrl))?.status()).toBe(404);
  await other.goto(savedUrl.replace(orgId, otherOrg));
  await expect(other.getByText("This page could not be found.")).toBeVisible();
  await expect(other.getByText("Tea bags")).toHaveCount(0);
  await other.context().close();
});

test("tender: a short amount is refused", async ({ page }) => {
  await signUpAndEnrol(page, uniqueEmail("tender"), "E2E tender");
  const orgId = await openDashboard(page);
  await page.goto(`/o/${orgId}/products/new`);
  await hydrated(page);
  await page.getByLabel("Name").fill("Milk");
  await page.getByLabel("Price (including VAT)").fill("5");
  await page.getByRole("button", { name: "Save product" }).click();
  await expect(page).toHaveURL(/\/products\?saved=1$/);
  await openTill(page, orgId);
  await page.getByRole("button", { name: /^Milk/ }).click();
  await page.getByRole("button", { name: "Pay €5.00" }).first().click();
  await page.getByRole("button", { name: "Cash", exact: true }).click();
  await page.getByLabel("Other amount").fill("4");
  await page.getByRole("button", { name: "Take cash" }).click();
  await expect(page.getByRole("alert")).toContainText("Cash must cover at least €5.00");
  await page.getByLabel("Other amount").fill("10");
  await page.getByRole("button", { name: "Take cash" }).click();
  await expect(page.getByText("Change due: €5.00")).toBeVisible();
});
