import { expect, test } from "@playwright/test";
import { enIE } from "@/lib/i18n/en-IE";
import { scan } from "./axe";
import { hydrated, openDashboard, signUpAndEnrol, uniqueEmail } from "./helpers";

// Roles and cross-shop access: tests/rls/suppliers.test.ts.
test("suppliers: add, edit and remove on screen", async ({ page }) => {
  test.setTimeout(150_000);
  await signUpAndEnrol(page, uniqueEmail("suppliers"), "E2E suppliers");
  const orgId = await openDashboard(page, { type: enIE["businessType.general"] });

  await page.goto(`/o/${orgId}/suppliers`);
  await page.getByRole("link", { name: "Add supplier" }).click();
  await expect(page.getByRole("heading", { name: "Add supplier" })).toBeVisible();
  await hydrated(page);
  await page.getByLabel(/^Name/).fill("Dairy Direct Ltd");
  await page.getByLabel("VAT number").fill("IE1234567X");
  await page.getByRole("button", { name: "Save supplier" }).click();
  await expect(page.getByText("Enter a valid VAT number, for example IE6388047V.")).toBeVisible();
  await page.getByLabel("VAT number").fill("IE6388047V");
  await page.getByLabel("Phone").fill("021 123 4567");
  await page.getByRole("button", { name: "Save supplier" }).click();
  await expect(page).toHaveURL(/\/suppliers\/[0-9a-f-]{36}\?saved=1$/);
  await expect(page.getByText("Supplier saved.")).toBeFocused();
  await scan(page, "after saving");

  // The same name again is refused on its own field, and what was typed stays.
  await page.goto(`/o/${orgId}/suppliers/new`);
  await hydrated(page);
  await page.getByLabel(/^Name/).fill("dairy direct ltd");
  await page.getByRole("button", { name: "Save supplier" }).click();
  await expect(page.getByText("You already have a supplier with this name.")).toBeVisible();
  await expect(page.getByLabel(/^Name/)).toBeFocused();
  await expect(page.getByLabel(/^Name/)).toHaveValue("dairy direct ltd");

  await page.goto(`/o/${orgId}/suppliers`);
  await page.getByRole("link", { name: "Dairy Direct Ltd" }).click();
  await hydrated(page);
  await expect(page.getByLabel("Phone")).toHaveValue("021 123 4567");
  // A refused save, then a good one, on the same page.
  await page.getByLabel("Email").fill("orders@nowhere");
  await page.getByRole("button", { name: "Save supplier" }).click();
  await expect(page.getByText("Enter a valid email address.")).toBeVisible();
  await expect(page.getByText("Supplier saved.")).toHaveCount(0);
  await page.getByLabel("Email").fill("");
  await page.getByLabel(/^Name/).fill("Dairy Direct Cork");
  await page.getByRole("button", { name: "Save supplier" }).click();
  await expect(page.getByRole("heading", { name: "Dairy Direct Cork" })).toBeVisible();
  await expect(page.getByText("Supplier saved.")).toBeFocused();
  await expect(page.getByText("Enter a valid email address.")).toHaveCount(0);

  await page.getByText("Remove this supplier").click();
  await scan(page, "remove section open");
  await page.getByRole("button", { name: "Yes, remove supplier" }).click();
  await expect(page).toHaveURL(/\/suppliers\?removed=1$/);
  await expect(page.getByText("Supplier removed.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "No suppliers yet." })).toBeVisible();
});

test("inventory: add a product from the Inventory page, even in a cafe", async ({ page }) => {
  test.setTimeout(150_000);
  await signUpAndEnrol(page, uniqueEmail("inventory-add"), "E2E inventory add");
  const orgId = await openDashboard(page, { type: enIE["businessType.cafe"] });
  await page.goto(`/o/${orgId}/inventory`);
  await page.getByRole("link", { name: "Add product" }).click();
  await expect(page).toHaveURL(/\/products\/new\?from=inventory$/);
  await hydrated(page);
  await page.getByLabel("Name").fill("Coffee beans");
  await page.getByLabel("Price (including VAT)").fill("12.00");
  await page.getByLabel("Opening stock").fill("6");
  await page.getByRole("button", { name: "Save product" }).click();
  await expect(page).toHaveURL(/\/inventory\?added=1$/);
  await expect(page.getByRole("row", { name: /Coffee beans/ })).toContainText("6");
  await scan(page, "after saving");
  await page.getByRole("link", { name: "Change stock of Coffee beans" }).click();
  await expect(page.getByRole("heading", { name: "Record a stock change" })).toBeVisible();
});
