import { Fragment } from "react";
import { t } from "@/lib/i18n";
import { formatCents } from "@/lib/money";
import { ratePercent } from "@/lib/register/receipt";
import type { RefundReceipt } from "@/lib/register/refund-receipt";
import { DocumentFrame, num, Row, summary, VatTable, wide } from "./parts";

/**
 * The formatted refund, void or exchange slip: the same layout, logo and unique code as the sale
 * receipt (`ReceiptDocument`). Amounts come from the `RefundReceipt`; nothing is calculated here.
 */
export function RefundDocument({ refund: r, logo }: { refund: RefundReceipt; logo?: string }) {
  const withVat = r.vat.length > 0;
  const minus = (cents: number) => `-${formatCents(cents)}`;
  return (
    <DocumentFrame
      business={r.business}
      logo={logo}
      title={t(`refundReceipt.${r.kind}`)}
      facts={[
        `${t("refundReceipt.number")} ${r.number}`,
        `${t("receipt.date")} ${r.dateTime}`,
        `${t("refundReceipt.original")} ${r.originalNumber}`,
        `${t("refundReceipt.reason")}: ${r.reason}`,
      ]}
      footer={r.footer}
      code={r.code}
    >
      <table className="w-full border-collapse">
        <thead>
          <tr className="border-b-2 border-black">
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
              <th scope="row" className="py-1.5 text-left align-top font-normal">
                <span className="font-bold">{l.name}</span>
                {l.detail.map((d, j) => (
                  <span key={j} className="block">
                    {d}
                  </span>
                ))}
                {/* A till roll has no room for the columns: the same facts go under the name. */}
                {l.qty > 1 && (
                  <span className="block @lg:hidden">
                    {t("receipt.qty")} {l.qty}
                  </span>
                )}
              </th>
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

      <div className={summary}>
        <dl className="w-full break-inside-avoid @lg:w-72">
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
            <Fragment key={i}>
              <Row
                label={`${t("refundReceipt.refundedTo")} ${l.label}${
                  l.reference ? ` (${t("receipt.reference")} ${l.reference})` : ""
                }`}
                value={formatCents(l.cents)}
              />
              {l.tipCents > 0 && (
                <Row label={t("refundReceipt.tip")} value={formatCents(l.tipCents)} />
              )}
            </Fragment>
          ))}
        </dl>

        {withVat && <VatTable rows={r.vat} sign="-" />}
      </div>
    </DocumentFrame>
  );
}
