// Recipients of new-lead alert emails, managed by admins. The sender (EMAIL_FROM) and API key stay in env vars.
const AlertSettings = require('../models/alertSettings.model');
const { transaction } = require('../odm');
const { normaliseEmail } = require('./siteSettings.controller');

const ID = 'lead_alerts';
const MAX_EMAILS = 10;

async function alertEmails() {
  const record = await AlertSettings.findById(ID).lean();
  return record?.emails || [];
}

const view = (record) => ({
  emails: record?.emails || [],
  emailConfigured: Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM),
  saved: Boolean(record),
  updatedAt: record?.updatedAt || null,
  updatedByName: record?.updatedByName || null,
});

exports.getAdmin = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({ data: view(await AlertSettings.findById(ID).lean()) });
};

exports.update = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const input = req.body?.emails;
  if (!Array.isArray(input)) return res.status(400).json({ message: 'Send the recipients as a list of emails.', status: 400 });
  const fields = {};
  const emails = [];
  input.forEach((value, i) => {
    if (typeof value === 'string' && !value.trim()) return;
    const email = normaliseEmail(value);
    if (!email) fields[`emails.${i}`] = 'Enter a valid email address.';
    else if (!emails.includes(email)) emails.push(email);
  });
  if (Object.keys(fields).length) return res.status(400).json({ message: 'Fix the highlighted emails.', status: 400, fields });
  if (emails.length > MAX_EMAILS) return res.status(400).json({ message: `Add at most ${MAX_EMAILS} recipients.`, status: 400 });

  const doc = await transaction(async (tx) => {
    await tx.lock(`alert_settings:${ID}`);
    const record = (await AlertSettings.findById(ID)) || new AlertSettings({ _id: ID });
    Object.assign(record, { emails, updatedBy: req.staff.id, updatedByName: req.staff.name || req.staff.email || null });
    await record.save();
    return record;
  });
  res.status(200).json({ message: 'Alert recipients saved.', data: view(doc.toObject()) });
};

exports.alertEmails = alertEmails;
