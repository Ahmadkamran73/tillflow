import { t } from "@/lib/i18n";
import type { ShiftDocument } from "@/lib/shift-document";
import { DocumentFrame, num, Row } from "./parts";

/** The formatted X- or Z-report: the same layout as the receipt, at the till and in the back office. */
export function ShiftReportDocument({
  report,
  logo,
}: {
  report: ShiftDocument;
  logo?: string | null;
}) {
  return (
    <DocumentFrame business={report.business} logo={logo} title={report.title} facts={report.facts}>
      {report.notes.map((n) => (
        <p key={n} role="note" className="border-2 border-black p-2">
          {n}
        </p>
      ))}
      {report.sections.map((s) => (
        <section key={s.title} aria-label={s.title} className="flex flex-col gap-3">
          <h2 className="border-b-2 border-black pb-1 text-[1.15em] font-bold uppercase">
            {s.title}
          </h2>
          <dl>
            {s.rows.map(([label, value], i) => (
              <Row
                key={label}
                label={label}
                value={value}
                strong={s.strongLast && i === s.rows.length - 1}
              />
            ))}
          </dl>
          {s.tables.map((x) => (
            <table key={x.title} className="w-full border-collapse break-inside-avoid">
              <caption className="pb-0.5 text-left font-bold">{x.title}</caption>
              <thead>
                <tr className="border-b-2 border-black">
                  {x.head.map((h, i) => (
                    <th key={h} scope="col" className={i ? num : "py-1.5 text-left"}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {x.rows.length === 0 && (
                  <tr className="border-b border-neutral-300">
                    <td colSpan={x.head.length} className="py-1.5">
                      {t("shifts.report.none")}
                    </td>
                  </tr>
                )}
                {x.rows.map(([label, ...figures]) => (
                  <tr key={label} className="border-b border-neutral-300">
                    <th scope="row" className="py-1.5 text-left align-top font-normal">
                      {label}
                    </th>
                    {figures.map((f, i) => (
                      <td key={i} className={num}>
                        {f}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          ))}
        </section>
      ))}
    </DocumentFrame>
  );
}
