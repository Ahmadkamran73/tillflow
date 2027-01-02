import { t } from "@/lib/i18n";
import {
  findRateBp,
  localDate,
  vatRegisteredOn,
  type RateRow,
  type TaxCategory,
} from "@/lib/money";

/** Today's rate for a category, or null when the table has none (never a guessed rate). */
export function rateToday(rates: readonly RateRow[], category: string, timeZone: string) {
  try {
    return findRateBp(rates, "IE", category as TaxCategory, localDate(new Date(), timeZone));
  } catch {
    return null;
  }
}

export const rateLabel = (bp: number) => `${bp / 100}%`;

/** "23%", or a dash when there is no rate today. */
export function rateText(rates: readonly RateRow[], category: string, timeZone: string) {
  const bp = rateToday(rates, category, timeZone);
  return bp === null ? "–" : rateLabel(bp);
}

/** "Standard (23%)", for a list of rates to choose from. */
export const taxLabel = (code: string, bp: number | null) =>
  `${t(`tax.${code}` as "tax.STANDARD")}${bp === null ? "" : ` (${rateLabel(bp)})`}`;

/** False while the shop is not registered for VAT: every rate is then 0% and would tell nothing. */
export const chargesVat = (rates: readonly RateRow[], timeZone: string) =>
  vatRegisteredOn(rates, "IE", localDate(new Date(), timeZone));

/** The VAT of a category in words: "Catering (9%), take-away Zero rate (0%)" when the two differ. */
export function vatText(
  rates: readonly RateRow[],
  tax: string,
  takeaway: string | null | undefined,
  timeZone: string,
) {
  const shown = chargesVat(rates, timeZone);
  const label = (code: string) => taxLabel(code, shown ? rateToday(rates, code, timeZone) : null);
  return takeaway && takeaway !== tax
    ? t("categories.takeaway", { rate: label(tax), away: label(takeaway) })
    : label(tax);
}
