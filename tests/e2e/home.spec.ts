import { expect, test } from "@playwright/test";

test("home page names the product and links to sign-up and log in", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("keeps selling");
  await expect(page.getByRole("link", { name: "Tillflow POS" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Log in" }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Start free trial" })).toBeVisible();
});

test("the theme button on the home and sign-up pages switches to dark and back", async ({
  page,
}) => {
  for (const path of ["/", "/signup"]) {
    await page.goto(path);
    await page.getByRole("button", { name: "Switch to dark theme" }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await page.getByRole("button", { name: "Switch to light theme" }).click();
    await expect(page.locator("html")).not.toHaveClass(/dark/);
  }
});
