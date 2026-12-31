import { t } from "@/lib/i18n";
import { formatCents, refundTotals } from "@/lib/money";
import type { LocalRefund } from "./db";
import { rollWriter } from "./print/layout";
import {
  businessOf,
  showsVat,
  writeBusiness,
  writeFooter,
  writeVat,
  type Business,
  type ReceiptHeader,
} from "./receipt";
import { refundReceiptNo } from "./refund";
import { refundCode } from "./sale-code";

export type RefundReceipt = {
  kind: LocalRefund["kind"];
  number: string;
  originalNumber: string;
  /** Shop-local, e.g. "05/10/2026 14:32". */
  dateTime: string;
  business: Business;
  reason: string;
  lines: {
    name: string;
    detail: string[];
    qty: number;
    totalCents: number;
    rateBp: number | null;
    netCents: number;
    vatCents: number;
  }[];
  deposits: { name: string; cents: number }[];
  /** VAT reversed at the ORIGINAL line rates. */
  vat: { rateBp: number; netCents: number; vatCents: number; grossCents: number }[];
  totalCents: number;
  creditCents: number;
  roundingCents: number;
  /** What leaves the shop. */
  payoutCents: number;
  legs: {
    label: string;
    method: "cash" | "card" | "cheque";
    cents: number;
    tipCents: number;
    reference?: string;
  }[];
  footer: string | null;
  /** The refund's own unique code, printed as a barcode like the one on the sale receipt. */
  code: string;
};

/**
 * Everything printed on a refund, void or exchange-return receipt. The amounts are the ones stored
 * on the refund when it was made (worked out from the original sale's lines by the money library);
 * nothing is recalculated here, and no rate is looked up.
 */
export function buildRefundReceipt(args: {
  refund: LocalRefund;
  registerName: string;
  header: ReceiptHeader;
}): RefundReceipt {
  const { refund, header } = args;
  const fmt = new Intl.DateTimeFormat("en-IE", {
    timeZone: header.timezone,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const items = refund.lines.filter((l) => l.kind === "item");
  const totals = refundTotals(
    items.map((l) => ({ rateBp: l.rateBp ?? 0, gross: l.grossCents, vat: l.vatCents })),
    refund.lines.filter((l) => l.kind === "deposit").map((l) => l.grossCents),
  );
  const withVat = showsVat(header, totals.vatByRate);
  const reason = t(`refund.reason.${refund.reasonCode}`);
  return {
    kind: refund.kind,
    number: refundReceiptNo(args.registerName, refund.receiptSeq),
    originalNumber: refund.originalReceiptNo,
    dateTime: fmt.format(new Date(refund.completedAt)).replace(",", ""),
    business: businessOf(header, withVat),
    reason: refund.reasonNote ? `${reason}: ${refund.reasonNote}` : reason,
    lines: items.map((l) => ({
      name: l.name,
      detail: l.serial ? [`S/N ${l.serial}`] : [],
      qty: l.qty,
      totalCents: l.grossCents,
      rateBp: l.rateBp,
      netCents: l.netCents,
      vatCents: l.vatCents,
    })),
    deposits: refund.lines
      .filter((l) => l.kind === "deposit")
      .map((l) => ({ name: l.name, cents: l.grossCents })),
    vat: (withVat ? totals.vatByRate : []).map((r) => ({
      rateBp: r.rateBp,
      netCents: r.net,
      vatCents: r.vat,
      grossCents: r.gross,
    })),
    totalCents: totals.total,
    creditCents: refund.creditCents,
    roundingCents: refund.roundingCents,
    payoutCents: totals.total - refund.creditCents + refund.roundingCents,
    legs: refund.legs.map((l) => ({
      label: l.label,
      method: l.method,
      cents: l.amountCents,
      tipCents: l.tipCents,
      ...(l.reference ? { reference: l.reference } : {}),
    })),
    footer: header.receiptFooter,
    code: refundCode(refund.id),
  };
}

/** The refund slip for a till roll: the same look as the receipt (`receiptText`). */
export function refundReceiptText(r: RefundReceipt, cols: 32 | 42 | 48): string[] {
  const w = rollWriter(cols);
  const minus = (cents: number) => `-${formatCents(cents)}`;
  writeBusiness(w, r.business);
  w.title(t(`refundReceipt.${r.kind}`));
  w.pair(`${t("refundReceipt.number")} ${r.number}`, r.dateTime);
  w.text(`${t("refundReceipt.original")} ${r.originalNumber}`);
  w.text(`${t("refundReceipt.reason")}: ${r.reason}`);
  w.rule();
  w.row(t("refundReceipt.returned").toUpperCase(), t("receipt.amount").toUpperCase(), {
    bold: true,
  });
  w.rule();
  for (const [i, l] of r.lines.entries()) {
    if (i > 0) w.gap();
    w.row(l.qty > 1 ? `${l.qty} x ${l.name}` : l.name, minus(l.totalCents), { bold: true });
    l.detail.forEach((d) => w.text(d, "  "));
  }
  r.deposits.forEach((d) => w.row(t("refundReceipt.deposit"), minus(d.cents)));
  w.space();
  w.total(t("refundReceipt.total"), minus(r.totalCents));
  w.space();
  if (r.creditCents > 0) w.row(t("refundReceipt.credit"), formatCents(r.creditCents));
  if (r.roundingCents !== 0) w.row(t("refundReceipt.rounding"), formatCents(-r.roundingCents));
  if (r.legs.length > 0) {
    w.bold(t("refundReceipt.refundedTo"));
    for (const l of r.legs) {
      w.row(l.label, formatCents(l.cents), { indent: "  " });
      if (l.tipCents > 0)
        w.row(t("refundReceipt.tip"), formatCents(l.tipCents), { indent: "    " });
      if (l.reference) w.text(`${t("receipt.reference")} ${l.reference}`, "    ");
    }
  }
  // VAT reversed at the original rates: the same rates the sale was rung up at.
  writeVat(w, cols, r.vat, "-");
  writeFooter(w, r.footer, r.code);
  return w.lines;
}
