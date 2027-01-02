import "server-only";
import type { BusinessType, DashboardTile } from "@/config/business-type-presets";
import { comparedWith } from "./params";
import { loadRows, refreshReports } from "./data";
import type { SummaryRow } from "./registry";

export type DayFigures = {
  takingsCents: number;
  transactions: number;
  vatCents: number;
  tipsCents: number;
};
export type TopRow = { label: string; qty: number; grossCents: number };

export type DashboardData = {
  now: DayFigures;
  before: DayFigures;
  /** The period `before` covers, and how many days that is. */
  compared: { from: string; to: string; days: number };
  top: TopRow[];
  hours: { hour: string; grossCents: number; sales: number }[];
  brands: TopRow[];
  sizes: TopRow[];
  serialsSold: number;
  covers: { covers: number; spendPerCoverBase: number } | null;
  /** True when no sale or refund was recorded in the period. */
  quiet: boolean;
};

const sum = (rows: SummaryRow[] | undefined): DayFigures => {
  const total = { takingsCents: 0, transactions: 0, vatCents: 0, tipsCents: 0 };
  // Sales less refunds, all from stored cents.
  for (const r of rows ?? []) {
    total.takingsCents += r.gross_cents - r.refund_gross_cents;
    total.transactions += r.sales_count;
    total.vatCents += r.vat_cents - r.refund_vat_cents;
    total.tipsCents += r.tips_cents;
  }
  return total;
};

const top = (rows: SummaryRow[] | undefined, n = 5): TopRow[] =>
  [...(rows ?? [])]
    .filter((r) => r.gross_cents > 0)
    .sort((a, b) => b.gross_cents - a.gross_cents || a.label.localeCompare(b.label))
    .slice(0, n)
    .map((r) => ({ label: r.label, qty: r.qty, grossCents: r.gross_cents }));

/**
 * What the dashboard shows for a range of shop-local days, read from the pre-aggregated summary
 * (brought up to date first) and never from the raw sales: the figures against the period before,
 * the best sellers, and the tiles the shop's business type asks for.
 */
export async function loadDashboard(
  orgId: string,
  range: { from: string; to: string },
  type: BusinessType,
  tiles: readonly DashboardTile[],
): Promise<DashboardData> {
  const p = { from: range.from, to: range.to };
  const compared = comparedWith(p.from, p.to);
  await refreshReports(orgId, { from: compared.from, to: p.to });
  const want = (t: DashboardTile) => tiles.includes(t);

  const [days, beforeDays, products, hours, brands, sizes, serials, covers] = await Promise.all([
    loadRows(orgId, "sales-by-day", p),
    loadRows(orgId, "sales-by-day", { from: compared.from, to: compared.to }),
    want("fastestMovers") ? loadRows(orgId, "sales-by-product", p) : null,
    want("salesByHour") ? loadRows(orgId, "sales-by-hour", p) : null,
    want("salesByBrand") ? loadRows(orgId, "sales-by-brand", p) : null,
    want("salesBySizeColour") ? loadRows(orgId, "sales-by-size-colour", p) : null,
    want("serialsSold") ? loadRows(orgId, "serials", p) : null,
    type === "restaurant" && (want("covers") || want("spendPerCover"))
      ? loadRows(orgId, "covers", p)
      : null,
  ]);

  const coverRows = covers?.covers ?? [];
  return {
    now: sum(days.summary),
    before: sum(beforeDays.summary),
    compared,
    top: top(products?.summary),
    hours: (hours?.summary ?? [])
      .map((r) => ({ hour: r.label, grossCents: r.gross_cents, sales: r.sales_count }))
      .sort((a, b) => b.grossCents - a.grossCents)
      .slice(0, 3),
    brands: top(brands?.summary),
    sizes: top(sizes?.summary),
    serialsSold: serials?.serials?.length ?? 0,
    covers: coverRows.length
      ? {
          covers: coverRows.reduce((n, r) => n + r.covers, 0),
          spendPerCoverBase: coverRows.reduce((n, r) => n + r.sales_cents, 0),
        }
      : null,
    quiet: (days.summary ?? []).length === 0,
  };
}
