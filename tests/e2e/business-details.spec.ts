import { expect, test } from "@playwright/test";
import { hydrated, openDashboard, openTill, signUpAndEnrol, uniqueEmail } from "./helpers";

// Needs the local Supabase stack (`supabase start`) and its .env.local values.

test.use({ viewport: { width: 1024, height: 768 } });
test.setTimeout(120_000);

test("an owner fills in the business details and turns VAT off; receipts follow", async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.print = () => {};
  });
  await signUpAndEnrol(page, uniqueEmail("details"), "E2E details");
  const orgId = await openDashboard(page, { vat: "IE6388047V" });
  await page.goto(`/o/${orgId}/products/new`);
  await hydrated(page);
  await page.getByLabel("Name").fill("Tea bags");
  await page.getByLabel("Price (including VAT)").fill("12.30");
  await page.getByRole("button", { name: "Save product" }).click();
  await expect(page).toHaveURL(/\/products\?saved=1$/);

  await page.goto(`/o/${orgId}/settings`);
  await page.getByRole("link", { name: "Business details" }).click();
  await hydrated(page);
  const number = page.getByLabel("VAT number");
  await expect(number).toHaveValue("IE6388047V");

  // A mistake is pointed out, and nothing typed is lost.
  await page.getByLabel("Legal name (optional)").fill("Example Trading Ltd");
  await number.fill("IE1234567A");
  await page.getByRole("button", { name: "Save details" }).click();
  await expect(page.getByText("Enter a valid Irish VAT number")).toBeVisible();
  await expect(number).toBeFocused();
  await expect(page.getByLabel("Legal name (optional)")).toHaveValue("Example Trading Ltd");

  await page.getByRole("radio", { name: "Not registered for VAT" }).check();
  await expect(number).toBeHidden();
  await page.getByLabel("Address (optional)").fill("1 Main Street\nDublin 2");
  // A refused save keeps the VAT choice too.
  await page.getByLabel("Eircode (optional)").fill("Dublin2");
  await page.getByRole("button", { name: "Save details" }).click();
  await expect(page.getByText("Enter a valid Eircode")).toBeVisible();
  await expect(page.getByRole("radio", { name: "Not registered for VAT" })).toBeChecked();
  await page.getByLabel("Eircode (optional)").fill("d02x285");
  await page.getByLabel(/Message at the bottom/).fill("Returns within 14 days");
  await page.getByRole("button", { name: "Save details" }).click();
  await expect(page.getByText("Business details saved.")).toBeVisible();
  await page.goto(`/o/${orgId}/settings/vat`);
  await expect(page.getByText(/not registered for VAT/)).toBeVisible();

  await openTill(page, orgId);
  await page.getByRole("button", { name: /^Tea bags/ }).click();
  await expect(page.getByRole("button", { name: "Pay €12.30" }).first()).toBeVisible();
  await expect(page.getByText(/VAT included/i)).toHaveCount(0);
  await page.getByRole("button", { name: "Pay €12.30" }).first().click();
  await page.getByRole("button", { name: "Cash", exact: true }).click();
  await page.getByRole("button", { name: "€20.00", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Sale complete" })).toBeVisible();
  const receipt = page.locator("#print-receipt");
  for (const text of ["Example Trading Ltd", "1 Main Street", "D02 X285", "Returns within 14 days"])
    await expect(receipt).toContainText(text);
  await expect(receipt).not.toContainText("VAT");

  // The server agrees with the till: the saved receipt has no VAT either.
  await expect(async () => {
    await page.goto(`/o/${orgId}/sales`);
    await page.getByRole("link", { name: /000001/ }).click({ timeout: 2000 });
  }).toPass({ timeout: 30_000 });
  const saved = page.locator(".print-report");
  await expect(saved).toContainText("€12.30");
  await expect(saved).not.toContainText("VAT");
});
