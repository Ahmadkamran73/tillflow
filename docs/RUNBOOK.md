# Tillflow POS: operations runbook

For whoever is on call. Plain steps, in the order you need them. Deployment is in `docs/DEPLOY.md`; this file is for when something is wrong, for backups, and for the routine jobs only a person can do.

**Never** run anything destructive (`drop`, `truncate`, `supabase db reset`, a restore in place) against the production project without a second person reading the command. Never paste secrets into chat or tickets.

Items marked **[CONFIRM]** are decisions or facts the owner must settle; nothing here pretends they are decided.

## 1. First five minutes of any incident

1. Open `https://pos.tillflow.ie/api/health`. Read three fields: `status`, `database`, `jobs`.
   - `database` not ok: go to section 3 (database down).
   - `jobs` not ok (no heartbeat for 5 minutes): the pg-boss worker has stopped. Restart the app in hPanel; the worker starts with it. Check again after two minutes.
   - Page does not load at all: check Hostinger's status and the app in hPanel (section 2).
2. Tills keep selling during an outage: they work offline and send sales when the connection returns. You are not racing the clock to save sales, but tell shops not to clear browser data on a till while it shows "Offline (n waiting)".
3. Write down the time you started and what you saw. You need it for the incident record (section 7).

## 2. The app does not respond

- Hostinger hPanel > the production app > check it is running, read the build and runtime logs, redeploy the last good commit. Do not deploy a new change to fix an outage unless the last good commit is itself broken.
- A bad release: the database only moves forward. Roll the app back to the previous commit; new migrations are written so the previous app still works (see `docs/DEPLOY.md`). If a migration itself is bad, fix forward with a NEW migration. Never edit an applied migration.
- Visitor IP and rate limits rely on Hostinger's `X-Real-IP`; if everyone is suddenly rate-limited, check that header first.

## 3. The database is down or wrong

1. Supabase dashboard > the `tillflow-prod` project > Reports and Logs. Check for a Supabase incident first (status page).
2. If the connection pool is exhausted: restart the app (it reopens its pools); a pool of 3 is used by the job worker, the rest by requests.
3. Data wrong or lost (bad migration, bad manual SQL, deleted rows): go to section 4 (restore). Do not "fix" append-only tables by hand: sales, refunds, payments, shifts, the stock ledger and the audit log are corrected only by new rows (refund, void, adjustment).

## 4. Backups and restore

### What exists

- Supabase keeps backups of the production project and, with point-in-time recovery (PITR) enabled, lets you restore to any second inside the retention window. PLAN.md section 6 assumes PITR. **[CONFIRM]** that the production project is on a plan that includes PITR and what its retention window is (the dashboard shows it under Database > Backups). If it is not enabled, enabling it is a blocker for the pilot gate.
- Nothing else is a backup: staging is not a copy of production, and the in-app "Export all my data" ZIP is a customer's own export, not a disaster-recovery copy.
- **Targets, proposed [CONFIRM]:** recovery point 15 minutes or better (PITR), recovery time within 4 hours of deciding to restore. Offline tills hold unsent sales on the device, so a restore that loses the last minutes is usually refilled when tills reconnect (each sale has an idempotency key, replays are safe).

### Restore test (monthly, and once before the pilot gate)

A backup you have never restored is a hope. Do this against a COPY, never in place:

1. Supabase dashboard > `tillflow-prod` > Database > Backups. Restore into a NEW project (or the staging project if the dashboard offers only that), choosing a recent point in time. Wording and options change; read the current screen. A restore into a new project does not touch production.
2. Put the restored copy's session-pooler connection string in your local `.env.local` as `RESTORE_URL` (never in chat, never committed).
3. Run `pnpm check:restore --url-env=RESTORE_URL`. It is read-only and checks that:
   - every table still has row level security and a policy;
   - the append-only guards exist on sales, lines, payments, refunds, audit log and stock ledger;
   - each sale's VAT equals its lines' VAT and its payments add up to the amount due;
   - billing invoice numbers have no gaps; no business lacks an owner; stock levels equal the ledger.
     It also prints row counts and the newest sale and audit row, so you can see how far back the restore point is.
4. Run `pnpm check:rls --url-env=RESTORE_URL` too (read-only).
5. Compare the row counts with the live project (a few percent fewer rows in the newest tables is expected if the restore point is older).
6. Record the date, restore point, time taken from "start restore" to "checks pass", and any failure, in `docs/STATUS.md`. Delete the restored copy afterwards (it holds real customer data).

### Restoring production for real

Only the owner decides. Steps: stop writes first (stop the app in hPanel; there is no maintenance mode), restore to the chosen point in the Supabase dashboard, run `pnpm check:restore` against production (read-only), start the app, watch `/api/health`, then tell shops what time range may be missing. Tills re-send queued sales; check "Needs attention" in the back office for rejections afterwards. Write the incident record (section 7).

## 5. Things that go wrong in normal running

| Symptom                                         | What it means                                            | What to do                                                                                                                                                              |
| ----------------------------------------------- | -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Shop says sales are not arriving                | Till offline, signed out, or the sale was rejected       | Back office > Sales > Needs attention shows rejected sales with the reason. Signed-out tills: sign in again on that till. Do not delete anything.                       |
| A till "not seen for 24 hours" on the dashboard | Till off, no internet, or revoked                        | Phone the shop. Revoke and re-pair from Settings > Tills if the device is lost.                                                                                         |
| Shop cannot sell: "read-only"                   | Business paused for non-payment, or a closure is pending | Billing: Super-admin > Billing, check the invoice, Mark as paid or Unpause. Closure: the owner can cancel in Settings > Privacy and data.                               |
| Invoice paid but still unpaid in the system     | Payment not matched yet                                  | Super-admin > Billing > Mark as paid with the bank reference (audit-logged). The statement CSV matcher suggests matches.                                                |
| Emails not arriving                             | SMTP failing (Gmail app password limits, ~500/day)       | Check the error digest and `error_events`; the sender is a temporary Gmail account. **[CONFIRM]** move to a `tillflow.ie` mailbox with SPF/DKIM/DMARC before the pilot. |
| Export or import stuck                          | Job worker down or the job failed                        | Check `jobs` in `/api/health`; failed jobs retry 3 times. An import can be undone for 24 hours.                                                                         |
| Daily error digest has an unexpected new error  | New fingerprint                                          | Read it in `error_events` (no personal data is stored in it). Fix, or open an issue.                                                                                    |
| A shop reports another shop's data              | Possible tenant-isolation failure                        | Treat as a security incident (section 6) immediately.                                                                                                                   |

### Stuck sync, step by step

1. Ask the shop what the till's status pill says: Online, Offline (n waiting) or Syncing. "Offline (n waiting)" with working internet means the till cannot reach the server: check `/api/health` first.
2. Back office > Sales > Needs attention. A rejected sale shows the reason (for example `price_mismatch`, `unknown_item`, `short_tender`, `org_read_only`). Try again re-runs the server check; Mark resolved needs a note. Never delete.
3. "Signed out" on the till: the pairing was revoked or the cookie was cleared. Settings > Tills > pair again; sales still waiting in that browser are kept and send after pairing, but clearing the browser's site data loses them.
4. A sale rejected as `org_read_only` was rung up while the business was paused: unpause, then Try again.
5. Nothing waiting on the till but the sale is missing on the server: look for the receipt number in Sales (it may be under another till), then in `sync_rejections`. If it is in neither, treat it as lost and tell the owner at once (incident record, section 7).

### Unmatched bank transfers

1. Super-admin > Billing > upload the bank statement CSV. The matcher suggests an invoice for each line by payment reference (the reference has a check character, so a typo is caught).
2. No suggestion: look for the invoice number or business name in the transfer text; confirm the amount equals the invoice total (including VAT). Never match on the amount alone.
3. Underpaid, overpaid or paid twice: do not Mark as paid. Write to the owner, and keep the line in a note until it is settled (an overpayment is a refund by bank transfer, outside the app). **[CONFIRM]** the policy with the accountant.
4. No invoice for the reference: ask the payer which business it is for; do not guess.
5. Mark as paid needs the bank reference; it is audit-logged and reopens a paused business.

### Contacting pilot shops

Phone first for anything that stops trading (till down, cannot sell), then email the written summary. Say what happened, what is affected (and what is not), what the shop should do now, and when you will update them. During an outage use the same wording for every shop. Keep a short log of who was told and when in the incident record (section 7). **[CONFIRM]** phone numbers and support hours (section 10).

### Public status page

Link in the app footer: **[CONFIRM]** URL (a public status page from the uptime monitor). When an incident starts, post a one-line notice there before you fix anything.

## 6. Security incident and personal data breach

1. **Contain.** Revoke the affected sessions or tills, rotate the secret that may be exposed (section 8), pause the affected business only if needed. Preserve logs; do not delete evidence.
2. **Assess.** What data, whose, how many shops, since when. `audit_log` and `error_events` help; nothing else records reads.
3. **Notify.** Under GDPR, Tillflow is the processor for shops' customer data and the controller for account and billing data. A processor must tell the affected controllers (the shops) without undue delay; a controller must tell the Data Protection Commission within 72 hours of becoming aware, unless the breach is unlikely to risk people's rights. Notify the DPC through its online breach form. Get the solicitor involved the same day. **[CONFIRM]** who makes the call, and the wording of the customer notice, before the pilot.
4. **Record** every breach, even ones not reported, with facts, effects and actions (Article 33(5)).

## 7. Incident record

Keep one short entry per incident in `docs/STATUS.md` (or a linked file): start and end time, what users saw, cause, what you did, what you will change. Blameless; the point is the next on-call.

## 8. Secrets and access

- Secrets live only in Hostinger's environment settings and GitHub environment secrets. `.env.local` stays on your machine and is never committed. If one leaks: rotate it at the provider, update Hostinger and GitHub, redeploy, then check logs for use.
- The Supabase database password, the `tillflow_ops` role password, SMTP credentials, `BILLING_*` bank details and `SUPERADMIN_EMAILS` are the sensitive ones. Rotate on staff changes.
- Super-admin needs the login's email in `SUPERADMIN_EMAILS`, a `platform_admins` row and a two-step sign-in. If you are locked out, check the list in the environment settings and redeploy. **To remove a superadmin** delete their `platform_admins` row and sign out their sessions in Supabase (Authentication > Users) first, then take the email off the list: the list alone does not end access to the database functions.
- Claude Code never gets production credentials (CLAUDE.md).

### Rotating a key, step by step

| Secret | Where it lives | Rotate by |

| --- | --- | --- |

| Supabase database password and the `tillflow_ops` password | Supabase dashboard (SQL editor for the role), Hostinger environment, GitHub environment secrets | Change at Supabase, update `DIRECT_URL`, `JOBS_DATABASE_URL` and the app's database URLs in Hostinger and GitHub, redeploy, check `/api/health` (database and jobs ok) |

| SMTP password | Hostinger environment, Supabase Auth SMTP settings | Create the new app password, update both places, send a test (sign-up email), revoke the old one |

| `SUPABASE_ACCESS_TOKEN` (personal `sbp_` token) | GitHub environment secrets | Create a new token, update GitHub, re-run the staging migrate workflow, delete the old token |

| `BILLING_*`, `SUPERADMIN_EMAILS` | Hostinger environment | Edit and redeploy; check an invoice PDF and the super-admin page |

| Serving-token signing key (`ops.signing_keys`) | Database | Needs a migration; tokens issued before it stop working and tills ask for the PIN again. Ask before doing this. |

After any rotation: `/api/health` ok, one sign-in, one till unlock, and look at `error_events` for a new error.

## 9. Routine jobs only a person can do

| When             | Job                                                                                                                                                             |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Daily            | Read the error digest email (after 08:00 Dublin). Check `/api/health`.                                                                                          |
| Monthly          | Restore test (section 4). Reconcile the bank statement and Mark invoices paid. Review Dependabot alerts.                                                        |
| Monthly          | Check uptime monitors (UptimeRobot) still point at production and staging `/api/health`.                                                                        |
| Quarterly        | Review who has access: Supabase, Hostinger, GitHub, the `platform_admins` table, the super-admin email list.                                                    |
| Yearly           | Independent penetration test (required before the pilot gate and yearly after). Review VAT rates against the Budget. Review the legal pages with the solicitor. |
| On a rate change | Add a new effective-dated `tax_rates` row by migration; never edit old rows.                                                                                    |

## 10. Contacts **[CONFIRM]**

Fill in before the pilot: owner and deputy phone numbers, Hostinger support route, Supabase support route, solicitor, accountant, the DPC breach form link, the support mailbox and phone hours.

## 11. Load test (how to re-run)

`pnpm load:sales --tills 10 --sales 300` writes sales through `ops.record_sale`, the function the sync route calls, from parallel virtual tills, replays a sample (all must be duplicates) and checks sales, lines, payments, VAT and stock add up exactly. Local or staging only (`--allow-remote` for staging), because sales cannot be deleted. It measures the database path only, not HTTP, TLS or the Node process; run it against the staging pooler to include the pooler.
