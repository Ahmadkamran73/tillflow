import { expect, test, type Page } from "@playwright/test";
import { addProduct, sql } from "./fixtures";
import {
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
  // Nor can a payment be taken off the sale that is already being recorded.
  await tender.getByRole("button", { name: /^Remove/ }).dispatchEvent("click");
  await expect(tender.getByRole("button", { name: /^Remove/ })).toHaveCount(1);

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
