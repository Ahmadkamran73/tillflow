import { t, type MessageKey } from "@/lib/i18n";
import { formatCents } from "@/lib/money";
import {
  businessLines,
  businessOf,
  formatShopDateTime,
  showsVat,
  type Business,
  type ReceiptHeader,
} from "@/lib/register/receipt";
import type { ShiftSummary } from "@/lib/register/shift";
import { wrapText } from "@/lib/register/ticket";
import { rateLabel, zNumber, type ShiftReport } from "./shift-report";

/**
 * The X- or Z-report as one document, whoever prints it: the till (its own stored totals), the back
 * office and the owners' email (the server's figures). The same sections, in the same order, with
 * the same words. Nothing is recalculated here; only stored amounts are laid out.
 */
export type ShiftDocument = {
  title: string;
  business: Business;
  /** The lines under the title: till and Z number, opened, closed. */
  facts: string[];
  sections: ShiftSection[];
  notes: string[];
};
export type ShiftSection = {
  title: string;
  rows: [label: string, value: string][];
  tables: { title: string; head: string[]; rows: string[][] }[];
};

type Drawer = ShiftReport["drawer"];
/** What is printed of the server's report (the email job reads only these fields). */
type PrintedReport = Omit<ShiftReport, "tenders" | "refunds" | "refund_tenders"> & {
  tenders: Omit<ShiftReport["tenders"][number], "method">[];
  refunds: Pick<ShiftReport["refunds"], "count" | "amount_cents" | "credit_cents">;
  refund_tenders: Omit<ShiftReport["refund_tenders"][number], "method">[];
};
type Counted = { countedCents: number; overShortCents: number };

const m = formatCents;
const out = (c: number) => (c ? `-${m(c)}` : m(0));

const overShort = (c: number) =>
  c === 0
    ? t("shifts.balanced")
    : t(c > 0 ? "shifts.over" : "shifts.short", { amount: m(Math.abs(c)) });

const factsOf = (till: string, timezone: string, openedAt?: string, closedAt?: string) => [
  till,
  ...(openedAt
    ? [`${t("shift.openedAt")} ${formatShopDateTime(new Date(openedAt), timezone)}`]
    : []),
  ...(closedAt
    ? [`${t("shift.closedAt")} ${formatShopDateTime(new Date(closedAt), timezone)}`]
    : []),
];

const drawerSection = (d: Drawer, counted?: Counted): ShiftSection => ({
  title: t("shifts.report.drawer"),
  rows: [
    [t("shifts.report.float"), m(d.float_cents)],
    [t("shifts.report.cashSales"), m(d.cash_sales_cents)],
    [t("shifts.report.cashIn"), m(d.cash_in_cents)],
    [t("shifts.report.cashOut"), out(d.cash_out_cents)],
    [t("shifts.report.cashRefunds"), out(d.cash_refunds_cents)],
    [t("shifts.report.expected"), m(d.expected_cents)],
    ...(counted
      ? ([
          [t("shifts.report.counted"), m(counted.countedCents)],
          [t("shifts.report.overShort"), overShort(counted.overShortCents)],
        ] as [string, string][])
      : []),
  ],
  tables: [],
});

/** From the server's report: a stored Z, or the live figures of an open shift. */
export function serverShiftDocument(args: {
  report: PrintedReport;
  header: ReceiptHeader;
  tillName: string;
  openedAt?: string;
}): ShiftDocument {
  const { report: r, header } = args;
  const rates = (title: string, rows: ShiftReport["vat_by_rate"]) => ({
    title,
    head: [
      t("shifts.report.rate"),
      t("shifts.report.net"),
      t("shifts.report.vatCol"),
      t("shifts.report.gross"),
    ],
    rows: rows.map((x) => [rateLabel(x.rate_bp), m(x.net_cents), m(x.vat_cents), m(x.gross_cents)]),
  });
  const tenders = (
    title: string,
    rows: { label: string; n: number; amount_cents: number; tip_cents: number }[],
  ) => ({
    title,
    head: [
      t("shifts.report.type"),
      t("shifts.report.number"),
      t("shifts.report.amount"),
      t("shifts.report.tipsCol"),
    ],
    rows: rows.map((x) => [x.label, String(x.n), m(x.amount_cents), m(x.tip_cents)]),
  });
  const flags = (r.review_flags ?? []).map((f) => t(`shifts.flag.${f}` as MessageKey));
  return {
    title: t("shift.reportTitle", { kind: r.closed ? "Z" : "X" }),
    business: businessOf(
      header,
      showsVat(
        header,
        r.vat_by_rate.map((v) => ({ rateBp: v.rate_bp })),
      ),
    ),
    facts: factsOf(
      r.closed ? `${args.tillName} · ${zNumber(r.z_seq ?? 0)}` : args.tillName,
      header.timezone,
      args.openedAt,
      r.closed_at,
    ),
    sections: [
      {
        title: t("shifts.report.sales"),
        rows: [
          [t("shifts.report.count"), String(r.sales.count)],
          [t("shifts.report.total"), m(r.sales.amount_due_cents)],
          [t("shifts.report.vat"), m(r.sales.vat_cents)],
          [t("shifts.report.nonVat"), m(r.sales.non_vat_cents)],
          [t("shifts.report.discounts"), m(r.sales.discount_cents)],
          [t("shifts.report.rounding"), m(r.sales.rounding_cents)],
          [t("shifts.report.tips"), m(r.tips_cents)],
        ],
        tables: [
          rates(t("shifts.report.vatByRate"), r.vat_by_rate),
          tenders(
            t("shifts.report.tenders"),
            r.tenders.map((x) => ({ ...x, n: x.payments })),
          ),
        ],
      },
      {
        title: t("shifts.report.refunds"),
        rows: [
          [t("shifts.report.refundCount"), String(r.refunds.count)],
          [t("shifts.report.refundTotal"), m(r.refunds.amount_cents)],
          [t("shifts.report.credit"), m(r.refunds.credit_cents)],
        ],
        tables: [
          rates(t("shifts.report.refundVat"), r.refund_vat_by_rate),
          tenders(
            t("shifts.report.refundTenders"),
            r.refund_tenders.map((x) => ({ ...x, n: x.refunds })),
          ),
        ],
      },
      drawerSection(
        r.drawer,
        r.closed
          ? { countedCents: r.counted_cents ?? 0, overShortCents: r.over_short_cents ?? 0 }
          : undefined,
      ),
    ],
    notes: flags.length
      ? [`${t("shifts.report.checkTitle")}: ${flags.join("; ")}. ${t("shifts.report.checkBody")}`]
      : [],
  };
}

/**
 * From the till's own stored totals (`summariseShift`), so it prints offline. It has no VAT by rate,
 * discounts or rounding: those are only in the server's report.
 */
export function tillShiftDocument(args: {
  kind: "X" | "Z";
  header: ReceiptHeader;
  tillName: string;
  openedAt: string;
  closedAt?: string;
  summary: ShiftSummary;
  countedCents?: number;
  overShortCents?: number;
}): ShiftDocument {
  const { header, summary: s } = args;
  const head = [t("shifts.report.type"), t("shifts.report.amount")];
  return {
    title: t("shift.reportTitle", { kind: args.kind }),
    business: businessOf(header, header.vatRegistered !== false || s.vatCents > 0),
    facts: factsOf(args.tillName, header.timezone, args.openedAt, args.closedAt),
    sections: [
      {
        title: t("shifts.report.sales"),
        rows: [
          [t("shifts.report.count"), String(s.saleCount)],
          [t("shifts.report.total"), m(s.salesCents)],
          [t("shifts.report.vat"), m(s.vatCents)],
          [t("shifts.report.tips"), m(s.tipsCents)],
        ],
        tables: [
          {
            title: t("shifts.report.tenders"),
            head,
            rows: [
              [t("shift.cashSales"), m(s.cashSalesCents)],
              [t("shift.cardSales"), m(s.cardSalesCents)],
              ...(s.chequeSalesCents ? [[t("shift.chequeSales"), m(s.chequeSalesCents)]] : []),
            ],
          },
        ],
      },
      {
        title: t("shifts.report.refunds"),
        rows: [
          [t("shifts.report.refundCount"), String(s.refundCount)],
          [t("shifts.report.refundTotal"), m(s.refundCents)],
        ],
        tables: [
          {
            title: t("shifts.report.refundTenders"),
            head,
            rows: [
              [t("shift.cashRefunds"), m(s.cashRefundsCents)],
              [t("shift.cardRefunds"), m(s.cardRefundsCents)],
              ...(s.chequeRefundsCents
                ? [[t("shift.chequeRefunds"), m(s.chequeRefundsCents)]]
                : []),
            ],
          },
        ],
      },
      drawerSection(
        {
          float_cents: s.floatCents,
          cash_sales_cents: s.cashSalesCents,
          cash_in_cents: s.cashInCents,
          cash_out_cents: s.cashOutCents,
          cash_refunds_cents: s.cashRefundsCents,
          expected_cents: s.expectedCents,
        },
        args.countedCents !== undefined && args.overShortCents !== undefined
          ? { countedCents: args.countedCents, overShortCents: args.overShortCents }
          : undefined,
      ),
    ],
    notes: [
      ...(s.rejectedCount > 0 ? [t("shift.waiting", { count: s.rejectedCount })] : []),
      ...(args.kind === "Z" ? [t("shift.zNumberLater")] : []),
    ],
  };
}

/** The document as text lines, for a till roll and for the email. */
export function shiftDocumentText(d: ShiftDocument, cols: number): string[] {
  const rule = "-".repeat(cols);
  // The figure stays whole at the right edge; a long label wraps in front of it.
  const row = (label: string, value: string) => {
    const lines = wrapText(label, cols - value.trimStart().length - 1);
    const last = lines.pop() ?? "";
    return [...lines, last + value.trimStart().padStart(cols - last.length)];
  };
  const tableRow = (cells: string[]) => {
    const [label = "", ...figures] = cells;
    if (figures.length === 1) return row(label, figures[0]!);
    const right = figures.map((f) => f.padStart(11)).join("");
    const lines = wrapText(label, cols - right.length);
    const last = lines.pop() ?? "";
    return [...lines, last.padEnd(cols - right.length) + right];
  };
  return [
    ...businessLines(d.business, cols),
    d.title.toUpperCase(),
    ...d.facts.flatMap((f) => wrapText(f, cols)),
    ...d.sections.flatMap((s) => [
      rule,
      s.title.toUpperCase(),
      ...s.rows.flatMap(([label, value]) => row(label, value)),
      ...s.tables.flatMap((x) => [
        "",
        ...wrapText(x.title, cols),
        ...(x.rows.length === 0
          ? [t("shifts.report.none")]
          : [...(x.head.length > 2 ? tableRow(x.head) : []), ...x.rows.flatMap(tableRow)]),
      ]),
    ]),
    ...d.notes.flatMap((n) => [rule, ...wrapText(n, cols)]),
  ];
}
