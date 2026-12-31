import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ShiftReportDocument } from "@/components/receipt/shift-document";
import { createSupabaseServerClient, requireRole } from "@/lib/auth";
import { getDocumentHeader } from "@/lib/document-header";
import { t } from "@/lib/i18n";
import { serverShiftDocument } from "@/lib/shift-document";
import { zNumber, type ShiftReport } from "@/lib/shift-report";
import { PrintButton } from "./print-button";

export const metadata: Metadata = { title: `${t("shifts.title")} · ${t("app.name")}` };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The X-report of an open shift (live) or the stored Z-report of a closed one. */
export default async function ShiftReportPage({
  params,
}: {
  params: Promise<{ orgId: string; shiftId: string }>;
}) {
  const { orgId, shiftId } = await params;
  await requireRole(["owner", "manager"], orgId);
  if (!UUID.test(shiftId)) notFound();

  const supabase = await createSupabaseServerClient();
  const [report, shift, registers] = await Promise.all([
    supabase.rpc("get_shift_report", { p_org: orgId, p_shift: shiftId }),
    supabase
      .from("shifts")
      .select("register_id, opened_at")
      .eq("org_id", orgId)
      .eq("id", shiftId)
      .maybeSingle(),
    supabase.from("registers").select("id, name").eq("org_id", orgId),
  ]);
  if (report.error || shift.error || registers.error) throw new Error("Could not load the report");
  const r = report.data as ShiftReport | null;
  const sh = shift.data;
  if (!r || !sh) notFound();
  const till =
    (registers.data ?? []).find((x) => x.id === sh.register_id)?.name ?? t("shifts.tillFallback");
  const doc = await getDocumentHeader(orgId, r.closed_at ? new Date(r.closed_at) : new Date());
  if (!doc) notFound();
  const printed = serverShiftDocument({
    report: r,
    header: doc.header,
    tillName: till as string,
    openedAt: sh.opened_at as string,
  });

  return (
    <section className="flex max-w-3xl flex-col gap-4">
      <div className="flex flex-wrap items-center gap-4">
        <Link href={`/o/${orgId}/shifts`} className="inline-flex min-h-12 items-center underline">
          {t("shifts.report.back")}
        </Link>
        <PrintButton />
      </div>
      <h1 className="text-title font-semibold tracking-tight">
        {r.closed
          ? t("shifts.report.z", { number: `${till} · ${zNumber(r.z_seq as number)}` })
          : `${till} · ${t("shifts.report.x")}`}
      </h1>
      <p className="text-muted-foreground max-w-prose text-sm">
        {r.closed ? t("shifts.report.zNote") : t("shifts.report.xNote")}
      </p>
      <div
        className="print-report overflow-x-auto rounded-lg border bg-white p-3 sm:p-6 print:overflow-visible"
        role="region"
        tabIndex={0}
        aria-label={t("shifts.title")}
      >
        <ShiftReportDocument report={printed} logo={doc.logo} />
      </div>
    </section>
  );
}
