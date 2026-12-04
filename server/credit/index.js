// Instant credit score (Surepass) and the paid full report (Cashfree). Rules:
// - Only a signed-in customer whose mobile is verified by OTP can check; the bureau matches that mobile to the PAN.
// - The PAN is never stored in full: a keyed hash (reuse within 90 days) and a masked form for people.
// - Score, summary and the report PDF are kept 90 days, then cleared by the daily cleanup.
// - Each check creates or updates a "Credit score check" lead (CS ref; a NUL sign-in lead converts).
const { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } = require('crypto');
const { transaction } = require('../odm');
const CreditScore = require('../models/creditScore.model');
const Lead = require('../models/lead.model');
const { storeFile, deleteStoredFile, fileLink } = require('../storage');
const { byType } = require('../admin/leads');
const { emit } = require('../leads/events');
const provider = require('./provider');
const payments = require('./payments');

const RETAIN_DAYS = 90;
const DAY = 24 * 60 * 60 * 1000;
const FETCH_CLAIM_MS = 2 * 60 * 1000;
const EXPIRED_NOTE = 'Credit score checked (details removed after 90 days)';

const BANDS = [
  { to: 549, label: 'Needs work' },
  { to: 649, label: 'Fair' },
  { to: 749, label: 'Good' },
  { to: 900, label: 'Excellent' },
];
const bandOf = (score) => BANDS.find((b) => score <= b.to)?.label || null;
const price = () => {
  const n = Number(process.env.CREDIT_REPORT_PRICE);
  return Number.isFinite(n) && n >= 1 ? Math.round(n) : 99;
};
// The report PDF must stay private: the legacy storage backend serves files publicly, so reports are only sold
// with FILE_STORAGE_BACKEND=firebase (private `pf:` files behind signed, logged links).
const privateStorage = () => String(process.env.FILE_STORAGE_BACKEND || 'legacy').trim().toLowerCase() === 'firebase';
const reportsOnSale = () => payments.enabled() && privateStorage();

function key(info) {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error('JWT_SECRET is not set.');
  return Buffer.from(hkdfSync('sha256', secret, 'probiz-credit', info, 32));
}

const panHash = (pan) => createHmac('sha256', key('probiz-credit-pan-v1')).update(pan).digest('hex');
const maskPan = (pan) => `${pan.slice(0, 5)}****${pan.slice(-1)}`;

// AES-256-GCM, for the details needed to fetch a paid report after payment.
function seal(obj) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key('probiz-credit-input-v1'), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(obj), 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((b) => b.toString('base64url')).join('.');
}

function unseal(text) {
  const [iv, tag, data] = String(text || '').split('.').map((p) => Buffer.from(p, 'base64url'));
  const decipher = createDecipheriv('aes-256-gcm', key('probiz-credit-input-v1'), iv);
  decipher.setAuthTag(tag);
  return JSON.parse(Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8'));
}

// ---------- Input ----------

const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const NAME_RE = /^[A-Za-z][A-Za-z .']{1,99}$/;

function validate(body) {
  const fields = {};
  const name = String(body.name || '').trim().replace(/\s+/g, ' ');
  const pan = String(body.pan || '').trim().toUpperCase();
  const dob = String(body.dob || '').trim();
  if (!NAME_RE.test(name)) fields.name = 'Enter your full name as on your PAN card.';
  if (!PAN_RE.test(pan)) fields.pan = 'Enter a valid PAN, like ABCDE1234F.';
  const born = /^\d{4}-\d{2}-\d{2}$/.test(dob) ? new Date(`${dob}T00:00:00Z`) : null;
  const age = born && !Number.isNaN(born.getTime()) && born.toISOString().slice(0, 10) === dob ? (Date.now() - born.getTime()) / (365.25 * DAY) : NaN;
  if (!(age >= 18 && age <= 100)) fields.dob = 'Enter your date of birth (you must be 18 or older).';
  if (body.consent !== true) fields.consent = 'Please allow us to fetch your credit report.';
  return { fields, input: { name, pan, dob } };
}

// ---------- What the customer sees ----------

const fresh = (r) => r && r.status === 'success' && r.expiresAt && new Date(r.expiresAt) > new Date();

function view(r) {
  if (!fresh(r)) return null;
  return {
    id: String(r._id),
    score: r.score,
    band: r.band,
    bureau: r.bureau,
    panMasked: r.panMasked,
    fetchedAt: r.fetchedAt,
    expiresAt: r.expiresAt,
    summary: {
      totalAccounts: r.totalAccounts ?? null,
      activeAccounts: r.activeAccounts ?? null,
      overdueAccounts: r.overdueAccounts ?? null,
      enquiriesLast6Months: r.enquiriesLast6Months ?? null,
      oldestAccountYears: r.oldestAccountYears ?? null,
    },
    report: { status: r.reportStatus || null, price: r.reportAmount || price(), ready: r.reportStatus === 'ready' && Boolean(r.reportFile) },
  };
}

async function latestFor(userId) {
  const rows = await CreditScore.find({ userId: String(userId) }).lean();
  return rows.filter(fresh).sort((a, b) => new Date(b.fetchedAt) - new Date(a.fetchedAt))[0] || null;
}

const status = async (user) => ({
  available: provider.available(),
  test: !provider.live(),
  bureau: provider.bureauName(),
  reportPrice: price(),
  payments: reportsOnSale() ? payments.mode() : null,
  signedIn: Boolean(user),
  mobileVerified: Boolean(user?.mobileVerified),
  latest: user ? view(await latestFor(user._id)) : null,
});

// ---------- Score check ----------

// Creates/updates the "Credit score check" lead through the shared intake (dedupe, NUL conversion, alerts).
async function recordLead(record, user, meta) {
  const { upsertLead } = require('../leads/intake');
  const ctx = { def: byType.creditscore, channel: 'web_form', mode: 'new', userId: String(user._id), meta };
  const result = await upsertLead(ctx, record._id, {});
  if (result?.lead) {
    record.leadId = String(result.lead._id);
    await emit(result.lead, 'credit.checked', { kind: 'customer', id: String(user._id), name: record.name }, { score: record.score, band: record.band, bureau: record.bureau });
  }
  return result?.lead || null;
}

// { error: [status, message, fields?] } or { result, cached }. `limit()` resolves false when today's pulls are used up.
async function check(user, body, meta, limit = async () => true) {
  const { fields, input } = validate(body);
  if (Object.keys(fields).length) return { error: [400, 'Please check the highlighted fields.', fields] };
  const hash = panHash(input.pan);
  const mine = (await CreditScore.find({ userId: String(user._id), panHash: hash }).lean()).filter(fresh);
  if (mine.length) return { result: view(mine.sort((a, b) => new Date(b.fetchedAt) - new Date(a.fetchedAt))[0]), cached: true };
  if (!(await limit())) return { error: [429, "You've checked a few times today. Please try again tomorrow, or call us."] };

  const mobile = String(user.mobile_no || '').replace(/\D/g, '').slice(-10);
  let out;
  try {
    out = await provider.fetchScore({ ...input, mobile });
  } catch (err) {
    if (err.code === 'NO_RECORD') {
      return { error: [404, "The bureau couldn't find a credit record for these details. Check that the PAN, date of birth and this mobile number match your loans or cards. No credit history yet? An advisor can help you build it."] };
    }
    console.error('[credit] provider error', err.message);
    return { error: [502, "We couldn't reach the credit bureau just now. Please try again in a few minutes."] };
  }
  const now = new Date();
  const record = await CreditScore.create({
    name: input.name,
    email: user.user_Email || null,
    mobile_no: mobile,
    status: 'success',
    provider: provider.live() ? 'surepass' : 'test',
    providerRefId: out.reference,
    bureau: out.bureau,
    score: out.score,
    band: bandOf(out.score),
    ...out.summary,
    message: `Score ${out.score} (${bandOf(out.score)}), ${out.bureau}`,
    panMasked: maskPan(input.pan),
    panHash: hash,
    userId: String(user._id),
    consent: { ...(meta.consent || {}), bureau: true, at: now, ip: meta.ip || null },
    fetchedAt: now,
    expiresAt: new Date(now.getTime() + RETAIN_DAYS * DAY),
    pendingInput: seal(input),
  });
  await recordLead(record, user, meta);
  await record.save();
  return { result: view(record.toObject ? record.toObject() : record), cached: false };
}

// ---------- Paid full report ----------

const orderIdFor = (record) => `CR${String(record._id).replace(/[^A-Za-z0-9]/g, '').slice(-12)}${Date.now().toString(36)}`.toUpperCase();

async function startOrder(user, recordId, origin) {
  const record = await CreditScore.findById(String(recordId || ''));
  if (!record || record.userId !== String(user._id) || !fresh(record)) return { error: [404, 'Check your score first.'] };
  if (record.reportStatus === 'ready') return { ready: true };
  if (['paid', 'failed'].includes(record.reportStatus)) return { paid: true, orderId: record.reportOrderId };
  if (!reportsOnSale()) return { error: [503, 'Online payment is not available yet. Please call us for the full report.'] };
  const orderId = orderIdFor(record);
  const base = (process.env.SITE_URL || origin || '').replace(/\/$/, '');
  const order = await payments.createOrder({
    orderId,
    amount: price(),
    customer: { id: String(user._id), phone: record.mobile_no, name: record.name, email: user.user_Email || null },
    returnUrl: `${base}/credit-score-check-service?order_id=${orderId}`,
    notifyUrl: base.startsWith('https://') ? `${base}/api/cashfree/webhook` : null,
  });
  Object.assign(record, { reportStatus: 'pending', reportOrderId: orderId, reportAmount: price() });
  await record.save();
  return { orderId, paymentSessionId: order.paymentSessionId, mode: order.mode };
}

// Payment confirmed (return page or webhook): fetch the PDF once and store it privately. Safe to call repeatedly.
async function fulfil(orderId, actor) {
  const claim = await transaction(async (tx) => {
    await tx.lock(`credit:report:${orderId}`);
    const record = await CreditScore.findOne({ reportOrderId: orderId });
    if (!record) return { missing: true };
    if (record.reportStatus === 'ready') return { record, done: true };
    if (record.reportStatus === 'paid' && record.reportFetchStartedAt && Date.now() - new Date(record.reportFetchStartedAt) < FETCH_CLAIM_MS) {
      return { record, busy: true };
    }
    const firstPayment = !record.reportPaidAt;
    Object.assign(record, { reportStatus: 'paid', reportPaidAt: record.reportPaidAt || new Date(), reportFetchStartedAt: new Date() });
    await record.save();
    return { record, firstPayment };
  });
  if (claim.missing || claim.done || claim.busy) return claim;
  const { record } = claim;
  if (claim.firstPayment && record.leadId) {
    const lead = await Lead.findById(record.leadId);
    if (lead) await emit(lead, 'credit.report_paid', actor, { amount: record.reportAmount, orderId });
  }
  try {
    const pdf = await provider.fetchReportPdf({ ...unseal(record.pendingInput), mobile: record.mobile_no });
    if (!privateStorage()) throw new Error('Private file storage is not configured');
    const ref = await storeFile(pdf, { visibility: 'private', mime: 'application/pdf', ext: 'pdf', originalName: 'credit-report.pdf' });
    if (!String(ref).startsWith('pf:')) {
      await deleteStoredFile(ref);
      throw new Error('Report was not stored privately');
    }
    Object.assign(record, { reportStatus: 'ready', reportFile: ref, pendingInput: null, reportFetchStartedAt: null });
    await record.save();
    return { record, done: true };
  } catch (err) {
    console.error('[credit] report fetch failed', orderId, err.message);
    Object.assign(record, { reportStatus: 'failed', reportFetchStartedAt: null });
    await record.save();
    return { record, failed: true };
  }
}

async function confirm(user, orderId) {
  const record = await CreditScore.findOne({ reportOrderId: String(orderId || '') });
  if (!record || record.userId !== String(user._id)) return { error: [404, 'Order not found.'] };
  if (record.reportStatus === 'ready') return { result: view(record.toObject()) };
  if (record.reportStatus === 'pending') {
    const order = await payments.orderStatus(record.reportOrderId);
    if (!order.paid) return { result: view(record.toObject()), paymentStatus: order.status };
  }
  const out = await fulfil(record.reportOrderId, { kind: 'customer', id: String(user._id), name: record.name });
  return { result: view((out.record || record).toObject()) };
}

async function reportLink(user, recordId) {
  const record = await CreditScore.findById(String(recordId || ''));
  if (!record || record.userId !== String(user._id) || !fresh(record) || record.reportStatus !== 'ready' || !record.reportFile) return null;
  return fileLink(record.reportFile, { staffId: null, staffName: record.name, role: 'customer', leadId: record.leadId || null, leadType: 'creditscore' });
}

async function webhook(rawBody, headers) {
  if (!payments.verifyWebhook(rawBody, headers['x-webhook-timestamp'], headers['x-webhook-signature'])) return 401;
  let event;
  try {
    event = JSON.parse(rawBody.toString('utf8'));
  } catch {
    return 400;
  }
  const orderId = event?.data?.order?.order_id;
  if (event?.type === 'PAYMENT_SUCCESS_WEBHOOK' && event?.data?.payment?.payment_status === 'SUCCESS' && orderId) {
    const record = await CreditScore.findOne({ reportOrderId: String(orderId) });
    if (record && Number(event.data.order.order_amount) === Number(record.reportAmount)) {
      await fulfil(record.reportOrderId, { kind: 'system', id: null, name: 'Cashfree' });
    }
  }
  return 200;
}

// ---------- 90-day cleanup ----------

async function purgeExpired(now = new Date()) {
  const due = (await CreditScore.find({ expiresAt: { $lt: now } }).lean()).filter((r) => r.status === 'success');
  let cleared = 0;
  for (const row of due) {
    const record = await CreditScore.findById(row._id);
    if (!record || record.status !== 'success') continue;
    if (record.reportFile) await deleteStoredFile(record.reportFile);
    Object.assign(record, {
      status: 'expired',
      score: null,
      band: null,
      totalAccounts: null,
      activeAccounts: null,
      overdueAccounts: null,
      enquiriesLast6Months: null,
      oldestAccountYears: null,
      panHash: null,
      pendingInput: null,
      reportFile: null,
      message: EXPIRED_NOTE,
    });
    await record.save();
    const lead = await Lead.findOne({ type: 'creditscore', refIds: String(record._id) });
    if (lead && lead.refId === String(record._id) && /^Score \d+/.test(lead.detail || '')) {
      lead.detail = EXPIRED_NOTE;
      await lead.save();
    }
    cleared += 1;
  }
  return cleared;
}

module.exports = { status, check, startOrder, confirm, fulfil, reportLink, webhook, purgeExpired, bandOf, maskPan, RETAIN_DAYS };
