# Email templates

Every email Tillflow sends to a person is a React template in `src/lib/email/templates/`, rendered to
HTML and a plain-text part from the same tree by `@react-email/render`, and sent over SMTP by
nodemailer (`sendMail` in `src/lib/email/index.ts`). `@react-email/components` is deprecated, so the
layout (`layout.tsx`) is plain React with inline styles.

## Rules

- **From** `no-reply@tillflow.ie` (env `EMAIL_FROM`; falls back to `ALERT_FROM` until that mailbox has
  SPF/DKIM/DMARC; Gmail rewrites From to the signed-in account anyway). **Reply-To**
  `support@tillflow.ie` (env `EMAIL_REPLY_TO`, that is the default).
- **Subjects are fixed text.** No business name, person, number, amount, IBAN or reference. The details
  are in the body. `tests/unit/email-templates.test.ts` fails if a subject contains any prop value.
  A receipt shows the shop as the sender's display name, not in the subject.
- Every template has a plain-text part. Nothing personal is logged; `sendTemplate` never throws.
- Internal alerts (`src/lib/errors/alert.ts`: error digest) stay plain text and are not templates.

## Templates and who sends them

| Template                         | Sent by                                                                                | To                     |
| -------------------------------- | -------------------------------------------------------------------------------------- | ---------------------- |
| `welcome`                        | job `email-welcome`, queued by `completeOnboardingAction`                              | every owner            |
| `verifyEmail`                    | Supabase Auth (HTML rendered by `scripts/render-auth-templates`)                       | the new user           |
| `staffInvite`                    | **template only**: there is no invite flow yet                                         | the invited person     |
| `trialEnding`                    | job `trial-ending-email` (hourly, once per business)                                   | every owner            |
| `invoiceIssued` (PDF attached)   | `billing-invoices` job                                                                 | every owner            |
| `paymentReminder` (1 and 2)      | `billing-dunning` job                                                                  | every owner            |
| `paymentReceived`                | job `email-payment-received`, queued by Mark as paid                                   | every owner            |
| `accountPaused`                  | `billing-dunning` job                                                                  | every owner            |
| `accountUnpaused`                | job `email-account-unpaused` (Unpause) or by a payment that reopened a paused business | every owner            |
| `receipt` (also VAT invoice)     | `emailReceipt` server action at the till                                               | the customer           |
| `zReport`                        | job `shift-z-email`                                                                    | every owner            |
| `exportRequested`, `exportReady` | job `account-export`                                                                   | owners / the requester |
| `importFinished`                 | the import job, after it finishes or fails                                             | the uploader           |

Recipients are always read by the job from an `ops.*` function (migration 0059), never from a payload.

## Trial reminder

`ops.trial_ending_candidates(today, 3)` returns trial businesses whose trial ends within 3 Irish days
(a job that was down still catches them while the trial runs). `ops.trial_ending_claim` stamps
`subscriptions.trial_ending_emailed_at` so it goes out once; if no owner could be reached the claim is
released and the next hourly run tries again.

## Supabase Auth emails

Local Supabase reads `supabase/templates/confirmation.html`. Hosted projects do not: paste the same HTML
into Authentication > Email Templates > Confirm signup in staging and production (subject "Confirm your
Tillflow account"). Regenerate with `pnpm exec tsx scripts/render-auth-templates.tsx`. The link keeps the
app's own `/auth/callback?token_hash=...` form. Magic link and password-reset templates are unchanged.

## Not done / owner

- Add `EMAIL_FROM` and `EMAIL_REPLY_TO` to `.env.example` and the Hostinger/GitHub environments (the file is
  write-protected for Claude; values from the owner).
- Create the `no-reply@` and `support@` mailboxes at tillflow.ie with SPF/DKIM/DMARC before the pilot.
- Staff invite email: wire it when the invite flow exists.
- Look at each template in Gmail and Outlook (and dark mode) with real SMTP; owner reviews `0059`.
