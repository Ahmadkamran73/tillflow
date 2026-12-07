import { expect, test, type Locator, type Page } from "@playwright/test";
import { addProduct, sql } from "./fixtures";
import {
  makePairingCode,
  openDashboard,
  resetPairingLimit,
  setMyPin,
  signUpAndEnrol,
  TILL_NAME,
  TILL_PIN,
  uniqueEmail,
} from "./helpers";

// The till used with a keyboard only (no click() on it), and what assistive technology is given:
// names, roles, focus, dialog descriptions and live regions, read from the browser's own
// accessibility tree. This is NOT a run with NVDA or VoiceOver (docs/specs/register-a11y.md).

test.use({ viewport: { width: 1024, height: 768 }, serviceWorkers: "block" });
test.setTimeout(240_000);

const button = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: typeof name === "string" });
const dialog = (page: Page, name: string | RegExp) => page.getByRole("dialog", { name });
const status = (page: Page, text: string | RegExp) =>
  page.getByRole("status").filter({ hasText: text });

/** Presses Tab until `target` has focus; fails if the keyboard cannot reach it. */
async function tabTo(page: Page, target: Locator) {
  await expect(target).toBeVisible();
  for (let i = 0; i < 120; i++) {
    if (await target.evaluate((el) => el === document.activeElement)) break;
    await page.keyboard.press("Tab");
  }
  await expect(target, "reachable with Tab").toBeFocused();
  const shown = await target.evaluate((el) => {
    const s = getComputedStyle(el);
    return s.outlineStyle !== "none" || s.boxShadow !== "none";
  });
  expect(shown, "the focused control has a visible indicator").toBe(true);
}

async function press(page: Page, target: Locator, key = "Enter") {
  await tabTo(page, target);
  await page.keyboard.press(key);
}

/** Focus is somewhere a keyboard user can carry on from, not dropped to the page. */
const focusKept = (page: Page) =>
  expect
    .poll(() => page.evaluate(() => document.activeElement !== document.body), {
      message: "focus is not lost to the page body",
    })
    .toBe(true);

const focusInside = (box: Locator) =>
  expect
    .poll(() => box.evaluate((el) => el.contains(document.activeElement)), {
      message: "focus is inside the dialog",
    })
    .toBe(true);

const cartHeading = (page: Page) => page.locator("#register-cart-heading");

async function setUp(page: Page, label: string) {
  await page.addInitScript(() => {
    window.print = () => {};
  });
  await signUpAndEnrol(page, uniqueEmail(label), `E2E ${label}`);
  const orgId = await openDashboard(page);
  await addProduct(page, orgId, { name: "Tea bags", price: "12.30", barcode: "5012345678900" });
  await addProduct(page, orgId, { name: "Whiskey", price: "30", age: true });
  await setMyPin(page, orgId);
  const code = await makePairingCode(page, orgId);
  await resetPairingLimit();
  await page.goto("/register/pair");
  // Wait for hydration before typing, then pair by keyboard.
  await page.waitForLoadState("networkidle");
  await press(page, page.getByLabel("Pairing code"), "Shift");
  await page.keyboard.type(code);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/register/${orgId}$`));
  return orgId;
}

async function unlock(page: Page) {
  await press(page, button(page, new RegExp(`^${TILL_NAME}`)));
  const pin = page.getByLabel(`PIN for ${TILL_NAME}`);
  await tabTo(page, pin);
  await page.keyboard.type(TILL_PIN);
  await press(page, button(page, "Unlock"));
}

async function openShift(page: Page) {
  const box = dialog(page, "Open the shift");
  await expect(box).toBeVisible();
  await focusInside(box);
  await tabTo(page, box.getByLabel(/Float in the drawer/));
  await page.keyboard.type("100");
  await press(page, box.getByRole("button", { name: "Open shift" }));
  await expect(box).toBeHidden();
}

test("unlock, ring up, discount, park, pay, split, refund and lock without a pointer", async ({
  page,
}) => {
  const orgId = await setUp(page, "keyboard");
  await unlock(page);
  await openShift(page);
  const tea = button(page, /^Tea bags/);
  const whiskey = button(page, /^Whiskey/);

  // Add, change the quantity, remove the last one.
  await press(page, tea);
  await expect(status(page, "Added Tea bags.")).toBeAttached();
  await expect(tea).toBeFocused();
  await press(page, button(page, "Add one Tea bags"));
  await press(page, button(page, "Remove one Tea bags"));
  await press(page, button(page, "Remove one Tea bags"));
  await expect(status(page, "Removed Tea bags.")).toBeAttached();
  await expect(cartHeading(page)).toBeFocused();

  // A prompt takes focus, Esc leaves it and gives focus back.
  await press(page, whiskey);
  const age = dialog(page, "Age check");
  await focusInside(age);
  await expect(age).toHaveAccessibleDescription(/.+/);
  await page.keyboard.press("Escape");
  await expect(age).toBeHidden();
  await expect(whiskey).toBeFocused();
  await page.keyboard.press("Enter");
  await press(page, button(page, "Customer is 18 or over"));
  await expect(button(page, "Add one Whiskey")).toBeVisible();
  await focusKept(page);
  await press(page, button(page, "Remove Whiskey"));
  await expect(cartHeading(page)).toBeFocused();

  // Discount, park, recall.
  await press(page, tea);
  await press(page, button(page, "Discount on Tea bags"));
  const percent = page.getByRole("textbox", { name: "Percent (%)" });
  await tabTo(page, percent);
  await page.keyboard.type("10");
  await press(page, button(page, "Apply discount"));
  await expect(button(page, "Pay €11.07")).toBeVisible();
  await focusKept(page);
  await press(page, button(page, "Park sale"));
  await expect(cartHeading(page)).toBeFocused();
  await press(page, button(page, "Recall (1)"));
  await press(page, button(page, /1 items, parked/));
  await expect(button(page, "Pay €11.07")).toBeVisible();
  await focusKept(page);

  // What the cart gives a screen reader.
  await expect(page.getByRole("region", { name: "Current sale" })).toMatchAriaSnapshot(`
    - heading "Current sale" [level=2]
  `);

  // Cash.
  await press(page, button(page, "Pay €11.07"));
  const tender = page.getByRole("dialog");
  await focusInside(tender);
  await press(page, button(page, "Cash"));
  await expect(page.getByRole("textbox", { name: /^Other amount/ })).toBeFocused();
  await page.keyboard.type("20");
  await page.keyboard.press("Enter");
  const done = dialog(page, "Sale complete");
  // Change due is read out with the dialog; the save and print result follows as a status.
  await expect(done).toHaveAccessibleDescription("Change due: €8.95");
  await expect(done.getByRole("status")).toContainText("Sale saved on this device.");
  await expect(done.getByRole("button", { name: "New sale" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(done).toBeVisible(); // a finished sale is not dismissed by accident
  await page.keyboard.press("Enter");
  await expect(cartHeading(page)).toBeFocused();

  // Split: part card, rest cash.
  await press(page, tea);
  await press(page, button(page, "Pay €12.30"));
  await press(page, button(page, "Card"));
  const amount = page.getByRole("textbox", { name: /^Card amount/ });
  await expect(amount).toBeFocused();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("99");
  await page.keyboard.press("Enter");
  await expect(tender.getByRole("alert")).toBeVisible();
  await expect(amount).toBeFocused();
  await expect(amount).toHaveAttribute("aria-invalid", "true");
  await expect(amount).toHaveAccessibleDescription(/.+/);
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("5");
  await page.keyboard.press("Enter");
  await expect(tender.getByRole("status").filter({ hasText: "€5.00" })).toBeAttached();
  await focusInside(tender);
  await expect(button(page, /^Remove Card/)).toBeVisible();
  await press(page, button(page, "Cash"));
  await press(page, button(page, /^Exact/));
  await expect(done).toBeVisible();
  await press(page, done.getByRole("button", { name: "New sale" }));

  // Refund the newest sale.
  await expect
    .poll(
      async () => (await sql`select count(*)::int as n from sales where org_id = ${orgId}`)[0]!.n,
      { timeout: 60_000 },
    )
    .toBe(2);
  await press(page, button(page, "Refund"));
  const find = dialog(page, "Find the sale");
  await focusInside(find);
  await press(page, find.getByRole("button", { name: /Till 1 · \d{6}/ }).first());
  const lines = dialog(page, "What is being returned?");
  await expect(lines.getByRole("heading", { name: "What is being returned?" })).toBeFocused();
  const more = button(page, "Return one more Tea bags");
  await press(page, more);
  await expect(more).toBeFocused(); // at the maximum it stays focusable
  await tabTo(page, lines.getByLabel("Reason"));
  await page.keyboard.press("f"); // "Faulty"
  await press(page, lines.getByRole("button", { name: "Next: pay back" }));
  const payBack = dialog(page, "Pay back");
  await expect(payBack.getByRole("heading", { name: "Pay back" })).toBeFocused();
  await press(page, payBack.getByRole("button", { name: "Complete refund" }));
  const refunded = page.getByRole("dialog");
  await expect(refunded).toHaveAccessibleDescription("Give back €12.30");
  await press(page, refunded.getByRole("button", { name: "Back to the till" }));
  await focusKept(page);

  // A scan works with focus on a button, and its Enter does not press that button.
  await tabTo(page, whiskey);
  await page.keyboard.type("5012345678900");
  await page.keyboard.press("Enter");
  await expect(button(page, "Add one Tea bags")).toBeVisible();
  await expect(dialog(page, "Age check")).toHaveCount(0);

  // Someone typing in the search box is not a scanner, and hears how many products match.
  const search = page.getByRole("searchbox", { name: "Search or scan a barcode" });
  await tabTo(page, search);
  await page.keyboard.type("tea", { delay: 150 });
  await page.keyboard.press("Enter");
  await expect(search).toHaveValue("tea");
  await expect(status(page, "1 products shown.")).toBeAttached();

  await press(page, button(page, /^Lock till/));
  await expect(page.getByRole("heading", { name: "Who is using the till?" })).toBeVisible();
});

test("a sale that cannot be saved is said in the payment window and can be retried", async ({
  page,
}) => {
  const orgId = await setUp(page, "save-fail");
  await unlock(page);
  await openShift(page);
  await press(page, button(page, /^Tea bags/));
  await press(page, button(page, "Pay €12.30"));

  // The device refuses to store the sale (as a full disk would).
  await page.evaluate(() => {
    const w = window as unknown as { __failSales: boolean };
    w.__failSales = true;
    for (const method of ["add", "put"] as const) {
      const real = IDBObjectStore.prototype[method];
      IDBObjectStore.prototype[method] = function (this: IDBObjectStore, ...args) {
        if (w.__failSales && this.name === "sales")
          throw new DOMException("full", "QuotaExceededError");
        return real.apply(this, args as Parameters<typeof real>);
      };
    }
  });
  const tender = page.getByRole("dialog");
  await press(page, button(page, "Cash"));
  await press(page, button(page, /^Exact/));
  await expect(tender.getByRole("alert")).toContainText(/could not|not saved/i);
  await focusInside(tender);

  await page.evaluate(() => {
    (window as unknown as { __failSales: boolean }).__failSales = false;
  });
  await press(page, button(page, "Cash"));
  await press(page, button(page, /^Exact/));
  await expect(dialog(page, "Sale complete")).toBeVisible();
  await expect
    .poll(
      async () => (await sql`select count(*)::int as n from sales where org_id = ${orgId}`)[0]!.n,
      { timeout: 60_000 },
    )
    .toBe(1);
});

test("the till warns before it locks itself, over a dialog too, and can be kept open", async ({
  page,
}) => {
  await setUp(page, "idle");
  await page.clock.install();
  await page.reload();
  await unlock(page);
  await openShift(page);
  const warning = page.getByRole("alert").filter({ hasText: "about to lock" });

  await page.clock.fastForward("04:31");
  await expect(warning).toBeVisible();
  await page.keyboard.press("Shift"); // a key that does nothing else
  await expect(warning).toBeHidden();

  // Inside an open dialog the warning is part of that dialog, so it is not hidden behind it.
  await press(page, button(page, /^Whiskey/));
  const age = dialog(page, "Age check");
  await expect(age).toBeVisible();
  await page.clock.fastForward("04:31");
  await expect(age.getByRole("alert")).toContainText("about to lock");
  await age.getByRole("button", { name: "Stay signed in" }).dispatchEvent("click");
  await expect(age.getByRole("alert")).toHaveCount(0);
  await expect(age).toBeVisible(); // keeping the till open does not close what was open

  await page.clock.fastForward("05:01");
  await expect(page.getByRole("heading", { name: "Who is using the till?" })).toBeVisible();
});

test("on the Tills page an old result does not pull focus out of the pairing window", async ({
  page,
}) => {
  await signUpAndEnrol(page, uniqueEmail("tills-focus"), "E2E tills focus");
  const orgId = await openDashboard(page);
  await page.goto(`/o/${orgId}/settings/tills`);
  await page.getByLabel("Till name").fill("Till 2");
  await page.getByRole("button", { name: "Add till" }).click();
  const added = page.getByRole("status").filter({ hasText: "Till added." });
  await expect(added).toBeFocused();

  // Pairing refreshes the page behind the window; the message above must leave focus alone.
  await page.getByRole("button", { name: "Pair Till 2" }).click();
  const box = page.getByRole("dialog");
  await expect(box.getByText("Pairing code for Till 2")).toBeVisible();
  await page.waitForLoadState("networkidle");
  await focusInside(box);
});
