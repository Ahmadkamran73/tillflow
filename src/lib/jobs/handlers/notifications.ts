import "server-only";
import { z } from "zod";
import { dublinDate } from "@/lib/billing/period";
import { irishDate, invoiceNumber } from "@/lib/billing/invoice-pdf";
import { appUrl, billingPage } from "@/lib/email/links";
import { sendTemplate } from "@/lib/email/send";
import type { PropsOf, TemplateName } from "@/lib/email/templates";
import { logger } from "@/lib/logger";
import { formatCents } from "@/lib/money";
import {
  orgOwnerEmails,
  trialEndingCandidates,
  trialEndingClaim,
  trialEndingRelease,
} from "@/lib/ops/db";
import type { JobHandler } from "../boss";
import { read as readInvoice } from "./billing";

/**
 * One-off account emails (welcome, payment received, account reopened) and the "trial ends in
 * 3 days" reminder. Each job reads who to email from an ops.* function (never from the payload),
 * sends one email per owner and throws when nobody could be reached, so pg-boss retries. The
 * trial reminder is claimed in the database first, so it goes out once per business.
 */

const TRIAL_REMINDER_DAYS = 3;

const owners = z.object({ org_id: z.uuid(), org_name: z.string(), emails: z.array(z.string()) });

async function loadOwners(orgId: string) {
  const raw = await orgOwnerEmails(orgId);
  return raw ? owners.parse(raw) : null;
}

/** Sends to every address; true if at least one got it. */
async function sendAll<N extends TemplateName>(
  emails: string[],
  template: N,
  props: PropsOf<N>,
): Promise<boolean> {
  let sent = 0;
  for (const to of emails) {
    if ((await sendTemplate({ to, template, props })) === "sent") sent++;
  }
  return sent > 0;
}

const dashboard = (orgId: string) => `${appUrl()}/o/${orgId}/dashboard`;

export async function welcomeJob(orgId: string): Promise<void> {
  const o = await loadOwners(orgId);
  if (!o || o.emails.length === 0) return;
  const ok = await sendAll(o.emails, "welcome", {
    businessName: o.org_name,
    dashboardUrl: dashboard(o.org_id),
  });
  if (!ok) throw new Error("welcome email could not be sent");
}

export async function accountUnpausedJob(orgId: string): Promise<void> {
  const o = await loadOwners(orgId);
  if (!o || o.emails.length === 0) return;
  const ok = await sendAll(o.emails, "accountUnpaused", {
    businessName: o.org_name,
    dashboardUrl: dashboard(o.org_id),
  });
  if (!ok) throw new Error("account reopened email could not be sent");
}

/**
 * Payment received. If this payment also reopened a paused business (resumed today), the owners get
 * the "open again" email too.
 */
export async function paymentReceivedJob(invoiceId: string, now = new Date()): Promise<void> {
  const d = await readInvoice(invoiceId);
  if (!d || d.invoice.status !== "paid" || d.emails.length === 0) return;
  const ok = await sendAll(d.emails, "paymentReceived", {
    businessName: d.org_name,
    invoiceNo: invoiceNumber(d.invoice.invoice_no),
    amount: formatCents(d.invoice.total_cents),
    billingUrl: billingPage(d.invoice.org_id),
  });
  if (!ok) throw new Error("payment received email could not be sent");
  if (d.resumed_on && d.resumed_on === dublinDate(now)) {
    await sendAll(d.emails, "accountUnpaused", {
      businessName: d.org_name,
      dashboardUrl: dashboard(d.invoice.org_id),
    });
  }
}

const candidates = z.array(
  z.object({ org_id: z.uuid(), org_name: z.string(), trial_ends_on: z.string() }),
);

/** Hourly: remind every owner whose trial ends within 3 Irish days. Once per business. */
export async function trialEndingJob(now = new Date()): Promise<void> {
  const list = candidates.parse(await trialEndingCandidates(dublinDate(now), TRIAL_REMINDER_DAYS));
  let sent = 0;
  for (const c of list) {
    if (!(await trialEndingClaim(c.org_id, TRIAL_REMINDER_DAYS))) continue; // another worker has it
    let ok = false;
    try {
      const o = await loadOwners(c.org_id);
      ok =
        !!o && o.emails.length > 0
          ? await sendAll(o.emails, "trialEnding", {
              businessName: c.org_name,
              trialEndsOn: irishDate(c.trial_ends_on),
              billingUrl: billingPage(c.org_id),
            })
          : false;
    } finally {
      if (!ok) await trialEndingRelease(c.org_id); // try again on the next run
    }
    if (ok) sent++;
  }
  if (sent) logger.info({ job: "trial-ending-email", sent }, "trial reminders sent");
}

const orgPayload = z.object({ org_id: z.uuid() });
const invoicePayload = z.object({ invoice_id: z.uuid() });

export const NOTIFICATION_HANDLERS: JobHandler[] = [
  {
    name: "email-welcome",
    schema: orgPayload,
    handle: (data) => welcomeJob(orgPayload.parse(data).org_id),
  },
  {
    name: "email-account-unpaused",
    schema: orgPayload,
    handle: (data) => accountUnpausedJob(orgPayload.parse(data).org_id),
  },
  {
    name: "email-payment-received",
    schema: invoicePayload,
    handle: (data) => paymentReceivedJob(invoicePayload.parse(data).invoice_id),
  },
  {
    name: "trial-ending-email",
    schema: z.object({}),
    cron: "17 * * * *",
    handle: () => trialEndingJob(),
  },
];
