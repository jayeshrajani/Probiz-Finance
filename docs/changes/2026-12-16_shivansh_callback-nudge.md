# Callback pop-up every minute and floating callback button

Author: Shivansh. Date: 2026-12-16. Branch: `shivansh_dev`.

## Behaviour

| What | Detail |
|---|---|
| Pop-up | The existing "Get a free callback" dialog opens by itself 60 seconds after the page loads, and again 60 seconds after each close |
| Never interrupts | Waits (tries again a minute later) while the visitor is typing in a field, another dialog or the assistant is open, or the tab is in the background |
| "Don't show this again" | Shown only on pop-ups that opened by themselves. Stops the pop-up for good in that browser (`localStorage` `probiz:callback-nudge-off`) and shows a toast pointing to the floating button |
| Stops after a request | No more pop-ups once the visitor has asked for a callback in this visit (dialog, quick form or assistant) |
| Floating button | "Get a callback" pill, bottom left above the WhatsApp button (phone: icon only, hidden while typing). Always available, also after opting out |
| Animation | Button springs in, ringing handset, pulse halo, passing shine. Dialog: handset pops in with ripples, text and form slide up in turn, soft moving glow. Reduced-motion users get no effects |
| Not on | `/get-started` (it is already a callback page) and `/admin-panel` |

No new packages, server changes, environment variables or Firestore changes. Nothing to switch on at deploy.

## KYC document upload rules (checked, unchanged)

PDF, JPG or PNG only, checked by the file's content (`server/storage/sniff.js`); 5 MB per file on the server (`server/http.js`);
4.4 MB in total per application form (`components/forms/ApplicationForm.jsx`, hosting caps a request at 4.5 MB).

## Files

| File | Change |
|---|---|
| `components/site/CallbackDialog.jsx` | Timer, opt-out, floating button, animated header; `nudge` prop |
| `pages/_app.js` | `<CallbackDialog nudge={!isLanding} />` |
| `styles/globals.css` | `.cb-*` animation block (after the avatar blink) |
| `locales/hi/ui.json` | Hindi for "Don't show this again" and the opt-out toast |

## Verification

- `/about`, real time: pop-up opened at 60 s with "Don't show this again"; after clicking it, the toast showed, nothing reopened in the next 64 s, the floating button stayed.
- Floating button opens the dialog; desktop 1280 px and phone 390 px layouts checked (no overlap with WhatsApp or the assistant).
- `npm run check:i18n`: total 8 missing, the same 8 as `main` (none from this change).
