import { t } from "@/lib/i18n";
import { formatCents } from "@/lib/money";
import { ratePercent, type Receipt } from "@/lib/register/receipt";
import { BusinessHeader, DocumentFooter, num, Row, VatTable, wide } from "./parts";

/**
 * The formatted receipt or VAT invoice, for browser printing and the back office. It fits the paper
 * through container queries: a table on A4/A5, one column on a till roll. Amounts come from the
 * `Receipt`; nothing is calculated here. Always black on white, because it is a printed document.
 */
export function ReceiptDocument({
  receipt: r,
  logo,
}: {
  receipt: Receipt;
  /** The shop's logo as a data URL. */
  logo?: string | null;
}) {
  const invoice = r.kind === "vat_invoice";
  const withVat = r.vat.length > 0;
  return (
    <div className="@container bg-white font-sans text-[13px] leading-snug text-black">
      <div className="flex flex-col gap-4">
        <header className="flex flex-col gap-3 border-b-2 border-black pb-3 @lg:flex-row @lg:justify-between">
          <BusinessHeader business={r.business} logo={logo} />
          <div className="@lg:text-right">
            <p className="text-[1.4em] leading-tight font-bold uppercase">
              {invoice ? t("receipt.vatInvoice") : t("receipt.title")}
            </p>
            <p>
              {t("receipt.receiptNo")} {r.number}
            </p>
            <p>
              {t("receipt.date")} {r.dateTime}
            </p>
            {r.takeAway && <p>{t("receipt.takeAway")}</p>}
            {r.orderName && (
              <p>
                {t("receipt.orderName")}: {r.orderName}
              </p>
            )}
          </div>
        </header>

        {r.customer && (
          <div>
            <p className="font-bold">{t("receipt.billTo")}</p>
            <p>{r.customer.name}</p>
            <p className="whitespace-pre-line">{r.customer.address}</p>
            <p>
              {t("receipt.customerVat")} {r.customer.vatNumber}
            </p>
          </div>
        )}

        <table className="w-full border-collapse">
          <thead>
            <tr className="border-b border-black">
              <th scope="col" className="py-1.5 text-left">
                {t("receipt.item")}
              </th>
              <th scope="col" className={`${num} ${wide}`}>
                {t("receipt.qty")}
              </th>
              <th scope="col" className={`${num} ${wide}`}>
                {t("receipt.unitPrice")}
              </th>
              {withVat && (
                <th scope="col" className={`${num} ${wide}`}>
                  {t("receipt.vatRate")}
                </th>
              )}
              {invoice && (
                <>
                  <th scope="col" className={`${num} ${wide}`}>
                    {t("receipt.netCol")}
                  </th>
                  <th scope="col" className={`${num} ${wide}`}>
                    {t("receipt.vat")}
                  </th>
                </>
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
                  {l.discountCents > 0 && (
                    <span className="block">
                      {t("receipt.discount")} -{formatCents(l.discountCents)}
                    </span>
                  )}
                  {l.warrantyEnds && (
                    <span className="block">
                      {t("receipt.warrantyUntil")} {l.warrantyEnds}
                    </span>
                  )}
                  {/* A till roll has no room for the columns: the same facts go under the name. */}
                  <span className="block @lg:hidden">
                    {l.qty} x {formatCents(l.unitCents)}
                    {withVat && `, ${t("receipt.vat")} ${ratePercent(l.rateBp)}`}
                    {invoice &&
                      ` (${t("receipt.net")} ${formatCents(l.netCents)}, ${t("receipt.vat")} ${formatCents(l.vatCents)})`}
                  </span>
                </td>
                <td className={`${num} ${wide}`}>{l.qty}</td>
                <td className={`${num} ${wide}`}>{formatCents(l.unitCents)}</td>
                {withVat && <td className={`${num} ${wide}`}>{ratePercent(l.rateBp)}</td>}
                {invoice && (
                  <>
                    <td className={`${num} ${wide}`}>{formatCents(l.netCents)}</td>
                    <td className={`${num} ${wide}`}>{formatCents(l.vatCents)}</td>
                  </>
                )}
                <td className={num}>{formatCents(l.totalCents)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <dl className="w-full break-inside-avoid @lg:ml-auto @lg:w-72">
          {r.deposits.map((d, i) => (
            <Row
              key={i}
              label={`${t("receipt.deposit")} (${d.name})`}
              value={formatCents(d.cents)}
            />
          ))}
          {r.roundingCents !== 0 && (
            <>
              <Row label={t("receipt.subtotal")} value={formatCents(r.totalCents)} />
              <Row label={t("receipt.rounding")} value={formatCents(r.roundingCents)} />
            </>
          )}
          <Row strong label={t("receipt.total")} value={formatCents(r.dueCents)} />
          {r.payments.map((p, i) => (
            <div key={i} className="contents">
              <Row
                label={
                  p.reference ? `${p.label} (${t("receipt.reference")} ${p.reference})` : p.label
                }
                value={formatCents(p.cents)}
              />
              {p.tipCents > 0 && <Row label={t("receipt.tip")} value={formatCents(p.tipCents)} />}
            </div>
          ))}
          {r.changeCents > 0 && (
            <Row label={t("receipt.change")} value={formatCents(r.changeCents)} />
          )}
        </dl>

        {withVat && <VatTable rows={r.vat} />}
        <DocumentFooter footer={r.footer} code={r.code} />
      </div>
    </div>
  );
}
