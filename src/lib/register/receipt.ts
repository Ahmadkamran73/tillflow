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
import { rollWriter, type RollWriter } from "./print/layout";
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

/** The shop as printed at the top of every document. */
export type Business = { name: string; vatNumber: string | null; address: string[] };

export const businessOf = (header: ReceiptHeader, withVat: boolean): Business => ({
  name: header.legalName || header.name,
  vatNumber: withVat ? header.vatNumber : null,
  address: addressLines(header),
});

/** The same header on a till roll: the name large, then address and VAT number, all centred. */
export function writeBusiness(w: RollWriter, b: Business) {
  w.shop(b.name);
  b.address.forEach((a) => w.centre(a));
  if (b.vatNumber) w.centre(`${t("receipt.vatNo")} ${b.vatNumber}`);
}

/** VAT by rate on a till roll. `sign` is "-" on a refund: the VAT is given back. */
export function writeVat(w: RollWriter, cols: number, rows: Receipt["vat"], sign: "" | "-" = "") {
  if (rows.length === 0) return;
  w.rule();
  const m = (cents: number) => sign + formatCents(cents);
  if (cols > 32)
    w.table(
      [t("receipt.vatRate"), t("receipt.netCol"), t("receipt.vat"), t("receipt.grossCol")],
      rows.map((v) => [
        `${t("receipt.vat")} ${ratePercent(v.rateBp)}`,
        m(v.netCents),
        m(v.vatCents),
        m(v.grossCents),
      ]),
    );
  // A 58 mm roll has no room for four columns.
  else
    for (const v of rows)
      w.row(
        `${t("receipt.vat")} ${ratePercent(v.rateBp)} (${t("receipt.net")} ${m(v.netCents)})`,
        m(v.vatCents),
      );
}

/** The shop's own message and the barcode that finds the sale or refund again. */
export function writeFooter(w: RollWriter, footer: string | null, code?: string) {
  if (footer) {
    w.rule();
    footer.split("\n").forEach((f, i) => w.centre(f, { bold: i === 0 }));
  }
  if (code) {
    w.space();
    w.barcode(code);
  }
}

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
  /** Without an id (an emailed receipt) there is no barcode: a mail has nothing to scan. */
  sale: Omit<ReceiptSale, "id"> & { id?: string };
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
    ...(sale.id ? { code: saleCode(sale.id) } : {}),
    ...(isInvoice ? { customer: sale.invoice } : {}),
  };
}

/**
 * Gift receipt: what was bought, with no price, VAT, payment or code that could be used to
 * refund it. Built from the same receipt data, so nothing is recalculated.
 */
export function giftReceiptText(r: Receipt, cols: 32 | 42 | 48, labels: ReceiptLabels): string[] {
  const w = rollWriter(cols);
  // No VAT number: nothing on a gift receipt says anything about money.
  writeBusiness(w, { ...r.business, vatNumber: null });
  w.title(labels.giftReceipt);
  w.pair(`${labels.receiptNo} ${r.number}`, r.dateTime);
  w.rule();
  for (const l of r.lines) {
    w.bold(l.qty > 1 ? `${l.qty} x ${l.name}` : l.name);
    l.detail.filter((d) => !d.startsWith("S/N ")).forEach((d) => w.text(d, "  "));
    if (l.warrantyEnds) w.text(`${labels.warrantyUntil} ${l.warrantyEnds}`, "  ");
  }
  w.rule();
  w.centre(labels.giftNote);
  return w.lines;
}

export const ratePercent = (bp: number) => `${bp / 100}%`; // display only

/** The receipt for a till roll, one string per printed line (some with a style, see `rollWriter`). */
export function receiptText(r: Receipt, cols: 32 | 42 | 48, labels: ReceiptLabels): string[] {
  const w = rollWriter(cols);
  const invoice = r.kind === "vat_invoice";
  writeBusiness(w, r.business);
  w.title(invoice ? labels.vatInvoice : labels.title);
  w.pair(`${labels.receiptNo} ${r.number}`, r.dateTime);
  if (r.takeAway) w.bold(labels.takeAway);
  if (r.orderName) w.bold(`${labels.orderName}: ${r.orderName}`);
  if (r.customer) {
    w.rule();
    w.bold(labels.billTo);
    w.text(r.customer.name);
    r.customer.address.split("\n").forEach((a) => w.text(a));
    w.text(`${labels.customerVat} ${r.customer.vatNumber}`);
  }
  w.rule();
  w.row(labels.item.toUpperCase(), labels.amount.toUpperCase(), { bold: true });
  w.rule();
  for (const [i, l] of r.lines.entries()) {
    if (i > 0) w.gap();
    w.row(l.name, formatCents(l.totalCents), { bold: true });
    if (l.qty > 1) w.text(`${l.qty} x ${formatCents(l.unitCents)}`, "  ");
    l.detail.forEach((d) => w.text(d, "  "));
    if (l.discountCents > 0) w.text(`${labels.discount} -${formatCents(l.discountCents)}`, "  ");
    if (invoice)
      w.text(
        `${labels.net} ${formatCents(l.netCents)} ${labels.vat} ${ratePercent(l.rateBp)} ${formatCents(l.vatCents)}`,
        "  ",
      );
    if (l.warrantyEnds) w.text(`${labels.warrantyUntil} ${l.warrantyEnds}`, "  ");
  }
  r.deposits.forEach((d) => w.row(labels.deposit, formatCents(d.cents)));
  if (r.roundingCents !== 0) {
    w.rule();
    w.row(labels.subtotal, formatCents(r.totalCents));
    w.row(labels.rounding, formatCents(r.roundingCents));
  }
  w.space();
  w.total(labels.total, formatCents(r.dueCents));
  w.space();
  for (const p of r.payments) {
    w.row(p.label, formatCents(p.cents));
    if (p.tipCents > 0) w.row(labels.tip, formatCents(p.tipCents), { indent: "  " });
    if (p.reference) w.text(`${labels.reference} ${p.reference}`, "  ");
  }
  if (r.changeCents > 0) w.row(labels.change, formatCents(r.changeCents), { bold: true });
  writeVat(w, cols, r.vat);
  writeFooter(w, r.footer, r.code);
  return w.lines;
}

export type ReceiptLabels = {
  title: string;
  billTo: string;
  item: string;
  amount: string;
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
  title: t("receipt.title"),
  billTo: t("receipt.billTo"),
  item: t("receipt.item"),
  amount: t("receipt.amount"),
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
