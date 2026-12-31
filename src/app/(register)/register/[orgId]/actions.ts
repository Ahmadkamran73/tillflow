"use server";

import { presets } from "@/config/business-type-presets";
import { authenticateDevice } from "@/lib/device/auth";
import { parseFeedMeta, parseTenderMeta, mapTaxRates } from "@/lib/device/meta";
import { deviceFeedMeta, deviceSaleCatalogAsOf, deviceTenderTypes } from "@/lib/device/service";
import { sendTemplate } from "@/lib/email/send";
import { rateLimit } from "@/lib/rate-limit";
import { localDate, serviceChargeWithin, settleTenders, vatRegisteredOn } from "@/lib/money";
import { priceRows } from "@/lib/register/price-server";
import { plainLine } from "@/lib/register/print/layout";
import { buildReceipt, receiptLabels, receiptText } from "@/lib/register/receipt";
import { emailReceiptInput, SaleError } from "@/lib/register/sale-input";
import { rowsFromAsOf } from "@/lib/sync/as-of";

export type EmailReceiptResult =
  { ok: true } | { ok: false; reason: "invalid" | "prices" | "rate" | "failed" | "unpaired" };

// Receipts go from the platform mailbox (EMAIL_FROM, else ALERT_FROM) with the business name as the
// sender's display name, as customers expect: see `sendTemplate` in src/lib/email/send.ts.

/**
 * Emails a receipt or VAT invoice for a paired till (identified by its device token, not a user
 * session). The cart is re-priced here from the server catalogue; if that differs from what the
 * till showed the email is refused. The customer's address is used once and never stored or logged.
 */
export async function emailReceipt(orgId: string, raw: unknown): Promise<EmailReceiptResult> {
  const device = await authenticateDevice(orgId);
  if (!device.ok) return { ok: false, reason: "unpaired" };
  const input = emailReceiptInput.safeParse(raw);
  if (!input.success) return { ok: false, reason: "invalid" };
  const data = input.data;
  // Receipts are emailed at the till, at the time of sale: refuse anything far from now.
  const age = Date.now() - new Date(data.completedAt).getTime();
  if (age > 7 * 86_400_000 || age < -86_400_000) return { ok: false, reason: "invalid" };

  const limit = await rateLimit("receipt-email", device.registerId);
  const orgLimit = await rateLimit("receipt-email-org", device.orgId);
  if (!limit.allowed || !orgLimit.allowed) return { ok: false, reason: "rate" };

  const rawMeta = await deviceFeedMeta(device.tokenHash);
  if (!rawMeta) return { ok: false, reason: "unpaired" };
  const meta = parseFeedMeta(rawMeta);
  const org = {
    name: meta.org.name,
    legalName: meta.org.legal_name,
    vatNumber: meta.org.vat_number,
  };
  const location = meta.location;

  let priced;
  try {
    const rows = await deviceSaleCatalogAsOf(
      device.tokenHash,
      [...new Set(data.lines.map((l) => l.variantId))],
      [...new Set(data.lines.flatMap((l) => l.modifierIds))],
      new Date(),
    );
    if (!rows) return { ok: false, reason: "unpaired" };
    priced = priceRows(data, rowsFromAsOf(rows), mapTaxRates(meta.tax_rates), location.timezone);
  } catch (e) {
    return { ok: false, reason: e instanceof SaleError ? "prices" : "failed" };
  }
  // A part of a split bill names a fixed share of the charge: it must fit the percentage.
  if (
    data.serviceChargeCents !== undefined &&
    !serviceChargeWithin(
      priced.priced.basket.serviceChargeBase,
      data.serviceChargeBp,
      data.serviceChargeCents,
    )
  )
    return { ok: false, reason: "prices" };
  // The payments must settle the server's total exactly as the till showed it.
  const settlement = settleTenders(
    priced.priced.basket.total,
    data.tenders.map((t) => ({ method: t.method, amount: t.amountCents, tip: t.tipCents })),
    { roundCash: data.roundCash },
  );
  if (!settlement.ok || settlement.amountDue !== data.expectedDueCents)
    return { ok: false, reason: "prices" };
  const rawTypes = await deviceTenderTypes(device.tokenHash);
  const typeMeta = rawTypes ? parseTenderMeta(rawTypes) : null;
  if (!typeMeta) return { ok: false, reason: "unpaired" };
  if (settlement.tips > 0 && !presets[typeMeta.businessType].register.tips)
    return { ok: false, reason: "prices" };
  const labelOf = new Map(typeMeta.types.map((x) => [x.id, x]));
  const tenders = [];
  for (const t of data.tenders) {
    const known = t.typeId ? labelOf.get(t.typeId) : undefined;
    if (t.typeId && known?.method !== t.method) return { ok: false, reason: "invalid" } as const;
    tenders.push({ ...t, label: known?.label ?? t.method[0]!.toUpperCase() + t.method.slice(1) });
  }

  const receipt = buildReceipt({
    sale: {
      id: "email",
      registerId: "email",
      receiptSeq: data.receiptSeq,
      completedAt: data.completedAt,
      cart: priced.cart,
      tenders,
      roundCash: data.roundCash,
      invoice: data.invoice,
    },
    priced: priced.priced,
    registerName: data.registerName,
    header: {
      name: org.name,
      legalName: org.legalName,
      vatNumber: org.vatNumber,
      address: location.address,
      eircode: location.eircode,
      receiptFooter: location.receipt_footer,
      timezone: location.timezone,
      vatRegistered: vatRegisteredOn(
        mapTaxRates(meta.tax_rates),
        "IE",
        localDate(new Date(data.completedAt), location.timezone),
      ),
    },
    options: presets[meta.org.business_type].receipt,
    asInvoice: !!data.invoice,
  });
  const text = receiptText(receipt, 42, receiptLabels()).map(plainLine).join("\n");
  // The shop shows as the sender's name; the subject is fixed (no shop or customer details).
  const result = await sendTemplate({
    to: data.to,
    template: "receipt",
    fromName: org.name,
    props: {
      text,
      vatInvoice: receipt.kind === "vat_invoice",
      subject: receipt.kind === "vat_invoice" ? "Your VAT invoice" : "Your receipt",
    },
  });
  return result === "sent" ? { ok: true } : { ok: false, reason: "failed" };
}
