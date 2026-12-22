// Single intake pipeline for every lead form: gate (spam, rate limit, validation, consent) -> legacy controller
// saves the per-form record -> Lead envelope (with 7-day duplicate merge) -> LeadEvent + listeners.
const jwt = require('jsonwebtoken');
const config = require('../config/auth.config');
const { saveTracker, transaction } = require('../odm');
const { deleteStoredFile, readUploadToken } = require('../storage');
const Lead = require('../models/lead.model');
const User = require('../models/user.model');
const Employee = require('../models/employee.model');
const { requireLeadStaff } = require('../middlewares/staffAuth');
const { parseBody, runChain } = require('../http');
const { byType, byFormKey, summarize } = require('../admin/leads');
const { allow } = require('./rateLimit');
const { emit, on } = require('./events');
const { notifyNewLead } = require('./notify/whatsapp');
const { notifyNewLeadEmail } = require('./notify/email');
const { normalizePhone } = require('./backfill');
const { personaOf, levelOf, stageOf } = require('../admin/personas');
const MobileSignin = require('../models/mobileSignin.model');
const { formatRef, nextSeq } = require('./refs');

const HONEYPOT = 'company_website';
const DEDUPE_MS = 7 * 24 * 60 * 60 * 1000;
const OPEN = ['new', 'contacted', 'in_progress'];
const PUBLIC_CHANNELS = new Set(['web_form', 'assistant']);
const RESPONSE_TIMEOUT_MS = 30000;
const THANKS = "Thanks, we have your details. An advisor will call you soon.";

let schemaPromise = null;
const loadSchema = () => (schemaPromise ||= import('../../lib/lead-schema.js'));

const clip = (v, n = 300) => (v === undefined || v === null || v === '' ? null : String(v).slice(0, n));
const MAX_OTHER_DOCS = 20;
const EXPIRED = 'Some documents have expired. Remove them and attach them again.';

const parseJson = (v) => {
  if (typeof v !== 'string') return v;
  try {
    return JSON.parse(v);
  } catch {
    return null;
  }
};

// Staff entries send documents uploaded beforehand (POST /api/admin/uploads) as tokens: `_uploads` maps a form's
// file slot to a token; `_others` lists extra documents named by staff. Returns an error message or null.
async function takeUploads(req, ctx, uploads, others) {
  const { fileSlots, coApplicantSlots } = await loadSchema();
  const coSlots = coApplicantSlots(ctx.def.formKey);
  const allowed = new Set([...fileSlots(ctx.def.formKey, req.body), ...coSlots].map((s) => s.name));
  for (const [name, token] of Object.entries(parseJson(uploads) || {})) {
    if (!allowed.has(name)) continue;
    const location = readUploadToken(token, req.staff.id);
    if (!location) return EXPIRED;
    req.files[name] = [{ fieldname: name, location }];
  }
  const list = parseJson(others);
  if (!Array.isArray(list)) return null;
  if (list.length > MAX_OTHER_DOCS) return `Attach up to ${MAX_OTHER_DOCS} other documents.`;
  ctx.otherDocs = [];
  for (const doc of list) {
    const label = String(doc?.label || '').trim().slice(0, 80);
    if (!label) return 'Name every other document.';
    const file = readUploadToken(doc?.token, req.staff.id);
    if (!file) return EXPIRED;
    ctx.otherDocs.push({ party: doc.party === 'coApplicant' && coSlots.length ? 'coApplicant' : 'applicant', label, file });
  }
  return null;
}

// Forwarded headers are only trusted behind a proxy that sets them (Vercel always does); otherwise anyone could spoof them.
// TRUST_PROXY_HOPS=n (Google App Hosting / Cloud Run): use the n-th X-Forwarded-For entry from the right, i.e. the
// address our own proxies recorded; entries further left are whatever the caller sent.
function clientIp(req) {
  const first = (v) => String(v || '').split(',')[0].trim();
  const socket = req.socket?.remoteAddress || 'unknown';
  const hops = Number(process.env.TRUST_PROXY_HOPS);
  if (Number.isInteger(hops) && hops > 0) {
    const entries = String(req.headers['x-forwarded-for'] || '').split(',').map((s) => s.trim()).filter(Boolean);
    return entries.length >= hops ? entries[entries.length - hops] : socket;
  }
  if (process.env.VERCEL) return first(req.headers['x-real-ip']) || first(req.headers['x-forwarded-for']) || socket;
  if (process.env.TRUST_PROXY === '1') return first(req.headers['x-forwarded-for']) || socket;
  return socket;
}

// The browser sends source and consent as one `_meta` field (a JSON string in multipart forms).
function takeMeta(body) {
  let meta = body._meta;
  delete body._meta;
  if (typeof meta === 'string') {
    try {
      meta = JSON.parse(meta);
    } catch {
      meta = null;
    }
  }
  if (!meta || typeof meta !== 'object') return {};
  const utm = meta.source?.utm && typeof meta.source.utm === 'object' ? meta.source.utm : {};
  return {
    channel: PUBLIC_CHANNELS.has(meta.channel) ? meta.channel : null,
    topic: clip(meta.topic, 200),
    source: {
      page: clip(meta.source?.page),
      referrer: clip(meta.source?.referrer),
      landingPage: clip(meta.source?.landingPage),
      device: clip(meta.source?.device, 20),
      location: clip(meta.source?.location, 120),
      utm: Object.fromEntries(['source', 'medium', 'campaign', 'term', 'content'].map((k) => [k, clip(utm[k], 120)]).filter(([, v]) => v)),
    },
    consent: meta.consent?.accepted === true ? { accepted: true, version: clip(meta.consent.version, 40), text: clip(meta.consent.text, 500) } : null,
  };
}

async function customerId(req) {
  const header = String(req.headers.authorization || '');
  if (!header.startsWith('Bearer ')) return null;
  try {
    const payload = jwt.verify(header.slice(7).trim(), config.secret);
    if (payload.role || !payload.id) return null;
    const user = await User.findOne({ _id: payload.id, deleteFlag: false }).lean();
    return user ? String(user._id) : null;
  } catch {
    return null;
  }
}

const deny = (res, status, message, extra) => {
  res.status(status).json({ message, status, ...extra });
  return false;
};

function makeGate(ctx) {
  return async (req, res, files) => {
    const body = req.body || (req.body = {});
    const trap = body[HONEYPOT];
    delete body[HONEYPOT];
    ctx.meta = takeMeta(body);
    if (ctx.meta.channel && ctx.mode === 'new') ctx.channel = ctx.meta.channel;
    const staffEntry = ctx.mode === 'staff';
    const assignTo = String(body._assignTo || '');
    delete body._assignTo;
    const { _uploads: uploads, _others: others } = body;
    delete body._uploads;
    delete body._others;
    // The legacy admin-only in-house endpoint keeps its old unchecked behaviour.
    if (ctx.channel === 'staff' && !staffEntry) return true;

    if (!staffEntry && trap && String(trap).trim()) {
      res.status(201).json({ message: THANKS });
      return false;
    }
    if (req.rejectedFiles?.length) {
      const names = req.rejectedFiles.map((f) => f.filename || f.field).join(', ');
      return deny(res, 400, `We couldn't accept ${names}. Upload PDF, JPG or PNG files of up to 5 MB each.`);
    }
    if (!staffEntry) {
      const ip = clientIp(req);
      const ok = await allow([
        { key: `lead:${ip}:${ctx.def.type}`, limit: 5, windowSeconds: 600 },
        { key: `lead:${ip}`, limit: 30, windowSeconds: 86400 },
      ]);
      if (!ok) return deny(res, 429, "You've sent a few requests already. Please try again in a few minutes, or call us.");
    }

    if (staffEntry) {
      // Operations own what they enter, at their level. Sales entries go to the L1 pool as a new lead of their
      // own (never merged into someone else's). Admins may hand it to an operations employee or leave it in the pool.
      if (req.staff.role !== 'admin') {
        const level = levelOf(req.staff.persona);
        if (level) {
          ctx.assignee = { id: req.staff.id, name: req.staff.name };
          ctx.stage = level;
        } else ctx.noMerge = true;
      } else if (assignTo) {
        const employee = await Employee.findOne({ _id: assignTo, deleteFlag: false }).lean();
        if (!employee) return deny(res, 400, 'That employee no longer exists.');
        const level = levelOf(personaOf(employee));
        if (!level) return deny(res, 400, "Sales executives can't be assigned leads.");
        ctx.assignee = { id: String(employee._id), name: employee.name };
        ctx.stage = level;
      }
    }

    if (ctx.def.formKey) {
      const { validateLead } = await loadSchema();
      const errors = validateLead(ctx.def.formKey, body);
      if (Object.keys(errors).length) return deny(res, 400, 'Please check the highlighted fields.', { fields: errors });
    }
    if (ctx.mode !== 'legacy' && !ctx.meta.consent) {
      return deny(res, 400, staffEntry ? 'Confirm the customer agreed to be contacted.' : 'Please accept the privacy policy so we can contact you.');
    }
    if (staffEntry && ctx.def.formKey) {
      const problem = await takeUploads(req, ctx, uploads, others);
      if (problem) return deny(res, 400, problem);
    }
    return true;
  };
}

function captureResponse() {
  let resolve;
  const done = new Promise((r) => (resolve = r));
  const out = { status: 200, body: undefined, sent: false, headers: {} };
  const finish = (body) => {
    out.body = body;
    out.sent = true;
    resolve();
    return shim;
  };
  const shim = {
    status(code) {
      out.status = code;
      return shim;
    },
    json: finish,
    send: finish,
    end: finish,
    sendStatus(code) {
      out.status = code;
      return finish();
    },
    setHeader(k, v) {
      out.headers[k] = v;
      return shim;
    },
    get headersSent() {
      return out.sent;
    },
  };
  return { shim, out, done };
}

async function upsertLead(ctx, refId, req) {
  const { def } = ctx;
  const doc = await def.model.findById(refId).lean();
  if (!doc) return null;
  const s = { ...summarize(def, doc), ...(ctx.overrides || {}) };
  const phone = normalizePhone(s.phone);
  const now = new Date();
  const actor = ctx.importedBy
    ? { kind: 'staff', ...ctx.importedBy }
    : ctx.channel === 'staff'
      ? { kind: 'staff', id: req.staff?.id || null, name: req.staff?.name || null }
      : { kind: 'customer', id: ctx.userId, name: s.name };
  const source = { channel: ctx.channel, topic: ctx.meta?.topic || null, ...(ctx.meta?.source || {}) };
  if (ctx.mode === 'staff' && req.staff) source.addedBy = { id: req.staff.id, name: req.staff.name || req.staff.email || null, role: req.staff.role, persona: req.staff.persona || null };
  // Not addedBy: sales see the leads they added, and imports are not theirs.
  if (ctx.importedBy) source.importedBy = ctx.importedBy;
  const externalKey = ctx.externalId || null;
  const withExternal = (list) => (externalKey ? [...new Set([...(list || []), externalKey])] : list || []);
  // Imported rows carry their own submission time; the duplicate window is measured from it.
  const at = ctx.createdAt || now;
  const dedupeKey = phone ? `${def.type}:${phone}` : null;
  const signinKey = phone ? `signin:${phone}` : null;
  // A signed-in customer who proved this number with an OTP makes the lead verified.
  const customer = ctx.userId ? await User.findById(ctx.userId).lean() : null;
  const verified = Boolean(phone && customer?.mobileVerified && normalizePhone(customer.mobile_no) === phone);

  // One transaction, locked on the duplicate key and the record: concurrent submissions from the same phone
  // produce one lead plus repeats, and the backfill cannot create a second envelope for the same record.
  return transaction(async (tx) => {
    await tx.lock(dedupeKey && `lead:dedupe:${dedupeKey}`, signinKey && `lead:dedupe:${signinKey}`, `lead:ref:${def.type}:${refId}`, externalKey && `lead:ext:${externalKey}`);
    const owner = await Lead.findOne({ type: def.type, refIds: refId });
    if (owner) return { lead: owner, repeat: false };
    const imported = externalKey ? await Lead.findOne({ externalIds: externalKey }) : null;
    if (imported) return { lead: imported, repeat: false, duplicate: true };

    const match =
      dedupeKey && !ctx.noMerge
        ? await Lead.findOne({ dedupeKey, status: { $in: OPEN }, lastActivityAt: { $gte: new Date(at - DEDUPE_MS) } }).sort({ lastActivityAt: -1 })
        : null;
    // An archived lead stays archived; a new submission starts a fresh one.
    const existing = match && !match.archived ? match : null;
    if (existing) {
      existing.refIds = [...(existing.refIds || []), refId];
      existing.refId = refId;
      existing.repeatCount = (existing.repeatCount || 0) + 1;
      if (!existing.lastActivityAt || at > new Date(existing.lastActivityAt)) existing.lastActivityAt = at;
      if (externalKey) existing.externalIds = withExternal(existing.externalIds);
      for (const k of ['name', 'email', 'amount', 'detail']) if (s[k]) existing[k] = String(s[k]);
      if (!existing.userId && ctx.userId) existing.userId = ctx.userId;
      if (ctx.coDocs) existing.coApplicantDocuments = { ...(existing.coApplicantDocuments || {}), ...ctx.coDocs };
      if (ctx.otherDocs?.length) existing.otherDocuments = [...(existing.otherDocuments || []), ...ctx.otherDocs];
      if (ctx.meta?.consent) existing.consent = { ...ctx.meta.consent, at: now };
      if (verified && !existing.phoneVerified) Object.assign(existing, { phoneVerified: true, phoneVerifiedAt: now });
      // Only an owner working at the lead's current level can take it over.
      const assign = !existing.assignedTo && ctx.assignee && stageOf(existing) === (ctx.stage || 'l1');
      if (assign) {
        existing.assignedTo = ctx.assignee.id;
        existing.assignedName = ctx.assignee.name;
        if (!(existing.handledBy || []).includes(ctx.assignee.id)) existing.handledBy = [...(existing.handledBy || []), ctx.assignee.id];
      }
      await existing.save();
      tx.afterCommit(async () => {
        await emit(existing, 'lead.repeat', actor, { refId, source });
        if (assign) await emit(existing, 'lead.assigned', actor, assignedData(ctx, actor));
      });
      return { lead: existing, repeat: true };
    }

    // Signed in with an OTP earlier and now applying: the NUL lead becomes this product's lead, with the next
    // number for that product (NUL0007 becomes, say, HL0042; convertedFrom keeps NUL0007).
    const signin = signinKey && !ctx.noMerge ? await Lead.findOne({ dedupeKey: signinKey }) : null;
    if (signin && signin.type === 'signin' && !signin.archived && OPEN.includes(signin.status)) {
      const from = signin.ref;
      const placeholders = signin.refIds || [];
      signin.seq = await nextSeq(tx, def.type);
      Object.assign(signin, {
        type: def.type,
        formKey: def.formKey,
        refId,
        refIds: [refId],
        ref: formatRef(def.type, signin.seq),
        convertedFrom: from,
        dedupeKey,
        externalIds: withExternal(signin.externalIds),
        source: { ...source, previous: signin.source || null },
        lastActivityAt: now,
      });
      for (const k of ['name', 'email', 'amount', 'detail']) if (s[k]) signin[k] = String(s[k]).slice(0, k === 'detail' ? 300 : 200);
      if (!signin.userId && ctx.userId) signin.userId = ctx.userId;
      if (ctx.coDocs) signin.coApplicantDocuments = { ...ctx.coDocs };
      if (ctx.otherDocs?.length) signin.otherDocuments = ctx.otherDocs;
      if (ctx.meta?.consent) signin.consent = { ...ctx.meta.consent, at: now };
      if (verified && !signin.phoneVerified) Object.assign(signin, { phoneVerified: true, phoneVerifiedAt: now });
      await signin.save();
      tx.afterCommit(async () => {
        await emit(signin, 'lead.converted', actor, { from, to: signin.ref, label: def.label, refId, source });
        for (const id of placeholders) await MobileSignin.findByIdAndDelete(id).catch(() => {});
      });
      return { lead: signin, repeat: false, converted: true };
    }

    const seq = await nextSeq(tx, def.type);
    const lead = await new Lead({
      type: def.type,
      formKey: def.formKey,
      refId,
      refIds: [refId],
      ref: formatRef(def.type, seq),
      seq,
      phoneVerified: verified,
      phoneVerifiedAt: verified ? now : null,
      name: s.name ? String(s.name) : null,
      phone: phone || (s.phone ? String(s.phone) : null),
      email: s.email ? String(s.email) : null,
      amount: s.amount ? String(s.amount) : null,
      detail: s.detail ? String(s.detail).slice(0, 300) : null,
      status: 'new',
      assignedTo: ctx.assignee?.id || null,
      assignedName: ctx.assignee?.name || null,
      stage: ctx.stage || 'l1',
      handledBy: ctx.assignee ? [ctx.assignee.id] : [],
      userId: ctx.userId,
      source,
      consent: ctx.meta?.consent ? { ...ctx.meta.consent, at: now } : null,
      coApplicantDocuments: ctx.coDocs || null,
      otherDocuments: ctx.otherDocs?.length ? ctx.otherDocs : null,
      dedupeKey,
      externalIds: withExternal(),
      repeatCount: 0,
      lastActivityAt: at,
    }).save(ctx.createdAt ? { createdAt: ctx.createdAt } : {});
    tx.afterCommit(async () => {
      await emit(lead, 'lead.created', actor, { refId, source });
      if (ctx.assignee) await emit(lead, 'lead.assigned', actor, assignedData(ctx, actor));
    });
    return { lead, repeat: false };
  });
}

const assignedData = (ctx, actor) => ({ to: ctx.assignee.id, name: ctx.assignee.name, claimed: ctx.assignee.id === actor.id });

// The per-form controllers copy fields one by one; form fields they skip but the model has (e.g. propertyLocation)
// are added to the saved record here.
async function fillSkippedFields(def, id, body) {
  if (!def.formKey) return;
  const { formFieldNames } = await loadSchema();
  const doc = await def.model.findById(id).lean();
  if (!doc) return;
  const patch = {};
  for (const name of formFieldNames(def.formKey)) {
    const value = body?.[name];
    if (def.model.$fields?.[name] && doc[name] == null && value != null && String(value).trim()) patch[name] = String(value).trim().slice(0, 500);
  }
  if (Object.keys(patch).length) await def.model.findByIdAndUpdate(id, { $set: patch });
}

function persist(controller) {
  return async (req, res) => {
    const ctx = req.leadCtx;
    const saves = [];
    const { shim, out, done } = captureResponse();
    await saveTracker.run(saves, async () => {
      await controller(req, shim, () => {});
      await Promise.race([done, new Promise((r) => setTimeout(r, RESPONSE_TIMEOUT_MS))]);
    });
    if (!out.sent || out.status < 200 || out.status >= 300) {
      // The record was not saved, so files stored for it would be unreachable.
      for (const value of req.storedFiles || []) deleteStoredFile(value);
    }
    if (!out.sent) return res.status(500).json({ message: 'Internal server error', status: 500 });

    const ok = out.status >= 200 && out.status < 300;
    let result = null;
    if (ok) {
      const saved = saves.find((s) => s.model === ctx.def.model);
      const co = (req.extraFileFields || []).filter((n) => req.files?.[n]?.[0]?.location).map((n) => [n, req.files[n][0].location]);
      if (co.length) ctx.coDocs = Object.fromEntries(co);
      try {
        if (saved) await fillSkippedFields(ctx.def, saved.id, req.body);
      } catch (err) {
        console.error('[leads] extra fields failed', ctx.def.type, err);
      }
      try {
        if (saved) result = await upsertLead(ctx, saved.id, req);
      } catch (err) {
        // The application itself is saved; the envelope is rebuilt by the backfill if this fails.
        console.error('[leads] envelope failed', ctx.def.type, err);
      }
      // Co-applicant and other documents live only on the lead envelope.
      if (!result?.lead) for (const value of [...Object.values(ctx.coDocs || {}), ...(ctx.otherDocs || []).map((d) => d.file)]) deleteStoredFile(value);
    }
    if (ok && ctx.mode === 'new') {
      const lead = result?.lead;
      return res.status(201).json({
        message: THANKS,
        leadId: lead?._id || null,
        leadRef: lead?.ref || null,
        phoneVerified: Boolean(lead?.phoneVerified),
        repeat: Boolean(result?.repeat),
      });
    }
    if (ok && ctx.mode === 'staff') {
      const lead = result?.lead;
      return res.status(201).json({
        message: 'Lead added.',
        leadId: lead ? String(lead._id) : null,
        leadRef: lead?.ref || null,
        type: ctx.def.type,
        repeat: Boolean(result?.repeat),
        assignedTo: lead?.assignedTo || null,
        assignedName: lead?.assignedName || null,
        stage: lead ? stageOf(lead) : null,
      });
    }
    for (const [k, v] of Object.entries(out.headers)) res.setHeader(k, v);
    if (out.body === undefined) return res.status(out.status).end();
    return res.status(out.status)[typeof out.body === 'object' ? 'json' : 'send'](out.body);
  };
}

const hasMultipart = (handlers) => handlers.some((h) => h.$body === 'multipart');

function buildChain(def, handlers, { mode, channel }) {
  const controller = handlers[handlers.length - 1];
  const middlewares = handlers.slice(0, -1);
  const multipartRoute = hasMultipart(middlewares);
  const setup = async (req, res, next) => {
    const ctx = (req.leadCtx = { def, mode, channel, meta: {}, userId: await customerId(req) });
    const gate = makeGate(ctx);
    if (multipartRoute) {
      if (mode === 'staff' && def.formKey) req.extraFileFields = (await loadSchema()).coApplicantSlots(def.formKey).map((s) => s.name);
      req.leadGate = gate;
      return next();
    }
    if (await gate(req, res, [])) return next();
  };
  return [setup, ...middlewares, persist(controller)];
}

// Wraps every legacy lead endpoint and adds POST /api/leads/:formKey on top of the same handlers.
function installLeadIntake(app, routes) {
  const originals = new Map();
  for (const def of Object.values(byType)) {
    if (!def.endpoint) continue;
    const route = routes.find((r) => r.method === 'POST' && r.path === def.endpoint);
    if (!route) continue;
    originals.set(def.type, route.handlers.slice());
    route.handlers = buildChain(def, route.handlers, { mode: 'legacy', channel: def.type === 'inhouse' ? 'staff' : 'legacy_api' });
  }

  const intake = (mode, channel) => {
    const handler = async (req, res) => {
      const def = byFormKey[req.params.formKey];
      const handlers = def && originals.get(def.type);
      if (!handlers) return res.status(404).json({ message: 'Unknown form.', status: 404 });
      if (!hasMultipart(handlers)) req.body = await parseBody(req);
      await runChain(buildChain(def, handlers, { mode, channel }), req, res);
    };
    handler.$body = 'deferred';
    return handler;
  };
  app.post('/api/leads/:formKey', intake('new', 'web_form'));
  // Admins and employees entering a lead by hand (phone call, walk-in) through the same form and checks.
  app.post('/api/admin/leads/:formKey', requireLeadStaff, intake('staff', 'staff'));
}

const alertLabel = (lead) => {
  const label = byType[lead.type]?.label || lead.type;
  return lead.ref ? `${label} (${lead.ref})` : label;
};

// Meta ad leads come in by the hundred through the admin import; no alert for those.
const alerted = (lead) => lead.source?.channel !== 'meta_ads';

on('lead.created', async function whatsappAlert(lead) {
  if (alerted(lead)) await notifyNewLead(lead, alertLabel(lead));
});

// A mobile sign-in that turns into an application is news for the team as well.
on('lead.converted', async function whatsappAlert(lead) {
  if (alerted(lead)) await notifyNewLead(lead, alertLabel(lead));
});

on('lead.created', async function emailAlert(lead) {
  if (alerted(lead)) await notifyNewLeadEmail(lead, alertLabel(lead), 'created');
});

on('lead.converted', async function emailAlert(lead) {
  if (alerted(lead)) await notifyNewLeadEmail(lead, alertLabel(lead), 'converted');
});

module.exports = { installLeadIntake, upsertLead, normalizePhone, HONEYPOT, clientIp, takeMeta };
