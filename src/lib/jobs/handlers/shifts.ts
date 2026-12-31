import "server-only";
import { z } from "zod";
import { sendTemplate } from "@/lib/email/send";
import { shiftZEmailData } from "@/lib/ops/db";
import { plainLine } from "@/lib/register/print/layout";
import { serverShiftDocument, shiftDocumentText } from "@/lib/shift-document";
import type { JobHandler } from "../boss";

const rateRows = z.array(
  z.object({
    rate_bp: z.number(),
    net_cents: z.number(),
    vat_cents: z.number(),
    gross_cents: z.number(),
  }),
);

/** Shape of ops.shift_z_email_data. The report is the server's stored snapshot. */
const emailData = z.object({
  org_name: z.string(),
  timezone: z.string(),
  register_name: z.string().nullable(),
  z_seq: z.number(),
  closed_at: z.string(),
  review_flags: z.array(z.string()),
  emails: z.array(z.string()),
  report: z.object({
    sales: z.object({
      count: z.number(),
      amount_due_cents: z.number(),
      vat_cents: z.number(),
      discount_cents: z.number(),
      items_total_cents: z.number().default(0),
      non_vat_cents: z.number().default(0),
      rounding_cents: z.number().default(0),
    }),
    tips_cents: z.number(),
    refunds: z.object({
      count: z.number(),
      amount_cents: z.number(),
      credit_cents: z.number().default(0),
    }),
    vat_by_rate: rateRows,
    refund_vat_by_rate: rateRows.default([]),
    tenders: z.array(
      z.object({
        label: z.string(),
        payments: z.number(),
        amount_cents: z.number(),
        tip_cents: z.number(),
      }),
    ),
    refund_tenders: z.array(
      z.object({
        label: z.string(),
        refunds: z.number(),
        amount_cents: z.number(),
        tip_cents: z.number().default(0),
      }),
    ),
    drawer: z.object({
      float_cents: z.number(),
      cash_sales_cents: z.number(),
      cash_in_cents: z.number(),
      cash_out_cents: z.number(),
      cash_refunds_cents: z.number(),
      expected_cents: z.number(),
    }),
    counted_cents: z.number(),
    over_short_cents: z.number(),
  }),
});
export type ZEmailData = z.infer<typeof emailData>;

/** The Z as plain text, laid out like the printed one. No customer data is in a report. */
export function zEmailText(d: ZEmailData): string {
  const r = d.report;
  return shiftDocumentText(
    serverShiftDocument({
      report: {
        ...r,
        closed: true,
        z_seq: d.z_seq,
        closed_at: d.closed_at,
        review_flags: d.review_flags,
      },
      header: {
        name: d.org_name,
        legalName: null,
        vatNumber: null,
        address: null,
        eircode: null,
        receiptFooter: null,
        timezone: d.timezone,
      },
      tillName: d.register_name ?? "Till",
    }),
    48,
  )
    .map(plainLine)
    .join("\n");
}

/** Emails the stored Z of a shift to every owner. Throws when a send fails, so pg-boss retries. */
export async function sendShiftZ(shiftId: string): Promise<void> {
  const raw = await shiftZEmailData(shiftId);
  if (!raw) return;
  const d = emailData.parse(raw);
  const text = zEmailText(d);
  let failed = false;
  for (const to of d.emails) {
    const r = await sendTemplate({ to, template: "zReport", props: { text } });
    if (r === "failed") failed = true;
  }
  if (failed) throw new Error("Z-report email failed");
}

export const SHIFT_HANDLERS: JobHandler[] = [
  {
    name: "shift-z-email",
    schema: z.object({ shift_id: z.uuid() }),
    handle: (data) => sendShiftZ((data as { shift_id: string }).shift_id),
  },
];
