import { expect, test } from "@playwright/test";
import {
  emailedLink,
  signOut,
  openDashboard,
  PASSWORD,
  signUpAndEnrol,
  totp,
  uniqueEmail,
} from "./helpers";

// Needs the local Supabase stack (`supabase start`) and its .env.local values.

test("sign up, confirm email, enrol MFA, see the empty dashboard", async ({ page }) => {
  await signUpAndEnrol(page, uniqueEmail("owner"), "E2E Corner Shop");
  await openDashboard(page);

  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  await expect(page.getByText("No sales yet")).toBeVisible();
  await expect(page.getByText("E2E Corner Shop")).toBeVisible();
});

test("two-step verification can be skipped at sign-up, with a reminder until it is set up", async ({
  page,
}) => {
  const email = uniqueEmail("skipmfa");
  await page.goto("/signup");
  await page.getByLabel("Business name").fill("Skip MFA Shop");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByLabel(/I accept the/).check();
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("status")).toContainText("Check your email");
  await page.goto(await emailedLink(email));
  await page.getByRole("button", { name: "Create business" }).click();

  await expect(page).toHaveURL(/\/mfa\?next=%2Fonboarding/);
  await page.getByRole("link", { name: "Skip for now" }).click();
  await expect(page).toHaveURL(/\/onboarding$/);
  await openDashboard(page);

  // The reminder shows on every back-office page until an authenticator is set up.
  await expect(page.getByText("Two-step verification is off")).toBeVisible();
  await page.getByRole("link", { name: "Set it up now" }).click();
  await expect(page).toHaveURL(/\/mfa\?next=/);
  await page.getByRole("button", { name: "Set up authenticator app" }).click();
  const secret = (await page.getByTestId("mfa-secret").textContent())!.replace(/\s/g, "");
  await page.getByLabel("6-digit code").fill(totp(secret));
  await page.getByRole("button", { name: "Turn on two-step verification" }).click();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(page.getByText("Two-step verification is off")).toHaveCount(0);
});

test("an owner who logs in again must pass the authenticator challenge", async ({ page }) => {
  const email = uniqueEmail("relogin");
  const { secret } = await signUpAndEnrol(page, email, "Relogin Cafe");
  await openDashboard(page);
  await signOut(page);
  await expect(page).toHaveURL(/\/login/);

  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();

  // Password alone is not enough for an owner.
  await expect(page).toHaveURL(/\/mfa/);
  // Typed the way the app shows it, with the space in the middle.
  const shown = totp(secret).replace(/^(...)/, "$1 ");
  await page.getByLabel("6-digit code").pressSequentially(shown);
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page).toHaveURL(/\/o\/[0-9a-f-]{36}\/dashboard$/);
});

test("an owner can add a backup authenticator, log in with it, and remove the first one", async ({
  page,
}) => {
  // Sign-up, two log-ins, two authenticator changes and a rate-limit wait: longer than 30 s.
  test.setTimeout(180_000);
  const email = uniqueEmail("backup");
  const { secret } = await signUpAndEnrol(page, email, "Backup Phone Shop");
  const orgId = await openDashboard(page);

  await page.goto(`/o/${orgId}/settings`);
  await page.getByRole("link", { name: "Manage authenticator apps" }).click();
  await expect(page).toHaveURL(/\/account\/security$/);
  const list = page.getByRole("region", { name: "Your authenticator apps" });
  await expect(list.getByText("Authenticator app", { exact: true })).toBeVisible();

  // Add a backup phone: name it, scan (read the key), confirm with a code from it.
  const add = page.getByRole("region", { name: "Add another authenticator" });
  await add.getByLabel("Name for this authenticator").fill("Backup phone");
  // A code from the phone already set up proves it is the owner, not just an open browser.
  await add
    .getByLabel("Code from your current authenticator app")
    .fill(totp(secret, Date.now() + 30_000));
  await add.getByRole("button", { name: "Add authenticator" }).click();
  // The QR code is a real, loaded picture (not blocked by the content security policy).
  const qr = add.getByRole("img");
  await expect
    .poll(() => qr.evaluate((el) => (el as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(0);
  const backup = (await page.getByTestId("mfa-add-secret").textContent())!.replace(/\s/g, "");
  await add.getByLabel("6-digit code").fill(totp(backup));
  await add.getByRole("button", { name: "Add this authenticator" }).click();
  await expect(page.getByText("Authenticator added.")).toBeVisible();
  await expect(list.getByText("Backup phone", { exact: true })).toBeVisible();

  // A code from the backup phone alone is enough to log in.
  await page.goto(`/o/${orgId}/dashboard`);
  await signOut(page);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(/\/mfa/);
  await page.getByLabel("6-digit code").fill(totp(backup, Date.now() + 30_000));
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(page).toHaveURL(/\/o\/[0-9a-f-]{36}\/dashboard$/);

  // Six code checks in one test would hit the 5-a-minute limit (a person needs three for this).
  await page.waitForTimeout(61_000);

  // Removing the original needs a current code; afterwards only the backup is left.
  await page.goto("/account/security");
  const first = list
    .getByRole("listitem")
    .filter({ has: page.getByText("Authenticator app", { exact: true }) });
  await first.locator("summary").click();
  await first.getByLabel("6-digit code").fill(totp(secret, Date.now() + 30_000));
  await first.getByRole("button", { name: "Remove Authenticator app" }).click();
  await expect(page.getByText("Authenticator removed.")).toBeVisible();
  await expect(list.getByText("Authenticator app", { exact: true })).toHaveCount(0);
  await expect(list.getByText("Backup phone", { exact: true })).toBeVisible();
});

test("password reset by email lets the owner log in with the new password", async ({ page }) => {
  const email = uniqueEmail("reset");
  const { secret } = await signUpAndEnrol(page, email, "Reset Books");
  await openDashboard(page);
  await signOut(page);

  await page.goto("/forgot-password");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByRole("status")).toContainText("reset link is on its way");

  // The emailed link alone is not enough for an owner: the authenticator challenge comes first.
  await page.goto(await emailedLink(email, "Reset your Tillflow password"));
  await expect(page).toHaveURL(/\/mfa\?next=%2Freset-password/);
  await page.getByLabel("6-digit code").fill(totp(secret));
  await page.getByRole("button", { name: "Verify" }).click();

  await expect(page).toHaveURL(/\/reset-password$/);
  const next = "Brand-new-pass-7";
  await page.getByLabel("New password", { exact: true }).fill(next);
  await page.getByLabel("Confirm new password").fill(next);
  await page.getByRole("button", { name: "Save new password" }).click();
  await expect(page).toHaveURL(/\/o\/[0-9a-f-]{36}\/dashboard$/);

  // The old password no longer works; the new one does (and still needs the authenticator code).
  await signOut(page);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByRole("alert").first()).toHaveText("Incorrect email or password.");
  await page.getByLabel("Password").fill(next);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(/\/mfa/);
});

test("a password can be shown and hidden, and is hidden again after an attempt", async ({
  page,
}) => {
  await page.goto("/login");
  await page.waitForLoadState("networkidle");
  const box = page.getByLabel("Password");
  await box.fill("Typed-pass-1");
  await expect(box).toHaveAttribute("type", "password");
  await page.getByRole("button", { name: "Show password" }).click();
  await expect(box).toHaveAttribute("type", "text");
  await expect(box).toHaveValue("Typed-pass-1");
  await page.getByRole("button", { name: "Hide password" }).click();
  await expect(box).toHaveAttribute("type", "password");

  await page.getByRole("button", { name: "Show password" }).click();
  await page.getByLabel("Email").fill(uniqueEmail("show"));
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByRole("alert").first()).toHaveText("Incorrect email or password.");
  await expect(box).toHaveAttribute("type", "password");
});

test("a wrong password gets a generic error", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(uniqueEmail("nobody"));
  await page.getByLabel("Password").fill("Wrong-password-1");
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByRole("alert").first()).toHaveText("Incorrect email or password.");
});

test("the sixth login attempt in a minute is refused, even with the right password", async ({
  page,
}) => {
  const email = uniqueEmail("limit");
  await page.goto("/login");
  for (let i = 0; i < 5; i++) {
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill("Wrong-password-1");
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page.getByRole("alert").first()).toHaveText("Incorrect email or password.");
    // React clears the password field once the action has finished; wait for that before refilling.
    await expect(page.getByLabel("Password")).toHaveValue("");
  }
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("Wrong-password-1");
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByRole("alert").first()).toHaveText(/Too many attempts/);
});

test("logged-out visitors are sent to log in", async ({ page }) => {
  await page.goto("/o");
  await expect(page).toHaveURL(/\/login\?next=%2Fo/);
});

test("another shop's back office returns 404", async ({ browser }) => {
  const ownerA = await browser.newContext();
  const ownerB = await browser.newContext();
  const pageA = await ownerA.newPage();
  const pageB = await ownerB.newPage();

  await signUpAndEnrol(pageA, uniqueEmail("shop-a"), "Shop A");
  await signUpAndEnrol(pageB, uniqueEmail("shop-b"), "Shop B");
  const orgA = await openDashboard(pageA);
  const orgB = await openDashboard(pageB);
  expect(orgA).not.toBe(orgB);

  // A signed-in, MFA-verified owner of shop A asking for shop B's pages and for a made-up org.
  for (const path of [
    `/o/${orgB}/dashboard`,
    `/o/${orgB}`,
    `/o/${crypto.randomUUID()}/dashboard`,
    `/o/not-a-uuid/dashboard`,
  ]) {
    const response = await pageA.goto(path);
    expect(response?.status(), path).toBe(404);
    await expect(pageA.getByText("Shop B")).toHaveCount(0);
  }

  // Their own still works.
  const own = await pageA.goto(`/o/${orgA}/dashboard`);
  expect(own?.status()).toBe(200);

  await ownerA.close();
  await ownerB.close();
});
