import { type ChildProcess, spawn } from "node:child_process";
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { hydrated, openDashboard, openTill, signUpAndEnrol, uniqueEmail } from "./helpers";

// Virtual hardware: a USB-style barcode scanner (fast keystrokes + Enter), the real print bridge
// (tools/print-bridge) and a fake network ESC/POS receipt printer that records every byte it gets.
// Proves the till -> bridge -> printer path, the drawer kick, the cut, and that the barcode printed
// on the receipt scans back into the refund screen. It does not prove a real printer's firmware,
// paper, drawer wiring or a real scanner's timing: those stay on the hardware checklist.

test.use({ viewport: { width: 1024, height: 768 } });
test.setTimeout(180_000);

const BASE = process.env.E2E_BASE_URL ?? "http://localhost:3000";

let printer: net.Server;
let printerPort = 0;
let bridge: ChildProcess;
let bridgePort = 0;
let dir = "";
const jobs: Buffer[] = [];

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = net.createServer().listen(0, "127.0.0.1", () => {
      const p = (s.address() as net.AddressInfo).port;
      s.close(() => resolve(p));
    });
  });

test.beforeAll(async () => {
  printer = net.createServer((sock) => {
    const chunks: Buffer[] = [];
    sock.on("data", (c: Buffer) => chunks.push(c));
    sock.on("end", () => jobs.push(Buffer.concat(chunks)));
  });
  await new Promise<void>((r) => printer.listen(0, "127.0.0.1", r));
  printerPort = (printer.address() as net.AddressInfo).port;

  bridgePort = await freePort();
  dir = mkdtempSync(path.join(tmpdir(), "tf-bridge-"));
  copyFileSync("tools/print-bridge/print-bridge.mjs", path.join(dir, "print-bridge.mjs"));
  writeFileSync(
    path.join(dir, "print-bridge.json"),
    JSON.stringify({
      port: bridgePort,
      origins: [new URL(BASE).origin],
      printers: [`127.0.0.1:${printerPort}`],
    }),
  );
  bridge = spawn(process.execPath, [path.join(dir, "print-bridge.mjs")], { stdio: "pipe" });
  await new Promise<void>((resolve, reject) => {
    bridge.stdout?.on("data", (d) => String(d).includes("print bridge on") && resolve());
    bridge.on("exit", (code) => reject(new Error(`bridge exited ${code}`)));
  });
});

test.afterAll(async () => {
  bridge?.kill();
  await new Promise<void>((r) => printer.close(() => r()));
  if (dir) rmSync(dir, { recursive: true, force: true });
});

/** Printable text of an ESC/POS job (code page 858: 0xD5 is the euro sign). */
function text(job: Buffer): string {
  let s = "";
  for (let i = 0; i < job.length; i++) {
    const b = job[i]!;
    if (b === 0x1b || b === 0x1d) {
      // Skip the command and its arguments (ESC @ = 2 bytes, ESC p = 5, GS V = 4,
      // GS k carries its own length, the rest used here are 3).
      const c = job[i + 1];
      if (b === 0x1d && c === 0x6b) i += 3 + job[i + 3]!;
      else if (b === 0x1b && c === 0x40) i += 1;
      else if (b === 0x1b && c === 0x70) i += 4;
      else if (b === 0x1d && c === 0x56) i += 3;
      // GS v 0: a picture, width in bytes and height in dots, then its data.
      else if (b === 0x1d && c === 0x76) i += 7 + job.readUInt16LE(i + 4) * job.readUInt16LE(i + 6);
      else i += 2;
      continue;
    }
    s += b === 0x0a ? "\n" : b === 0xd5 ? "€" : b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : "";
  }
  return s;
}

/** The picture on a job (GS v 0): its size in dots and how much of it is black. */
function picture(job: Buffer) {
  const at = job.indexOf(Buffer.from([0x1d, 0x76, 0x30, 0x00]));
  if (at < 0) return null;
  const rowBytes = job.readUInt16LE(at + 4);
  const height = job.readUInt16LE(at + 6);
  const data = job.subarray(at + 8, at + 8 + rowBytes * height);
  const dots = [...data].reduce((n, b) => n + b.toString(2).replaceAll("0", "").length, 0);
  return { width: rowBytes * 8, height, black: dots / (rowBytes * 8 * height) };
}

/** The Code 128 payload printed on a receipt (GS k 73 n {C data: two digits in each byte). */
function barcode(job: Buffer): string | null {
  for (let i = 0; i < job.length - 5; i++) {
    if (job[i] === 0x1d && job[i + 1] === 0x6b && job[i + 2] === 0x49) {
      const n = job[i + 3]!;
      return [...job.subarray(i + 6, i + 4 + n)].map((b) => String(b).padStart(2, "0")).join("");
    }
  }
  return null;
}

const has = (job: Buffer, seq: number[]) => job.includes(Buffer.from(seq));

test("virtual scanner and network printer: scan, sell, print through the bridge, kick the drawer, scan the receipt back", async ({
  page,
}) => {
  await signUpAndEnrol(page, uniqueEmail("hardware"), "E2E hardware");
  const orgId = await openDashboard(page, { vat: "IE6388047V" });

  await page.goto(`/o/${orgId}/products/new`);
  await hydrated(page);
  await page.getByLabel("Name").fill("Tea bags");
  await page.getByLabel("Price (including VAT)").fill("12.34");
  await page.getByLabel("Barcode").fill("5012345678900");
  await page.getByRole("button", { name: "Save product" }).click();
  await expect(page).toHaveURL(/\/products\?saved=1$/);

  // The shop's logo: the left half black, the right half see-through.
  const logo = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 1200;
    c.height = 400;
    c.getContext("2d")!.fillRect(0, 0, 600, 400);
    return c.toDataURL("image/png").split(",")[1]!;
  });
  await page.goto(`/o/${orgId}/settings/logo`);
  await hydrated(page);
  await page.getByLabel("Choose a picture").setInputFiles({
    name: "logo.png",
    mimeType: "image/png",
    buffer: Buffer.from(logo, "base64"),
  });
  await expect(page.getByText("New logo, not saved yet")).toBeVisible();
  await page.getByRole("button", { name: "Save logo" }).click();
  await expect(page.getByText("Logo saved.")).toBeVisible();

  const downloaded = page.waitForResponse((r) => r.url().includes("/api/v1/register/logo"));
  await openTill(page, orgId);
  await downloaded;

  // Set the till up for a network printer behind the bridge, then a test print.
  await page.getByRole("button", { name: /^Printer:/ }).click();
  await page.getByLabel("Printer type").selectOption("network");
  await page.getByLabel("Print bridge address").fill(`http://127.0.0.1:${bridgePort}`);
  await page.getByLabel("Printer address (host:port)").fill(`127.0.0.1:${printerPort}`);
  await page.getByRole("button", { name: "Test print" }).click();
  await expect.poll(() => jobs.length).toBe(1);
  expect(text(jobs[0]!)).toContain("TEST PRINT");
  expect(text(jobs[0]!)).toContain("EUR €");
  expect(picture(jobs[0]!)).not.toBeNull();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("button", { name: "Printer: network" })).toBeVisible();

  // The scanner: the barcode arrives as fast keystrokes and Enter, with focus anywhere.
  await page.getByRole("button", { name: "Printer: network" }).focus();
  await page.keyboard.type("5012345678900");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Pay €12.34" }).first()).toBeVisible();
  // An unknown barcode is refused, not added.
  await page.keyboard.type("4000000000006");
  await page.keyboard.press("Enter");
  await expect(page.getByText(/4000000000006/).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Pay €12.34" }).first()).toBeVisible();

  await page.getByRole("button", { name: "Pay €12.34" }).first().click();
  await page.getByRole("button", { name: "Cash", exact: true }).click();
  await page.getByRole("button", { name: "€20.00", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Sale complete" })).toBeVisible();

  // The receipt reached the printer as ESC/POS: text, VAT, cut, and a drawer kick for cash.
  await expect.poll(() => jobs.length).toBe(2);
  const receipt = jobs[1]!;
  const body = text(receipt);
  expect(body).toContain("Tea bags");
  expect(body).toContain("IE6388047V");
  expect(body).toContain("Till 1 . 000001"); // middle dot prints as "."
  expect(body).toContain("VAT 23%");
  expect(body).toContain("€12.34");
  expect(body).toContain("€7.65"); // change from €20.00 on €12.35 (5c rounding)
  expect(has(receipt, [0x1d, 0x21, 0x11, 0x1d, 0x42, 0x01])).toBe(true); // large white-on-black total
  expect(has(receipt, [0x1b, 0x40])).toBe(true); // printer reset
  expect(has(receipt, [0x1d, 0x56, 0x42, 0x00])).toBe(true); // cut
  expect(has(receipt, [0x1b, 0x70, 0x00, 0x19, 0xfa])).toBe(true); // drawer kick
  // The logo is above the text: 3 to 1, as wide as allowed, half of it black.
  const printed = picture(receipt)!;
  expect([printed.width, printed.height]).toEqual([384, 128]);
  expect(printed.black).toBeCloseTo(0.5, 1);
  expect(receipt.indexOf(Buffer.from([0x1d, 0x76, 0x30]))).toBeLessThan(
    receipt.indexOf("Tea bags"),
  );
  const code = barcode(receipt);
  expect(code).toMatch(/^1\d{39}$/);
  console.log(`--- virtual printer received ---\n${body.trim()}\n[barcode ${code}]\n---`);

  // Scan the printed barcode at the refund screen: the same sale comes up.
  await page.getByRole("button", { name: "New sale" }).click();
  await page
    .getByRole("button", { name: /Refund/ })
    .first()
    .click();
  await expect(
    page.getByText("Scan the barcode on the receipt, or pick a recent sale.").first(),
  ).toBeVisible();
  await page.keyboard.type(code!);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toContainText("000001");
  await expect(page.getByRole("dialog")).toContainText("Tea bags");
});
