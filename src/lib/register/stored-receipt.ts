import { z } from "zod";
import {
  addressLines,
  formatShopDateTime,
  showsVat,
  type Receipt,
  type ReceiptHeader,
} from "./receipt";
import { isServiceLine } from "@/lib/sync/refund-detail";
import { t } from "@/lib/i18n";
import { receiptNo } from "./sale";
import { saleCode } from "./sale-code";

/** The stored rows of one sale, as the back office reads them through RLS. */
export const storedSale = z.object({
  id: z.string(),
  receipt_seq: z.number(),
  mode: z.enum(["eat_in", "take_away"]),
  completed_at: z.string(),
  cash_rounding_cents: z.number(),
  amount_due_cents: z.number(),
});
export const storedLine = z.object({
  kind: z.enum(["item", "deposit"]),
  variant_id: z.string().nullable(),
  name: z.string(),
  qty: z.number(),
  unit_price_cents: z.number(),
  modifiers: z.array(z.object({ name: z.string() })),
  serial: z.string().nullable(),
  discount_cents: z.number(),
  tax_rate_bp: z.number().nullable(),
  net_cents: z.number().nullable(),
  vat_cents: z.number().nullable(),
  gross_cents: z.number(),
});
export const storedPayment = z.object({
  label: z.string().nullable(),
  // voucher: payments recorded before vouchers were removed (0029) can still be looked up.
  method: z.enum(["cash", "card", "cheque", "exchange", "voucher"]),
  amount_cents: z.number(),
  tendered_cents: z.number(),
  change_cents: z.number(),
  tip_cents: z.number(),
  provider_ref: z.string().nullable(),
});

/**
 * The receipt of a sale that has reached the server, rebuilt from its stored rows. Nothing is
 * priced again: every figure is a stored one or a sum of stored cents, at the rate of the day of
 * the sale. The business details in `header` are today's.
 */
export function storedReceipt(args: {
  sale: z.infer<typeof storedSale>;
  /** In `line_no` order. */
  lines: readonly z.infer<typeof storedLine>[];
  payments: readonly z.infer<typeof storedPayment>[];
  registerName: string;
  header: ReceiptHeader;
}): Receipt {
  const { sale, header } = args;
  const lines: Receipt["lines"] = [];
  const service = new Map<number, Receipt["lines"][number]>();
  const vat = new Map<number, Receipt["vat"][number]>();

  for (const l of args.lines) {
    if (l.kind !== "item") continue;
    const rateBp = l.tax_rate_bp ?? 0;
    const netCents = l.net_cents ?? 0;
    const vatCents = l.vat_cents ?? 0;

    const rate = vat.get(rateBp) ?? { rateBp, netCents: 0, vatCents: 0, grossCents: 0 };
    rate.netCents += netCents;
    rate.vatCents += vatCents;
    rate.grossCents += l.gross_cents;
    vat.set(rateBp, rate);

    if (isServiceLine(l)) {
      // Stored once per item; printed once per rate, as the till prints it.
      const s = service.get(rateBp) ?? {
        name: l.name,
        detail: [],
        qty: 1,
        unitCents: 0,
        totalCents: 0,
        discountCents: 0,
        rateBp,
        netCents: 0,
        vatCents: 0,
      };
      s.unitCents += l.gross_cents;
      s.totalCents += l.gross_cents;
      s.netCents += netCents;
      s.vatCents += vatCents;
      service.set(rateBp, s);
      continue;
    }
    lines.push({
      name: l.name,
      detail: [...l.modifiers.map((m) => m.name), ...(l.serial ? [`S/N ${l.serial}`] : [])],
      qty: l.qty,
      unitCents: l.unit_price_cents,
      totalCents: l.gross_cents,
      discountCents: l.discount_cents,
      rateBp,
      netCents,
      vatCents,
    });
  }
  const highestFirst = (a: { rateBp: number }, b: { rateBp: number }) => b.rateBp - a.rateBp;

  const rates = [...vat.values()].sort(highestFirst);
  const withVat = showsVat(header, rates);

  return {
    kind: "receipt",
    takeAway: sale.mode === "take_away",
    number: receiptNo(args.registerName, sale.receipt_seq),
    dateTime: formatShopDateTime(new Date(sale.completed_at), header.timezone),
    business: {
      name: header.legalName || header.name,
      vatNumber: withVat ? header.vatNumber : null,
      address: addressLines(header),
    },
    lines: [...lines, ...[...service.values()].sort(highestFirst)],
    deposits: args.lines
      .filter((l) => l.kind === "deposit")
      .map((l) => ({ name: l.name, cents: l.gross_cents })),
    vat: withVat ? rates : [],
    totalCents: sale.amount_due_cents - sale.cash_rounding_cents,
    roundingCents: sale.cash_rounding_cents,
    dueCents: sale.amount_due_cents,
    // Cash last, as the till prints it (its change follows it).
    payments: [...args.payments]
      .sort((a, b) => Number(a.method === "cash") - Number(b.method === "cash"))
      .map((p) => ({
        label: p.method === "exchange" ? t("refund.credit") : (p.label ?? p.method),
        method: p.method,
        cents: p.method === "cash" ? p.tendered_cents : p.amount_cents,
        tipCents: p.tip_cents,
        ...(p.provider_ref ? { reference: p.provider_ref } : {}),
      })),
    changeCents: args.payments.reduce((sum, p) => sum + p.change_cents, 0),
    footer: header.receiptFooter,
    code: saleCode(sale.id),
  };
}
