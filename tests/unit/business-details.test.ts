import { describe, expect, it } from "vitest";
import { businessDetailsInput } from "@/lib/business-details";
import { vatRegisteredOn } from "@/lib/money";
import { centred } from "@/lib/register/print/layout";
import { addressLines, showsVat, type ReceiptHeader } from "@/lib/register/receipt";
import { IRISH_RATES } from "./money/irish-rates";

const form = {
  name: "Corner Shop",
  legalName: "",
  vat: "yes",
  vatNumber: "",
  address: "",
  eircode: "",
  receiptFooter: "",
};
const header: ReceiptHeader = {
  name: "Corner Shop",
  legalName: null,
  vatNumber: null,
  address: "1 Main Street\nDublin 2\n",
  eircode: "D02 X285",
  receiptFooter: null,
  timezone: "Europe/Dublin",
};

describe("businessDetailsInput", () => {
  it("tidies what was typed", () => {
    const d = businessDetailsInput.parse({
      ...form,
      vatNumber: "ie 6388047v",
      eircode: "d02x285",
      address: "1 Main Street\r\nDublin\u001b@",
    });
    expect(d).toMatchObject({
      vatNumber: "IE6388047V",
      eircode: "D02 X285",
      address: "1 Main Street\nDublin@",
      legalName: null,
    });
  });
  it.each([
    ["name", " "],
    ["vatNumber", "IE1234567A"],
    ["eircode", "DUBLIN2"],
    ["address", "x".repeat(301)],
    ["vat", "maybe"],
  ])("refuses a bad %s", (k, v) => {
    const r = businessDetailsInput.safeParse({ ...form, [k]: v });
    expect(r.error?.issues.map((i) => i.path[0])).toEqual([k]);
  });
});

describe("printing the details", () => {
  it("prints one address line per row and wraps instead of cutting", () => {
    expect(addressLines(header)).toEqual(["1 Main Street", "Dublin 2", "D02 X285"]);
    const rows = centred("Unit 12 The Very Long Name Shopping Centre", 32);
    expect(rows.map((r) => r.trim()).join(" ")).toBe("Unit 12 The Very Long Name Shopping Centre");
    expect(rows.every((r) => r.length <= 32)).toBe(true);
    expect(centred("x".repeat(40), 32).map((r) => r.trim().length)).toEqual([32, 8]);
  });
  it("leaves VAT off only when the shop was not registered and none was charged", () => {
    const off = { ...header, vatRegistered: false };
    expect(showsVat(off, [{ rateBp: 0 }])).toBe(false);
    expect(showsVat(off, [{ rateBp: 2300 }])).toBe(true);
    expect(showsVat(header, [{ rateBp: 0 }])).toBe(true);
  });
  it("knows from the rates whether the shop is registered", () => {
    expect(vatRegisteredOn(IRISH_RATES, "IE", "2026-10-05")).toBe(true);
  });
});
