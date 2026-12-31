# Superadmin console (`/superadmin`)

For the Tillflow owner only. Lists businesses, shows usage, extends trials, pauses and unpauses, opens read-only views of a business, and holds the billing panel (moved from `/admin/billing`; `/admin` is gone).

## Who can get in (all locks must pass; anything else is a plain 404)

1. **Email allowlist** `SUPERADMIN_EMAILS` (comma list of whole addresses; no wildcards or domains), compared with the login's confirmed email from the auth server in `requireSuperadmin`. **Unset or empty = nobody gets in.** Code: `src/lib/superadmin/emails.ts`. It replaced the IP allowlist (`SUPERADMIN_IP_ALLOWLIST`) on 2026-12-29 by owner decision: the console can be opened from any network. A signed-out visitor is sent to the login page.
2. **A `platform_admins` row** (inserted by hand in SQL per environment; no UI adds admins) and **a two-step (aal2) session** (`app.is_platform_admin()`). A user without a factor, or one-step, never sees the console; a one-step user with a factor is sent to `/mfa` like any other page.
3. **Every database function checks `app.is_platform_admin()` again** (`0057`), so a stolen page path or a direct API call from a business account gets `42501`.

Every page and server action calls `requireSuperadmin()` itself (a layout is not a boundary). Actions are rate limited (`superadmin`, 120 per hour per admin).

## Screens

- `/superadmin`: dashboard for all businesses together, from one function (`public.admin_dashboard`, `0070`): eight cards (businesses, trial, active, overdue, paused, money received this month, unpaid invoices, tills seen in 24 hours), three column charts (sales per day for 30 days, new businesses per week for 12 weeks, subscription money per month for 12 months, each with its numbers in a table), the 8 newest businesses and the last 10 account events of the past 90 days. Every open business is in exactly one of trial, active, overdue or paused. Shops' trading appears only as a count of sales over all shops. Businesses whose name starts with `QA Test` are left out and only counted (by name only, so an owner who renames a shop that way leaves these numbers, but not the business or billing lists). A business that asked to close counts as paused during its 30 days. Closed businesses are in no business or till card, but stay in sign-up history, past sales and invoice money. Sales come from `daily_sales_summary`, so they lag by a few minutes, and longer if the background jobs are stopped.
- `/superadmin/orgs`: businesses (search, 25 per page): account status, billing status, trial end, last payment, last sync (newest of last sale received and till last seen).
- `/superadmin/orgs/<id>`: usage counts (never rows), Extend trial (1 to 90 days, only while on trial), Change business type (`0074`: any open, set-up business, paused ones too; it ignores the one-correction lock the owner has since `0073`), Pause, Unpause, with a required reason (5 to 300 characters, kept in the audit log; no customer details).
- `/superadmin/orgs/<id>/view/{dashboard,sales,products,staff,shifts}`: read-only views. The admin never gets the owner's session and the tenant RLS helper is untouched; each page reads one `admin_view_*` function. A red banner sits in the layout. There is no form, button or action under it. Staff shows names, roles and kind only (no PIN hash, ids, emails); products show no cost prices; sales show no cashier or customer.
- `/superadmin/billing`: unchanged behaviour (Mark as paid, unpause, bank statement matcher).

## Audit

Every change and every per-business read writes an `audit_log` row against that business with `actor_user_id` = the admin: `superadmin.trial_extended` (old and new end, days, note), `superadmin.paused`, `superadmin.business_type_changed` (old and new type, removed starter categories, note), `billing.unpaused` (existing), `superadmin.viewed` (page name). The dashboard, the business list and the banner name lookup are not audited (rows belong to one business). Mark paid keeps its own `billing.marked_paid`.

## Decisions and limits

- Changing the list means changing the env var and redeploying. A new superadmin needs the email there AND a `platform_admins` row.
- Pause here is the same state as the dunning pause; paused months are not billed (`resumed_on` rule from billing).
- Changing a business type is meant for a closed shop with its tills online (the form says so and asks to confirm it; the server does not enforce it, because a lost till can leave a shift open for good). Sales with a card tip that reach the server after a change to a type without tips are refused (`tips_not_allowed`, Needs attention): change the type back, press Try again, then change it again. Open restaurant tables live on the till and are hidden while the type is not restaurant.
- Extending a trial moves `organisations.trial_ends_at`, which the `billing-invoices` job reads, so the first invoice follows the new date.

## Tests

`tests/unit/superadmin-emails.test.ts`, `tests/rls/superadmin.test.ts` (every function refused for owner, manager, cashier, other shop, aal1 admin, anon; audit rows; allow-listed output keys; bounds), `tests/e2e/superadmin.spec.ts` (normal owner gets 404 everywhere incl. a forged action POST; an unlisted admin and a listed non-admin get 404; admin flow and read-only views have no forms), `tests/e2e/billing.spec.ts` (moved paths).
