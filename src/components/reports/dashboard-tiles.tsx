import Link from "next/link";
import type { DashboardTile } from "@/config/business-type-presets";
import { t } from "@/lib/i18n";
import { formatCents, roundHalfUp } from "@/lib/money";
import type { DashboardData, TopRow } from "@/lib/reports/dashboard";
import type { DashboardRange } from "@/lib/reports/params";

const label = "text-muted-foreground font-mono text-xs tracking-wide";
const value = "text-title xl:text-amount font-mono tabular-nums [overflow-wrap:anywhere]";

function TopList({ rows, empty }: { rows: TopRow[]; empty: string }) {
  if (rows.length === 0) return <p className="text-muted-foreground text-sm">{empty}</p>;
  return (
    <ol className="flex list-decimal flex-col gap-1 pl-5 text-sm">
      {rows.map((r, i) => (
        <li key={`${i}-${r.label}`} className="flex justify-between gap-3">
          <span className="min-w-0 break-words">
            {r.label}
            <span className="text-muted-foreground"> · {t("dash.units", { count: r.qty })}</span>
          </span>
          <span className="font-mono tabular-nums">{formatCents(r.grossCents)}</span>
        </li>
      ))}
    </ol>
  );
}

/** The tiles a business type asks for, from the pre-aggregated summary. */
export function DashboardTiles({
  orgId,
  tiles,
  data,
  range,
  lowProducts,
}: {
  orgId: string;
  tiles: readonly DashboardTile[];
  data: DashboardData;
  range: DashboardRange | null;
  lowProducts: number;
}) {
  const date = new Intl.DateTimeFormat("en-IE", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC", // a calendar day, already in the shop's own time zone
  });
  const { from, to, days } = data.compared;
  // Says what the period before was, not up or down: today is part of a day and that was a whole one.
  const before = (shown: string) =>
    days === 1
      ? t("dash.beforeDay", {
          day: date.format(new Date(`${from}T00:00:00Z`)),
          weekday: new Intl.DateTimeFormat("en-IE", { weekday: "long", timeZone: "UTC" }).format(
            new Date(`${from}T00:00:00Z`),
          ),
          value: shown,
        })
      : t("dash.beforeRange", {
          from: date.format(new Date(`${from}T00:00:00Z`)),
          to: date.format(new Date(`${to}T00:00:00Z`)),
          value: shown,
        });
  const money = formatCents;
  const count = (n: number) => String(n);

  const body = (tile: DashboardTile) => {
    switch (tile) {
      case "salesToday":
        return (
          <>
            <dd className={value}>{money(data.now.takingsCents)}</dd>
            <dd className="text-muted-foreground text-sm">
              {before(money(data.before.takingsCents))}
            </dd>
          </>
        );
      case "transactions":
        return (
          <>
            <dd className={value}>{data.now.transactions}</dd>
            <dd className="text-muted-foreground text-sm">
              {before(count(data.before.transactions))}
            </dd>
          </>
        );
      case "vatCollected":
        return (
          <>
            <dd className={value}>{money(data.now.vatCents)}</dd>
            <dd className="text-muted-foreground text-sm">{before(money(data.before.vatCents))}</dd>
          </>
        );
      case "fastestMovers":
        return (
          <dd>
            <TopList rows={data.top} empty={t("dash.topEmpty")} />
          </dd>
        );
      case "lowStock":
        return (
          <>
            <dd className={value}>{lowProducts}</dd>
            <dd>
              <Link
                href={`/o/${orgId}/inventory?filter=low`}
                className="inline-flex min-h-12 items-center text-sm font-medium underline"
              >
                {t("dash.seeLowStock")}
              </Link>
            </dd>
          </>
        );
      case "salesByBrand":
        return (
          <dd>
            <TopList rows={data.brands} empty={t("dash.topEmpty")} />
          </dd>
        );
      case "salesBySizeColour":
        return (
          <dd>
            <TopList rows={data.sizes} empty={t("dash.topEmpty")} />
          </dd>
        );
      case "serialsSold":
        return <dd className={value}>{data.serialsSold}</dd>;
      case "salesByHour":
        return data.hours.length === 0 ? (
          <dd className="text-muted-foreground text-sm">{t("tile.empty")}</dd>
        ) : (
          <dd>
            <ol className="flex flex-col gap-1 text-sm">
              {data.hours.map((h) => (
                <li key={h.hour} className="flex justify-between gap-3">
                  <span>{h.hour}</span>
                  <span className="font-mono tabular-nums">{money(h.grossCents)}</span>
                </li>
              ))}
            </ol>
          </dd>
        );
      case "tips":
        return <dd className={value}>{money(data.now.tipsCents)}</dd>;
      case "covers":
        return <dd className={value}>{data.covers?.covers ?? 0}</dd>;
      case "spendPerCover":
        return (
          <dd className={value}>
            {data.covers && data.covers.covers > 0
              ? money(roundHalfUp(data.covers.spendPerCoverBase, data.covers.covers))
              : money(0)}
          </dd>
        );
    }
  };

  return (
    <section aria-labelledby="dash-figures" className="flex flex-col gap-2">
      <h2 id="dash-figures" className="sr-only">
        {t("dash.figures")}
      </h2>
      <dl className="surface-panel grid overflow-hidden sm:grid-cols-2 xl:grid-cols-3">
        {tiles.map((tile) => (
          <div
            key={tile}
            className="border-border -mr-px -mb-px flex min-w-0 flex-col gap-1 border-r border-b p-5"
          >
            <dt className={label}>
              {tile === "salesToday" && range !== "today" ? t("dash.sales") : t(`tile.${tile}`)}
            </dt>
            {body(tile)}
          </div>
        ))}
      </dl>
      <p className="text-muted-foreground flex flex-wrap items-center gap-3 text-sm">
        {t("dash.fresh")}
        <Link href={`/o/${orgId}/reports`} className="inline-flex min-h-12 items-center underline">
          {t("dash.allReports")}
        </Link>
      </p>
    </section>
  );
}
