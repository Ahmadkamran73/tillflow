import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ReceiptDocument } from "@/components/receipt/receipt-document";
import { createSupabaseServerClient, requireRole } from "@/lib/auth";
import { getTaxRates } from "@/lib/catalog";
import { t } from "@/lib/i18n";
import { localDate, vatRegisteredOn } from "@/lib/money";
import { getOrganisation } from "@/lib/org";
import {
  storedLine,
  storedPayment,
  storedReceipt,
  storedSale,
} from "@/lib/register/stored-receipt";
import { getLogo } from "@/lib/storage";
import { PrintButton } from "./print-button";

export const metadata: Metadata = { title: `${t("receipt.title")} · ${t("app.name")}` };

/** The saved receipt of one sale, to look up or print again. RLS applies (owner and managers). */
export default async function SaleReceiptPage({
  params,
}: {
  params: Promise<{ orgId: string; saleId: string }>;
}) {
  const { orgId, saleId } = await params;
  await requireRole(["owner", "manager"], orgId);
  if (!z.guid().safeParse(saleId).success) notFound();

  const supabase = await createSupabaseServerClient();
  const sale = await supabase
    .from("sales")
    .select(
      "id, register_id, location_id, receipt_seq, mode, completed_at, cash_rounding_cents, amount_due_cents",
    )
    .eq("org_id", orgId)
    .eq("id", saleId)
    .maybeSingle();
  if (sale.error) throw new Error("Could not load the sale");
  if (!sale.data) notFound();

  const [org, lines, payments, register, location, refunds, logo, taxRates] = await Promise.all([
    getOrganisation(orgId),
    supabase
      .from("sale_lines")
      .select(
        "kind, variant_id, name, qty, unit_price_cents, modifiers, serial, discount_cents, tax_rate_bp, net_cents, vat_cents, gross_cents",
      )
      .eq("org_id", orgId)
      .eq("sale_id", saleId)
      .order("line_no"),
    supabase
      .from("payments")
      .select("label, method, amount_cents, tendered_cents, change_cents, tip_cents, provider_ref")
      .eq("org_id", orgId)
      .eq("sale_id", saleId)
      .order("label")
      .order("id"),
    supabase
      .from("registers")
      .select("name")
      .eq("org_id", orgId)
      .eq("id", sale.data.register_id)
      .maybeSingle(),
    supabase
      .from("locations")
      .select("address, eircode, receipt_footer, timezone")
      .eq("org_id", orgId)
      .eq("id", sale.data.location_id)
      .maybeSingle(),
    supabase
      .from("refunds")
      .select("id", { count: "exact", head: true })
      .eq("org_id", orgId)
      .eq("original_sale_id", saleId),
    getLogo(supabase, orgId),
    getTaxRates(orgId),
  ]);
  if (lines.error || payments.error || register.error || location.error || refunds.error) {
    throw new Error("Could not load the sale");
  }
  if (!org || !location.data) notFound();

  const receipt = storedReceipt({
    sale: storedSale.parse(sale.data),
    lines: z.array(storedLine).parse(lines.data),
    payments: z.array(storedPayment).parse(payments.data),
    registerName: (register.data?.name as string | undefined) ?? "Till",
    header: {
      name: org.name,
      legalName: org.legalName,
      vatNumber: org.vatNumber,
      address: location.data.address as string | null,
      eircode: location.data.eircode as string | null,
      receiptFooter: location.data.receipt_footer as string | null,
      timezone: location.data.timezone as string,
      vatRegistered: vatRegisteredOn(
        taxRates,
        "IE",
        localDate(new Date(sale.data.completed_at as string), location.data.timezone as string),
      ),
    },
  });

  return (
    <section className="flex max-w-3xl flex-col gap-4">
      <div className="flex flex-wrap items-center gap-4">
        <Link href={`/o/${orgId}/sales`} className="inline-flex min-h-12 items-center underline">
          {t("sales.receipt.back")}
        </Link>
        <PrintButton />
      </div>
      <h1 className="text-title font-semibold tracking-tight">
        {t("sales.receipt.title", { number: receipt.number })}
      </h1>
      <p className="text-muted-foreground max-w-prose text-sm">{t("sales.receipt.note")}</p>
      {(refunds.count ?? 0) > 0 && (
        <p role="note" className="max-w-prose rounded-lg border p-3 text-sm">
          {t("sales.receipt.refunded")}
        </p>
      )}
      <div
        className="print-report overflow-x-auto rounded-lg border bg-white p-3 sm:p-6 print:overflow-visible"
        role="region"
        tabIndex={0}
        aria-label={t("receipt.title")}
      >
        <ReceiptDocument receipt={receipt} logo={logo} />
      </div>
    </section>
  );
}
