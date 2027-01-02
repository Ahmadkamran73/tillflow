import { FocusMessage } from "@/components/back-office/focus-message";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { requireRole } from "@/lib/auth";
import { getLocation, getTaxRates } from "@/lib/catalog";
import { t } from "@/lib/i18n";
import { findRateBp, localDate, TAX_CATEGORIES, vatRegisteredOn } from "@/lib/money";
import { getOrganisation } from "@/lib/org";
import { confirmVatRatesAction } from "@/lib/org-actions";

export const metadata: Metadata = { title: `${t("settings.vat")} · ${t("app.name")}` };

export default async function VatRatesPage({
  params,
  searchParams,
}: {
  params: Promise<{ orgId: string }>;
  searchParams: Promise<{ result?: string }>;
}) {
  const { orgId } = await params;
  await requireRole("owner", orgId);
  const org = await getOrganisation(orgId);
  const location = await getLocation(orgId);
  if (!org || !location) notFound();
  const { result } = await searchParams;

  const rates = await getTaxRates(orgId);
  const today = localDate(new Date(), location.timezone);
  if (!vatRegisteredOn(rates, "IE", today))
    return (
      <section className="flex max-w-3xl flex-col gap-4">
        <h1 className="text-title font-semibold tracking-tight">{t("settings.vat")}</h1>
        <p className="max-w-prose rounded-lg border p-3">{t("vat.off")}</p>
        <Link
          href={`/o/${orgId}/settings/details`}
          className="inline-flex min-h-12 items-center self-start underline"
        >
          {t("details.title")}
        </Link>
      </section>
    );
  const rows = TAX_CATEGORIES.flatMap((code) => {
    try {
      return [{ code, bp: findRateBp(rates, "IE", code, today) }];
    } catch {
      return []; // no rate in force today: not shown, never guessed
    }
  });
  const confirmedOn = org.vatRatesConfirmedAt
    ? new Intl.DateTimeFormat("en-IE", {
        dateStyle: "long",
        timeZone: location.timezone,
      }).format(new Date(org.vatRatesConfirmedAt))
    : null;

  return (
    <section className="flex max-w-3xl flex-col gap-4">
      <h1 className="text-title font-semibold tracking-tight">{t("settings.vat")}</h1>
      <p className="text-muted-foreground max-w-prose text-sm">{t("vat.body")}</p>

      {result === "saved" ? (
        <FocusMessage message={t("vat.saved")} urgent={false} className="rounded-lg border p-3" />
      ) : result ? (
        <FocusMessage message={t("vat.error")} urgent />
      ) : null}

      <div
        className="surface-panel overflow-x-auto [&>div]:overflow-visible"
        role="region"
        tabIndex={0}
        aria-label={t("settings.vat")}
      >
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead scope="col">{t("vat.col.rate")}</TableHead>
              <TableHead scope="col" className="text-right">
                {t("vat.col.percent")}
              </TableHead>
              <TableHead scope="col">{t("vat.col.use")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.code}>
                <TableHead scope="row" className="font-medium">
                  {t(`tax.${r.code}`)}
                </TableHead>
                <TableCell className="text-right font-mono tabular-nums">{r.bp / 100}%</TableCell>
                <TableCell>{t(`vat.use.${r.code}`)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <p className="text-muted-foreground max-w-prose text-sm">{t("vat.rateNote")}</p>
      <Link
        href={`/o/${orgId}/products/categories`}
        className="inline-flex min-h-12 items-center self-start font-medium underline underline-offset-4"
      >
        {t("vat.categories")}
      </Link>
      <p className="font-medium">
        {confirmedOn ? t("vat.confirmed", { date: confirmedOn }) : t("vat.notConfirmed")}
      </p>

      <form action={confirmVatRatesAction}>
        <input type="hidden" name="orgId" value={orgId} />
        <Button type="submit" className="h-12 px-5">
          {t("vat.confirm")}
        </Button>
      </form>
    </section>
  );
}
