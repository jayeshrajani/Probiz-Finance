# Instant credit score (Surepass) and the paid full report (Cashfree)

Author: Shivansh. Date: 2026-11-18. Branch: `shivansh_dev` (on `main` `06406ed`). Owner decisions (2026-11-18): Surepass as the
bureau partner; a free instant score **and** the full report for ₹99; show a summary with the score; keep score and report **90 days**;
Jayesh keeps the keys in Vercel.

Status: built and tested locally in test mode (fake bureau, fake payments). **Not live** until the Surepass and Cashfree accounts
exist and their keys are in Vercel (section "Switching it on"). Without the keys the credit page behaves as before.

## What customers see (`/credit-score-check-service`, also `/checkfreescore` and `/checkpaidscore`)

| Step | Behaviour |
|---|---|
| Signed out | "Check your credit score free" card: mobile number + consent, code by SMS (the same OTP sign-in as `/sign-in`; creates the account) |
| Signed in, number not verified | "Verify your mobile number first" (code to the number on the account) |
| Signed in, verified | Full name as on PAN, PAN, date of birth, and one consent box: fetch the report from the bureau through Surepass, the score is not lowered, privacy policy |
| Result | Meter with the real score and band (Needs work / Fair / Good / Excellent) and a tip; "Experian score for PAN ABCDE\*\*\*\*F, checked …, we delete it on …"; summary: active loans and cards, all accounts, accounts overdue, lender enquiries (6 months), credit history (years); "Get the full report for ₹99"; "Talk to an advisor about your score" (jumps to the enquiry form) |
| Full report | Cashfree checkout (UPI, cards, net banking), back to the page, "Download report" (PDF in a new tab, a signed link valid 10 minutes). Paid but not delivered yet: "We've received your payment. Your report is being prepared." with "Try again" |
| Coming back later | The result and the report stay on the page for 90 days, then they are deleted |
| No credit record | "The bureau couldn't find a credit record for these details. …" with the advisor option |

The bureau matches the **verified mobile number** with the PAN, so people can only see their own report. The enquiry form on the page is unchanged.
Hindi translations are included. Without `SUREPASS_TOKEN` the card is replaced by the old score slider (no change on the live site).

## What staff see (admin panel)

- Each check creates or updates a **"Credit score check"** lead (`CS0001`, …), number verified. A mobile sign-in (`NUL…`) converts to it.
  Lead detail line: "Score 742 (Good), Experian". A WhatsApp alert goes out like any new lead.
- Lead page fields: score, band, bureau, summary figures, masked PAN, checked/expiry dates, report status, amount paid, order ID, and the
  **report PDF** (opened through the logged document links, like KYC files). Never shown: the full PAN, its hash, the date of birth.
- Activity: "Checked credit score: 742 (Good), Experian", "Bought the full credit report (Rs 99)".
- After 90 days the score, summary and PDF are deleted; the lead stays with "Credit score checked (details removed after 90 days)".

## Rules built in

| Rule | How |
|---|---|
| Only the customer's own report | Signed-in customer with an OTP-verified mobile; the bureau matches that mobile to the PAN |
| Consent | Required tick; stored on the check with time, IP and text version; also the lead's contact consent |
| PAN never stored in full | Masked form for people (`ABCDE****F`) + keyed hash (from `JWT_SECRET`) to reuse a result; PAN and date of birth are never logged |
| Details for the paid report | Name, PAN, date of birth kept **encrypted** (AES-256-GCM, key from `JWT_SECRET`) only until the report is delivered, at most 90 days |
| Cost control | A result for the same PAN is reused for 90 days (no new pull); at most 3 pulls per customer and 10 per IP a day; `CREDIT_DAILY_LIMIT` for the whole site (default 300). Typos don't count |
| Report stays private | Sold only with `FILE_STORAGE_BACKEND=firebase` (private `pf:` file, signed 10-minute links, access logged). On `legacy` storage the report button says "Call us" |
| Payment checked by the server | Report fetched only after Cashfree says the order is `PAID` (order status API on return, or the signed webhook); a repeat or a double webhook never charges or fetches twice |
| Retention 90 days | Daily cron (`/api/cron/purge`) and the hourly admin fallback clear expired scores, summaries, hashes, sealed details and PDFs |

## How it works (server)

| Part | Files |
|---|---|
| Surepass client (score + PDF), configurable endpoints and bureau; test provider for `CREDIT_DEV_MODE=1` (never in production) | `server/credit/provider.js` |
| Cashfree orders API (`2023-08-01`), order status, webhook signature (HMAC-SHA256 of timestamp + raw body) | `server/credit/payments.js` |
| Checks, results, lead, report order/fulfilment, 90-day cleanup | `server/credit/index.js` |
| Routes: `GET /api/credit/status` (public; adds the customer's own result with a token); `POST /api/account/credit/check`, `/report/order`, `/report/confirm`, `/report/link` (customer token); `POST /api/cashfree/webhook` | `server/routes/credit.routes.js` |
| Model: score, band, summary figures, masked PAN, hash, consent, dates, report fields (`email` now optional) | `server/models/creditScore.model.js` |
| Removed: the `/api/checkCreditScore` stub (it echoed the PAN back) and the four `/api/cashfree/*` stubs (fake "SUCCESS" orders) | `server/controllers/user.controller.js`, `server/routes/user.routes.js` |
| Lead page: hides `panHash`, `pendingInput`, `consent`, `userId`, `leadId`, `reportFetchStartedAt`; activity texts; cleanup in `maybePurge` | `server/controllers/adminPanel.controller.js` |
| Cron also clears expired credit results (`clearedCreditChecks` in the response) | `server/controllers/otp.controller.js` |

Frontend: `components/credit/CreditCheck.jsx` (new), `components/fun/ScoreMeter.jsx` (`value` prop shows a fixed score without the slider),
`components/templates/ServicePage.jsx` (uses `CreditCheck` on the credit page), `locales/hi/ui.json`.
No new packages. The Cashfree checkout script (`sdk.cashfree.com/js/v3/cashfree.js`) loads only when someone pays.
`.env.example`: new `SUREPASS_*`, `CASHFREE_*`, `CREDIT_*` variables; the unused `NEXT_PUBLIC_CASHFREE_MODE*` placeholders are removed.

## Tests (2026-11-18, local, synthetic data)

- `npm run check:credit` (new, `scripts/check-credit.mjs`): **44/44** with private storage (Storage emulator), **31/31** on legacy storage
  (where it checks the report is refused). Covers status, sign-in, input checks, score, reuse, lead + NUL conversion, admin view without the PAN,
  no-record case, daily limit, order/confirm/download, other customers refused, signed and unsigned webhooks, 90-day removal (with the PDF).
- `check:otp` 34/34, `check:intake` 139 checks passed, build passed, `check:i18n` 8 missing (all pre-existing).
- Browser: sign-in on the card, check, result with summary, ₹99 (test mode), download.

## Switching it on (Vercel, by Jayesh; owner provides the accounts)

1. **Surepass:** account and KYC with Surepass; get the **sandbox** token and base URL from their console. Confirm with them:
   which bureau(s) the plan includes, the exact endpoint paths for "credit report" and "credit report PDF", and the response fields.
   Add `SUREPASS_TOKEN`, `SUREPASS_BASE_URL`, `SUREPASS_BUREAU` (and `SUREPASS_SCORE_PATH` / `SUREPASS_PDF_PATH` if the paths differ from
   `credit-report-<bureau>/fetch-report` and `credit-report-<bureau>/fetch-report-pdf`). Test on staging with your own PAN; tell Shivansh if a
   summary figure is missing, so the field mapping can be adjusted.
2. **Cashfree:** merchant account (KYC); App ID and Secret key, sandbox first. Add `CASHFREE_CLIENT_ID`, `CASHFREE_CLIENT_SECRET`,
   `CASHFREE_ENV=sandbox`, `CREDIT_REPORT_PRICE=99`. In the Cashfree dashboard add the webhook `https://<site>/api/cashfree/webhook` (payment events).
   Whitelist the site domain in Cashfree if asked. Switch to `production` keys and `CASHFREE_ENV=production` after a sandbox payment works.
3. `FILE_STORAGE_BACKEND=firebase` must be set (otherwise the report is not sold). `CRON_SECRET` should already be set (OTP setup).
4. Never add `CREDIT_DEV_MODE` in Vercel (it is ignored in production anyway).
5. Redeploy.

Before going live (owner): approve the consent text and the privacy-policy wording for credit reports (bureau, Surepass, 90 days);
decide the refund rule if a paid report cannot be fetched (the page says the payment was received; staff see "failed" on the lead).

## Open points

- Surepass endpoint paths and response fields are configurable but not yet confirmed (their docs need a console login). The test provider
  mirrors the expected shape; the first sandbox call will show whether any mapping needs a change.
- Refunds are not automated: a paid report that fails to arrive shows `failed` on the lead for staff to retry ("Try again" on the page) or refund in Cashfree.
