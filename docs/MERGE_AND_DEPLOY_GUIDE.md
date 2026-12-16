# Merge and deploy guide: `shivansh_dev` into `main` (for Jayesh)

Maintained by Shivansh; updated with every change pushed to `shivansh_dev`. Last update: 2026-12-16 (callback pop-up and floating callback button).

How to use: read sections 1-2, then give this file to Copilot and ask it to carry out section 3 ("Steps") one step at a time.
Steps marked **[Jayesh]** need a person (website dashboards, approvals); Copilot should stop and ask at those.

Rules for whoever carries this out (person or Copilot):

- Do not change the live server (AWS EC2) or GoDaddy DNS. Do not force-push. Do not rewrite `main`'s history.
- No secrets in Git, chat or docs. `.env.local` is never committed. Real customer data never goes into staging or test runs.
- If a conflict is not covered by section 4, stop and ask; do not drop either side's work.

## 1. What is waiting on `shivansh_dev`

Already merged into `main` by Jayesh: address and maps, GA4 with consent, WhatsApp messages, service cards, document access log
(2026-11-17, `2a42756`, `bdb3d5d`); mobile OTP sign-in, NUL leads and lead references (`29909df`, then Jayesh's per-product numbering
`06406ed`). Still to switch on in Vercel: GA4 (step 3.6) and mobile OTP (step 3.7).

New, on top of `main` `06406ed`. List the exact commits with `git log --oneline origin/main..origin/shivansh_dev`.

| Change | Needs anything at deploy? | Details |
|---|---|---|
| **Instant credit score** on the credit page (Surepass): mobile OTP, name/PAN/date of birth, consent, score + band + summary; **full report for ₹99** (Cashfree checkout, private PDF); `CS…` lead per check (NUL converts); 90-day deletion of scores and reports; old `/api/checkCreditScore` and `/api/cashfree/*` stubs removed | **Yes, to switch it on** (step 3.8: Surepass and Cashfree keys). Without them the credit page looks and works as before | [changes/2026-11-18_shivansh_credit-score-surepass.md](changes/2026-11-18_shivansh_credit-score-surepass.md) |
| **Mobile OTP by SMS only** (owner decision): WhatsApp delivery of codes removed; MSG91 is the only sender | Only MSG91 keys (step 3.7) | [changes/2026-12-04_shivansh_otp-sms-only.md](changes/2026-12-04_shivansh_otp-sms-only.md) |
| **Microsoft Clarity** (heatmaps, recordings) behind the same consent banner as GA4; never in `/admin-panel`; account page and credit result masked | **Yes, to switch it on** (step 3.6a: `NEXT_PUBLIC_CLARITY_PROJECT_ID`). Without it nothing changes | [changes/2026-12-04_shivansh_microsoft-clarity.md](changes/2026-12-04_shivansh_microsoft-clarity.md) |
| **Callback pop-up** every minute (with "Don't show this again") and an animated **floating "Get a callback" button** above the WhatsApp button; not on `/get-started` | No | [changes/2026-12-16_shivansh_callback-nudge.md](changes/2026-12-16_shivansh_callback-nudge.md) |

No new packages, no Firestore index or rule changes, no new collections. The `CreditScore` model gains fields (score, band, summary
figures, masked PAN, PAN hash, consent, dates, report fields) and `email` becomes optional. `.env.example` gains `SUREPASS_*`, `CASHFREE_*`,
`CREDIT_*` and loses the unused `NEXT_PUBLIC_CASHFREE_MODE*` lines. Firebase staging itself is covered in [FIREBASE_STAGING_HANDOFF.md](FIREBASE_STAGING_HANDOFF.md).

## 2. What to expect

- `shivansh_dev` sits on `main` `06406ed`. If `main` has not moved since, the merge is a fast-forward with no conflicts.
- If `main` has new commits, conflicts are most likely in `ServicePage.jsx`, the admin lead controller, `locales/hi/ui.json`: see section 4.
- Without the Surepass variables nothing visible changes (the credit page keeps the score slider and the enquiry form).

## 3. Steps

### 3.1 Get both branches

```bash
git fetch origin
git switch main
git pull --ff-only origin main
git log --oneline main..origin/shivansh_dev   # the commits being merged
```

### 3.2 Merge

Preferred: open a pull request on GitHub from `shivansh_dev` into `main` and merge it there (keeps a record). Or locally:

```bash
git merge --no-ff origin/shivansh_dev -m "Merge shivansh_dev: instant credit score and paid report"
```

If Git reports conflicts, resolve them with section 4, then `git add <files>` and `git commit`.

### 3.3 Install and build

```bash
npm ci
npm run build
```

Expected: build succeeds (about 246 pages, English and Hindi). `npm ci` must use `registry.npmjs.org` only (see `.npmrc`).

### 3.4 Checks

```bash
npm run check:i18n
```

Expected: `total 8 missing`, all already on `main`: `(prefers-reduced-motion: reduce)`, a canvas font string, `_location` and `geolocation`
(not text; can be excluded from the check), "Swim before work.", "Write freely.", "30 lakh at 7% for 10 years" and "Sales executives can't be assigned leads."
(need Hindi). Any other missing string comes from the merge: add its Hindi to `locales/hi/ui.json`.

Credit score end-to-end check (local, synthetic data; fake bureau and payments, nothing is charged):

```bash
# terminal 1 (a copy of the local database; never real data)
CREDIT_DEV_MODE=1 OTP_DEV_MODE=1 TRUST_PROXY=1 CRON_SECRET=local-check CASHFREE_CLIENT_SECRET=local-check npm run dev
# terminal 2
ADMIN_PASSWORD=... CASHFREE_CLIENT_SECRET=local-check npm run check:credit -- http://localhost:3000
```

Expected: `All credit checks passed.` On default (legacy) storage it checks that the ₹99 report is refused. To test the paid report too,
start the Storage emulator (`npx firebase-tools emulators:start --only storage --project demo-probiz-finance`), add
`FILE_STORAGE_BACKEND=firebase FIREBASE_STORAGE_EMULATOR_HOST=127.0.0.1:9199 FIREBASE_PROJECT_ID=demo-probiz-finance
FIREBASE_STORAGE_BUCKET=demo-probiz-finance.appspot.com` to both terminals and `CREDIT_PRIVATE_STORAGE=1` to terminal 2.

OTP end-to-end check (local, synthetic data; codes are shown instead of sent):

```bash
# terminal 1 (a copy of the local database; never real data)
OTP_DEV_MODE=1 TRUST_PROXY=1 CRON_SECRET=local-check npm run dev
# terminal 2 (local demo logins from setup.md)
ADMIN_PASSWORD=... CUSTOMER_PASSWORD=... CRON_SECRET=local-check npm run check:otp -- http://localhost:3000
```

Expected: `All OTP checks passed.` (it waits about 30 seconds once, for the resend limit).
Also run `npm run check:intake` (lead forms) against the same server: all passed.

Then check in the browser (same server):

| Page | Expect |
|---|---|
| `/sign-in` | Customer tab shows "Mobile number" and "Email and password"; mobile: number + consent, "Send code", code (test mode shows it), signed in, lands on `/account` |
| `/account` after a mobile sign-in | Green tick next to the number; "What can we help you with?"; no password card |
| `/homeloan`, apply while signed out | Thank-you screen asks "Verify your mobile number" |
| Admin > Inbox > Mobile sign-ins | The sign-in as `NUL-000…`, "Mobile sign-in", green tick; after applying it moves to the product as `HL-000…` with the same number |
| Admin > any lead list | References under the names, searchable; CSV has "Ref" and "Number verified" |
| `/credit-score-check-service` (with `CREDIT_DEV_MODE=1`) | "Check your credit score free" card; sign in with a code; name, PAN, date of birth, consent; score meter, summary, "Test result"; "Get the full report for ₹99" then "Download report" (private storage only) |
| Admin > Services > Credit score check | The check as `CS…` (converted from the `NUL…` sign-in), score, band, masked PAN, activity "Checked credit score" |
| `/credit-score-check-service` without `CREDIT_DEV_MODE` | As before: score slider and the enquiry form |

### 3.5 Deploy the code **[Jayesh]**

Push `main` (or merge the pull request). Vercel deploys production. Check the live site with the table in 3.4.

### 3.6 Switch on GA4 **[Jayesh]**

1. Vercel > Project > Settings > Environment Variables > Add:
   `NEXT_PUBLIC_GA_MEASUREMENT_ID` = `G-JFRQMSBFQ9`, environment **Production only**.
2. Redeploy production (Deployments > latest production > Redeploy). The value is read at build time; without a redeploy nothing changes.
3. In a private window on the live site: the notice appears; after "Allow", GA4 > Reports > Realtime shows the visit;
   clicking WhatsApp/phone shows `whatsapp_click` / `phone_click`.
4. GA4 > Admin > Data display > Events: mark `generate_lead`, `whatsapp_click`, `phone_click` as key events.
5. Do not add the Google Tag Manager (`GTM-5M29V599`) snippet or any other GA snippet (double counting).

Rollback: delete the variable and redeploy.

### 3.6a Switch on Microsoft Clarity **[Jayesh]**

1. Done (2026-12-04): project **Probiz Management Services**, Project ID `zj4ommtvnf`; Settings > Setup > Cookies **Off**
   (consent mode; the site sends the consent signal after "Allow"); Masking **Balanced**. Tested locally: tag loads and sends data only after "Allow".
2. Clarity > Team: add Jayesh and Shivansh as Admin (owner's Clarity login).
   Settings > **Masking**: keep **Balanced** or choose **Strict**.
3. Vercel: add `NEXT_PUBLIC_CLARITY_PROJECT_ID` = `zj4ommtvnf`, **Production only**, then redeploy (read at build time).
4. Private window on the live site: "Allow" on the notice, browse a few pages; Clarity > Dashboard shows the session within about 2 hours.
5. Privacy policy: add the Clarity paragraph (draft in the change note).

Rollback: delete the variable and redeploy.

### 3.7 Switch on mobile OTP **[Jayesh / owner]**

Vercel > Project > Settings > Environment Variables (Production; secrets only here, never in Git or chat):

Codes go **by SMS only** (owner decision 2026-12-04; WhatsApp codes removed, see [the change note](changes/2026-12-04_shivansh_otp-sms-only.md)).

1. **SMS (MSG91):** after the company's DLT registration (entity, sender ID, OTP template with `##OTP##`), create the OTP template in MSG91.
   Add `MSG91_AUTH_KEY` and `MSG91_OTP_TEMPLATE_ID`.
2. **Daily cleanup:** add `CRON_SECRET=<long random string>`. `vercel.json` already schedules `/api/cron/purge` daily (03:00 IST).
3. **Lead alerts** (also for mobile sign-ins): `WHATSAPP_TEMPLATE` and `WHATSAPP_ALERT_TO`, if not set yet.
4. Never add `OTP_DEV_MODE` in Vercel. `WHATSAPP_OTP_TEMPLATE` / `WHATSAPP_OTP_TEMPLATE_LANG` are no longer used; remove them if present.
5. Redeploy. On the live site: `/sign-in` shows "Mobile number"; sign in with your own number; the code arrives by SMS;
   the admin Inbox shows the sign-in as `NUL-…` and the team gets a WhatsApp alert.

Rollback: remove the MSG91 variables and redeploy (the option disappears; data stays).

### 3.8 Switch on the instant credit score and ₹99 report **[Jayesh / owner]**

Needs mobile OTP (3.7) first: customers verify their number before a bureau check. Accounts are opened by the owner; keys go only into
Vercel > Project > Settings > Environment Variables (never Git or chat). Details: [the change note](changes/2026-11-18_shivansh_credit-score-surepass.md#switching-it-on-vercel-by-jayesh-owner-provides-the-accounts).

1. **Surepass (sandbox first):** `SUREPASS_TOKEN`, `SUREPASS_BASE_URL`, `SUREPASS_BUREAU` (the bureau in the plan); `SUREPASS_SCORE_PATH` /
   `SUREPASS_PDF_PATH` only if the Surepass console shows other paths. Use **Preview** (staging) first, then Production.
2. **Cashfree (sandbox first):** `CASHFREE_CLIENT_ID`, `CASHFREE_CLIENT_SECRET`, `CASHFREE_ENV=sandbox`, `CREDIT_REPORT_PRICE=99`.
   Cashfree dashboard > Developers > Webhooks: add `https://<site>/api/cashfree/webhook` for payment events.
3. Check `FILE_STORAGE_BACKEND=firebase` (the report is not sold otherwise) and that `CRON_SECRET` is set.
4. Never add `CREDIT_DEV_MODE` in Vercel.
5. Redeploy. On staging, check your own score (real bureau call), buy the report with a sandbox payment, download it; on the admin lead page
   the score, summary and report appear. Tell Shivansh if any summary figure is empty (field mapping).
6. Production: Surepass production URL/token, Cashfree production keys and `CASHFREE_ENV=production`, webhook for the live domain, redeploy.

Rollback: remove `SUREPASS_TOKEN` (the card disappears, the slider returns) or the Cashfree keys (only the ₹99 report disappears); redeploy.

### 3.9 After deploying

Tell Shivansh the merge commit hash and deploy date; he records it in the change notes.

## 4. Conflict rules

General rule: keep Jayesh's structure (i18n `t()`, layout, new components) and re-apply Shivansh's addition on top.

| File | Keep from `main` | Add from `shivansh_dev` |
|---|---|---|
| `pages/_app.js` | Providers and everything inside them (`I18nProvider`, `SiteSettingsProvider`, `CallbackDialog`, ...) | `<Analytics />` next to `<WhatsAppButton />` and `<Assistant />`, inside the providers; `nudge={!isLanding}` on `<CallbackDialog />` |
| `components/site/CallbackDialog.jsx` | `main`'s topics, texts and `t()` | The timer, opt-out, floating button and animated header (whole component from `shivansh_dev`, then re-apply any `main` text change) |
| `lib/site.js`, `content/company.json` | Address text and map URLs as on `main` (the Hindi dictionary uses the address text as its key) | Nothing, unless `main` changed the address: then update `streetAddress`/`postalCode` in `components/site/Seo.jsx` to match |
| `components/site/SiteFooter.jsx` | `t()` calls, callback button, layout | `<AddressLink />` in place of the plain address link; "Cookie preferences" button (`gaConfigured && setConsent(null)`) |
| `pages/about.js`, `pages/contact.js` | `t()` calls | `<AddressLink />` where the address is shown (About) |
| `components/site/WhatsAppButton.jsx` | `useT()` | Message from the page: `productBySlug`/`serviceBySlug` by path, `t(WHATSAPP_PRODUCT, { name })` or `t(WHATSAPP_GREETING)` |
| `components/assistant/Assistant.jsx` | All of `main`'s assistant | `track("chat_open")` when it opens |
| `lib/callback.js`, `components/forms/ApplicationForm.jsx`, `components/site/NewsletterForm.jsx` | `main`'s logic and `t()` | One `track(...)` call after a successful submit (`generate_lead` / `sign_up`) |
| `components/templates/ServicePage.jsx` | Everything except the "What we handle." cards and the credit card | The grid of `<ServiceCard section={s} />`; `<CreditCheck />` (instead of `<ScoreMeter compact />`) for `credit-score-check-service` |
| `styles/globals.css` | All of `main` | The `.svc-*` block (service cards) and the `.cb-*` block (callback animations) |
| `server/storage.js`, `server/routes/files.routes.js`, `server/controllers/adminPanel.controller.js` | `main`'s logic | Links carry `by` (staff and lead); `/api/files` writes `DocumentAccess` before sending; `documentAccess` endpoint |
| `locales/hi/ui.json` | All keys from both sides (it is one flat JSON object; check it still parses) | |
| `server/leads/intake.js` | `main`'s gate, personas, merge rules | In `upsertLead`: the `signinKey` lock, `verified`, the block "Signed in with an OTP earlier and now applying" (NUL conversion) before `Lead.create`, `ref`/`seq`/`phoneVerified` on create; `leadRef`/`phoneVerified` in the 201 response; the `lead.converted` alert listener; `takeMeta` export |
| `server/controllers/adminPanel.controller.js` | `main`'s permissions, personas and actions | `ref`, `convertedFrom`, `phoneVerified` in `row`; `otp_signin` channel; new activity texts (incl. `credit.checked`, `credit.report_paid`); `ensureRefs` in overview/list/get; `maybePurge` in list (also clears expired credit results); `findLead` fallback by id; `HIDDEN_FIELDS` incl. `panHash`, `pendingInput`, `consent`, `userId`, `leadId`, `reportFetchStartedAt` |
| `server/admin/leads.js` | `main`'s lead types | The `signin` type (Inbox) and the `CODES` table (add a code for any new type) |
| `pages/admin-panel/leads/index.js`, `pages/admin-panel/leads/[type]/[id].js` | `main`'s layout and actions | Reference and green tick (list, CSV, header, origin), the mobile sign-in note, redirect when the lead's type changed |
| `pages/sign-in.js`, `pages/account.js`, `components/forms/ApplicationForm.jsx` | `main`'s layout and `t()` | Mobile/email switch with `OtpForm`; interest, verify and mobile-only cards; verify step on the thank-you screen |
| `server/models/user.model.js`, `server/models/lead.model.js` | `main`'s fields | The new fields listed in section 1 |
| `vercel.json` | `regions` | `crons` |
| `server/controllers/user.controller.js`, `server/routes/user.routes.js` | Everything | Removal of `checkCreditScore` and the four Cashfree stubs (now in `server/routes/credit.routes.js`); if `main` still calls them, stop and ask |
| `server/models/creditScore.model.js` | `main`'s fields | The credit fields (score … `pendingInput`), `email` optional, status `expired` |
| `components/fun/ScoreMeter.jsx` | `main`'s look and `t()` | The `value` prop (fixed score, no slider) |
| `server/routes/index.js` | `main`'s routes and guard | `require('./credit.routes')(app)` and `/api/credit/status` in `PUBLIC_READS` |
| `server/controllers/otp.controller.js` | `main`'s logic | `clearedCreditChecks` in the cron |
| `.env.example` | `main`'s variables | The credit block (in place of the `NEXT_PUBLIC_CASHFREE_MODE*` lines) |

After resolving: `npm run build` and `npm run check:i18n` again (3.3-3.4).

## 5. Decisions still open (not needed for the merge)

- **Check now (Jayesh): `FILE_STORAGE_BACKEND` in Vercel production.** It must be `firebase`. The default `legacy` stores newly uploaded KYC documents at public URLs.
- **Before real customers:** staging (`probiz-finance-staging`) holds Jayesh's test data (about 71 leads, 6 customer accounts, 235 private test documents).
  Real customers go to a separate production Firebase project, or staging is emptied first; test data is never carried over.
  Also: retention period for documents (client); consent and privacy text (lawyer); breach contacts. Checklist: [changes/2026-11-17_shivansh_kyc-document-safeguards.md](changes/2026-11-17_shivansh_kyc-document-safeguards.md).
- Privacy policy: add the Google Analytics paragraph (draft in the GA4 change note) before or right after switching GA4 on.
- Facebook Pixel (`pages/_app.js`) loads without consent; consider putting it behind the same notice.
- WhatsApp lead alerts (built by Jayesh, off): need the Meta WhatsApp Cloud API settings and the client's details (see the WhatsApp change note).
- Platform manager default login in non-production runs (see review notes in Jayesh's change note).

## 6. Owner decisions (2026-11-17) and tasks for Jayesh

Decisions:

- **Aadhaar:** customers upload their normal Aadhaar (no masked-Aadhaar requirement; it was found tedious and could lose customers).
  Full Aadhaar numbers are therefore stored: keep them private, logged and deleted after the retention period (to be decided).
- **No old customer data exists** (owner, 2026-11-17): the company worked manually before this site, so there are no old KYC files
  or records to migrate or secure. The data in staging is Jayesh's test data.
- **Commits and pushes on `shivansh_dev`** happen only after the owner's (Shivansh's) go-ahead.
- **Mobile OTP** (2026-11-17): WhatsApp first, SMS (MSG91) fallback; OTP sign-in creates an account; sign-ins without an application are
  `NUL` leads that convert to the product's code when they apply, and are removed after 7 days; everyone else is asked to verify their number.
- **Credit score** (2026-11-18): Surepass; free instant score with a summary, and the full report for ₹99 (Cashfree); score and report
  kept 90 days; Jayesh keeps the Surepass and Cashfree keys in Vercel.

Tasks for Jayesh (each needs a go-ahead before anything is changed; Copilot must stop and ask at each **[Jayesh]**):

1. **[Jayesh] Vercel production:** confirm `FILE_STORAGE_BACKEND=firebase`. If it is unset or `legacy`, new KYC uploads are stored at public URLs; report it.
2. **[Jayesh] Mobile OTP setup** (step 3.7): WhatsApp authentication template, MSG91 + DLT, `CRON_SECRET`.
3. **[Jayesh] Go-live data:** keep test data out of production (separate production Firebase project, or empty staging first).
4. **[Jayesh / owner] Credit score setup** (step 3.8): Surepass and Cashfree accounts (owner), keys in Vercel, sandbox test on staging, then production.
   Owner approves the consent text and privacy wording for credit reports, and the refund rule for a paid report that can't be fetched.
