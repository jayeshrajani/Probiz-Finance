# Mobile OTP by SMS only

Author: Shivansh. Date: 2026-12-04. Branch: `shivansh_dev`. Owner decision: one-time codes go straight to the mobile number by SMS, not WhatsApp.

## What changed

- Codes are sent only through MSG91 SMS. WhatsApp delivery of codes is removed (lead alerts to the team on WhatsApp are unchanged).
- Sign-in, account and after-application verification: "We'll send a 6-digit code by SMS.", "Send code by SMS", "Sent by SMS to …".
  The "Didn't get it? Send by SMS" link is gone; "Resend code" sends another SMS. Hindi updated.
- `GET /api/otp/status` returns `{ available, sms }`; `POST /api/otp/send` ignores `channel` and no longer returns `smsAvailable`.

Files: `server/otp/deliver.js`, `server/otp/index.js`, `server/controllers/otp.controller.js`, `components/forms/OtpForm.jsx`,
`pages/sign-in.js` (comment), `locales/hi/ui.json`, `.env.example`, `docs/MERGE_AND_DEPLOY_GUIDE.md` (3.7).

## Setup

Only `MSG91_AUTH_KEY` and `MSG91_OTP_TEMPLATE_ID` (after DLT registration). `WHATSAPP_OTP_TEMPLATE` / `WHATSAPP_OTP_TEMPLATE_LANG` are no longer read.
Without MSG91 the mobile option stays hidden.
