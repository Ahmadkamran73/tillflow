import type { Metadata } from "next";
import Link from "next/link";
import { ColumnChart, type ChartPoint } from "@/components/superadmin/column-chart";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { requireSuperadmin } from "@/lib/auth";
import { t } from "@/lib/i18n";
import { formatCents } from "@/lib/money";
import { shortDay, shortMonth } from "@/lib/superadmin/chart";
import { platformDashboard, type SeriesPoint } from "@/lib/superadmin/data";
import { irishDateTime, irishDay } from "@/lib/superadmin/format";
import { codeLabel } from "@/lib/superadmin/labels";

export const metadata: Metadata = { title: `${t("superadmin.dash.title")} · ${t("app.name")}` };

export const dynamic = "force-dynamic";

const whole = new Intl.NumberFormat("en-IE");
const count = (n: number) => whole.format(n);
/** Axis labels are whole euro: the ticks are never part of a euro. */
const wholeEuro = (cents: number) => formatCents(cents).replace(/\.00$/, "");
const total = (series: SeriesPoint[]) => series.reduce((sum, p) => sum + p.value, 0);
const points = (series: SeriesPoint[], label: (date: string) => string): ChartPoint[] =>
  series.map((p) => ({ key: p.from, label: label(p.from), value: p.value }));

type Card = { label: string; value: string; detail: string; href: string };

/** Superadmin only: how Tillflow as a whole is doing. One shop's figures are never shown here. */
export default async function SuperadminDashboard() {
  const { user } = await requireSuperadmin("/superadmin");
  const d = await platformDashboard(user.id);
  const c = d.cards;

  const cards: Card[] = [
    {
      label: t("superadmin.dash.businesses"),
      value: count(c.businesses),
      detail: t("superadmin.dash.newThisMonth", { n: count(c.new_this_month) }),
      href: "/superadmin/orgs",
    },
    {
      label: t("superadmin.dash.trial"),
      value: count(c.trial),
      detail: t("superadmin.dash.trialsEnding", { n: count(c.trials_ending_7d) }),
      href: "/superadmin/orgs",
    },
    {
      label: t("superadmin.dash.active"),
      value: count(c.active),
      detail: t("superadmin.dash.activeDetail"),
      href: "/superadmin/orgs",
    },
    {
      label: t("superadmin.dash.overdue"),
      value: count(c.overdue),
      detail: t("superadmin.dash.overdueDetail"),
      href: "/superadmin/billing?filter=overdue",
    },
    {
      label: t("superadmin.dash.paused"),
      value: count(c.paused),
      detail: t("superadmin.dash.pausedDetail"),
      href: "/superadmin/orgs",
    },
    {
      label: t("superadmin.dash.received"),
      value: formatCents(c.received_month_cents),
      detail: t("superadmin.dash.inclVat"),
      href: "/superadmin/billing?filter=paid",
    },
    {
      label: t("superadmin.dash.unpaid"),
      value: formatCents(c.unpaid_cents),
      detail: t("superadmin.dash.unpaidDetail", {
        n: count(c.unpaid_invoices),
        late: count(c.past_due_invoices),
      }),
      // "outstanding" lists only invoices not yet due, so go to the late ones when there are any.
      href: `/superadmin/billing?filter=${c.past_due_invoices > 0 ? "overdue" : "outstanding"}`,
    },
    {
      label: t("superadmin.dash.tills"),
      value: count(c.tills_seen_24h),
      detail: t("superadmin.dash.tillsDetail", { n: count(c.tills_paired) }),
      href: "/superadmin/orgs",
    },
  ];

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-2">
        <h1 className="text-title font-semibold tracking-tight">{t("superadmin.dash.title")}</h1>
        <p className="text-muted-foreground max-w-prose text-sm">
          {t("superadmin.dash.intro")}
          {c.test_businesses > 0
            ? ` ${t("superadmin.dash.testLeftOut", { n: count(c.test_businesses) })}`
            : ""}
        </p>
      </div>

      <section aria-labelledby="numbers">
        <h2 id="numbers" className="sr-only">
          {t("superadmin.dash.numbers")}
        </h2>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {cards.map((card) => (
            <li key={card.label}>
              <Link
                href={card.href}
                className="surface-panel hover:border-foreground flex h-full flex-col gap-1 p-4"
              >
                <span className="text-muted-foreground text-sm">{card.label}</span>
                <span className="text-title font-semibold break-words">{card.value}</span>
                <span className="text-muted-foreground text-sm">{card.detail}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="min-w-0 lg:col-span-2">
          <ColumnChart
            id="chart-sales"
            title={t("superadmin.dash.salesByDay")}
            summary={t("superadmin.dash.salesSummary", { n: count(total(d.sales_by_day)) })}
            periodHeading={t("superadmin.dash.day")}
            valueHeading={t("superadmin.dash.sales")}
            empty={t("superadmin.dash.salesEmpty")}
            points={points(d.sales_by_day, shortDay)}
            format={count}
            labelEvery={7}
          />
        </div>
        <ColumnChart
          id="chart-signups"
          title={t("superadmin.dash.signups")}
          summary={t("superadmin.dash.signupsSummary", { n: count(total(d.signups_by_week)) })}
          periodHeading={t("superadmin.dash.week")}
          valueHeading={t("superadmin.dash.newBusinesses")}
          empty={t("superadmin.dash.signupsEmpty")}
          points={points(d.signups_by_week, shortDay)}
          format={count}
          labelEvery={3}
        />
        <ColumnChart
          id="chart-received"
          title={t("superadmin.dash.receivedByMonth")}
          summary={t("superadmin.dash.receivedSummary", {
            amount: formatCents(total(d.received_by_month)),
          })}
          periodHeading={t("superadmin.dash.month")}
          valueHeading={t("superadmin.dash.amount")}
          empty={t("superadmin.dash.receivedEmpty")}
          points={points(d.received_by_month, shortMonth)}
          format={formatCents}
          axisFormat={wholeEuro}
          unit={100}
          labelEvery={3}
        />
      </div>

      <section aria-labelledby="newest" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-x-4">
          <h2 id="newest" className="text-heading font-semibold">
            {t("superadmin.dash.newest")}
          </h2>
          <Link
            href="/superadmin/orgs"
            className="inline-flex min-h-12 items-center text-sm underline"
          >
            {t("superadmin.org.back")}
          </Link>
        </div>
        {d.newest.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t("superadmin.dash.newestEmpty")}</p>
        ) : (
          <div
            className="surface-panel overflow-x-auto [&>div]:overflow-visible"
            role="region"
            tabIndex={0}
            aria-labelledby="newest"
          >
            <Table>
              <caption className="sr-only">{t("superadmin.dash.newest")}</caption>
              <TableHeader>
                <TableRow>
                  <TableHead scope="col">{t("superadmin.orgs.col.name")}</TableHead>
                  <TableHead scope="col">{t("superadmin.org.usage.type")}</TableHead>
                  <TableHead scope="col">{t("superadmin.orgs.col.status")}</TableHead>
                  <TableHead scope="col">{t("superadmin.dash.joined")}</TableHead>
                  <TableHead scope="col">{t("superadmin.dash.lastActive")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {d.newest.map((o) => (
                  <TableRow key={o.id}>
                    <TableHead scope="row" className="font-normal">
                      <Link
                        href={`/superadmin/orgs/${o.id}`}
                        className="inline-flex min-h-12 items-center font-medium underline"
                      >
                        {o.name}
                      </Link>
                    </TableHead>
                    <TableCell>
                      {codeLabel("businessType", o.business_type, "superadmin.orgs.none")}
                    </TableCell>
                    <TableCell>
                      {codeLabel("superadmin.dash.state", o.state, "superadmin.orgs.none")}
                    </TableCell>
                    <TableCell>{irishDay(o.created_at, t("superadmin.orgs.none"))}</TableCell>
                    <TableCell>
                      {irishDateTime(o.last_active_at, t("superadmin.orgs.never"))}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>

      <section aria-labelledby="activity" className="flex flex-col gap-3">
        <h2 id="activity" className="text-heading font-semibold">
          {t("superadmin.dash.activity")}
        </h2>
        {d.activity.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t("superadmin.dash.activityEmpty")}</p>
        ) : (
          <ul className="surface-panel divide-border divide-y px-4">
            {d.activity.map((a) => (
              <li
                key={a.id}
                className="flex flex-wrap items-center justify-between gap-x-4 py-1 text-sm"
              >
                <span className="min-w-0 break-words">
                  {codeLabel("superadmin.dash.action", a.action, "superadmin.orgs.none")}
                  {" · "}
                  <Link
                    href={`/superadmin/orgs/${a.org_id}`}
                    className="inline-flex min-h-11 items-center font-medium underline"
                  >
                    {a.name}
                  </Link>
                </span>
                <time dateTime={a.at} className="text-muted-foreground tabular-nums">
                  {irishDateTime(a.at, "")}
                </time>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
