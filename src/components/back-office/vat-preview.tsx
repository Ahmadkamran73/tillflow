"use client";

import { formatCents, parseCents, splitVat, type RateRow } from "@/lib/money";
import { t } from "@/lib/i18n";
import { rateLabel, rateToday } from "@/lib/rate-text";

/** Live "ex VAT / VAT" for a VAT-inclusive price, using the shared money library. */
export function VatPreview({
  price,
  category,
  takeawayCategory,
  rates,
  timeZone,
  id,
}: {
  price: string;
  category: string;
  takeawayCategory?: string;
  rates: readonly RateRow[];
  timeZone: string;
  id: string;
}) {
  const cents = parseCents(price);
  const lines: string[] = [];
  let message: string | null = null;

  if (cents === null) {
    message = t("catalog.vat.none");
  } else {
    const bp = rateToday(rates, category, timeZone);
    if (bp === null) {
      message = t("catalog.vat.noRate");
    } else {
      const { net, vat } = splitVat(cents, bp);
      lines.push(
        t("catalog.vat.ex", { amount: formatCents(net) }),
        t("catalog.vat.vat", { amount: formatCents(vat), rate: rateLabel(bp) }),
      );
      const awayBp = takeawayCategory ? rateToday(rates, takeawayCategory, timeZone) : null;
      if (awayBp !== null && awayBp !== bp) {
        lines.push(
          t("catalog.vat.takeaway", {
            amount: formatCents(splitVat(cents, awayBp).vat),
            rate: rateLabel(awayBp),
          }),
        );
      }
    }
  }

  return (
    <p id={id} aria-live="polite" className="text-muted-foreground font-mono text-sm tabular-nums">
      {message ?? lines.join(" · ")}
    </p>
  );
}
