import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { IRISH_RATES } from "./money/irish-rates";

// The whole server action behind "Email receipt" on the till; only the database, the rate limiter
// and the mail server are stand-ins.
const sendMail = vi.fn();
const service = {
  deviceFeedMeta: vi.fn(),
  deviceSaleCatalogAsOf: vi.fn(),
  deviceTenderTypes: vi.fn(),
};
vi.mock("server-only", () => ({}));
vi.mock("@/lib/email", () => ({ sendMail: (m: unknown) => sendMail(m) }));
vi.mock("@/lib/device/service", () => service);
vi.mock("@/lib/rate-limit", () => ({ rateLimit: async () => ({ allowed: true }) }));
vi.mock("@/lib/device/auth", () => ({
  authenticateDevice: async () => ({ ok: true, orgId: "o", registerId: "r", tokenHash: "h" }),
}));

const { emailReceipt } = await import("@/app/(register)/register/[orgId]/actions");

const variantId = randomUUID();
const productId = randomUUID();
const input = (over = {}) => ({
  lines: [{ variantId, qty: 1, modifierIds: [] }],
  mode: "eat_in",
  expectedDueCents: 1230,
  tenders: [{ id: randomUUID(), typeId: null, method: "card", amountCents: 1230 }],
  receiptSeq: 7,
  registerName: "Till 1",
  completedAt: new Date().toISOString(),
  to: "customer@example.com",
  ...over,
});

beforeEach(() => {
  vi.stubEnv("EMAIL_FROM", "no-reply@tillflow.ie");
  sendMail.mockReset().mockResolvedValue("sent");
  service.deviceFeedMeta.mockResolvedValue({
    org: {
      business_type: "general",
      name: "Corner Shop",
      legal_name: null,
      vat_number: "IE6388047V",
      discount_override_bp: 1000,
    },
    location: {
      id: "l",
      timezone: "Europe/Dublin",
      address: "1 Main Street",
      eircode: null,
      receipt_footer: "Thank you!",
    },
    register: { id: "r", name: "Till 1", last_seq: 7 },
    tax_rates: IRISH_RATES.map((r) => ({
      country: r.country,
      code: r.code,
      rate_bp: r.rateBp,
      valid_from: r.validFrom,
      valid_to: r.validTo,
    })),
    staff: [],
  });
  service.deviceSaleCatalogAsOf.mockResolvedValue({
    variants: [
      {
        id: variantId,
        product_id: productId,
        name: "",
        price_cents: 1230,
        tax_category: "STANDARD",
        takeaway_tax_category: null,
        attributes: {},
      },
    ],
    products: [{ id: productId, name: "Tea bags", track_stock: false }],
    modifiers: [],
    product_groups: [],
  });
  service.deviceTenderTypes.mockResolvedValue({ business_type: "general", types: [] });
});

describe("emailing a receipt from the till", () => {
  it("sends the receipt, with the shop as the sender's name and no barcode digits", async () => {
    expect(await emailReceipt("o", input())).toEqual({ ok: true });
    const mail = sendMail.mock.calls[0]![0];
    expect(mail).toMatchObject({
      to: "customer@example.com",
      from: { name: "Corner Shop", address: "no-reply@tillflow.ie" },
      subject: "Your receipt",
    });
    for (const s of ["Tea bags", "12.30", "2.30", "Till 1 · 000007", "Thank you!"])
      expect(mail.text).toContain(s);
    expect(mail.text).not.toMatch(/\d{20}/);
  });

  it("sends a VAT invoice", async () => {
    const invoice = { name: "Acme Ltd", address: "Cork", vatNumber: "IE6388047V" };
    expect(await emailReceipt("o", input({ invoice }))).toEqual({ ok: true });
    const mail = sendMail.mock.calls[0]![0];
    expect(mail.subject).toBe("Your VAT invoice");
    expect(mail.text).toContain("Acme Ltd");
  });

  it("says so when the mail server refuses, and sends nothing when the price differs", async () => {
    sendMail.mockResolvedValue("failed");
    expect(await emailReceipt("o", input())).toEqual({ ok: false, reason: "failed" });
    sendMail.mockClear();
    expect(
      await emailReceipt(
        "o",
        input({
          expectedDueCents: 1000,
          tenders: [{ id: randomUUID(), typeId: null, method: "card", amountCents: 1000 }],
        }),
      ),
    ).toEqual({ ok: false, reason: "prices" });
    expect(sendMail).not.toHaveBeenCalled();
  });
});
