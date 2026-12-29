import "server-only";
import postgres from "postgres";

/**
 * The ONLY privileged database access in the app (besides pg-boss itself in src/lib/jobs).
 * It connects with JOBS_DATABASE_URL, which bypasses RLS, so it may only call the
 * SECURITY DEFINER functions in schema `ops` (migration 0006). Never add a query that touches a
 * table directly. `scripts/check-privileged-imports.ts` (CI) limits which files may import this.
 */

let client: postgres.Sql | undefined;

function db(): postgres.Sql {
  if (client) return client;
  const url = process.env.JOBS_DATABASE_URL;
  if (!url) throw new Error("JOBS_DATABASE_URL is not set");
  client = postgres(url, {
    max: 2, // with pg-boss's 3 this keeps each instance at 5 connections
    idle_timeout: 30,
    connect_timeout: 5,
    prepare: false,
    onnotice: () => {},
    connection: { application_name: "tillflow-ops" },
  });
  return client;
}

export type RateLimitResult = { allowed: boolean; remaining: number; retryAfterSeconds: number };

export async function checkRateLimit(
  bucket: string,
  keyHash: string,
  max: number,
  windowSeconds: number,
): Promise<RateLimitResult> {
  const [row] = await db()<{ allowed: boolean; remaining: number; retry_after_seconds: number }[]>`
    select * from ops.check_rate_limit(${bucket}, ${keyHash}, ${max}, ${windowSeconds})`;
  if (!row) throw new Error("check_rate_limit returned no row");
  return {
    allowed: row.allowed,
    remaining: row.remaining,
    retryAfterSeconds: row.retry_after_seconds,
  };
}

export type ErrorRecord = {
  fingerprint: string;
  source: "server" | "browser" | "job";
  message: string;
  stack: string | null;
  route: string | null;
  environment: string;
  context: Record<string, string>;
};

export async function recordError(e: ErrorRecord) {
  const [row] = await db()<{ is_new: boolean; should_alert: boolean; occurrences: number }[]>`
    select * from ops.record_error(${e.fingerprint}, ${e.source}, ${e.message}, ${e.stack},
                                   ${e.route}, ${e.environment}, ${db().json(e.context)})`;
  return {
    isNew: row?.is_new === true,
    shouldAlert: row?.should_alert === true,
    occurrences: row?.occurrences ?? 0,
  };
}

export type DigestRow = {
  fingerprint: string;
  source: string;
  message: string;
  route: string | null;
  occurrences: number;
  status: string;
  first_seen_at: Date;
  last_seen_at: Date;
};

export async function errorDigest(since: Date): Promise<DigestRow[]> {
  return db()<DigestRow[]>`select * from ops.error_digest(${since})`;
}

export async function pruneErrorEvents(days = 90): Promise<number> {
  const [row] = await db()<{ n: number }[]>`select ops.prune_error_events(${days}) as n`;
  return row?.n ?? 0;
}

export async function cleanupRateLimits(): Promise<number> {
  const [row] = await db()<{ n: number }[]>`select ops.cleanup_rate_limits() as n`;
  return row?.n ?? 0;
}

/** True exactly once per (job, period) across all instances. */
export async function claimJobRun(job: string, period: string): Promise<boolean> {
  const [row] = await db()<{ claimed: boolean }[]>`
    select ops.claim_job_run(${job}, ${period}) as claimed`;
  return row?.claimed === true;
}

export async function pruneJobRuns(days = 30): Promise<number> {
  const [row] = await db()<{ n: number }[]>`select ops.prune_job_runs(${days}) as n`;
  return row?.n ?? 0;
}

export async function touchHeartbeat(): Promise<void> {
  await db()`select ops.touch_heartbeat()`;
}

/** Seconds since the job worker last beat (null if never). Throws if the database is down. */
export async function heartbeatAgeSeconds(): Promise<number | null> {
  const [row] = await db()<{ age: number | null }[]>`select ops.heartbeat_age_seconds() as age`;
  return row?.age ?? null;
}

// ---------------------------------------------------------------- sale sync (step 1.6)
// The sync route has authenticated the user and re-priced the sale; these functions re-check
// membership and register ownership themselves and write in one transaction.

export type RecordSaleResult = "created" | "duplicate" | "receipt_clash" | "exchange_pending";

/**
 * `tokenHash`: the till's device token hash; the database then refuses a sale for any other shop or
 * till. Only the back office's Try again (a signed-in manager, already checked) passes none.
 */
export async function recordSale(
  payload: unknown,
  tokenHash: string | null,
): Promise<RecordSaleResult> {
  const [row] = await db()<{ r: RecordSaleResult }[]>`
    select ops.record_sale(${db().json(payload as postgres.JSONValue)}, ${tokenHash}) as r`;
  if (!row) throw new Error("record_sale returned no row");
  return row.r;
}

// ---------------------------------------------------------------- refunds (step 2.2)

export type RecordRefundResult = "created" | "duplicate" | "receipt_clash" | "original_missing";

/** Writes a refund, void or exchange return in one transaction (the original sale is never touched). */
export async function recordRefund(
  payload: unknown,
  tokenHash: string,
): Promise<RecordRefundResult> {
  const [row] = await db()<{ r: RecordRefundResult }[]>`
    select ops.record_refund(${db().json(payload as postgres.JSONValue)}, ${tokenHash}) as r`;
  if (!row) throw new Error("record_refund returned no row");
  return row.r;
}

/** Sales of the till's own shop to refund (by id, till + receipt number, or serial). null: not paired. */
export async function deviceFindSale(tokenHash: string, query: unknown): Promise<unknown> {
  const [row] = await db()<{ s: unknown }[]>`
    select ops.device_find_sale(${tokenHash}, ${db().json(query as postgres.JSONValue)}) as s`;
  return row?.s ?? null;
}

/** Customers of the till's own shop matching `q` (name, email, phone). null: not paired. */
export async function deviceCustomerSearch(tokenHash: string, q: string): Promise<unknown> {
  const [row] = await db()<
    { r: unknown }[]
  >`select ops.device_customer_search(${tokenHash}, ${q}) as r`;
  return row?.r ?? null;
}

/** Adds a customer to the till's shop. null: not paired. A taken email throws 23505. */
export async function deviceCustomerCreate(tokenHash: string, input: unknown): Promise<unknown> {
  const [row] = await db()<{ r: unknown }[]>`
    select ops.device_customer_create(${tokenHash}, ${db().json(input as postgres.JSONValue)}) as r`;
  return row?.r ?? null;
}

export async function deviceRefundsKnown(tokenHash: string, ids: string[]): Promise<string[]> {
  const rows = await db()<{ id: string }[]>`
    select ops.device_refunds_known(${tokenHash}, ${ids}::uuid[]) as id`;
  return rows.map((r) => r.id);
}

/** The shop's refund approval limit and this till's last refund number (ops.device_refund_meta). */
export async function deviceRefundMeta(tokenHash: string): Promise<unknown> {
  const [row] = await db()<{ m: unknown }[]>`select ops.device_refund_meta(${tokenHash}) as m`;
  return row?.m ?? null;
}

/** The version of the shop's logo, or null without one (ops.device_logo_version). */
export async function deviceLogoVersion(tokenHash: string): Promise<string | null> {
  const [row] = await db()<{ v: string | null }[]>`
    select ops.device_logo_version(${tokenHash}) as v`;
  return row?.v ?? null;
}

/** The shop's logo (PNG bytes), or null without one (ops.device_logo). */
export async function deviceLogo(tokenHash: string): Promise<Buffer | null> {
  const [row] = await db()<{ b: Buffer | null }[]>`select ops.device_logo(${tokenHash}) as b`;
  return row?.b ?? null;
}

/** The shop's service charge and this till's floor plan (ops.device_restaurant_meta). */
export async function deviceRestaurantMeta(tokenHash: string): Promise<unknown> {
  const [row] = await db()<{ m: unknown }[]>`select ops.device_restaurant_meta(${tokenHash}) as m`;
  return row?.m ?? null;
}

export type TabEventResult = "recorded" | "duplicate";

/** One restaurant tab event from a paired till (ops.record_tab_event); idempotent by event id. */
export async function recordTabEvent(tokenHash: string, event: unknown): Promise<TabEventResult> {
  const [row] = await db()<{ r: TabEventResult }[]>`
    select ops.record_tab_event(${tokenHash}, ${db().json(event as postgres.JSONValue)}) as r`;
  if (!row) throw new Error("record_tab_event returned no row");
  return row.r;
}

export async function recordSyncRejection(payload: unknown): Promise<void> {
  await db()`select ops.record_sync_rejection(${db().json(payload as postgres.JSONValue)})`;
}

export async function touchRegister(orgId: string, registerId: string, userId: string) {
  await db()`select ops.touch_register(${orgId}, ${registerId}, ${userId})`;
}

// ---------------------------------------------------------------- device pairing and PINs (step 1.7)
// A paired till holds only a device token; the app passes its SHA-256 hash. Each function resolves
// the shop and the till from that hash itself and never trusts an org or register id from the till.

export type DeviceContext = { orgId: string; registerId: string; locationId: string };

/** Who is this token? null when unknown, revoked or the shop is closed. Also the till's heartbeat. */
export async function deviceAuth(tokenHash: string): Promise<DeviceContext | null> {
  const [row] = await db()<{ org_id: string; register_id: string; location_id: string }[]>`
    select * from ops.device_auth(${tokenHash})`;
  return row
    ? { orgId: row.org_id, registerId: row.register_id, locationId: row.location_id }
    : null;
}

/** Exchanges a pairing code (hashed) for the till it was issued for. null: unknown, used or expired. */
export async function pairRegister(
  codeHash: string,
  tokenHash: string,
): Promise<{ orgId: string; registerId: string } | null> {
  const [row] = await db()<{ org_id: string; register_id: string }[]>`
    select * from ops.pair_register(${codeHash}, ${tokenHash})`;
  return row ? { orgId: row.org_id, registerId: row.register_id } : null;
}

export async function deviceFeedMeta(tokenHash: string): Promise<unknown> {
  const [row] = await db()<{ m: unknown }[]>`select ops.device_feed_meta(${tokenHash}) as m`;
  return row?.m ?? null;
}

/** Timezone, VAT rates and the discount threshold of the till's shop, for re-pricing synced sales. */
export async function deviceSyncMeta(tokenHash: string): Promise<unknown> {
  const [row] = await db()<{ m: unknown }[]>`select ops.device_sync_meta(${tokenHash}) as m`;
  return row?.m ?? null;
}

/** The payment types of the till's location and the shop's business type (ops.device_tender_types). */
export async function deviceTenderTypes(tokenHash: string): Promise<unknown> {
  const [row] = await db()<{ m: unknown }[]>`select ops.device_tender_types(${tokenHash}) as m`;
  return row?.m ?? null;
}

export type FeedTable =
  | "categories"
  | "products"
  | "variants"
  | "modifier_groups"
  | "modifiers"
  | "product_modifier_groups";

export async function deviceFeedTable(
  tokenHash: string,
  table: FeedTable,
  since: Date | null,
  after: string | null,
  limit: number,
): Promise<unknown[] | null> {
  const [row] = await db()<{ t: unknown[] | null }[]>`
    select ops.device_feed_table(${tokenHash}, ${table}, ${since}, ${after}, ${limit}) as t`;
  return row?.t ?? null;
}

export async function deviceSaleCatalogAsOf(
  tokenHash: string,
  variantIds: string[],
  modifierIds: string[],
  at: Date,
): Promise<unknown> {
  const [row] = await db()<{ c: unknown }[]>`
    select ops.device_sale_catalog_as_of(${tokenHash}, ${variantIds}::uuid[], ${modifierIds}::uuid[], ${at}) as c`;
  return row?.c ?? null;
}

export async function deviceSalesKnown(tokenHash: string, ids: string[]): Promise<string[]> {
  const rows = await db()<{ id: string }[]>`
    select ops.device_sales_known(${tokenHash}, ${ids}::uuid[]) as id`;
  return rows.map((r) => r.id);
}

export type PinAttemptBegin =
  | { status: "ok"; pinHash: string; role: "owner" | "manager" | "cashier" }
  | { status: "locked"; lockedUntil: Date }
  | { status: "no_pin" };

/** Reserves one attempt BEFORE the PIN is checked (see migration 0022), so parallel guesses cannot beat the limit. */
export async function pinAttemptBegin(tokenHash: string, userId: string): Promise<PinAttemptBegin> {
  const [row] = await db()<
    {
      status: string;
      pin_hash: string | null;
      role: "owner" | "manager" | "cashier" | null;
      locked_until: Date | null;
    }[]
  >`select * from ops.pin_attempt_begin(${tokenHash}, ${userId})`;
  if (!row) throw new Error("pin_attempt_begin returned no row");
  if (row.status === "ok" && row.pin_hash && row.role) {
    return { status: "ok", pinHash: row.pin_hash, role: row.role };
  }
  if (row.status === "locked" && row.locked_until) {
    return { status: "locked", lockedUntil: row.locked_until };
  }
  return { status: "no_pin" };
}

export async function pinAttemptFinish(
  tokenHash: string,
  userId: string,
  ok: boolean,
): Promise<{ locked: boolean; lockedUntil: Date | null }> {
  const [row] = await db()<{ locked: boolean; locked_until: Date | null }[]>`
    select * from ops.pin_attempt_finish(${tokenHash}, ${userId}, ${ok})`;
  return { locked: row?.locked === true, lockedUntil: row?.locked_until ?? null };
}

export type ApprovalPurpose = "discount" | "no_sale" | "refund" | "void_item";

/**
 * Turns a manager PIN the server just verified into a single-use proof (register_approvals) for one
 * sale or event on this till. The sale/event carries only the returned id; the database derives the
 * approver from it.
 */
export async function issueApproval(
  tokenHash: string,
  userId: string,
  purpose: ApprovalPurpose,
  /** A refund approval is for one sale and up to a value in cents; other purposes carry neither. */
  bind?: { saleId: string; maxCents: number },
): Promise<string> {
  const [row] = await db()<{ id: string }[]>`
    select ops.issue_approval(${tokenHash}, ${userId}, ${purpose},
                              ${bind?.saleId ?? null}::uuid, ${bind?.maxCents ?? null}::integer) as id`;
  if (!row) throw new Error("issue_approval returned no row");
  return row.id;
}

/**
 * A short-lived, server-signed "serving as" token for someone whose PIN the unlock route has just
 * verified: it names the person, the shop and the till. record_refund and the sale lookup verify it
 * in the database, so who is serving never rests on what the till says.
 */
export async function issueServingToken(tokenHash: string, userId: string): Promise<string> {
  const [row] = await db()<{ t: string }[]>`
    select ops.issue_serving_token(${tokenHash}, ${userId}) as t`;
  if (!row) throw new Error("issue_serving_token returned no row");
  return row.t;
}

export async function recordRegisterEvents(tokenHash: string, events: unknown): Promise<string[]> {
  const rows = await db()<{ id: string }[]>`
    select ops.record_register_events(${tokenHash}, ${db().json(events as postgres.JSONValue)}) as id`;
  return rows.map((r) => r.id);
}

// ---------------------------------------------------------------- shifts (step 2.3)

export type ShiftEventResult = "recorded" | "duplicate";

/** One open / cash in-out / close event from a paired till's shift outbox (idempotent by id). */
export async function recordShiftEvent(
  tokenHash: string,
  event: unknown,
): Promise<ShiftEventResult> {
  const [row] = await db()<{ r: ShiftEventResult }[]>`
    select ops.record_shift_event(${tokenHash}, ${db().json(event as postgres.JSONValue)}) as r`;
  if (!row) throw new Error("record_shift_event returned no row");
  return row.r;
}

/** What the Z email needs: the stored report, shop and till names, and the owners' addresses. */
export async function shiftZEmailData(shiftId: string): Promise<unknown> {
  const [row] = await db()<{ d: unknown }[]>`select ops.shift_z_email_data(${shiftId}) as d`;
  return row?.d ?? null;
}

// ---------------------------------------------------------------- bulk import

export type ImportStart = {
  org_id: string;
  type?: "products" | "stock" | "customers" | "suppliers";
  mode: "create" | "upsert" | "count" | "received";
  match_key: "sku" | "barcode" | "email" | "name";
  mapping: Record<string, string | null>;
  file_name: string;
  total_rows: number;
  business_type: string;
};

/** Marks a confirmed import as running and returns its settings; null if there is nothing to do. */
export async function importBegin(importId: string, userId: string): Promise<ImportStart | null> {
  const [row] = await db()<{ r: ImportStart | null }[]>`
    select ops.import_begin(${importId}, ${userId}) as r`;
  return row?.r ?? null;
}

export async function importFile(importId: string): Promise<Buffer | null> {
  const [row] = await db()<{ b: Buffer | null }[]>`select ops.import_file(${importId}) as b`;
  return row?.b ?? null;
}

export type ImportBatchResult = { ref: string; status: "ok" | "error"; code?: string }[];

export async function importApplyBatch(batch: unknown): Promise<ImportBatchResult> {
  const [row] = await db()<{ r: ImportBatchResult }[]>`
    select ops.import_apply_batch(${db().json(batch as postgres.JSONValue)}) as r`;
  if (!row) throw new Error("import_apply_batch returned no row");
  return row.r;
}

/** A batch of stock lines (see ops.import_apply_stock). */
export async function importApplyStock(batch: unknown): Promise<ImportBatchResult> {
  const [row] = await db()<{ r: ImportBatchResult }[]>`
    select ops.import_apply_stock(${db().json(batch as postgres.JSONValue)}) as r`;
  if (!row) throw new Error("import_apply_stock returned no row");
  return row.r;
}

/** A batch of suppliers (see ops.import_apply_suppliers). */
export async function importApplySuppliers(batch: unknown): Promise<ImportBatchResult> {
  const [row] = await db()<{ r: ImportBatchResult }[]>`
    select ops.import_apply_suppliers(${db().json(batch as postgres.JSONValue)}) as r`;
  if (!row) throw new Error("import_apply_suppliers returned no row");
  return row.r;
}

/** A batch of customers (see ops.import_apply_customers). */
export async function importApplyCustomers(batch: unknown): Promise<ImportBatchResult> {
  const [row] = await db()<{ r: ImportBatchResult }[]>`
    select ops.import_apply_customers(${db().json(batch as postgres.JSONValue)}) as r`;
  if (!row) throw new Error("import_apply_customers returned no row");
  return row.r;
}

export async function importFinish(
  importId: string,
  ok: boolean,
  errorCount: number,
  errors: unknown,
  failure: string | null,
): Promise<void> {
  await db()`select ops.import_finish(${importId}, ${ok}, ${errorCount},
    ${db().json(errors as postgres.JSONValue)}, ${failure})`;
}

/** Deletes uploaded import files older than 7 days; returns how many. */
export async function importPurge(): Promise<number> {
  const [row] = await db()<{ n: number }[]>`select ops.import_purge() as n`;
  return row?.n ?? 0;
}

// ---------------------------------------------------------------- reports

/**
 * Rebuilds the report summary for days that had a sale or refund land (oldest first, at most
 * `limit`). With `daysBack` it first marks every shop's last N days, the nightly safety net for
 * renamed products and anything a trigger could have missed. Returns how many days were rebuilt.
 */
export async function rebuildDirtySummaries(limit = 200, daysBack = 0): Promise<number> {
  const [row] = await db()<{ n: number }[]>`
    select ops.rebuild_dirty_summaries(${limit}, ${daysBack}) as n`;
  return row?.n ?? 0;
}

// ---------------------------------------------------------------- whole-account export

export type AccountExportStart = { org_id: string; org_name: string };

/** Marks the export running and names its shop; null when there is nothing to do. */
export async function accountExportBegin(id: string): Promise<AccountExportStart | null> {
  const [row] = await db()<{ r: AccountExportStart | null }[]>`
    select ops.account_export_begin(${id}) as r`;
  return row?.r ?? null;
}

/** One page of an allow-listed table of the export's shop (no secrets) as plain objects. */
export async function accountExportRows(
  id: string,
  table: string,
  offset: number,
  limit: number,
): Promise<Record<string, unknown>[]> {
  const [row] = await db()<{ r: Record<string, unknown>[] }[]>`
    select ops.account_export_rows(${id}, ${table}, ${offset}, ${limit}) as r`;
  return row?.r ?? [];
}

export async function accountExportFinish(id: string, fileName: string, bytes: Buffer) {
  await db()`select ops.account_export_finish(${id}, ${fileName}, ${bytes})`;
}

export async function accountExportFail(id: string, code: string) {
  await db()`select ops.account_export_fail(${id}, ${code})`;
}

export type AccountExportMail = {
  org_id: string;
  org_name: string;
  file_name: string;
  size_bytes: number;
  expires_at: string;
  email: string | null;
};

export async function accountExportMailData(id: string): Promise<AccountExportMail | null> {
  const [row] = await db()<{ r: AccountExportMail | null }[]>`
    select ops.account_export_mail_data(${id}) as r`;
  return row?.r ?? null;
}

/** Deletes finished export files after 7 days; returns how many. */
export async function accountExportPurge(): Promise<number> {
  const [row] = await db()<{ n: number }[]>`select ops.account_export_purge() as n`;
  return row?.n ?? 0;
}

export type AccountExportOwners = {
  org_id: string;
  org_name: string;
  requested_at: string;
  emails: string[];
};

/** Every owner of the export's shop, to be told it was requested. */
export async function accountExportOwnerEmails(id: string): Promise<AccountExportOwners | null> {
  const [row] = await db()<{ r: AccountExportOwners | null }[]>`
    select ops.account_export_owner_emails(${id}) as r`;
  return row?.r ?? null;
}
// ---------------------------------------------------------------------------------------------
// Billing (migration 0055). Thin wrappers: every figure is decided in src/lib/billing and checked
// again by the database; none of these touches a table.

export type BillingCandidate = {
  org_id: string;
  sub_status: "trial" | "active" | "overdue" | "paused";
  anchor_date: string | null;
  resumed_on: string | null;
  trial_ends_at: string | null;
  last_period_start: string | null;
};

/** The saved platform price and trial length (migration 0064). Price is null until one is saved. */
export async function billingSettings(): Promise<{
  price_cents: number | null;
  trial_days: number;
} | null> {
  const [row] = await db()<{ s: { price_cents: number | null; trial_days: number } | null }[]>`
    select ops.billing_settings() as s`;
  return row?.s ?? null;
}

/** Gives every business without a subscription a trial one; returns how many were created. */
export async function billingEnsureSubscriptions(trialDays: number, priceCents: number) {
  const [row] = await db()<{ n: number }[]>`
    select ops.billing_ensure_subscriptions(${trialDays}, ${priceCents}) as n`;
  return row?.n ?? 0;
}

export async function billingCandidates(): Promise<BillingCandidate[]> {
  const [row] = await db()<{ c: BillingCandidate[] }[]>`select ops.billing_candidates() as c`;
  return row?.c ?? [];
}

export type InvoiceFigures = {
  id: string;
  org_id: string;
  period_start: string;
  period_end: string;
  amount_ex_vat_cents: number;
  vat_rate_bp: number;
  vat_cents: number;
  total_cents: number;
  due_on: string;
  payment_reference: string;
  supplier_name: string;
  supplier_address: string;
  supplier_vat_number: string;
};

export type IssuedInvoiceRow = {
  created: boolean;
  id: string;
  invoice_no: number;
  payment_reference: string;
};

/** Issues one invoice. Throws a postgres error with code 23505 when the reference is taken. */
export async function billingIssueInvoice(f: InvoiceFigures): Promise<IssuedInvoiceRow> {
  const [row] = await db()<{ r: IssuedInvoiceRow }[]>`
    select ops.billing_issue_invoice(${db().json(f)}) as r`;
  if (!row) throw new Error("billing_issue_invoice returned no row");
  return row.r;
}

export async function billingPendingEmails(): Promise<string[]> {
  const [row] = await db()<{ ids: string[] }[]>`select ops.billing_pending_emails() as ids`;
  return row?.ids ?? [];
}

export async function billingMarkEmailed(invoiceId: string) {
  await db()`select ops.billing_mark_emailed(${invoiceId})`;
}

/** The invoice row, the business and the owners' addresses; null for an unknown id. */
export async function billingInvoiceContext(invoiceId: string): Promise<unknown> {
  const [row] = await db()<{ c: unknown }[]>`select ops.billing_invoice_context(${invoiceId}) as c`;
  return row?.c ?? null;
}

export type OpenInvoice = {
  id: string;
  org_id: string;
  due_on: string;
  reminder_1_sent: boolean;
  reminder_2_sent: boolean;
  sub_status: "trial" | "active" | "overdue" | "paused" | null;
  org_status: string;
};

export async function billingOpenInvoices(): Promise<OpenInvoice[]> {
  const [row] = await db()<{ o: OpenInvoice[] }[]>`select ops.billing_open_invoices() as o`;
  return row?.o ?? [];
}

export async function billingReminderClaim(invoiceId: string, n: 1 | 2): Promise<boolean> {
  const [row] = await db()<{ ok: boolean }[]>`
    select ops.billing_reminder_claim(${invoiceId}, ${n}) as ok`;
  return row?.ok ?? false;
}

export async function billingReminderRelease(invoiceId: string, n: 1 | 2) {
  await db()`select ops.billing_reminder_release(${invoiceId}, ${n})`;
}

export async function billingMarkOverdue(orgId: string) {
  await db()`select ops.billing_mark_overdue(${orgId})`;
}

/** Pauses the business (read-only) unless a super-admin's hold is still running; true if it did. */
export async function billingPause(orgId: string, invoiceId: string, today: string) {
  const [row] = await db()<{ ok: boolean }[]>`
    select ops.billing_pause(${orgId}, ${invoiceId}, ${today}::date) as ok`;
  return row?.ok ?? false;
}

/** True while the till's business is paused or closed (ops.device_billing_state). */
export async function deviceBillingReadOnly(tokenHash: string): Promise<boolean> {
  const [row] = await db()<{ m: { read_only?: boolean } | null }[]>`
    select ops.device_billing_state(${tokenHash}) as m`;
  return row?.m?.read_only === true;
}

// ---------------------------------------------------------------------------------------------
// Email notifications (migration 0059). They return only what an email needs.

/** The business name and every owner's address; null for an unknown business. */
export async function orgOwnerEmails(orgId: string): Promise<unknown> {
  const [row] = await db()<{ r: unknown }[]>`select ops.org_owner_emails(${orgId}) as r`;
  return row?.r ?? null;
}

/** Businesses on trial whose trial ends within `days` Irish days and that were not told yet. */
export async function trialEndingCandidates(today: string, days: number): Promise<unknown> {
  const [row] = await db()<{ r: unknown }[]>`
    select ops.trial_ending_candidates(${today}::date, ${days}) as r`;
  return row?.r ?? [];
}

export async function trialEndingClaim(orgId: string, days: number): Promise<boolean> {
  const [row] = await db()<{ ok: boolean }[]>`
    select ops.trial_ending_claim(${orgId}, ${days}) as ok`;
  return row?.ok ?? false;
}

export async function trialEndingRelease(orgId: string): Promise<void> {
  await db()`select ops.trial_ending_release(${orgId})`;
}

/** Counts, the shop and the uploader's address for a finished import; null while it is not done. */
export async function importNotifyData(importId: string): Promise<unknown> {
  const [row] = await db()<{ r: unknown }[]>`select ops.import_notify_data(${importId}) as r`;
  return row?.r ?? null;
}

// ---------------------------------------------------------------------------------------------
// Closing an account (migration 0061). Called only by the account-closure jobs.

export async function closureDue(): Promise<unknown> {
  const [row] = await db()<{ r: unknown }[]>`select ops.closure_due() as r`;
  return row?.r ?? [];
}

export async function closureReminderDue(): Promise<unknown> {
  const [row] = await db()<{ r: unknown }[]>`select ops.closure_reminder_due() as r`;
  return row?.r ?? [];
}

/** True for the one worker that gets to send the reminder. */
export async function closureReminderClaim(id: string): Promise<boolean> {
  const [row] = await db()<{ ok: boolean }[]>`select ops.closure_reminder_claim(${id}) as ok`;
  return row?.ok ?? false;
}

/** The business name, the erase day and every owner's address; null for an unknown closure. */
export async function closureEmailData(id: string): Promise<unknown> {
  const [row] = await db()<{ r: unknown }[]>`select ops.closure_email_data(${id}) as r`;
  return row?.r ?? null;
}

/** Erases the personal data and closes the business. Returns the owners' addresses read before
 * their logins were deleted, or null when there was nothing to do. */
export async function closureErase(id: string): Promise<unknown> {
  const [row] = await db()<{ r: unknown }[]>`select ops.closure_erase(${id}) as r`;
  return row?.r ?? null;
}

export async function closurePurgeDue(): Promise<unknown> {
  const [row] = await db()<{ r: unknown }[]>`select ops.closure_purge_due() as r`;
  return row?.r ?? [];
}

export async function closurePurge(id: string): Promise<boolean> {
  const [row] = await db()<{ ok: boolean }[]>`select ops.closure_purge(${id}) as ok`;
  return row?.ok ?? false;
}
