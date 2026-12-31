import { t } from "@/lib/i18n";
import type { Business, Receipt } from "@/lib/register/receipt";
import { DocumentFrame } from "./parts";

/** A gift receipt: what was bought, with nothing about money and no code that could refund it. */
export function GiftDocument({ receipt: r, logo }: { receipt: Receipt; logo?: string | null }) {
  return (
    <DocumentFrame
      business={{ ...r.business, vatNumber: null }}
      logo={logo}
      title={t("receipt.giftReceipt")}
      facts={[`${t("receipt.receiptNo")} ${r.number}`, `${t("receipt.date")} ${r.dateTime}`]}
      footer={t("receipt.giftNote")}
    >
      <table className="w-full border-collapse">
        <thead>
          <tr className="border-b-2 border-black">
            <th scope="col" className="py-1.5 text-left">
              {t("receipt.item")}
            </th>
            <th scope="col" className="py-1.5 pl-3 text-right">
              {t("receipt.qty")}
            </th>
          </tr>
        </thead>
        <tbody>
          {r.lines.map((l, i) => (
            <tr key={i} className="break-inside-avoid border-b border-neutral-300">
              <th scope="row" className="py-1.5 text-left align-top font-normal">
                <span className="font-bold">{l.name}</span>
                {l.detail
                  .filter((d) => !d.startsWith("S/N "))
                  .map((d, j) => (
                    <span key={j} className="block">
                      {d}
                    </span>
                  ))}
                {l.warrantyEnds && (
                  <span className="block">
                    {t("receipt.warrantyUntil")} {l.warrantyEnds}
                  </span>
                )}
              </th>
              <td className="py-1.5 pl-3 text-right align-top tabular-nums">{l.qty}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </DocumentFrame>
  );
}

/** The allergen list for customers: every item that declares allergens. */
export function AllergenDocument({
  business,
  logo,
  date,
  items,
}: {
  business: Business;
  logo?: string | null;
  date: string;
  /** Sorted, with the allergens already in words. */
  items: { name: string; allergens: string }[];
}) {
  return (
    <DocumentFrame
      business={business}
      logo={logo}
      title={t("register.allergensTitle")}
      facts={[`${t("receipt.date")} ${date}`]}
    >
      <table className="w-full border-collapse">
        <thead>
          <tr className="border-b-2 border-black text-left">
            <th scope="col" className="py-1.5">
              {t("receipt.item")}
            </th>
            <th scope="col" className="py-1.5 pl-3">
              {t("receipt.allergens")}
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((i, n) => (
            <tr key={n} className="break-inside-avoid border-b border-neutral-300">
              <th scope="row" className="py-1.5 text-left align-top font-bold">
                {i.name}
              </th>
              <td className="py-1.5 pl-3 align-top">{i.allergens}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </DocumentFrame>
  );
}
