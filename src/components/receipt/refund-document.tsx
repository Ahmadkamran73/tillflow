import { t } from "@/lib/i18n";
import { formatCents } from "@/lib/money";
import { ratePercent } from "@/lib/register/receipt";
import type { RefundReceipt } from "@/lib/register/refund-receipt";
import { BusinessHeader, DocumentFooter, num, Row, VatTable, wide } from "./parts";

/**
 * The formatted refund, void or exchange slip: the same layout, logo and unique code as the sale
 * receipt (`ReceiptDocument`). Amounts come from the `RefundReceipt`; nothing is calculated here.
 */
export function RefundDocument({ refund: r, logo }: { refund: RefundReceipt; logo?: string }) {
  const withVat = r.vat.length > 0;
  const minus = (cents: number) => `-${formatCents(cents)}`;
  return (
    <div className="@container bg-white font-sans text-[13px] leading-snug text-black">
      <div className="flex flex-col gap-4">
        <header className="flex flex-col gap-3 border-b-2 border-black pb-3 @lg:flex-row @lg:justify-between">
          <BusinessHeader business={r.business} logo={logo} />
          <div className="@lg:text-right">
            <p className="text-[1.4em] leading-tight font-bold uppercase">
              {t(`refundReceipt.${r.kind}`)}
            </p>
            <p>
              {t("refundReceipt.number")} {r.number}
            </p>
            <p>
              {t("receipt.date")} {r.dateTime}
            </p>
            <p>
              {t("refundReceipt.original")} {r.originalNumber}
            </p>
            <p>
              {t("refundReceipt.reason")}: {r.reason}
            </p>
          </div>
        </header>

        <table className="w-full border-collapse">
          <thead>
            <tr className="border-b border-black">
              <th scope="col" className="py-1.5 text-left">
                {t("refundReceipt.returned")}
              </th>
              <th scope="col" className={`${num} ${wide}`}>
                {t("receipt.qty")}
              </th>
              {withVat && (
                <th scope="col" className={`${num} ${wide}`}>
                  {t("receipt.vatRate")}
                </th>
              )}
              <th scope="col" className={num}>
                {t("receipt.amount")}
              </th>
            </tr>
          </thead>
          <tbody>
            {r.lines.map((l, i) => (
              <tr key={i} className="break-inside-avoid border-b border-neutral-300">
                <td className="py-1.5 align-top">
                  <span className="font-medium">{l.name}</span>
                  {l.detail.map((d, j) => (
                    <span key={j} className="block">
                      {d}
                    </span>
                  ))}
                  {/* A till roll has no room for the columns: the same facts go under the name. */}
                  <span className="block @lg:hidden">
                    {t("receipt.qty")} {l.qty}
                    {withVat &&
                      l.rateBp !== null &&
                      `, ${t("receipt.vat")} ${ratePercent(l.rateBp)}`}
                  </span>
                </td>
                <td className={`${num} ${wide}`}>{l.qty}</td>
                {withVat && (
                  <td className={`${num} ${wide}`}>
                    {l.rateBp === null ? "-" : ratePercent(l.rateBp)}
                  </td>
                )}
                <td className={num}>{minus(l.totalCents)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <dl className="w-full break-inside-avoid @lg:ml-auto @lg:w-72">
          {r.deposits.map((d, i) => (
            <Row
              key={i}
              label={`${t("refundReceipt.deposit")} (${d.name})`}
              value={minus(d.cents)}
            />
          ))}
          <Row strong label={t("refundReceipt.total")} value={minus(r.totalCents)} />
          {r.creditCents > 0 && (
            <Row label={t("refundReceipt.credit")} value={formatCents(r.creditCents)} />
          )}
          {r.roundingCents !== 0 && (
            <Row label={t("refundReceipt.rounding")} value={formatCents(-r.roundingCents)} />
          )}
          {r.legs.map((l, i) => (
            <div key={i} className="contents">
              <Row
                label={`${t("refundReceipt.refundedTo")} ${l.label}${
                  l.reference ? ` (${t("receipt.reference")} ${l.reference})` : ""
                }`}
                value={formatCents(l.cents)}
              />
              {l.tipCents > 0 && (
                <Row label={t("refundReceipt.tip")} value={formatCents(l.tipCents)} />
              )}
            </div>
          ))}
        </dl>

        {withVat && <VatTable rows={r.vat} sign="-" />}
        <DocumentFooter footer={r.footer} code={r.code} />
      </div>
    </div>
  );
}
