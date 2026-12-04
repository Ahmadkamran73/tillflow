# Legal pages, cookie consent, data download, close account (Step 3.4)

Plan: see the approved plan (Step 3.4). All legal text is DRAFT for solicitor review.

## Decisions (owner)
- Sub-processor list names what is live: Supabase, Hostinger, UptimeRobot, Gmail SMTP (temporary). Not Better Stack.
- Close account: owner only; 30 days read-only grace (cancellable); then erase personal data; keep sales, refunds, shifts, payments, billing invoices and audit rows 6 years; then purge.

## Parts
1. Legal pages `/terms /privacy /dpa /sub-processors /cookies /accessibility` (`src/app/(legal)`, content in `src/lib/legal`). `LEGAL_PUBLISHED=false` keeps the DRAFT banner and noindex; placeholders `[[...]]` live in `src/lib/legal/config.ts` and a unit test refuses publishing with any left. Sign-up shows a notice with links (a recorded acceptance checkbox is NOT built yet: needs an audit row at sign-up).
2. Cookie consent: `src/lib/consent`. Only essential cookies exist today, so no banner is shown. The banner appears automatically when a non-essential category is added to `cookieRegistry`.
3. Personal data download for any signed-in user, and a Privacy and data settings page.
4. Close account (migration `0060`).

## Status
Parts 1 and 2 built. Parts 3 and 4: see STATUS.md.
