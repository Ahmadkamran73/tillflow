import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FocusMessage } from "@/components/back-office/focus-message";
import { Button, buttonVariants } from "@/components/ui/button";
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
import { categoryOverview } from "@/lib/categories";
import { applyRecommendedVatAction } from "@/lib/category-actions";
import { recommendedVat } from "@/lib/category-vat";
import { t } from "@/lib/i18n";
import { chargesVat, vatText } from "@/lib/rate-text";
import { getOrganisation } from "@/lib/org";

export const metadata: Metadata = { title: `${t("categories.title")} · ${t("app.name")}` };

/** Every category with the VAT its products follow, and what we recommend. */
export default async function CategoriesPage({
  params,
  searchParams,
}: {
  params: Promise<{ orgId: string }>;
  searchParams: Promise<{ saved?: string; removed?: string; recommended?: string }>;
}) {
  const { orgId } = await params;
  await requireRole(["owner", "manager"], orgId);
  const [org, location, rates, rows, sp] = await Promise.all([
    getOrganisation(orgId),
    getLocation(orgId),
    getTaxRates(orgId),
    categoryOverview(orgId),
    searchParams,
  ]);
  if (!org || !location) notFound();

  const list = (rows ?? []).map((c) => ({ ...c, rec: recommendedVat(org.businessType, c.name) }));
  const unset = list.filter((c) => !c.taxCategory && c.rec.vat);
  const text = (tax: string, away: string | null | undefined) =>
    vatText(rates, tax, away, location.timezone);
  const message = sp.saved
    ? t("categories.saved", { n: Number.parseInt(sp.saved, 10) || 0 })
    : sp.removed
      ? t("categories.removed")
      : sp.recommended === "1"
        ? t("categories.recommendedDone")
        : "";

  return (
    <section className="flex max-w-5xl flex-col gap-4">
      <Link
        href={`/o/${orgId}/products`}
        className="inline-flex min-h-12 items-center self-start text-sm underline underline-offset-4"
      >
        {t("categories.backProducts")}
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-title font-semibold tracking-tight">{t("categories.title")}</h1>
        {rows ? (
          <Link
            href={`/o/${orgId}/products/categories/new`}
            className={buttonVariants({ size: "touch" })}
          >
            {t("categories.add")}
          </Link>
        ) : null}
      </div>
      {message ? (
        <FocusMessage message={message} urgent={false} className="rounded-lg border p-3" />
      ) : null}
      {sp.recommended === "failed" ? (
        <FocusMessage
          message={t("categories.recommendedFailed")}
          urgent
          className="border-destructive rounded-lg border p-3"
        />
      ) : null}
      <p className="max-w-prose text-sm">{t("categories.intro")}</p>
      {chargesVat(rates, location.timezone) ? null : (
        <p className="max-w-prose rounded-lg border p-3 text-sm">{t("categories.vatOff")}</p>
      )}

      {!rows ? (
        <p role="alert" className="rounded-lg border p-3">
          {t("categories.notReady")}
        </p>
      ) : (
        <>
          {unset.length > 0 ? (
            <form
              action={applyRecommendedVatAction}
              className="surface-panel flex flex-col items-start gap-3 p-5"
            >
              <input type="hidden" name="orgId" value={orgId} />
              <p id="use-recommended" className="max-w-prose text-sm">
                {t("categories.useRecommendedBody", {
                  names: unset
                    .map((c) => `${c.name} (${text(c.rec.vat!.tax, c.rec.vat!.takeaway)})`)
                    .join(", "),
                })}
              </p>
              <Button
                type="submit"
                variant="outline"
                className="h-12 px-5"
                aria-describedby="use-recommended"
              >
                {t("categories.useRecommended")}
              </Button>
            </form>
          ) : null}

          {list.length === 0 ? (
            <p className="surface-panel p-8 text-center">{t("categories.none")}</p>
          ) : (
            <div
              className="surface-panel overflow-x-auto [&>div]:overflow-visible"
              role="region"
              tabIndex={0}
              aria-label={t("categories.list")}
            >
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead scope="col">{t("categories.col.name")}</TableHead>
                    <TableHead scope="col">{t("categories.col.vat")}</TableHead>
                    <TableHead scope="col" className="max-md:hidden">
                      {t("categories.col.recommended")}
                    </TableHead>
                    <TableHead scope="col">{t("categories.col.products")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {list.map((c) => (
                    <TableRow key={c.id}>
                      <TableHead scope="row" className="font-medium">
                        <Link
                          href={`/o/${orgId}/products/categories/${c.id}`}
                          className="inline-flex min-h-12 items-center gap-2 underline-offset-4 hover:underline"
                        >
                          <span
                            aria-hidden
                            className="size-3 shrink-0 rounded-full"
                            style={{ backgroundColor: c.colour ?? undefined }}
                          />
                          {c.name}
                        </Link>
                      </TableHead>
                      <TableCell className="whitespace-normal">
                        {c.taxCategory
                          ? text(c.taxCategory, c.takeawayTaxCategory)
                          : t("categories.notSet")}
                      </TableCell>
                      <TableCell className="max-md:hidden">
                        {c.rec.vat
                          ? text(c.rec.vat.tax, c.rec.vat.takeaway)
                          : t(c.rec.hint ? "categories.perProduct" : "categories.noRecommendation")}
                      </TableCell>
                      <TableCell className="whitespace-normal">
                        {c.ownRate > 0 && c.taxCategory
                          ? t("categories.ownRate", { n: c.ownRate, total: c.products })
                          : c.products}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
          <p className="text-muted-foreground max-w-prose text-sm">{t("categories.advice")}</p>
        </>
      )}
    </section>
  );
}
