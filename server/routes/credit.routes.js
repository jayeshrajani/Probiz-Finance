const jwt = require('jsonwebtoken');
const config = require('../config/auth.config');
const User = require('../models/user.model');
const { raw } = require('../http');
const { requireCustomer } = require('../middlewares/customerAuth');
const { clientIp, takeMeta } = require('../leads/intake');
const { allow } = require('../leads/rateLimit');
const credit = require('../credit');

const fail = (res, [status, message, fields]) => res.status(status).json({ message, status, ...(fields ? { fields } : {}) });

// Status works signed out too; a valid customer token adds the customer's latest result.
async function optionalCustomer(req) {
  const header = String(req.headers.authorization || '');
  if (!header.startsWith('Bearer ')) return null;
  try {
    const payload = jwt.verify(header.slice(7).trim(), config.secret);
    if (payload.role || !payload.id) return null;
    return await User.findOne({ _id: payload.id, deleteFlag: false });
  } catch {
    return null;
  }
}

const originOf = (req) => {
  const host = String(req.headers.host || '');
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() || 'http';
  return host ? `${proto}://${host}` : '';
};

module.exports = (app) => {
  app.get('/api/credit/status', async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ data: await credit.status(await optionalCustomer(req)) });
  });

  app.post('/api/account/credit/check', requireCustomer, async (req, res) => {
    const user = req.customer;
    if (!user.mobileVerified) return fail(res, [403, 'Verify your mobile number first.']);
    const ip = clientIp(req);
    // Each bureau pull costs money: a few per person per day, and a ceiling per IP and for the whole site.
    // Checked only when the bureau is actually called (not for typos or a result we already have).
    const limit = () =>
      allow([
        { key: `credit:user:${user._id}`, limit: 3, windowSeconds: 86400 },
        { key: `credit:ip:${ip}`, limit: 10, windowSeconds: 86400 },
        { key: 'credit:all', limit: Number(process.env.CREDIT_DAILY_LIMIT) || 300, windowSeconds: 86400 },
      ]);
    const body = req.body || {};
    const meta = { ...takeMeta(body), ip };
    const out = await credit.check(user, body, meta, limit);
    if (out.error) return fail(res, out.error);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ data: out.result, cached: out.cached });
  });

  app.post('/api/account/credit/report/order', requireCustomer, async (req, res) => {
    const out = await credit.startOrder(req.customer, req.body?.id, originOf(req));
    if (out.error) return fail(res, out.error);
    res.json({ data: out });
  });

  app.post('/api/account/credit/report/confirm', requireCustomer, async (req, res) => {
    const out = await credit.confirm(req.customer, req.body?.orderId);
    if (out.error) return fail(res, out.error);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ data: out.result, paymentStatus: out.paymentStatus || null });
  });

  app.post('/api/account/credit/report/link', requireCustomer, async (req, res) => {
    const url = await credit.reportLink(req.customer, req.body?.id);
    if (!url) return fail(res, [404, 'Report not available.']);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ data: { url } });
  });

  // Cashfree payment webhook (configure this URL in the Cashfree dashboard). Signature-checked on the raw body.
  app.post('/api/cashfree/webhook', raw(), async (req, res) => {
    try {
      const code = await credit.webhook(req.body, req.headers);
      res.status(code).json({ ok: code === 200 });
    } catch (err) {
      console.error('[credit] webhook failed', err.message);
      res.status(500).json({ ok: false });
    }
  });
};
