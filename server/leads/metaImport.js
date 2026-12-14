// Meta (Facebook/Instagram) Lead Ads rows, mapped from the exported CSV on pages/admin-panel/leads/import.js.
// The browser only maps columns; every value is checked again here.
const Lead = require('../models/lead.model');
const { LEAD_TYPES, byType } = require('../admin/leads');
const { upsertLead } = require('./intake');
const { normalizePhone } = require('./backfill');

const MAX_ROWS = 25;
const MAX_ANSWERS = 30;
const CONSENT = {
  accepted: true,
  version: 'meta-lead-ad',
  text: "Submitted through a Meta (Facebook/Instagram) lead ad form, which shows Meta's and the advertiser's privacy policy.",
};
const PLATFORMS = { fb: 'Facebook', facebook: 'Facebook', ig: 'Instagram', instagram: 'Instagram', msg: 'Messenger', wa: 'WhatsApp', an: 'Audience Network' };
const NO_ACCESS = /enough permission/i;
const VALID_MOBILE = /^[6-9]\d{9}$/;

const clip = (v, n = 200) => {
  const s = v === undefined || v === null ? '' : String(v).trim();
  return s && !NO_ACCESS.test(s) ? s.slice(0, n) : null;
};
const key = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
// Meta prefixes exported values with their kind: l:<lead id>, p:<phone>, z:<zip>.
const unprefix = (v) => String(v || '').trim().replace(/^[a-z]{1,2}:/i, '');

// Loan products whose application record takes a plain name and phone.
const IMPORT_TYPES = LEAD_TYPES.filter((d) => d.group === 'loans' && d.formKey && d.model.$fields?.fullName && d.model.$fields?.contactNumber);
const TYPE_BY_VALUE = new Map();
for (const d of IMPORT_TYPES) for (const v of [d.type, d.formKey, d.label]) TYPE_BY_VALUE.set(key(v), d.type);

function amountLabel(v) {
  const s = clip(v, 80);
  if (!s) return null;
  if (/^\d+(\.\d+)?$/.test(s)) return s;
  const text = s
    .replace(/_/g, ' ')
    .replace(/\s*-\s*/g, ' – ')
    .replace(/(\d)\s*(cr|crore)\b/gi, '$1 Cr')
    .replace(/\s*\+\s*$/, '+')
    .replace(/\s+/g, ' ')
    .trim();
  return /^\d/.test(text) ? `₹${text}` : text;
}

function submittedAt(v) {
  const s = clip(v, 40);
  if (!s) return null;
  const at = new Date(s);
  const t = at.getTime();
  return Number.isFinite(t) && t > Date.UTC(2020, 0, 1) && t < Date.now() + 86400000 ? at : null;
}

function answers(list) {
  if (!list || typeof list !== 'object') return null;
  const out = {};
  for (const [k, v] of Object.entries(list).slice(0, MAX_ANSWERS)) {
    const label = clip(k, 60);
    const value = clip(v);
    if (label && value) out[label] = value;
  }
  return Object.keys(out).length ? out : null;
}

const skip = (row, reason) => ({ row, reason });

async function importRow(input, defaultType, staff) {
  const row = Number(input?.row) || null;
  if (Object.values(input || {}).some((v) => typeof v === 'string' && v.includes('<test lead'))) return skip(row, 'Meta test lead');
  const phone = normalizePhone(unprefix(input.phone));
  if (!phone || !VALID_MOBILE.test(phone)) return skip(row, `Invalid mobile number "${clip(input.phone, 30) || ''}"`);
  const given = clip(input.loanType, 60);
  const type = given ? TYPE_BY_VALUE.get(key(given)) || TYPE_BY_VALUE.get(key(defaultType)) : TYPE_BY_VALUE.get(key(defaultType));
  if (!type) return skip(row, given ? `Unknown loan type "${given}"` : 'No loan type');
  const def = byType[type];

  const leadId = clip(unprefix(input.leadId).replace(/[^\w-]/g, ''), 64);
  const at = submittedAt(input.createdTime);
  const externalId = leadId ? `meta:${leadId}` : at ? `meta:${phone}:${at.toISOString()}` : null;
  if (externalId && (await Lead.findOne({ externalIds: externalId }).lean())) return { duplicate: true };

  const zip = clip(unprefix(input.pincode), 40);
  const pincode = zip && /^[1-9]\d{5}$/.test(zip) ? zip : null;
  const extra = answers(input.answers) || {};
  if (zip && !pincode) extra['Pincode (as typed)'] = zip;
  const email = clip(input.email, 120);
  const name = clip(input.name) || 'Unnamed';

  const record = await def.model.create({ fullName: name, contactNumber: phone });
  const refId = String(record._id);
  try {
    const ctx = {
      def,
      mode: 'import',
      channel: 'meta_ads',
      userId: null,
      externalId,
      importedBy: { id: staff.id, name: staff.name || staff.email || null },
      createdAt: at,
      overrides: { amount: amountLabel(input.amount), ...(email && /^\S+@\S+\.\S+$/.test(email) ? { email } : {}) },
      meta: {
        consent: CONSENT,
        source: {
          location: clip(input.city, 120),
          meta: {
            leadId,
            platform: PLATFORMS[key(input.platform)] || clip(input.platform, 40),
            organic: key(input.organic) === 'true' ? true : null,
            campaign: clip(input.campaign),
            adset: clip(input.adset),
            ad: clip(input.ad),
            form: clip(input.form),
            submittedAt: at ? at.toISOString() : null,
            pincode,
            answers: Object.keys(extra).length ? extra : null,
          },
        },
      },
    };
    const result = await upsertLead(ctx, refId, {});
    if (!result?.lead) throw new Error('Lead was not saved');
    if (result.duplicate) {
      await def.model.findByIdAndDelete(refId);
      return { duplicate: true };
    }
    return { lead: result.lead, repeat: Boolean(result.repeat) };
  } catch (err) {
    await def.model.findByIdAndDelete(refId).catch(() => {});
    console.error('[leads] meta import row failed', row, err);
    return skip(row, 'Could not save this row. Try again.');
  }
}

// GET /api/admin/leads-import/meta
async function importOptions(req, res) {
  res.json({ maxRows: MAX_ROWS, types: IMPORT_TYPES.map((d) => ({ type: d.type, label: d.label })) });
}

// POST /api/admin/leads-import/meta { rows: [...], defaultType }
async function importMetaLeads(req, res) {
  const rows = req.body?.rows;
  if (!Array.isArray(rows) || !rows.length || rows.length > MAX_ROWS) {
    return res.status(400).json({ message: `Send between 1 and ${MAX_ROWS} rows at a time.`, status: 400 });
  }
  const summary = { created: 0, merged: 0, duplicates: 0, skipped: [] };
  // One at a time: each row takes the product's next reference number in its own transaction.
  for (const input of rows) {
    const out = await importRow(input && typeof input === 'object' ? input : {}, req.body?.defaultType, req.staff);
    if (out.duplicate) summary.duplicates += 1;
    else if (out.lead) summary[out.repeat ? 'merged' : 'created'] += 1;
    else summary.skipped.push(out);
  }
  res.json(summary);
}

module.exports = { importOptions, importMetaLeads };
