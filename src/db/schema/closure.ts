import { sql } from "drizzle-orm";
import { check, index, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

/**
 * A business asking to close its account. 30 days after `requested_at` (`effective_at`) a job erases
 * the personal data and sets the business to `closed`; the sales, VAT and billing records stay for
 * six years and are then purged. Written only by `public.request/cancel_account_closure` and the
 * `ops.closure_*` functions; owners can read their own.
 *
 * `org_id` deliberately has NO foreign key: the row is the record that the business existed and was
 * closed, and it must outlive the purge that deletes the business itself. It holds no personal data.
 */
export const accountClosures = pgTable(
  "account_closures",
  {
    id: uuid("id").primaryKey(),
    orgId: uuid("org_id").notNull(),
    requestedBy: uuid("requested_by").notNull(),
    requestedAt: timestamp("requested_at", { withTimezone: true }).notNull().defaultNow(),
    effectiveAt: timestamp("effective_at", { withTimezone: true }).notNull(),
    /** The organisation's status when the closure was requested, put back if it is cancelled. */
    priorStatus: text("prior_status").notNull(),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    /** When the "7 days left" reminder went out (null = not yet). */
    reminderSentAt: timestamp("reminder_sent_at", { withTimezone: true }),
    /** Personal data erased and the business closed. */
    erasedAt: timestamp("erased_at", { withTimezone: true }),
    /** Everything deleted, six years after the last record. */
    purgedAt: timestamp("purged_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // One open request per business at a time.
    uniqueIndex("account_closures_one_open_idx")
      .on(t.orgId)
      .where(sql`${t.cancelledAt} is null and ${t.erasedAt} is null`),
    index("account_closures_org_idx").on(t.orgId, t.requestedAt),
    check(
      "account_closures_prior_status",
      sql`${t.priorStatus} in ('trial', 'active', 'read_only')`,
    ),
    check("account_closures_effective", sql`${t.effectiveAt} > ${t.requestedAt}`),
  ],
);
