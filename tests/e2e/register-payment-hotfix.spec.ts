import { expect, test, type Page } from "@playwright/test";
import { config } from "dotenv";
import postgres from "postgres";
import {
  buttonHydrated,
  hydrated,
  openDashboard,
  openTill,
  signUpAndEnrol,
  TILL_NAME,
  TILL_PIN,
  uniqueEmail,
  unlockTill,
} from "./helpers";

// Money must not be taken or recorded twice: a payment window cannot be abandoned while the sale
// is being saved, and payments already taken survive the till locking itself.

config({ path: ".env.local", quiet: true });
// Reads as an administrator, so only ever a database on this machine.
const host = new URL(process.env.DIRECT_URL ?? "postgres://unset").hostname;
if (!["127.0.0.1", "localhost"].includes(host)) throw new Error("DIRECT_URL must be local");
const sql = postgres(process.env.DIRECT_URL ?? "", { max: 2, onnotice: () => {} });

async function saveProduct(page: Page) {
  await page.getByRole("button", { name: "Save product" }).click();
  await expect(page).toHaveURL(/\/products\?saved=1$/);
}

async function addProduct(
  page: Page,
  orgId: string,
  p: { name: string; price: string; barcode?: string; age?: boolean },
) {
  await page.goto(`/o/${orgId}/products/new`);
  await hydrated(page);
  await page.getByLabel("Name").fill(p.name);
  await page.getByLabel("Price (including VAT)").fill(p.price);
  if (p.barcode) await page.getByLabel("Barcode").fill(p.barcode);
  if (p.age) await page.getByLabel("Age-restricted (ask for ID)").check();
  await saveProduct(page);
}

async function product(
  page: Page,
  orgId: string,
  p: { name: string; price: string; category: string; vat: "CATERING" | "STANDARD" },
) {
  await page.goto(`/o/${orgId}/products/new`);
  await hydrated(page);
  await page.getByLabel("Name").fill(p.name);
  await page.getByLabel("Category").selectOption({ label: p.category });
  await page.getByLabel("VAT rate", { exact: true }).selectOption(p.vat);
  await page.getByLabel("Price (including VAT)").fill(p.price);
  await page.getByRole("button", { name: "Save product" }).click();
  await expect(page).toHaveURL(/\/products\?saved=1$/);
}

test.use({ viewport: { width: 1024, height: 768 }, serviceWorkers: "block" });
test.setTimeout(240_000);

const button = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: typeof name === "string" });

async function till(page: Page, label: string) {
  await page.addInitScript(() => {
    window.print = () => {};
  });
  await signUpAndEnrol(page, uniqueEmail(label), `E2E ${label}`);
  const orgId = await openDashboard(page);
  await addProduct(page, orgId, { name: "Tea bags", price: "12.30" });
  await openTill(page, orgId);
  return orgId;
}

const salesOf = async (orgId: string) =>
  (await sql`select count(*)::int as n from sales where org_id = ${orgId}`)[0]!.n as number;

test("the payment window cannot be left while the sale is still being saved and printed", async ({
  page,
}) => {
  const orgId = await till(page, "slow-printer");
  // A network printer that does not answer until the test lets it.
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  let printing = false;
  await page.route("http://127.0.0.1:9100/**", async (route) => {
    printing = true;
    await released;
    await route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*" } });
  });
  await page.evaluate(
    (name) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open(name);
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction("meta", "readwrite");
          tx.objectStore("meta").put({
            key: "printer",
            value: {
              type: "network",
              cols: 42,
              bridgeUrl: "http://127.0.0.1:9100",
              host: "192.168.1.50:9100",
            },
          });
          tx.oncomplete = () => resolve();
        };
      }),
    `tillflow-${orgId}`,
  );
  await page.reload();
  await unlockTill(page);

  await button(page, /^Tea bags/).click();
  await button(page, "Pay €12.30").first().click();
  const tender = page.getByRole("dialog", { name: "Take payment" });
  await button(page, "Cash").click();
  await button(page, /^Exact/).click();
  await expect.poll(() => printing).toBe(true);

  await page.keyboard.press("Escape");
  await expect(tender).toBeVisible();
  await tender.getByRole("button", { name: "Cancel" }).click();
  await expect(tender).toBeVisible();

  release();
  await expect(page.getByRole("dialog", { name: "Sale complete" })).toBeVisible();
  await expect.poll(() => salesOf(orgId), { timeout: 60_000 }).toBe(1);
});

test("a card payment already taken is still there after the till locks itself", async ({
  page,
}) => {
  const orgId = await till(page, "lock-payment");
  await page.clock.install();
  await page.reload();
  await unlockTill(page);

  await button(page, /^Tea bags/).click();
  await button(page, "Pay €12.30").first().click();
  const tender = page.getByRole("dialog", { name: "Take payment" });
  await button(page, "Card").click();
  await page.getByRole("textbox", { name: /^Card amount/ }).fill("5.00");
  await button(page, "Approved on terminal").click();
  const taken = tender.getByRole("button", { name: /^Remove/ });
  await expect(taken).toHaveCount(1);

  await page.clock.fastForward("05:01");
  await expect(page.getByRole("heading", { name: "Who is using the till?" })).toBeVisible();
  // Not unlockTill: the payment window comes straight back and covers what it waits for.
  await button(page, new RegExp(`^${TILL_NAME}`)).click();
  await page.getByLabel(`PIN for ${TILL_NAME}`).fill(TILL_PIN);
  await button(page, "Unlock").click();
  await expect(tender).toBeVisible();
  await expect(taken).toHaveCount(1);

  // And it survives a reload as well, because the saved copy was not overwritten.
  await page.reload();
  await unlockTill(page);
  await button(page, "Pay €12.30").first().click();
  await expect(taken).toHaveCount(1);
  await button(page, "Cash").click();
  await button(page, /^Exact/).click();
  await expect(page.getByRole("dialog", { name: "Sale complete" })).toBeVisible();
  await expect.poll(() => salesOf(orgId), { timeout: 60_000 }).toBe(1);
  const paid = await sql`select method, amount_cents from payments where org_id = ${orgId}
                         order by method`;
  expect(paid.map((p) => [p.method, p.amount_cents])).toEqual([
    ["card", 500],
    ["cash", 730],
  ]);
});

test("pressing Complete sale twice records one sale", async ({ page }) => {
  const orgId = await till(page, "double-tap");
  await page.evaluate(() => {
    // A brief print: the sale is stored and the window is still open.
    window.print = () => {
      const until = Date.now() + 50;
      while (Date.now() < until);
    };
  });
  await button(page, /^Tea bags/).click();
  await button(page, "Pay €12.30").first().click();
  await button(page, "Card").click();
  await button(page, "Approved on terminal").click();
  await button(page, "Complete sale").dblclick();
  await expect(page.getByRole("dialog", { name: "Sale complete" })).toBeVisible();
  await page.waitForTimeout(10_000);
  expect(await salesOf(orgId)).toBe(1);
});

test("a sale whose table cannot be closed afterwards is still finished, and said", async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.print = () => {};
  });
  await signUpAndEnrol(page, uniqueEmail("restoclose"), "E2E restaurant close");
  const orgId = await openDashboard(page, { type: "Restaurant (table service)" });
  await product(page, orgId, { name: "Steak", price: "20.00", category: "Mains", vat: "CATERING" });
  await page.goto(`/o/${orgId}/settings/floor-plan`);
  await buttonHydrated(page, "Add table");
  await page.getByRole("button", { name: "Add table" }).click();
  await page.getByLabel("Table name").fill("T1");
  await page.getByRole("button", { name: "Save floor plan" }).click();
  await expect(page.getByRole("status")).toHaveText("Floor plan saved.");
  await openTill(page, orgId);

  await page.getByRole("button", { name: /^Table T1/ }).click();
  await page.getByLabel("How many guests?").fill("2");
  await page.getByRole("button", { name: "Open table", exact: true }).click();
  await page.getByRole("button", { name: /^Steak/ }).click();
  await page.getByRole("button", { name: "Pay €20.00" }).first().click();
  await page.getByRole("button", { name: "Card", exact: true }).click();
  await page.getByRole("button", { name: "Approved on terminal" }).click();

  // The device stores the sale but then refuses to update the table.
  await page.evaluate(() => {
    const real = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (this: IDBObjectStore, ...args) {
      if (this.name === "tabs") throw new DOMException("full", "QuotaExceededError");
      return real.apply(this, args as Parameters<typeof real>);
    };
  });
  await page.getByRole("button", { name: "Complete sale" }).click();
  const done = page.getByRole("dialog", { name: "Sale complete" });
  await expect(done).toBeVisible();
  await expect(done).toContainText("Do not take payment again");
  await expect
    .poll(async () => (await sql`select 1 from sales where org_id = ${orgId}`).length, {
      timeout: 60_000,
    })
    .toBe(1);
});
