import "server-only";
import { z } from "zod";
import { createSupabaseServerClient } from "@/lib/auth";
import { reportError } from "@/lib/errors";
import { t } from "@/lib/i18n";
import {
  REPORT_DEFS,
  buildTable,
  type CoversRow,
  type ReportId,
  type SerialRow,
  type SummaryRow,
  type TillRow,
} from "./registry";
import type { ReportParams } from "./params";
import type { ReportTable } from "./table";

/** The database stops a report at this many rows. */
export const ROW_LIMIT = 5000;

const n = z.coerce.number().int();
const summaryRow = z.object({
  day: z.string().nullable(),
  key: z.string(),
  label: z.string(),
  sales_count: n,
  qty: n,
  gross_cents: n,
  net_cents: n,
  vat_cents: n,
  discount_cents: n,
  tips_cents: n,
  refund_count: n,
  refund_qty: n,
  refund_gross_cents: n,
  refund_net_cents: n,
  refund_vat_cents: n,
});
const serialRow = z.object({
  serial: z.string(),
  name: z.string(),
  receipt_seq: n,
  register_name: z.string(),
  completed_at: z.string(),
  returned: z.boolean(),
});
const coversRow = z.object({ day: z.string(), tabs: n, covers: n, sales_cents: n });

const tillRow = z.object({
  register_id: z.uuid(),
  name: z.string(),
  sales_count: n,
  gross_cents: n,
  vat_cents: n,
  cash_cents: n,
  card_cents: n,
  other_cents: n,
  refund_count: n,
  refund_gross_cents: n,
});

/** A page waits this long at most for old days to be added up; the background job does the rest. */
const REFRESH_MS = 4_000;

/**
 * Brings the shop's summary of these days up to date with every sale that has reached the server,
 * so a figure is never minutes (or, while the host has put the app to sleep, hours) old. Call it
 * before reading. Each call to the database does one waiting day; usually there is none.
 * Failing must not take the page down: the figures are then as the last run left them.
 */
export async function refreshReports(
  orgId: string,
  range: { from: string; to: string },
): Promise<void> {
  const supabase = await createSupabaseServerClient();
  const until = Date.now() + REFRESH_MS;
  for (;;) {
    const { data, error } = await supabase.rpc("refresh_reports", {
      p_org: orgId,
      p_from: range.from,
      p_to: range.to,
    });
    if (error) {
      // PGRST202: the app can go live minutes before migration 0078 does.
      if (error.code !== "PGRST202") {
        await reportError(new Error(`refresh_reports failed: ${error.code}`), {
          source: "server",
          route: "refresh-reports",
        });
      }
      return;
    }
    if (data !== true || Date.now() > until) return;
  }
}

export type LoadedReport = { table: ReportTable; truncated: boolean };

/** Raw rows of one report for the signed-in manager (RLS and the role check apply). */
export async function loadRows(
  orgId: string,
  id: ReportId,
  p: ReportParams,
  locationId: string | null = null,
): Promise<{
  summary?: SummaryRow[];
  serials?: SerialRow[];
  covers?: CoversRow[];
  tills?: TillRow[];
}> {
  const supabase = await createSupabaseServerClient();
  const src = REPORT_DEFS[id].source;
  const fail = () => new Error("Could not load the report");
  if (src.from === "summary") {
    const { data, error } = await supabase.rpc("report_summary", {
      p_org: orgId,
      p_from: p.from,
      p_to: p.to,
      p_dim: src.dim,
      p_by_day: src.byDay,
      p_location: locationId,
    });
    if (error) throw fail();
    return { summary: z.array(summaryRow).parse(data) };
  }
  if (src.from === "serials") {
    const { data, error } = await supabase.rpc("report_serials", {
      p_org: orgId,
      p_from: p.from,
      p_to: p.to,
      p_search: p.q ?? null,
      p_limit: ROW_LIMIT,
    });
    if (error) throw fail();
    return { serials: z.array(serialRow).parse(data) };
  }
  if (src.from === "tills") {
    const { data, error } = await supabase.rpc("report_tills", {
      p_org: orgId,
      p_from: p.from,
      p_to: p.to,
    });
    if (error) throw fail();
    return { tills: z.array(tillRow).parse(data) };
  }
  const { data, error } = await supabase.rpc("report_covers", {
    p_org: orgId,
    p_from: p.from,
    p_to: p.to,
  });
  if (error) throw fail();
  return { covers: z.array(coversRow).parse(data) };
}

/** One report as the table the screen and every export print. */
export async function loadReport(
  orgId: string,
  id: ReportId,
  p: ReportParams,
  timeZone: string,
): Promise<LoadedReport> {
  if (REPORT_DEFS[id].source.from === "summary") await refreshReports(orgId, p);
  const rows = await loadRows(orgId, id, p);
  const count = (rows.summary ?? rows.serials ?? rows.covers ?? rows.tills ?? []).length;
  return {
    table: buildTable(
      id,
      rows,
      t(id === "sales-by-till" ? "reports.allTills" : "reports.total"),
      timeZone,
    ),
    truncated: count >= ROW_LIMIT,
  };
}

/**
 * Today's sales by till for the Sales page. Null when the database cannot answer (the app can go
 * live minutes before migration 0075 does): the page then leaves the panel out.
 */
export async function loadTillsToday(
  orgId: string,
  today: string,
  timeZone: string,
): Promise<ReportTable | null> {
  try {
    return (await loadReport(orgId, "sales-by-till", { from: today, to: today }, timeZone)).table;
  } catch (error) {
    await reportError(error, { source: "server", route: "sales-by-till" });
    return null;
  }
}
