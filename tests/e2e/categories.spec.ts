import { expect, test } from "@playwright/test";
import { enIE } from "@/lib/i18n/en-IE";
import { scan } from "./axe";
import { hydrated, openDashboard, signUpAndEnrol, uniqueEmail } from "./helpers";

// Roles, cross-shop access and the rules in the database: tests/rls/category-vat.test.ts.
test("categories carry the VAT rate; a product follows it or has its own", async ({ page }) => {
  test.setTimeout(150_000);
  await signUpAndEnrol(page, uniqueEmail("categories"), "E2E categories");
  const orgId = await openDashboard(page, { type: enIE["businessType.electronics"] });
  const row = (name: string) => page.getByRole("row", { name: new RegExp(`^${name}`) });

  await page.goto(`/o/${orgId}/products`);
  await page.getByRole("link", { name: "Categories and VAT" }).click();
  await expect(page.getByRole("heading", { name: "Categories and VAT" })).toBeVisible();
  await expect(row("Phones")).toContainText("23%"); // a new shop starts with the recommended rates
  await expect(row("Repairs")).toContainText("Set on each product");

  // One product follows its category, one has its own rate.
  for (const [name, own] of [
    ["Handset", false],
    ["Phone guide book", true],
  ] as const) {
    await page.goto(`/o/${orgId}/products/new`);
    await hydrated(page);
    await page.getByLabel("Name").fill(name);
    await page.getByLabel("Category").selectOption({ label: "Phones" });
    const vat = page.getByLabel("VAT rate", { exact: true });
    await expect(vat.locator("option:checked")).toHaveText("Same as the category: Standard (23%)");
    if (own) await vat.selectOption("ZERO");
    await page.getByLabel("Price (including VAT)").fill("100");
    await expect(page.getByText(own ? "VAT €0.00 at 0%" : "VAT €18.70 at 23%")).toBeVisible();
    await page.getByRole("button", { name: "Save product" }).click();
    await expect(page).toHaveURL(/\/products\?saved=1$/);
  }

  // A new rate for the category: the product that follows it changes, the other does not.
  await page.goto(`/o/${orgId}/products/categories`);
  await expect(row("Phones")).toContainText("1 of 2 with their own rate");
  await page.getByRole("link", { name: "Phones" }).click();
  await hydrated(page);
  await page.getByLabel("VAT rate").selectOption("REDUCED");
  await expect(page.getByRole("button", { name: "Use Standard (23%)" })).toBeVisible();
  await scan(page, "editing a category");
  await page.getByRole("button", { name: "Save category" }).click();
  await expect(page.getByText("Category saved. Products that changed rate: 1.")).toBeFocused();
  await expect(row("Phones")).toContainText("13.5%");
  await page.goto(`/o/${orgId}/products`);
  await expect(row("Handset")).toContainText("13.5%");
  await expect(row("Phone guide book")).toContainText("0%");

  // The recommended rate again, this time with the exceptions.
  await page.goto(`/o/${orgId}/products/categories`);
  await page.getByRole("link", { name: "Phones" }).click();
  await hydrated(page);
  await page.getByRole("button", { name: "Use Standard (23%)" }).click();
  await expect(page.getByLabel("VAT rate")).toBeFocused();
  await page.getByLabel(/^Also change the products here/).check();
  await page.getByRole("button", { name: "Save category" }).click();
  await expect(page.getByText("Category saved. Products that changed rate: 2.")).toBeFocused();

  // Add one: a name already used is refused on its field; the recommendation follows the name.
  await page.getByRole("link", { name: "Add category" }).click();
  await hydrated(page);
  await page.getByLabel("Name").fill("Phones");
  await page.getByLabel("VAT rate").selectOption("LIVESTOCK");
  await page.getByRole("button", { name: "Save category" }).click();
  await expect(page.getByText("You already have a category with this name.")).toBeVisible();
  await expect(page.getByLabel("VAT rate")).toHaveValue("LIVESTOCK"); // a refused save keeps it
  await page.getByLabel("VAT rate").selectOption("");
  await expect(page.getByLabel("Name")).toBeFocused();
  await page.getByLabel("Name").fill("Books");
  await page.getByRole("button", { name: "Save category" }).click();
  await expect(row("Books")).toContainText("Set on each product");

  // It has no rate yet: one button gives it the recommended one.
  await page.getByRole("button", { name: "Use the recommended rates" }).click();
  await expect(page.getByText("Recommended rates saved.")).toBeFocused();
  await expect(row("Books")).toContainText("0%");
  await expect(page.getByRole("button", { name: "Use the recommended rates" })).toHaveCount(0);

  // A category in use cannot be removed; an empty one can.
  await page.getByRole("link", { name: "Phones" }).click();
  await page.getByText("Remove this category").click();
  await expect(page.getByText(/^This category still has products/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Yes, remove category" })).toHaveCount(0);
  await page.goto(`/o/${orgId}/products/categories`);
  await page.getByRole("link", { name: "Books" }).click();
  await page.getByText("Remove this category").click();
  await page.getByRole("button", { name: "Yes, remove category" }).click();
  await expect(page.getByText("Category removed.")).toBeFocused();
  await expect(row("Books")).toHaveCount(0);
  await page.screenshot({ path: "test-results/categories.png", fullPage: true });
});

test("a cafe's catering category has its own take-away rate", async ({ page }) => {
  test.setTimeout(150_000);
  await signUpAndEnrol(page, uniqueEmail("categories-cafe"), "E2E cafe categories");
  const orgId = await openDashboard(page, { type: enIE["businessType.cafe"] });
  await page.goto(`/o/${orgId}/products/categories`);
  await page.getByRole("link", { name: "Food" }).click();
  await hydrated(page);
  await expect(
    page.getByText("Cold take-away food is usually 0%.", { exact: false }),
  ).toBeVisible();
  await page.getByLabel("VAT rate when taken away").selectOption("ZERO");
  await page.getByRole("button", { name: "Save category" }).click();
  await expect(page.getByRole("row", { name: /^Food/ })).toContainText(
    "Catering (served food and drink) (9%), take-away Zero rate (0%)",
  );
  await page.goto(`/o/${orgId}/products/new`);
  await hydrated(page);
  await page.getByLabel("Category").selectOption({ label: "Food" });
  await expect(page.getByLabel("VAT rate", { exact: true }).locator("option:checked")).toHaveText(
    "Same as the category: Catering (served food and drink) (9%), take-away Zero rate (0%)",
  );
  await expect(page.getByLabel("VAT rate when taken away")).toHaveCount(0); // the category's
  await page.getByLabel("Category").selectOption({ label: "Bakery" });
  await expect(page.getByText(/^This category has no VAT rate of its own/)).toBeVisible();

  // Updating by itself can be switched off, and stays off on this device.
  await page.goto(`/o/${orgId}/dashboard`);
  await hydrated(page);
  await page.getByLabel("Update the figures every minute").uncheck();
  await page.reload();
  await expect(page.getByLabel("Update the figures every minute")).not.toBeChecked();
});
