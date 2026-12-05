import "server-only";
import { v7 as uuidv7 } from "uuid";
import { z } from "zod";
import {
  loadBillingConfig,
  resolveBillingSettings,
  type BillingConfig,
} from "@/lib/billing/config";
import {
  invoiceFileName,
  invoiceNumber,
  irishDate,
  renderInvoicePdf,
} from "@/lib/billing/invoice-pdf";
import { addDays, dublinDate, dunningState } from "@/lib/billing/period";
import { getBillingProvider, type Period } from "@/lib/billing/provider";
import { nextPeriod } from "@/lib/billing/schedule";
import type { MailResult } from "@/lib/email";
import { billingPage } from "@/lib/email/links";
import { sendTemplate } from "@/lib/email/send";
import type { PayDetails } from "@/lib/email/templates/billing";
import type { PropsOf, TemplateName } from "@/lib/email/templates";
import { logger } from "@/lib/logger";
import { formatCents } from "@/lib/money";
import {
  billingCandidates,
  billingEnsureSubscriptions,
  billingInvoiceContext,
  billingIssueInvoice,
  billingMarkEmailed,
  billingMarkOverdue,
  billingOpenInvoices,
  billingPause,
  billingPendingEmails,
  billingReminderClaim,
  billingReminderRelease,
  billingSettings,
} from "@/lib/ops/db";
import type { JobHandler } from "../boss";

/**
 * Billing jobs (spec: docs/specs/billing.md). Both run hourly and are safe to run twice or after
 * downtime: invoices are unique per (business, period), emails and reminders are stamped on the
 * invoice, and the database decides every state change. Nothing here ever deletes data.
 */

const context = z.object({
  invoice: z.object({
    id: z.uuid(),
    org_id: z.uuid(),
    invoice_no: z.number().int(),
    period_start: z.string(),
    period_end: z.string(),
    amount_ex_vat_cents: z.number().int(),
    vat_rate_bp: z.number().int(),
    vat_cents: z.number().int(),
    total_cents: z.number().int(),
    issued_at: z.string(),
    due_on: z.string(),
    payment_reference: z.string(),
    status: z.string(),
    supplier_name: z.string(),
    supplier_address: z.string(),
    supplier_vat_number: z.string(),
    customer_name: z.string(),
    customer_address: z.string().nullable(),
    customer_vat_number: z.string().nullable(),
  }),
  org_name: z.string(),
  legal_name: z.string().nullable(),
  vat_number: z.string().nullable(),
  emails: z.array(z.string()),
  // Set when a payment or unpause reopened a paused business (migration 0059).
  resumed_on: z.string().nullable().optional(),
});
type Context = z.infer<typeof context>;

function configOrStop(job: string): BillingConfig | null {
  const r = loadBillingConfig();
  if (r.ok) return r.config;
  // Names of the settings only. Billing stays off until they are right; nobody is invoiced from a guess.
  logger.error({ job, problems: r.errors }, "billing is not configured: job skipped");
  return null;
}

export type InvoiceContext = Context;
export const read = async (invoiceId: string): Promise<Context | null> => {
  const raw = await billingInvoiceContext(invoiceId);
  return raw ? context.parse(raw) : null;
};

/** Sends to every owner; true if at least one address got it (so a bounce does not resend to the rest). */
async function mailOwners<N extends TemplateName>(
  d: Context,
  template: N,
  props: PropsOf<N>,
  attachments?: { filename: string; content: Buffer; contentType: string }[],
): Promise<boolean> {
  if (d.emails.length === 0) {
    logger.warn({ job: "billing", invoice: d.invoice.id }, "no owner address to email");
    return false;
  }
  let sent = 0;
  for (const to of d.emails) {
    const r: MailResult = await sendTemplate({ to, template, props, attachments });
    if (r === "sent") sent++;
  }
  return sent > 0;
}

/** The values every billing email shows, formatted here so the templates stay free of logic. */
export function payDetails(d: Context, config: BillingConfig): PayDetails {
  return {
    businessName: d.org_name,
    invoiceNo: invoiceNumber(d.invoice.invoice_no),
    amount: formatCents(d.invoice.total_cents),
    dueOn: irishDate(d.invoice.due_on),
    accountName: config.accountName,
    iban: config.iban,
    bic: config.bic,
    paymentReference: d.invoice.payment_reference,
    billingUrl: billingPage(d.invoice.org_id),
  };
}

export function reminderProps(d: Context, config: BillingConfig, n: 1 | 2) {
  // The account is paused early on the day AFTER the last grace day, so "by the end of" the last one.
  const pauseOn = irishDate(addDays(d.invoice.due_on, config.graceDays));
  return { ...payDetails(d, config), n, pauseOn };
}

export function pausedProps(d: Context) {
  return {
    businessName: d.org_name,
    invoiceNo: invoiceNumber(d.invoice.invoice_no),
    amount: formatCents(d.invoice.total_cents),
    paymentReference: d.invoice.payment_reference,
    billingUrl: billingPage(d.invoice.org_id),
  };
}

// ------------------------------------------------------------------------------ invoicing

/** Issues one invoice, trying a fresh payment reference if the random part clashes (rare). */
async function issue(
  config: BillingConfig & { priceCents: number },
  orgId: string,
  period: Period,
  today: string,
) {
  const provider = getBillingProvider(config);
  for (let attempt = 1; ; attempt++) {
    const d = provider.draftInvoice({ id: uuidv7(), orgId, period, today });
    try {
      return await billingIssueInvoice({
        id: d.id,
        org_id: d.orgId,
        period_start: d.period.start,
        period_end: d.period.end,
        amount_ex_vat_cents: d.amountExVatCents,
        vat_rate_bp: d.vatRateBp,
        vat_cents: d.vatCents,
        total_cents: d.totalCents,
        due_on: d.dueOn,
        payment_reference: d.paymentReference,
        supplier_name: d.supplierName,
        supplier_address: d.supplierAddress,
        supplier_vat_number: d.supplierVatNumber,
      });
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code === "23505" && attempt < 5) continue; // reference taken: draw another
      throw e;
    }
  }
}

/** Emails every invoice that has not gone out yet (also retries one whose email failed earlier). */
export async function sendPendingInvoiceEmails(config: BillingConfig): Promise<number> {
  let sent = 0;
  for (const id of await billingPendingEmails()) {
    const d = await read(id);
    if (!d || d.invoice.status !== "issued") continue;
    const inv = d.invoice;
    const pdf = await renderInvoicePdf(
      {
        invoiceNo: inv.invoice_no,
        issuedOn: dublinDate(new Date(inv.issued_at)),
        dueOn: inv.due_on,
        periodStart: inv.period_start,
        periodEnd: inv.period_end,
        amountExVatCents: inv.amount_ex_vat_cents,
        vatRateBp: inv.vat_rate_bp,
        vatCents: inv.vat_cents,
        totalCents: inv.total_cents,
        paymentReference: inv.payment_reference,
        supplierName: inv.supplier_name,
        supplierAddress: inv.supplier_address,
        supplierVatNumber: inv.supplier_vat_number,
        customerName: inv.customer_name,
        customerAddress: inv.customer_address,
        customerVatNumber: inv.customer_vat_number,
        paid: false,
      },
      config,
    );
    const ok = await mailOwners(d, "invoiceIssued", payDetails(d, config), [
      { filename: invoiceFileName(inv.invoice_no), content: pdf, contentType: "application/pdf" },
    ]);
    if (ok) {
      await billingMarkEmailed(id);
      sent++;
    }
  }
  return sent;
}

/** Hourly: create what is due, then email what has not been emailed. */
export async function invoiceJob(now = new Date()): Promise<void> {
  const config = configOrStop("billing-invoices");
  if (!config) return;
  const settings = resolveBillingSettings(config, await billingSettings());
  if (!settings.ok) {
    logger.error(
      { job: "billing-invoices", problem: settings.error },
      "billing is not configured: job skipped",
    );
    return;
  }
  const priced = { ...config, priceCents: settings.priceCents };
  const created = await billingEnsureSubscriptions(settings.trialDays, settings.priceCents);
  const today = dublinDate(now);
  let issued = 0;
  for (const c of await billingCandidates()) {
    const period = nextPeriod(
      {
        anchorDate: c.anchor_date,
        trialEndsAt: c.trial_ends_at ? new Date(c.trial_ends_at) : null,
        lastPeriodStart: c.last_period_start,
        resumedOn: c.resumed_on,
      },
      now,
    );
    if (!period) continue;
    const r = await issue(priced, c.org_id, period, today);
    if (r.created) issued++;
  }
  const emailed = await sendPendingInvoiceEmails(config);
  if (created || issued || emailed) {
    logger.info({ job: "billing-invoices", created, issued, emailed }, "billing run");
  }
}

// ------------------------------------------------------------------------------ reminders and pause

async function remind(config: BillingConfig, invoiceId: string, n: 1 | 2): Promise<void> {
  if (!(await billingReminderClaim(invoiceId, n))) return; // already sent (or another worker has it)
  let ok = false;
  try {
    const d = await read(invoiceId);
    if (d && d.invoice.status === "issued") {
      ok = await mailOwners(d, "paymentReminder", reminderProps(d, config, n));
    } else {
      ok = true; // paid in the meantime: nothing to send, keep the claim
    }
  } finally {
    if (!ok) await billingReminderRelease(invoiceId, n); // try again on the next run
  }
}

/**
 * Hourly: for every unpaid invoice, mark the account overdue from the due date, send the two
 * reminders (due date, due + 7 days) and pause (read-only) once the grace days have passed.
 * A job that was down for days still does everything owed, once.
 */
export async function dunningJob(now = new Date()): Promise<void> {
  const config = configOrStop("billing-dunning");
  if (!config) return;
  const today = dublinDate(now);
  for (const inv of await billingOpenInvoices()) {
    const state = dunningState(today, inv.due_on, config.graceDays);
    if (state === "current") continue;
    await billingMarkOverdue(inv.org_id);
    if (state === "pause") {
      if (inv.org_status === "read_only" && inv.sub_status === "paused") continue;
      if (await billingPause(inv.org_id, inv.id, today)) {
        const d = await read(inv.id);
        if (d) {
          await mailOwners(d, "accountPaused", pausedProps(d));
        }
        logger.info(
          { job: "billing-dunning", org: inv.org_id },
          "business paused (unpaid invoice)",
        );
      }
      continue;
    }
    await remind(config, inv.id, 1);
    if (state === "reminder_2") await remind(config, inv.id, 2);
  }
}

const noPayload = z.object({});

export const BILLING_HANDLERS: JobHandler[] = [
  { name: "billing-invoices", schema: noPayload, cron: "37 * * * *", handle: () => invoiceJob() },
  { name: "billing-dunning", schema: noPayload, cron: "47 * * * *", handle: () => dunningJob() },
];
