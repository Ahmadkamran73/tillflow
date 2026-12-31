import { describe, expect, it } from "vitest";
import { lineWidth, plainLine } from "@/lib/register/print/layout";
import { serverShiftDocument, shiftDocumentText, tillShiftDocument } from "@/lib/shift-document";
import type { ShiftReport } from "@/lib/shift-report";

const header = {
  name: "Corner",
  legalName: "Corner Shop Ltd",
  vatNumber: "IE1234567T",
  address: "1 Main Street\nCork",
  eircode: "T12 AB34",
  receiptFooter: null,
  timezone: "Europe/Dublin",
};
const rate = { rate_bp: 2300, net_cents: 1000, vat_cents: 230, gross_cents: 1230 };
const drawer = {
  float_cents: 10000,
  cash_sales_cents: 1230,
  cash_in_cents: 0,
  cash_out_cents: 500,
  cash_refunds_cents: 0,
  expected_cents: 10730,
};
const report: ShiftReport = {
  closed: true,
  z_seq: 7,
  closed_at: "2026-12-31T17:00:00Z",
  review_flags: ["z_differs"],
  counted_cents: 10530,
  over_short_cents: -200,
  sales: {
    count: 1,
    items_total_cents: 1230,
    vat_cents: 230,
    non_vat_cents: 0,
    rounding_cents: 0,
    amount_due_cents: 1230,
    discount_cents: 0,
  },
  vat_by_rate: [rate],
  tenders: [{ method: "cash", label: "Cash", payments: 1, amount_cents: 1230, tip_cents: 0 }],
  tips_cents: 0,
  refunds: { count: 0, amount_cents: 0, credit_cents: 0, vat_cents: 0, by_kind: [] },
  refund_vat_by_rate: [],
  refund_tenders: [],
  drawer,
};
const summary = {
  saleCount: 1,
  salesCents: 1230,
  vatCents: 230,
  cashSalesCents: 1230,
  cardSalesCents: 0,
  tipsCents: 0,
  refundCount: 0,
  refundCents: 0,
  cashRefundsCents: 0,
  cardRefundsCents: 0,
  floatCents: 10000,
  cashInCents: 0,
  cashOutCents: 500,
  expectedCents: 10730,
  rejectedCount: 0,
};
const z = {
  kind: "Z" as const,
  header,
  tillName: "Till 1",
  openedAt: "2026-12-31T09:00:00Z",
  closedAt: "2026-12-31T17:00:00Z",
  summary,
  countedCents: 10530,
  overShortCents: -200,
};

describe("shift documents", () => {
  const server = serverShiftDocument({
    report,
    header,
    tillName: "Till 1",
    openedAt: "2026-12-31T09:00:00Z",
  });
  const till = tillShiftDocument(z);

  it("the till's Z and the server's Z share header, sections and the same figures", () => {
    expect(till.title).toBe("Z-report");
    expect(server.title).toBe(till.title);
    expect(server.business).toEqual(till.business);
    expect(server.sections.map((s) => s.title)).toEqual(till.sections.map((s) => s.title));
    for (const [i, s] of till.sections.entries())
      for (const row of s.rows) expect(server.sections[i]!.rows).toContainEqual(row);
    expect(server.facts[0]).toBe("Till 1 · Z0007");
    expect(server.notes[0]).toContain("Till figures differed");
  });

  it("an X-report has no counted cash and no Z note", () => {
    const x = tillShiftDocument({ ...z, kind: "X", closedAt: undefined, countedCents: undefined });
    expect(x.title).toBe("X-report");
    expect(x.sections.at(-1)!.rows.map((r) => r[0])).not.toContain("Counted");
    expect(x.notes).toEqual([]);
  });

  it("leaves the VAT number off when the shop was not registered and charged none", () => {
    const off = { ...header, vatRegistered: false };
    expect(
      tillShiftDocument({ ...z, header: off, summary: { ...summary, vatCents: 0 } }).business
        .vatNumber,
    ).toBeNull();
    expect(tillShiftDocument({ ...z, header: off }).business.vatNumber).toBe("IE1234567T");
  });

  it.each([32, 42, 48])("fits %i columns with every figure whole at the right edge", (cols) => {
    const lines = shiftDocumentText(till, cols);
    for (const l of lines) expect(lineWidth(l)).toBeLessThanOrEqual(cols);
    const plain = lines.map(plainLine);
    expect(plain.map((l) => l.trim())).toContain("Z-REPORT");
    expect(plain.find((l) => l.startsWith("Expected in drawer"))).toMatch(/ €107\.30$/);
    // The result of the count is the black bar.
    expect(plain.find((l) => l.startsWith(" OVER / SHORT"))).toMatch(/ Short €2\.00 $/);
    // A long label wraps instead of being cut.
    expect(lines.join(" ").replace(/\s+/g, " ")).toContain("before any returned on voids) €0.00");
  });

  it("prints the VAT and payment tables in columns for the email", () => {
    const lines = shiftDocumentText(server, 48);
    for (const l of lines) expect(lineWidth(l)).toBeLessThanOrEqual(48);
    expect(
      lines
        .find((l) => l.startsWith("23%"))!
        .trim()
        .split(/\s+/),
    ).toEqual(["23%", "€10.00", "€2.30", "€12.30"]);
  });
});
