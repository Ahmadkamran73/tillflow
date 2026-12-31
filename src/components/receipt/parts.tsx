import type { ReactNode } from "react";
import { t } from "@/lib/i18n";
import { formatCents } from "@/lib/money";
import { ratePercent, type Business } from "@/lib/register/receipt";
import { Barcode } from "./barcode";

/** White on black. Browsers drop backgrounds when printing unless told to keep them. */
const inverse = "bg-black text-white [-webkit-print-color-adjust:exact] [print-color-adjust:exact]";

/**
 * The one layout of every printed document: receipt, VAT invoice, gift receipt, refund slip, X- and
 * Z-report, allergen list. Business (with logo) on the left, title and facts on the right, a heavy
 * rule, then the content and a footer. It fits the paper through container queries: A4/A5 or a till
 * roll. Always black on white, because it is a printed document. The report PDFs follow the same
 * layout in `src/lib/export/pdf.tsx`.
 */
export function DocumentFrame({
  business,
  logo,
  title,
  facts,
  children,
  footer = null,
  code,
}: {
  business: Business;
  /** The shop's logo as a data URL. */
  logo?: string | null;
  title: string;
  /** The lines under the title: number, date, till. */
  facts: string[];
  children: ReactNode;
  footer?: string | null;
  code?: string;
}) {
  return (
    <div className="@container bg-white font-sans text-[13px] leading-snug text-black">
      <div className="flex flex-col gap-4">
        <header className="flex flex-col gap-3 border-b-2 border-black pb-3 @lg:flex-row @lg:justify-between">
          <BusinessHeader business={business} logo={logo} />
          <div className="@lg:text-right">
            <p className="mb-2 text-center @lg:text-right">
              <span
                className={`inline-block px-3 py-1 text-[1.3em] leading-tight font-bold uppercase ${inverse}`}
              >
                {title}
              </span>
            </p>
            {facts.map((f, i) => (
              <p key={i}>{f}</p>
            ))}
          </div>
        </header>
        {children}
        {(footer || code) && <DocumentFooter footer={footer} code={code} />}
      </div>
    </div>
  );
}

export const wide = "hidden @lg:table-cell";
/** Not on a 58 mm roll. */
const roomy = "hidden @[15rem]:table-cell";
/** Totals on the right of an A4 page with the VAT beside them; on a till roll the totals come first. */
export const summary = "flex flex-col gap-4 @lg:flex-row-reverse @lg:justify-between";
export const num = "py-1.5 pl-3 text-right align-top whitespace-nowrap tabular-nums";

export function Row({
  label,
  value,
  strong,
  bold,
}: {
  label: ReactNode;
  value: string;
  /** The amount that matters: white on black. */
  strong?: boolean;
  bold?: boolean;
}) {
  return (
    <div
      className={
        strong
          ? `my-1 flex justify-between gap-4 px-2 py-1.5 text-[1.35em] leading-tight font-bold ${inverse}`
          : `flex justify-between gap-4 py-0.5 ${bold ? "font-bold" : ""}`
      }
    >
      <dt className={strong ? "uppercase" : ""}>{label}</dt>
      <dd className="shrink-0 tabular-nums">{value}</dd>
    </div>
  );
}

function BusinessHeader({ business, logo }: { business: Business; logo?: string | null }) {
  return (
    <div className="text-center @lg:text-left">
      {logo && (
        // The name is printed below it, so the picture adds nothing to read out.
        // eslint-disable-next-line @next/next/no-img-element -- a data URL, printed offline
        <img src={logo} alt="" className="mx-auto mb-2 max-h-20 max-w-48 object-contain @lg:mx-0" />
      )}
      <p className="text-[1.7em] leading-tight font-bold">{business.name}</p>
      {business.address.map((a, i) => (
        <p key={i} className="whitespace-pre-line">
          {a}
        </p>
      ))}
      {business.vatNumber && (
        <p>
          {t("receipt.vatNo")} {business.vatNumber}
        </p>
      )}
    </div>
  );
}

export function VatTable({
  rows,
  sign = "",
}: {
  rows: { rateBp: number; netCents: number; vatCents: number; grossCents: number }[];
  /** "-" on a refund: the VAT is given back. */
  sign?: "" | "-";
}) {
  return (
    <table className="w-full border-collapse break-inside-avoid self-start @lg:w-80">
      <thead>
        <tr className="border-b-2 border-black">
          <th scope="col" className="py-1 text-left">
            {t("receipt.vatRate")}
          </th>
          <th scope="col" className={num}>
            {t("receipt.netCol")}
          </th>
          <th scope="col" className={num}>
            {t("receipt.vat")}
          </th>
          <th scope="col" className={`${num} ${roomy}`}>
            {t("receipt.grossCol")}
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((v) => (
          <tr key={v.rateBp}>
            <th scope="row" className="py-1 text-left font-normal">
              {t("receipt.vat")} {ratePercent(v.rateBp)}
            </th>
            <td className={num}>
              {sign}
              {formatCents(v.netCents)}
            </td>
            <td className={num}>
              {sign}
              {formatCents(v.vatCents)}
            </td>
            <td className={`${num} ${roomy}`}>
              {sign}
              {formatCents(v.grossCents)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function DocumentFooter({ footer, code }: { footer: string | null; code?: string }) {
  return (
    <footer className="border-t border-black pt-2 text-center">
      {footer?.split("\n").map((line, i) => (
        <p key={i} className={i === 0 ? "font-bold" : ""}>
          {line}
        </p>
      ))}
      {code && <Barcode code={code} />}
    </footer>
  );
}
