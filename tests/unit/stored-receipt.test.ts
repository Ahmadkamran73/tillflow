import { describe, expect, it } from "vitest";
import { storedReceipt } from "@/lib/register/stored-receipt";

const item = {
  kind: "item" as const,
  variant_id: "v1",
  name: "Soup",
  qty: 2,
  unit_price_cents: 545,
  modifiers: [{ name: "Bread" }],
  serial: null,
  discount_cents: 0,
  tax_rate_bp: 900,
  net_cents: 1000,
  vat_cents: 90,
  gross_cents: 1090,
};
const service = {
  ...item,
  variant_id: null,
  name: "Service charge 10%",
  unit_price_cents: 55,
  modifiers: [],
  net_cents: 100,
  vat_cents: 9,
  gross_cents: 109,
};

const receipt = storedReceipt({
  sale: {
    id: "01890000-0000-7000-8000-000000000001",
    receipt_seq: 7,
    mode: "eat_in",
    completed_at: "2026-10-05T13:32:00.000Z",
    cash_rounding_cents: 2,
    amount_due_cents: 2645,
  },
  lines: [
    item,
    service,
    {
      ...item,
      name: "Wine",
      qty: 1,
      tax_rate_bp: 2300,
      net_cents: 1000,
      vat_cents: 230,
      gross_cents: 1230,
    },
    service,
    {
      ...item,
      kind: "deposit",
      name: "Water",
      tax_rate_bp: null,
      net_cents: null,
      vat_cents: null,
      gross_cents: 105,
    },
  ],
  payments: [
    {
      label: "Card",
      method: "card",
      amount_cents: 1000,
      tendered_cents: 1000,
      change_cents: 0,
      tip_cents: 200,
      provider_ref: "A12",
    },
    {
      label: null,
      method: "cash",
      amount_cents: 1645,
      tendered_cents: 2000,
      change_cents: 355,
      tip_cents: 0,
      provider_ref: null,
    },
  ],
  registerName: "Till 1",
  header: {
    name: "Corner Shop",
    legalName: "Corner Shop Ltd",
    vatNumber: "IE6388047V",
    address: "1 Main Street",
    eircode: null,
    receiptFooter: null,
    timezone: "Europe/Dublin",
  },
});

describe("storedReceipt", () => {
  it("shows the saved figures and adds stored VAT up per rate", () => {
    expect(receipt.number).toBe("Till 1 · 000007");
    expect(receipt.dateTime).toBe("05/10/2026 14:32");
    expect(receipt.business.name).toBe("Corner Shop Ltd");
    expect(receipt.vat).toEqual([
      { rateBp: 2300, netCents: 1000, vatCents: 230, grossCents: 1230 },
      { rateBp: 900, netCents: 1200, vatCents: 108, grossCents: 1308 },
    ]);
    expect([receipt.totalCents, receipt.roundingCents, receipt.dueCents]).toEqual([2643, 2, 2645]);
  });
  it("prints the service charge once per rate, after the items", () => {
    expect(receipt.lines.map((l) => [l.name, l.totalCents])).toEqual([
      ["Soup", 1090],
      ["Wine", 1230],
      ["Service charge 10%", 218],
    ]);
    expect(receipt.deposits).toEqual([{ name: "Water", cents: 105 }]);
  });
  it("shows the cash handed over with its change, and the card tip and reference", () => {
    expect(receipt.payments).toEqual([
      { label: "Card", method: "card", cents: 1000, tipCents: 200, reference: "A12" },
      { label: "cash", method: "cash", cents: 2000, tipCents: 0 },
    ]);
    expect(receipt.changeCents).toBe(355);
  });
});
