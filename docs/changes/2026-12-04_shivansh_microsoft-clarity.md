# Microsoft Clarity (heatmaps and session recordings)

Author: Shivansh. Date: 2026-12-04. Branch: `shivansh_dev`.

## What changed

- Clarity loads only when `NEXT_PUBLIC_CLARITY_PROJECT_ID` is set **and** the visitor clicks "Allow" on the existing analytics notice
  (shared with GA4). Never in `/admin-panel`: leaving the public site for the admin panel stops recording.
- The notice now names the tools in use: "May we use analytics cookies (Google Analytics, Microsoft Clarity) to see how visitors use this site,
  such as clicks and scrolling? …". Hindi included. "Cookie preferences" in the footer shows when either tool is configured.
- After "Allow" the site sends Clarity's consent signal (`consentv2`, analytics granted, ads denied). "No thanks" or reopening the
  preferences erases Clarity's cookies and stops recording (`consent false`, `stop`).
- The existing events (`generate_lead`, `whatsapp_click`, `phone_click`, …) also go to Clarity as custom events, for filtering recordings.
- Masking: Clarity hides typed input, numbers and emails by default; the `/account` page and the credit score result are fully masked
  (`data-clarity-mask`).

Files: `lib/analytics.js`, `components/site/Analytics.jsx`, `components/site/SiteFooter.jsx`, `components/site/LocationPrompt.jsx`,
`pages/account.js`, `components/credit/CreditCheck.jsx`, `locales/hi/ui.json`, `.env.example`.

## Tested (local, dummy project ID)

Notice shows "(Microsoft Clarity)"; no Clarity script before consent; after "Allow" the tag `clarity.ms/tag/<id>` loads with the consent signal;
"Cookie preferences" then "No thanks" sends erase + stop. `check:i18n` at the 8-string baseline.

## Switching it on

See `MERGE_AND_DEPLOY_GUIDE.md` step 3.6a.

Privacy policy draft (for owner approval, with the GA paragraph): "We use Microsoft Clarity, only if you allow it, to see how visitors use
this website through clicks, scrolling and session replays. Typed details, numbers and account pages are hidden from it. Microsoft stores this
data on its servers. You can change your choice at any time with 'Cookie preferences' at the bottom of every page."
