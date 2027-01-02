import Link from "next/link";
import { FocusMessage } from "@/components/back-office/focus-message";
import { LinkPending } from "@/components/back-office/link-pending";
import { Button } from "@/components/ui/button";
import { t } from "@/lib/i18n";
import { DASHBOARD_RANGES, type DashboardRange } from "@/lib/reports/params";

const pill =
  "border-input flex h-12 items-center rounded-full gap-2 border px-5 text-sm font-medium";
const field =
  "border-input bg-background h-12 rounded-lg border px-3 text-base outline-none focus-visible:ring-3 md:text-sm";

/** Which days the dashboard shows: a quick range, or any two dates (shop-local, both included). */
export function DashboardRangeFilter({
  path,
  range,
  from,
  to,
  today,
  invalid,
}: {
  path: string;
  range: DashboardRange | null;
  from: string;
  to: string;
  today: string;
  invalid: boolean;
}) {
  const dateField = (name: "from" | "to", label: string, value: string) => (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={name} className="text-sm font-medium">
        {label}
      </label>
      <input
        id={name}
        name={name}
        type="date"
        required
        max={today}
        defaultValue={value}
        className={field}
        aria-describedby={invalid ? "range-error" : undefined}
      />
    </div>
  );
  const date = new Intl.DateTimeFormat("en-IE", { dateStyle: "full", timeZone: "UTC" });
  const day = (d: string) => date.format(new Date(`${d}T00:00:00Z`));
  return (
    <div className="flex flex-col gap-3">
      <nav aria-label={t("reports.preset.label")} className="flex flex-wrap gap-2">
        {DASHBOARD_RANGES.map((k) => (
          <Link
            key={k}
            href={k === "today" ? path : `${path}?range=${k}`}
            aria-current={range === k ? "true" : undefined}
            className={`${pill} ${range === k ? "bg-primary text-primary-foreground" : ""}`}
          >
            {range === k ? <span aria-hidden>✓</span> : null}
            {t(`reports.preset.${k}`)}
            <LinkPending />
          </Link>
        ))}
      </nav>
      <form
        // A quick range is a client navigation: a new key puts its dates in the fields.
        key={`${from}|${to}`}
        method="get"
        role="search"
        aria-label={t("reports.filter.label")}
        className="flex flex-wrap items-end gap-3"
      >
        {dateField("from", t("reports.filter.from"), from)}
        {dateField("to", t("reports.filter.to"), to)}
        <Button type="submit" variant="outline" className="h-12 px-5">
          {t("dash.show")}
        </Button>
      </form>
      {/* A quick range keeps the page and its title, so this says that the figures changed. */}
      <p role="status" className="font-medium">
        {t(from === to ? "dash.showingDay" : "dash.showing", { from: day(from), to: day(to) })}
      </p>
      <FocusMessage id="range-error" message={invalid ? t("dash.rangeInvalid") : ""} urgent once />
    </div>
  );
}
