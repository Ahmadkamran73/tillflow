import { t } from "@/lib/i18n";
import { axisTicks } from "@/lib/superadmin/chart";

export type ChartPoint = { key: string; label: string; value: number };

/**
 * One series of columns over time, drawn on the server. The drawing is hidden from assistive
 * technology; the same numbers are in the table under "Show the numbers". Hovering a column shows
 * its value.
 */
export function ColumnChart({
  id,
  title,
  summary,
  periodHeading,
  valueHeading,
  empty,
  points,
  format,
  axisFormat = format,
  unit = 1,
  labelEvery,
}: {
  id: string;
  title: string;
  summary: string;
  periodHeading: string;
  valueHeading: string;
  empty: string;
  points: ChartPoint[];
  format: (value: number) => string;
  axisFormat?: (value: number) => string;
  unit?: number;
  labelEvery: number;
}) {
  const max = Math.max(0, ...points.map((p) => p.value));
  const ticks = axisTicks(max, unit);
  const top = ticks[ticks.length - 1]!;
  const pct = (v: number) => `${(v / top) * 100}%`;
  const last = points.length - 1;

  return (
    <section aria-labelledby={id} className="surface-panel flex min-w-0 flex-col gap-3 p-4">
      <div className="flex flex-col gap-1">
        <h2 id={id} className="font-semibold">
          {title}
        </h2>
        <p className="text-muted-foreground text-sm">{summary}</p>
      </div>

      {max === 0 ? (
        <p className="text-muted-foreground flex h-48 items-center justify-center text-center text-sm">
          {empty}
        </p>
      ) : (
        <div aria-hidden className="flex gap-2 pt-2 pr-3 pb-6">
          <div className="text-muted-foreground relative grid h-48 text-right text-xs tabular-nums">
            {/* All ticks share one grid cell, so the column is as wide as the widest label. */}
            {ticks.map((v) => (
              <span
                key={v}
                className="relative col-start-1 row-start-1 h-0 leading-none"
                style={{ top: pct(top - v) }}
              >
                <span className="block -translate-y-1/2">{axisFormat(v)}</span>
              </span>
            ))}
          </div>
          <div className="relative h-48 min-w-0 flex-1">
            {ticks.map((v) => (
              <div
                key={v}
                className="border-border absolute inset-x-0 border-t"
                style={{ bottom: pct(v) }}
              />
            ))}
            <div className="absolute inset-0 flex">
              {points.map((p, i) => (
                <div
                  key={p.key}
                  className="group hover:bg-foreground/5 relative flex h-full min-w-0 flex-1 items-end justify-center px-px"
                >
                  <div
                    className="bg-ember w-full max-w-6 rounded-t-[4px] forced-colors:bg-[CanvasText]"
                    style={{ height: pct(p.value) }}
                  />
                  {(last - i) % labelEvery === 0 ? (
                    <span className="text-muted-foreground absolute top-full left-1/2 -translate-x-1/2 pt-1.5 text-xs whitespace-nowrap">
                      {p.label}
                    </span>
                  ) : null}
                  <span
                    className={`bg-foreground text-background pointer-events-none absolute top-0 z-10 hidden rounded-md px-2 py-1 text-xs whitespace-nowrap group-hover:block ${
                      i > last / 2 ? "right-full mr-1" : "left-full ml-1"
                    }`}
                  >
                    <span className="font-semibold">{format(p.value)}</span> · {p.label}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <details className="text-sm">
        <summary className="inline-flex min-h-12 cursor-pointer items-center underline">
          {t("superadmin.dash.showNumbers")}
          <span className="sr-only">: {title}</span>
        </summary>
        <div role="region" tabIndex={0} aria-labelledby={id} className="max-h-72 overflow-y-auto">
          <table className="w-full">
            <caption className="sr-only">{title}</caption>
            <thead>
              <tr className="border-border border-b">
                <th scope="col" className="py-2 text-left font-medium">
                  {periodHeading}
                </th>
                <th scope="col" className="py-2 pr-2 text-right font-medium">
                  {valueHeading}
                </th>
              </tr>
            </thead>
            <tbody>
              {points.toReversed().map((p) => (
                <tr key={p.key} className="border-border border-b last:border-0">
                  <th scope="row" className="py-2 text-left font-normal">
                    {p.label}
                  </th>
                  <td className="py-2 pr-2 text-right tabular-nums">{format(p.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}
