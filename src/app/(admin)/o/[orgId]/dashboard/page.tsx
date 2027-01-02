import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { buttonVariants } from "@/components/ui/button";
import { presets } from "@/config/business-type-presets";
import { requireRole } from "@/lib/auth";
import { getLocation } from "@/lib/catalog";
import { AutoRefresh } from "@/components/back-office/auto-refresh";
import { DashboardRangeFilter } from "@/components/reports/dashboard-range";
import { DashboardTiles } from "@/components/reports/dashboard-tiles";
import { localDate } from "@/lib/money";
import { loadDashboard } from "@/lib/reports/dashboard";
import { parseDashboardParams } from "@/lib/reports/params";
import { t } from "@/lib/i18n";
import { listStock } from "@/lib/inventory";
import { getOrganisation, listCategories } from "@/lib/org";
import { getAttention } from "@/lib/sync/attention";

export const metadata: Metadata = { title: `${t("dashboard.title")} · ${t("app.name")}` };

export default async function DashboardPage({
  params,
  searchParams,
}: {
  params: Promise<{ orgId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { orgId } = await params;
  await requireRole(["owner", "manager"], orgId); // layouts do not protect the page on their own
  const [org, categories, attention, location] = await Promise.all([
    getOrganisation(orgId),
    listCategories(orgId),
    getAttention(orgId),
    getLocation(orgId),
  ]);
  if (!org) notFound();
  const tiles = presets[org.businessType].dashboardTiles;
  const today = localDate(new Date(), location?.timezone ?? "Europe/Dublin");
  const shown = parseDashboardParams(await searchParams, today);
  const [stock, data] = location
    ? await Promise.all([
        listStock(orgId, location.id, { filter: "all", page: 1 }),
        loadDashboard(orgId, shown, org.businessType, tiles),
      ])
    : [null, null];
  const lowProducts = stock?.lowProducts ?? 0;

  return (
    <section className="flex max-w-5xl flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-title font-semibold tracking-tight">{t("dashboard.title")}</h1>
        <Link href={`/register/${orgId}`} className={buttonVariants({ size: "touch" })}>
          {t("dashboard.openRegister")}
        </Link>
      </div>

      <DashboardRangeFilter
        path={`/o/${orgId}/dashboard`}
        range={shown.range}
        from={shown.from}
        to={shown.to}
        today={today}
        invalid={shown.invalid}
      />

      {data ? (
        <DashboardTiles
          orgId={orgId}
          tiles={tiles}
          data={data}
          range={shown.range}
          lowProducts={lowProducts}
        />
      ) : null}
      <AutoRefresh />

      {(attention.open > 0 ||
        attention.toReview > 0 ||
        attention.staleTills.length > 0 ||
        lowProducts > 0) && (
        <section aria-labelledby="attention" className="surface-panel flex flex-col gap-2 p-5">
          <h2 id="attention" className="text-heading font-semibold">
            {t("tile.attention")}
          </h2>
          {attention.open > 0 && (
            <p>
              <Link
                href={`/o/${orgId}/sales/attention`}
                className="inline-flex min-h-12 items-center font-medium underline"
              >
                {t("sales.attentionLink", { count: attention.open })}
              </Link>
            </p>
          )}
          {attention.toReview > 0 && (
            <p>
              <Link
                href={`/o/${orgId}/sales/review`}
                className="inline-flex min-h-12 items-center font-medium underline"
              >
                {t("sales.reviewLink", { count: attention.toReview })}
              </Link>
            </p>
          )}
          {lowProducts > 0 && (
            <p>
              <Link
                href={`/o/${orgId}/inventory?filter=low`}
                className="inline-flex min-h-12 items-center font-medium underline"
              >
                {t("inventory.attentionLow", { count: lowProducts })}
              </Link>
            </p>
          )}
          {attention.staleTills.map((till) => (
            <p key={till} className="text-sm">
              {t("tile.attentionStale", { till })}
            </p>
          ))}
        </section>
      )}

      <section aria-labelledby="categories" className="surface-panel flex flex-col gap-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="categories" className="text-heading font-semibold">
            {t("dashboard.categories")}
          </h2>
          <Link
            href={`/o/${orgId}/products/categories`}
            className="inline-flex min-h-12 items-center text-sm font-medium underline underline-offset-4"
          >
            {t("categories.manage")}
          </Link>
        </div>
        {categories.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t("dashboard.categoriesEmpty")}</p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {categories.map((c) => (
              <li key={c.id} className="flex items-center gap-2 rounded-full border px-3 py-1">
                <span
                  aria-hidden
                  className="size-3 rounded-full"
                  style={{ backgroundColor: c.colour ?? undefined }}
                />
                {c.name}
              </li>
            ))}
          </ul>
        )}
      </section>

      {data?.quiet ? (
        <div className="surface-panel p-8 text-center">
          <h2 className="font-display text-heading font-semibold">
            {t(shown.range === "today" ? "dashboard.emptyTitle" : "dash.topEmpty")}
          </h2>
          {shown.range === "today" ? (
            <p className="text-muted-foreground mt-1 text-sm">{t("dashboard.emptyBody")}</p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
