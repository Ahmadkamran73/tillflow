import "server-only";
import { z } from "zod";
import { appUrl } from "@/lib/email/links";
import { sendTemplate } from "@/lib/email/send";
import type { PropsOf, TemplateName } from "@/lib/email/templates";
import { logger } from "@/lib/logger";
import {
  closureDue,
  closureEmailData,
  closureErase,
  closurePurge,
  closurePurgeDue,
  closureReminderClaim,
  closureReminderDue,
} from "@/lib/ops/db";
import type { JobHandler } from "../boss";

/**
 * Closing an account (docs/specs/legal-and-data-rights.md). Every step reads what it needs from an
 * ops.* function and is safe to run twice. The erase is one database transaction; the last email is
 * sent afterwards to the addresses read just before the logins were deleted (best effort: those
 * addresses exist nowhere else any more).
 */

const idRows = z.array(z.object({ id: z.uuid(), org_id: z.uuid() }));
const reminderRows = z.array(z.object({ id: z.uuid(), org_id: z.uuid() }));
const emailData = z.object({
  org_id: z.uuid(),
  org_name: z.string(),
  effective_at: z.string(),
  emails: z.array(z.string()),
});
const erased = z.object({ org_id: z.uuid(), org_name: z.string(), emails: z.array(z.string()) });

const dayFormat = new Intl.DateTimeFormat("en-IE", {
  dateStyle: "long",
  timeZone: "Europe/Dublin",
});

export const privacyPage = (orgId: string) => `${appUrl()}/o/${orgId}/settings/privacy`;

async function sendAll<N extends TemplateName>(emails: string[], template: N, props: PropsOf<N>) {
  let sent = 0;
  for (const to of emails) {
    if ((await sendTemplate({ to, template, props })) === "sent") sent++;
  }
  return sent;
}

/** Tells every owner the closure was requested. Queued by the request action. */
export async function closureRequestedJob(closureId: string): Promise<void> {
  const raw = await closureEmailData(closureId);
  if (!raw) return;
  const d = emailData.parse(raw);
  if (d.emails.length === 0) return;
  const sent = await sendAll(d.emails, "accountClosureRequested", {
    businessName: d.org_name,
    eraseOn: dayFormat.format(new Date(d.effective_at)),
    privacyUrl: privacyPage(d.org_id),
  });
  if (sent === 0) throw new Error("closure email could not be sent");
}

/** Hourly: the 7-day reminder (once per closure), then the erase of every closure that is due. */
export async function closureJob(): Promise<void> {
  for (const r of reminderRows.parse(await closureReminderDue())) {
    if (!(await closureReminderClaim(r.id))) continue;
    const d = emailData.parse(await closureEmailData(r.id));
    await sendAll(d.emails, "accountClosureReminder", {
      businessName: d.org_name,
      eraseOn: dayFormat.format(new Date(d.effective_at)),
      privacyUrl: privacyPage(d.org_id),
    });
  }

  for (const c of idRows.parse(await closureDue())) {
    const raw = await closureErase(c.id);
    if (!raw) continue; // cancelled, or another worker did it
    const o = erased.parse(raw);
    logger.info(
      { job: "account-closure", closure: c.id },
      "account closed and personal data erased",
    );
    try {
      await sendAll(o.emails, "accountClosed", { businessName: o.org_name });
    } catch {
      // The erase has happened; the email is only a courtesy.
    }
  }
}

/** Daily: delete everything about businesses whose six years are over. */
export async function closurePurgeJob(): Promise<void> {
  for (const c of idRows.parse(await closurePurgeDue())) {
    if (await closurePurge(c.id)) {
      logger.info(
        { job: "account-closure-purge", closure: c.id },
        "business purged after retention",
      );
    }
  }
}

export const CLOSURE_HANDLERS: JobHandler[] = [
  {
    name: "email-closure-requested",
    schema: z.object({ closure_id: z.uuid() }),
    handle: (data) =>
      closureRequestedJob(z.object({ closure_id: z.uuid() }).parse(data).closure_id),
  },
  {
    name: "account-closure",
    schema: z.object({}),
    cron: "23 * * * *",
    handle: () => closureJob(),
  },
  {
    name: "account-closure-purge",
    schema: z.object({}),
    cron: "41 3 * * *",
    handle: () => closurePurgeJob(),
  },
];
