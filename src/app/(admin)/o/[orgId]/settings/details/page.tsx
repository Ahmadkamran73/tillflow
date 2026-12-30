import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { getPrintedDetails, getTaxRates } from "@/lib/catalog";
import { t } from "@/lib/i18n";
import { localDate, vatRegisteredOn } from "@/lib/money";
import { getOrganisation } from "@/lib/org";
import { DetailsForm } from "./details-form";

export const metadata: Metadata = { title: `${t("details.title")} · ${t("app.name")}` };

export default async function BusinessDetailsPage({
  params,
}: {
  params: Promise<{ orgId: string }>;
}) {
  const { orgId } = await params;
  await requireRole("owner", orgId);
  const [org, location, rates] = await Promise.all([
    getOrganisation(orgId),
    getPrintedDetails(orgId),
    getTaxRates(orgId),
  ]);
  if (!org || !location) notFound();
  const today = localDate(new Date(), location.timezone);
  const next = new Date(`${today}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  const registered = vatRegisteredOn(rates, "IE", today);
  // A change made after the first sale starts the next day: the form shows what was chosen.
  const chosen = vatRegisteredOn(rates, "IE", next.toISOString().slice(0, 10));

  return (
    <section className="flex max-w-3xl flex-col gap-4">
      <h1 className="text-title font-semibold tracking-tight">{t("details.title")}</h1>
      <p className="text-muted-foreground max-w-prose text-sm">{t("details.body")}</p>
      {chosen !== registered && (
        <p role="note" className="max-w-prose rounded-lg border p-3 text-sm">
          {t(chosen ? "details.vatFromTomorrow" : "details.vatOffTomorrow")}
        </p>
      )}
      <DetailsForm
        orgId={orgId}
        initial={{
          name: org.name,
          legalName: org.legalName ?? "",
          vat: chosen ? "yes" : "no",
          vatNumber: org.vatNumber ?? "",
          address: location.address ?? "",
          eircode: location.eircode ?? "",
          receiptFooter: location.receiptFooter ?? "",
        }}
      />
    </section>
  );
}
