import type { ReactNode } from "react";
import { t } from "@/lib/i18n";
import { formatCents } from "@/lib/money";
import { ratePercent, type Business } from "@/lib/register/receipt";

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
            <p className="text-[1.4em] leading-tight font-bold uppercase">{title}</p>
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
export const num = "py-1.5 pl-3 text-right align-top whitespace-nowrap tabular-nums";

export function Row({
  label,
  value,
  strong,
}: {
  label: ReactNode;
  value: string;
  strong?: boolean;
}) {
  return (
    <div
      className={
        strong
          ? "flex justify-between gap-4 border-y-2 border-black py-1.5 text-[1.25em] font-bold"
          : "flex justify-between gap-4 py-0.5"
      }
    >
      <dt>{label}</dt>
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
      <p className="text-[1.4em] leading-tight font-bold">{business.name}</p>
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
  rows: { rateBp: number; netCents: number; vatCents: number }[];
  /** "-" on a refund: the VAT is given back. */
  sign?: "" | "-";
}) {
  return (
    <table className="w-full border-collapse break-inside-avoid @lg:w-96">
      <thead>
        <tr className="border-b border-black">
          <th scope="col" className="py-1 text-left">
            {t("receipt.vatSummary")}
          </th>
          <th scope="col" className={num}>
            {t("receipt.netCol")}
          </th>
          <th scope="col" className={num}>
            {t("receipt.vat")}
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
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function DocumentFooter({ footer, code }: { footer: string | null; code?: string }) {
  return (
    <footer className="border-t border-black pt-2 text-center">
      {footer && <p className="whitespace-pre-line">{footer}</p>}
      {code && <p className="font-mono text-[0.8em] break-all">{code}</p>}
    </footer>
  );
}
