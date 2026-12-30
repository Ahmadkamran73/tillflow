import { expect, test, type Page } from "@playwright/test";
import { hydrated, openDashboard, openTill, signUpAndEnrol, uniqueEmail } from "./helpers";

test.setTimeout(120_000);

/** A picture made in the browser, larger than a logo may be, as a shop would upload it. */
async function picture(page: Page, type: "image/jpeg" | "image/png", colour: string) {
  const base64 = await page.evaluate(
    ([mime, fill]) => {
      const c = document.createElement("canvas");
      c.width = 1800;
      c.height = 900;
      const pen = c.getContext("2d")!;
      pen.fillStyle = fill!;
      pen.fillRect(0, 0, 1800, 900);
      return c.toDataURL(mime).split(",")[1]!;
    },
    [type, colour],
  );
  return { name: "logo", mimeType: type, buffer: Buffer.from(base64, "base64") };
}

test("a business logo: upload, saved receipt, printed offline, remove; other shops get nothing", async ({
  page,
  browser,
}) => {
  await page.addInitScript(() => {
    const w = window as unknown as { prints: number };
    w.prints = 0;
    window.print = () => {
      w.prints += 1;
    };
  });
  await signUpAndEnrol(page, uniqueEmail("logo"), "E2E logo");
  const orgId = await openDashboard(page);
  await page.goto(`/o/${orgId}/settings`);
  await page.getByRole("link", { name: "Business logo" }).click();
  await hydrated(page);
  await expect(page.getByText("No logo yet.")).toBeVisible();

  // Nothing chosen, then something that is not a picture.
  await page.getByRole("button", { name: "Save logo" }).click();
  await expect(page.getByText("Choose a picture first.")).toBeVisible();
  const file = page.getByLabel("Choose a picture");
  const svg = Buffer.from("<svg xmlns='http://www.w3.org/2000/svg' onload='alert(1)'/>");
  await file.setInputFiles({ name: "x.svg", mimeType: "image/svg+xml", buffer: svg });
  await expect(page.getByText("That picture could not be used.")).toBeVisible();
  await file.setInputFiles({ name: "x.png", mimeType: "image/png", buffer: svg });
  await expect(page.getByText("That picture could not be used.")).toBeVisible();

  await file.setInputFiles(await picture(page, "image/jpeg", "#0a0"));
  await expect(page.getByText("New logo, not saved yet")).toBeVisible();
  await page.getByRole("button", { name: "Save logo" }).click();
  await expect(page.getByText("Logo saved.")).toBeVisible();
  const current = page.getByRole("img", { name: "E2E logo logo" });
  await expect(current).toBeVisible();
  expect(
    await current.evaluate((i: HTMLImageElement) => [i.naturalWidth, i.naturalHeight]),
  ).toEqual([600, 300]);
  const saved = await current.getAttribute("src");

  // The till holds the logo and prints it with no connection.
  await page.goto(`/o/${orgId}/products/new`);
  await hydrated(page);
  await page.getByLabel("Name").fill("Milk");
  await page.getByLabel("Price (including VAT)").fill("5");
  await page.getByRole("button", { name: "Save product" }).click();
  await expect(page).toHaveURL(/\/products\?saved=1$/);
  const downloaded = page.waitForResponse((r) => r.url().includes("/api/v1/register/logo"));
  await openTill(page, orgId);
  expect((await downloaded).status()).toBe(200);
  // Kept on the device (IndexedDB), not only downloaded.
  await expect
    .poll(() =>
      page.evaluate(
        (name) =>
          new Promise((done) => {
            const open = indexedDB.open(name);
            open.onsuccess = () => {
              const get = open.result.transaction("meta").objectStore("meta").get("logo");
              get.onsuccess = () => {
                open.result.close();
                done(get.result?.value.url ?? null);
              };
            };
          }),
        `tillflow-${orgId}`,
      ),
    )
    .toBe(saved);
  await page.context().setOffline(true);
  await page.getByRole("button", { name: /^Milk/ }).click();
  await page.getByRole("button", { name: "Pay €5.00" }).first().click();
  await page.getByRole("button", { name: "Cash", exact: true }).click();
  await page.getByRole("button", { name: "Exact €5.00" }).click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { prints: number }).prints))
    .toBe(1);
  await expect(page.locator("#print-receipt img")).toHaveAttribute("src", saved!);

  // The refund slip has the same layout and logo, its own number and its own code.
  const saleSlip = page.locator("#print-receipt");
  const saleCode = /TF[0-9a-f]{32}/.exec((await saleSlip.textContent())!)![0];
  await page.getByRole("button", { name: "New sale" }).click();
  await page.getByRole("button", { name: "Refund", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(/IMEI/)).toHaveCount(0);
  await dialog
    .getByRole("button", { name: /Till 1 · 000001/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Return one more Milk" }).click();
  await dialog.getByLabel("Reason").selectOption("faulty");
  await page.getByRole("button", { name: "Next: pay back" }).click();
  await page.getByRole("button", { name: "Complete refund" }).click();
  await expect(dialog.getByText("Give back €5.00")).toBeVisible();
  await expect(saleSlip.locator("img")).toHaveAttribute("src", saved!);
  await expect(saleSlip.locator("pre")).toHaveCount(0);
  await expect(saleSlip).toContainText("Till 1 · R000001");
  await expect(saleSlip).toContainText("Till 1 · 000001");
  const refundCode = /TR[0-9a-f]{32}/.exec((await saleSlip.textContent())!)![0];
  expect(refundCode.slice(2)).not.toBe(saleCode.slice(2));
  await saleSlip.evaluate((el) => {
    // For a look at the slip itself (test-results): the paper is hidden on screen.
    const copy = el.cloneNode(true) as HTMLElement;
    copy.removeAttribute("id");
    copy.className = "";
    copy.style.cssText =
      "position:fixed;inset:0;z-index:99999;background:#fff;padding:24px;display:block";
    copy.dataset.testid = "slip";
    document.body.append(copy);
  });
  await page.getByTestId("slip").screenshot({ path: "test-results/refund-slip.png" });
  await page.evaluate(() => document.querySelector("[data-testid=slip]")?.remove());
  // Scanning the refund slip leads back to its sale.
  await page.getByRole("button", { name: "Back to the till" }).click();
  await page.keyboard.type(refundCode, { delay: 5 });
  await page.keyboard.press("Enter");
  await expect(
    dialog.getByText("Everything on this sale has already been returned."),
  ).toBeVisible();
  await page.context().setOffline(false);

  // The saved receipt shows it too.
  await expect(async () => {
    await page.goto(`/o/${orgId}/sales`);
    await expect(page.getByRole("link", { name: "Till 1 · 000001" })).toBeVisible({
      timeout: 2000,
    });
  }).toPass({ timeout: 60_000 });
  await page.getByRole("link", { name: "Till 1 · 000001" }).click();
  await expect(page.locator(".print-report img")).toHaveAttribute("src", saved!);

  // Another shop's owner: no settings page, and a browser that is not a till gets no picture.
  const other = await (await browser.newContext()).newPage();
  await signUpAndEnrol(other, uniqueEmail("logo-other"), "E2E other logo");
  await openDashboard(other);
  expect((await other.goto(`/o/${orgId}/settings/logo`))?.status()).toBe(404);
  const api = await other.request.get(`/api/v1/register/logo?orgId=${orgId}`);
  expect(api.status()).toBe(401);
  await other.context().close();

  await page.goto(`/o/${orgId}/settings/logo`);
  await hydrated(page);
  await page.getByRole("button", { name: "Remove logo" }).click();
  await expect(page.getByText("Logo removed.")).toBeVisible();
  await expect(page.getByText("No logo yet.")).toBeVisible();
});
