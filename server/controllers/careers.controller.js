// Applications from the careers page (programmes and published jobs) and their admin view.
const CareerApplication = require('../models/careerApplication.model');
const Job = require('../models/job.model');
const { allow } = require('../leads/rateLimit');
const { clientIp, HONEYPOT } = require('../leads/intake');
const { deleteStoredFile, withFileLinks } = require('../storage');

// Same slugs and roles as `programmes` in lib/careers.js.
const PROGRAMMES = { 'loan-connectors': 'Loan connector', experienced: 'Experienced professional', freshers: 'Fresher' };
const STATUSES = ['new', 'contacted', 'shortlisted', 'rejected', 'hired'];
const THANKS = 'Thanks, we have your application. Our hiring team will call you soon.';

const text = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const fail = (res, status, message, fields) => res.status(status).json({ message, status, ...(fields && { fields }) });
const mobileOf = (v) => {
  const digits = String(v || '').replace(/\D/g, '');
  const last = digits.length >= 10 ? digits.slice(-10) : '';
  return /^[6-9]\d{9}$/.test(last) ? last : null;
};

// Runs inside multipart() before the resume is stored, so a rejected request never leaves a file behind.
async function gate(req, res) {
  const body = req.body || {};
  if (String(body[HONEYPOT] || '').trim()) {
    res.status(201).json({ message: THANKS });
    return false;
  }
  if (req.rejectedFiles?.length) {
    fail(res, 400, 'Attach your resume as a PDF of up to 4 MB.', { resume: 'Attach a PDF of up to 4 MB.' });
    return false;
  }
  const ip = clientIp(req);
  const ok = await allow([
    { key: `career:${ip}`, limit: 5, windowSeconds: 600 },
    { key: `career-day:${ip}`, limit: 20, windowSeconds: 86400 },
  ]);
  if (!ok) {
    fail(res, 429, "You've sent a few applications already. Please try again in a few minutes, or call us.");
    return false;
  }

  const values = { name: text(body.name, 120), mobile: mobileOf(body.mobile), city: text(body.city, 80), email: text(body.email, 120).toLowerCase(), detail: text(body.detail, 500) };
  const fields = {};
  if (values.name.length < 2) fields.name = 'Please add your name.';
  if (!values.mobile) fields.mobile = 'Enter a 10-digit mobile number';
  if (values.city.length < 2) fields.city = 'Please add your city or town.';
  if (values.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) fields.email = 'Enter a valid email address.';

  const jobRef = text(body.job, 64);
  if (jobRef) {
    const job = await Job.findById(jobRef).lean().catch(() => null);
    if (!job || job.status !== 'open') {
      fail(res, 404, 'This job is no longer open.');
      return false;
    }
    Object.assign(values, { kind: 'job', jobRef: String(job._id), jobId: job.jobId, appliedFor: `${job.jobId} ${job.title}` });
  } else {
    const role = PROGRAMMES[body.programme];
    if (!role) {
      fail(res, 400, 'Choose how you want to join.');
      return false;
    }
    if (values.detail.length < 2) fields.detail = 'Please fill this in.';
    Object.assign(values, { kind: 'programme', programme: body.programme, appliedFor: role });
  }
  if (Object.keys(fields).length) {
    fail(res, 400, 'Please check the highlighted fields.', fields);
    return false;
  }
  req.careerApplication = values;
  return true;
}

exports.prepare = (req, res, next) => {
  req.leadGate = gate;
  next();
};

exports.apply = async (req, res) => {
  const resume = req.files?.resume?.[0]?.location || null;
  try {
    await CareerApplication.create({ ...req.careerApplication, email: req.careerApplication.email || null, detail: req.careerApplication.detail || null, resume });
  } catch (err) {
    if (resume) deleteStoredFile(resume);
    throw err;
  }
  res.status(201).json({ message: THANKS });
};

const view = (a, req) => ({
  id: String(a._id),
  kind: a.kind,
  programme: a.programme,
  jobRef: a.jobRef,
  jobId: a.jobId,
  appliedFor: a.appliedFor,
  name: a.name,
  mobile: a.mobile,
  city: a.city,
  email: a.email,
  detail: a.detail,
  status: a.status || 'new',
  createdAt: a.createdAt,
  resume: a.resume
    ? withFileLinks(a.resume, { staffId: req.staff.id, staffName: req.staff.name || req.staff.email || null, role: req.staff.role, leadId: String(a._id), leadType: 'career' })
    : null,
});

exports.listApplications = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const rows = await CareerApplication.find({}).lean();
  rows.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  res.status(200).json({ data: rows.map((a) => view(a, req)), statuses: STATUSES });
};

exports.updateApplication = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const status = req.body?.status;
  if (!STATUSES.includes(status)) return fail(res, 400, 'Choose a valid status.');
  const doc = await CareerApplication.findById(req.params.id);
  if (!doc) return fail(res, 404, 'That application no longer exists.');
  doc.status = status;
  await doc.save();
  res.status(200).json({ message: 'Status updated.', data: view(doc.toObject(), req) });
};

exports.removeApplication = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const doc = await CareerApplication.findByIdAndDelete(req.params.id);
  if (!doc) return fail(res, 404, 'That application no longer exists.');
  if (doc.resume) await deleteStoredFile(doc.resume);
  res.status(200).json({ message: 'Application deleted.' });
};
