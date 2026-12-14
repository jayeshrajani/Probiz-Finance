// New-lead email alert to the team through the Resend API. Off until the env vars are set and an admin adds
// recipients under Site Settings.
const { record } = require('../events');
const { alertEmails } = require('../../controllers/alertSettings.controller');

const env = () => ({
  apiKey: process.env.RESEND_API_KEY,
  from: process.env.EMAIL_FROM,
  siteUrl: (process.env.SITE_URL || 'https://www.probizfinance.com').replace(/\/$/, ''),
});

const enabled = () => {
  const e = env();
  return Boolean(e.apiKey && e.from);
};

const oneLine = (v, n = 200) => String(v || '-').replace(/[\r\n]+/g, ' ').slice(0, n);

function emailPayload(e, lead, label) {
  const lines = [
    `New ${label} lead`,
    '',
    `Name: ${oneLine(lead.name)}`,
    `Phone: ${oneLine(lead.phone)}`,
    `Email: ${oneLine(lead.email)}`,
    lead.amount ? `Amount: ${oneLine(lead.amount)}` : null,
    lead.detail ? `Detail: ${oneLine(lead.detail, 1000)}` : null,
    '',
    `Open: ${e.siteUrl}/admin-panel/leads/${lead.type}/${lead._id}`,
  ].filter((l) => l !== null);
  return {
    from: e.from,
    to: e.to,
    subject: oneLine(`New ${label} lead: ${lead.name || lead.phone || ''}`, 150),
    text: lines.join('\n'),
  };
}

// The idempotency key makes Resend drop a repeat send of the same alert (retries, double emits).
async function notifyNewLeadEmail(lead, label, eventType, fetchImpl = fetch) {
  if (!enabled()) return;
  const e = { ...env(), to: await alertEmails() };
  if (!e.to.length) return;
  const res = await fetchImpl('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${e.apiKey}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': `lead-${lead._id}-${eventType}`,
    },
    body: JSON.stringify(emailPayload(e, lead, label)),
  });
  const body = await res.json().catch(() => ({}));
  await record(lead._id, res.ok ? 'notification.sent' : 'notification.failed', { kind: 'system' }, {
    channel: 'email',
    status: res.status,
    error: res.ok ? null : body?.message || null,
  });
}

module.exports = { notifyNewLeadEmail, enabled, emailPayload };
