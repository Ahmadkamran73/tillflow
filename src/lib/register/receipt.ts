import type { ReceiptOptions } from "@/config/business-type-presets";
import { t } from "@/lib/i18n";
import { formatCents, lineDiscountOf, localDate, settleTenders } from "@/lib/money";
import {
  lineTotal,
  serviceChargeName,
  serviceLinesOf,
  unitWithModifiers,
  type PricedCart,
} from "./cart";
import type { ReceiptSale } from "./db";
import { BARCODE_MARK } from "./print/escpos";
import { receiptNo } from "./sale";
import { saleCode } from "./sale-code";

export type ReceiptHeader = {
  name: string;
  legalName: string | null;
  vatNumber: string | null;
  address: string | null;
  eircode: string | null;
  receiptFooter: string | null;
  timezone: string;
  /** False on a day the shop was not registered for VAT: a document of that day shows no VAT. */
  vatRegistered?: boolean;
};

/** The address as printed, one entry per line. */
export const addressLines = (h: Pick<ReceiptHeader, "address" | "eircode">) =>
  [...(h.address ?? "").split("\n"), h.eircode ?? ""].map((s) => s.trim()).filter(Boolean);

/** Centred text, wrapped at spaces so a long address is never cut off. */
export function centred(text: string, cols: number): string[] {
  const rows: string[] = [];
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const last = rows.at(-1);
    if (last !== undefined && last.length + 1 + word.length <= cols)
      rows[rows.length - 1] = `${last} ${word}`;
    else rows.push(...(word.match(new RegExp(`.{1,${cols}}`, "g")) ?? []));
  }
  return rows.map((r) => r.padStart((cols + r.length) >> 1));
}

/** The shop as printed at the top of every document. */
export type Business = { name: string; vatNumber: string | null; address: string[] };

export const businessOf = (header: ReceiptHeader, withVat: boolean): Business => ({
  name: header.legalName || header.name,
  vatNumber: withVat ? header.vatNumber : null,
  address: addressLines(header),
});

/** The same header on a till roll: name, address and VAT number, centred, then a rule. */
export const businessLines = (b: Business, cols: number): string[] => [
  ...[
    b.name,
    ...b.address,
    ...(b.vatNumber ? [`${t("receipt.vatNo")} ${b.vatNumber}`] : []),
  ].flatMap((s) => centred(s, cols)),
  "-".repeat(cols),
];

/** Leaves VAT off a document of an unregistered shop; one that did charge VAT always shows it. */
export const showsVat = (header: ReceiptHeader, rates: readonly { rateBp: number }[]) =>
  header.vatRegistered !== false || rates.some((r) => r.rateBp > 0);

export type Receipt = {
  kind: "receipt" | "vat_invoice";
  takeAway: boolean;
  /** Cafes: the name the order is called by; device-only. */
  orderName?: string;
  number: string;
  /** Shop-local, e.g. "05/10/2026 14:32". */
  dateTime: string;
  business: Business;
  lines: {
    name: string;
    detail: string[];
    qty: number;
    unitCents: number;
    totalCents: number;
    /** Line and basket discount taken off this line; 0 when none. */
    discountCents: number;
    rateBp: number;
    netCents: number;
    vatCents: number;
    /** "DD/MM/YYYY", electronics only. */
    warrantyEnds?: string;
  }[];
  deposits: { name: string; cents: number }[];
  /** By rate; empty when the shop is not registered for VAT, and then no VAT is printed at all. */
  vat: { rateBp: number; netCents: number; vatCents: number; grossCents: number }[];
  totalCents: number;
  roundingCents: number;
  dueCents: number;
  /** One per payment: cash shows what was handed over; card what it settled. */
  payments: {
    label: string;
    method: "cash" | "card" | "cheque" | "exchange" | "voucher";
    cents: number;
    /** Card tip, outside the total. */
    tipCents: number;
    /** Terminal receipt reference the cashier typed; never a card number. */
    reference?: string;
  }[];
  changeCents: number;
  footer: string | null;
  /** The sale's code, printed as a barcode so a refund can find the sale by scanning it. */
  code?: string;
  customer?: { name: string; address: string; vatNumber: string };
};

/** Adds whole months to a `YYYY-MM-DD` date, clamping to the month end (31 Jan + 1 → 28/29 Feb). */
export function addMonths(date: string, months: number): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const idx = y * 12 + (m - 1) + months;
  const ny = Math.floor(idx / 12);
  const nm = (idx % 12) + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${ny}-${p(nm)}-${p(Math.min(d, last))}`;
}

/** Shop-local date and time as printed, e.g. "05/10/2026 14:32". */
export const formatShopDateTime = (when: Date, timeZone: string) =>
  new Intl.DateTimeFormat("en-IE", {
    timeZone,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  })
    .format(when)
    .replace(",", "");

const ddmmyyyy = (iso: string) => iso.split("-").reverse().join("/");

/**
 * Everything printed on a receipt or VAT invoice. All amounts are taken from the money library's
 * basket (`priced`); nothing is recalculated here.
 */
export function buildReceipt(args: {
  sale: ReceiptSale;
  priced: PricedCart;
  registerName: string;
  header: ReceiptHeader;
  options: ReceiptOptions;
  asInvoice?: boolean;
}): Receipt {
  const { sale, priced, header, options } = args;
  const { basket } = priced;
  // `priced` has no cash rounding; it applies to the cash share of the payments only.
  const settlement = settleTenders(
    basket.total,
    sale.tenders.map((t) => ({ method: t.method, amount: t.amountCents, tip: t.tipCents })),
    { roundCash: sale.roundCash ?? true },
  );
  if (!settlement.ok) throw new RangeError(`payments do not settle the sale: ${settlement.error}`);
  const when = new Date(sale.completedAt);
  const saleDay = localDate(when, header.timezone);
  const withVat = showsVat(header, basket.vatByRate);
  const isInvoice = !!args.asInvoice && !!sale.invoice && withVat;

  const itemLines = sale.cart.lines.map((l, i) => {
    const at = priced.itemIndex[i]!;
    const v = basket.vatLines.find((x) => x.index === at)!;
    return {
      name: l.name,
      detail: [...l.modifiers.map((m) => m.name), ...(l.serial ? [`S/N ${l.serial}`] : [])],
      qty: l.qty,
      unitCents: unitWithModifiers(l),
      totalCents: lineTotal(priced, at),
      discountCents: lineDiscountOf(unitWithModifiers(l), l.qty, lineTotal(priced, at)),
      rateBp: v.rateBp,
      netCents: v.net,
      vatCents: v.vat,
      ...(options.warrantyEndDate && l.warrantyMonths
        ? { warrantyEnds: ddmmyyyy(addMonths(saleDay, l.warrantyMonths)) }
        : {}),
    };
  });
  // The service charge prints as its own line, one per VAT rate, after the items (the sale stores it
  // per item so refunds can pair it with them; the receipt adds the items of one rate together).
  const serviceByRate = new Map<number, { gross: number; net: number; vat: number }>();
  for (const v of serviceLinesOf(priced)) {
    const r = serviceByRate.get(v.rateBp) ?? { gross: 0, net: 0, vat: 0 };
    r.gross += v.gross;
    r.net += v.net;
    r.vat += v.vat;
    serviceByRate.set(v.rateBp, r);
  }
  const lines = [
    ...itemLines,
    ...[...serviceByRate]
      .sort((x, y) => y[0] - x[0])
      .map(([rateBp, r]) => ({
        name: serviceChargeName(sale.cart.serviceBp ?? 0),
        detail: [] as string[],
        qty: 1,
        unitCents: r.gross,
        totalCents: r.gross,
        discountCents: 0,
        rateBp,
        netCents: r.net,
        vatCents: r.vat,
      })),
  ];
  const deposits = sale.cart.lines.flatMap((l, i) => {
    const d = basket.nonVatLines.find((x) => x.index === priced.itemIndex[i]! + 1);
    return l.depositCents > 0 && d ? [{ name: l.name, cents: d.gross }] : [];
  });

  return {
    kind: isInvoice ? "vat_invoice" : "receipt",
    takeAway: sale.cart.mode === "take_away",
    ...(sale.cart.orderName ? { orderName: sale.cart.orderName } : {}),
    number: receiptNo(args.registerName, sale.receiptSeq),
    dateTime: formatShopDateTime(when, header.timezone),
    business: businessOf(header, withVat),
    lines,
    deposits,
    vat: (withVat ? basket.vatByRate : []).map((r) => ({
      rateBp: r.rateBp,
      netCents: r.net,
      vatCents: r.vat,
      grossCents: r.gross,
    })),
    totalCents: basket.total,
    roundingCents: settlement.rounding,
    dueCents: settlement.amountDue,
    payments: sale.tenders.map((t) => ({
      label: t.label,
      method: t.method,
      cents: t.amountCents,
      tipCents: t.tipCents,
      ...(t.reference ? { reference: t.reference } : {}),
    })),
    changeCents: settlement.change,
    footer: header.receiptFooter,
    code: saleCode(sale.id),
    ...(isInvoice ? { customer: sale.invoice } : {}),
  };
}

/**
 * Gift receipt: what was bought, with no price, VAT, payment or code that could be used to
 * refund it. Built from the same receipt data, so nothing is recalculated.
 */
export function giftReceiptText(r: Receipt, cols: 32 | 42 | 48, labels: ReceiptLabels): string[] {
  // No VAT number: nothing on a gift receipt says anything about money.
  const out = businessLines({ ...r.business, vatNumber: null }, cols);
  const rule = () => out.push("-".repeat(cols));
  out.push(labels.giftReceipt.toUpperCase());
  out.push(`${labels.receiptNo} ${r.number}`);
  out.push(r.dateTime);
  rule();
  for (const l of r.lines) {
    out.push((l.qty > 1 ? `${l.qty} x ${l.name}` : l.name).slice(0, cols));
    l.detail.filter((d) => !d.startsWith("S/N ")).forEach((d) => out.push(`  ${d}`.slice(0, cols)));
    if (l.warrantyEnds) out.push(`  ${labels.warrantyUntil} ${l.warrantyEnds}`.slice(0, cols));
  }
  rule();
  out.push(labels.giftNote.slice(0, cols));
  return out;
}

export const ratePercent = (bp: number) => `${bp / 100}%`; // display only

/** Plain-text receipt, one string per printed line, none longer than `cols`. */
export function receiptText(r: Receipt, cols: 32 | 42 | 48, labels: ReceiptLabels): string[] {
  const out: string[] = [];
  const wrap = (s: string, indent = "") => {
    const words = s.split(/\s+/);
    let cur = "";
    for (const w of words) {
      const next = cur ? `${cur} ${w}` : indent + w;
      if (next.length > cols && cur) {
        out.push(cur);
        cur = indent + w;
      } else cur = next;
      while (cur.length > cols) {
        out.push(cur.slice(0, cols));
        cur = indent + cur.slice(cols);
      }
    }
    if (cur) out.push(cur);
  };
  const row = (left: string, right: string) => {
    const room = cols - right.length - 1;
    out.push(`${left.length > room ? left.slice(0, room) : left.padEnd(room)} ${right}`);
  };
  const rule = () => out.push("-".repeat(cols));

  out.push(...businessLines(r.business, cols));
  if (r.kind === "vat_invoice") out.push(labels.vatInvoice.toUpperCase());
  out.push(`${labels.receiptNo} ${r.number}`);
  out.push(r.dateTime);
  if (r.takeAway) out.push(labels.takeAway);
  if (r.orderName) wrap(`${labels.orderName}: ${r.orderName}`);
  if (r.customer) {
    rule();
    wrap(r.customer.name);
    wrap(r.customer.address);
    out.push(`${labels.customerVat} ${r.customer.vatNumber}`);
  }
  rule();
  for (const l of r.lines) {
    row(l.qty > 1 ? `${l.qty} x ${l.name}` : l.name, formatCents(l.totalCents));
    if (l.qty > 1) wrap(`@ ${formatCents(l.unitCents)}`, "  ");
    l.detail.forEach((d) => wrap(d, "  "));
    if (l.discountCents > 0) wrap(`${labels.discount} -${formatCents(l.discountCents)}`, "  ");
    if (r.kind === "vat_invoice")
      wrap(
        `${labels.net} ${formatCents(l.netCents)} ${labels.vat} ${ratePercent(l.rateBp)} ${formatCents(l.vatCents)}`,
        "  ",
      );
    if (l.warrantyEnds) wrap(`${labels.warrantyUntil} ${l.warrantyEnds}`, "  ");
  }
  r.deposits.forEach((d) => row(labels.deposit, formatCents(d.cents)));
  rule();
  if (r.roundingCents !== 0) {
    row(labels.subtotal, formatCents(r.totalCents));
    row(labels.rounding, formatCents(r.roundingCents));
  }
  row(labels.total.toUpperCase(), formatCents(r.dueCents));
  for (const p of r.payments) {
    row(p.label, formatCents(p.cents));
    if (p.tipCents > 0) row(`  ${labels.tip}`, formatCents(p.tipCents));
    if (p.reference) wrap(`${labels.reference} ${p.reference}`, "  ");
  }
  if (r.changeCents > 0) row(labels.change, formatCents(r.changeCents));
  if (r.vat.length > 0) rule();
  for (const v of r.vat)
    row(
      `${labels.vat} ${ratePercent(v.rateBp)} (${labels.net} ${formatCents(v.netCents)})`,
      formatCents(v.vatCents),
    );
  if (r.footer) {
    rule();
    r.footer.split("\n").forEach((f) => wrap(f));
  }
  if (r.code) out.push(BARCODE_MARK + r.code);
  return out;
}

export type ReceiptLabels = {
  vatInvoice: string;
  receiptNo: string;
  customerVat: string;
  net: string;
  vat: string;
  warrantyUntil: string;
  deposit: string;
  subtotal: string;
  rounding: string;
  total: string;
  tip: string;
  reference: string;
  change: string;
  takeAway: string;
  orderName: string;
  discount: string;
  giftReceipt: string;
  giftNote: string;
};

export const receiptLabels = (): ReceiptLabels => ({
  vatInvoice: t("receipt.vatInvoice"),
  receiptNo: t("receipt.receiptNo"),
  customerVat: t("receipt.customerVat"),
  net: t("receipt.net"),
  vat: t("receipt.vat"),
  warrantyUntil: t("receipt.warrantyUntil"),
  deposit: t("receipt.deposit"),
  subtotal: t("receipt.subtotal"),
  rounding: t("receipt.rounding"),
  total: t("receipt.total"),
  tip: t("receipt.tip"),
  reference: t("receipt.reference"),
  change: t("receipt.change"),
  takeAway: t("receipt.takeAway"),
  orderName: t("receipt.orderName"),
  discount: t("receipt.discount"),
  giftReceipt: t("receipt.giftReceipt"),
  giftNote: t("receipt.giftNote"),
});
