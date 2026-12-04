// Cashfree Payment Gateway (orders API). Test mode (CREDIT_DEV_MODE=1 without keys, never in production)
// treats every order as paid so the flow can be exercised end to end.
const { createHmac, timingSafeEqual } = require('crypto');
const { devMode } = require('./provider');

const API_VERSION = '2023-08-01';

const env = () => ({
  id: process.env.CASHFREE_CLIENT_ID,
  secret: process.env.CASHFREE_CLIENT_SECRET,
  mode: process.env.CASHFREE_ENV === 'production' ? 'production' : 'sandbox',
});

const live = () => Boolean(env().id && env().secret);
const enabled = () => live() || devMode();
const mode = () => (live() ? env().mode : 'test');
const base = () => (env().mode === 'production' ? 'https://api.cashfree.com/pg' : 'https://sandbox.cashfree.com/pg');

async function call(method, path, body) {
  const e = env();
  const res = await fetch(`${base()}${path}`, {
    method,
    headers: { 'x-client-id': e.id, 'x-client-secret': e.secret, 'x-api-version': API_VERSION, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20000),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Cashfree ${res.status}: ${json.message || 'request failed'}`);
  return json;
}

// { orderId, paymentSessionId, mode }
async function createOrder({ orderId, amount, customer, returnUrl, notifyUrl }) {
  if (!live()) return { orderId, paymentSessionId: null, mode: 'test' };
  const json = await call('POST', '/orders', {
    order_id: orderId,
    order_amount: amount,
    order_currency: 'INR',
    customer_details: { customer_id: customer.id, customer_phone: customer.phone, ...(customer.name ? { customer_name: customer.name } : {}), ...(customer.email ? { customer_email: customer.email } : {}) },
    order_meta: { return_url: returnUrl, ...(notifyUrl ? { notify_url: notifyUrl } : {}) },
    order_note: 'Full credit report',
  });
  return { orderId: json.order_id, paymentSessionId: json.payment_session_id, mode: env().mode };
}

// { paid, amount, status }
async function orderStatus(orderId) {
  if (!live()) return { paid: true, amount: null, status: 'PAID' };
  const json = await call('GET', `/orders/${encodeURIComponent(orderId)}`);
  return { paid: json.order_status === 'PAID', amount: Number(json.order_amount), status: json.order_status };
}

// Cashfree signs webhooks as base64(HMAC-SHA256(timestamp + rawBody, client secret)).
function verifyWebhook(rawBody, timestamp, signature) {
  const { secret } = env();
  if (!secret || !timestamp || !signature || !Buffer.isBuffer(rawBody)) return false;
  const expected = Buffer.from(createHmac('sha256', secret).update(String(timestamp)).update(rawBody).digest('base64'));
  const given = Buffer.from(String(signature));
  return given.length === expected.length && timingSafeEqual(given, expected);
}

module.exports = { createOrder, orderStatus, verifyWebhook, enabled, live, mode };
