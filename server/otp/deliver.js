// OTP delivery by SMS through MSG91.
// Off until configured; local development can use OTP_DEV_MODE=1 (code returned to the browser, never in production).

const msg91Env = () => ({
  authKey: process.env.MSG91_AUTH_KEY,
  templateId: process.env.MSG91_OTP_TEMPLATE_ID,
});

const smsReady = () => {
  const e = msg91Env();
  return Boolean(e.authKey && e.templateId);
};
const devMode = () => process.env.OTP_DEV_MODE === '1' && process.env.NODE_ENV !== 'production';

// MSG91 SendOTP with our own code (we verify it ourselves); the template holds ##OTP##.
async function viaSms(phone, code, minutes, fetchImpl = fetch) {
  const e = msg91Env();
  const query = new URLSearchParams({ template_id: e.templateId, mobile: `91${phone}`, otp: code, otp_expiry: String(minutes), realTimeResponse: '1' });
  const res = await fetchImpl(`https://control.msg91.com/api/v5/otp?${query}`, {
    method: 'POST',
    headers: { authkey: e.authKey, 'content-type': 'application/json' },
    body: '{}',
    signal: AbortSignal.timeout(10000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.type === 'error') throw new Error(`MSG91 ${res.status}: ${body.message || 'send failed'}`);
}

// Returns the channel used: 'sms', or 'dev' in local test mode.
async function deliver(phone, code, minutes) {
  let lastError = null;
  if (smsReady()) {
    try {
      await viaSms(phone, code, minutes);
      return 'sms';
    } catch (err) {
      lastError = err;
      console.error('[otp] sms send failed', err.message);
    }
  }
  if (devMode()) return 'dev';
  const err = new Error(lastError ? 'OTP delivery failed' : 'OTP delivery is not configured');
  err.code = lastError ? 'OTP_SEND_FAILED' : 'OTP_NOT_CONFIGURED';
  throw err;
}

const channels = () => ({ sms: smsReady(), dev: devMode() });

module.exports = { deliver, channels, devMode };
