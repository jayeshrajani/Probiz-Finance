// End-to-end check of the instant credit score and the paid full report, in test mode (no bureau or gateway).
// Usage: start the app with CREDIT_DEV_MODE=1, OTP_DEV_MODE=1, TRUST_PROXY=1 and CASHFREE_CLIENT_SECRET=<any value>
// (signature checks only; without CASHFREE_CLIENT_ID payments stay in test mode), then
//   ADMIN_PASSWORD=... CASHFREE_CLIENT_SECRET=<same value> node scripts/check-credit.mjs [baseUrl]
// The paid report needs private storage: run the app with FILE_STORAGE_BACKEND=firebase (emulator) and set
// CREDIT_PRIVATE_STORAGE=1 here; on legacy (public) storage the check expects the report sale to be refused.
// Optional: CREDIT_PURGE_DB=<separate PGlite copy> also checks the 90-day removal in-process.
import { createHmac } from "node:crypto";
import { createRequire } from "node:module";

const BASE = (process.argv[2] || process.env.BASE_URL || "http://localhost:3000").replace(/\/$/, "");
const ADMIN = { email: process.env.ADMIN_EMAIL || "admin@probiz.com", password: process.env.ADMIN_PASSWORD };
if (!ADMIN.password) {
  console.error("Set ADMIN_PASSWORD.");
  process.exit(1);
}

let failures = 0;
const ok = (cond, label, extra) => {
  if (cond) console.log(`  ok  ${label}`);
  else {
    failures += 1;
    console.log(`  FAIL ${label}`, extra === undefined ? "" : JSON.stringify(extra).slice(0, 400));
  }
};

const run = Date.now().toString().slice(-6);
let ipSeq = 0;
const freshIp = () => `10.${(Number(run.slice(0, 2)) % 250) + 1}.${Math.floor(++ipSeq / 250)}.${ipSeq % 250}`;
const freshPhone = (n) => `8${run}${String(n).padStart(3, "0")}`;
const pan = (n) => `PZ${String.fromCharCode(65 + (Number(run) % 26))}${String.fromCharCode(65 + n)}K${run.slice(-4)}${String.fromCharCode(65 + n)}`;

async function call(path, { method = "POST", body, raw, token, ip = freshIp(), headers: extra = {} } = {}) {
  const headers = { "x-forwarded-for": ip, ...extra };
  if (token) headers.authorization = `Bearer ${token}`;
  let payload;
  if (raw !== undefined) {
    headers["content-type"] = "application/json";
    payload = raw;
  } else if (body !== undefined) {
    headers["content-type"] = "application/json";
    payload = JSON.stringify(body);
  }
  const res = await fetch(`${BASE}/api/${path}`, { method: payload === undefined ? "GET" : method, headers, body: payload });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}
const get = (path, opts = {}) => call(path, { ...opts, method: "GET" });
const meta = { channel: "web_form", consent: { accepted: true, version: "test" }, source: { page: "/check-credit" } };
const form = (p, extra = {}) => ({ name: "Credit Check", pan: p, dob: "1990-04-12", consent: true, _meta: meta, ...extra });

async function signInPhone(phone) {
  const sent = await call("otp/send", { body: { purpose: "signin", mobile: phone, consent: true } });
  const done = await call("otp/verify", { body: { purpose: "signin", mobile: phone, code: sent.data.devCode, _meta: meta } });
  return done.data;
}

const admin = (await call("staffLogin", { body: ADMIN })).data.accessToken;
ok(Boolean(admin), "admin sign-in");
const findLead = async (q) => (await get(`admin/leads?type=all&q=${encodeURIComponent(q)}&limit=50`, { token: admin })).data?.data || [];
const detail = async (lead) => (await get(`admin/leads/${lead.type}/${lead.id}`, { token: admin })).data?.data;

console.log("Status and access");
const anon = await get("credit/status");
const PRIVATE = process.env.CREDIT_PRIVATE_STORAGE === "1";
ok(anon.status === 200 && anon.data.data.available === true && anon.data.data.test === true && anon.data.data.signedIn === false && anon.data.data.reportPrice === 99,
  "status works signed out: available (test), Rs 99", anon.data);
ok(anon.data.data.payments === (PRIVATE ? "test" : null), PRIVATE ? "report on sale (private storage, test payments)" : "report not on sale without private storage", anon.data.data.payments);
ok((await call("account/credit/check", { body: form(pan(0)) })).status === 401, "check needs a signed-in customer");
ok((await call("checkCreditScore", { body: { pan: pan(0) } })).status === 404, "old stub endpoint is gone");

const phoneA = freshPhone(1);
const signin = await signInPhone(phoneA);
const tokenA = signin.accessToken;
ok(Boolean(tokenA) && /^NUL\d{4,}$/.test(signin.leadRef || ""), "customer signs in with a mobile code (NUL lead)", signin);
const mine = await get("credit/status", { token: tokenA });
ok(mine.data.data.signedIn === true && mine.data.data.mobileVerified === true && mine.data.data.latest === null, "status signed in: verified, no result yet", mine.data);

console.log("Input checks (do not use up the daily allowance)");
const badPan = await call("account/credit/check", { body: form("ABC123"), token: tokenA });
ok(badPan.status === 400 && badPan.data.fields?.pan, "invalid PAN refused", badPan.data);
const noConsent = await call("account/credit/check", { body: form(pan(0), { consent: false }), token: tokenA });
ok(noConsent.status === 400 && noConsent.data.fields?.consent, "bureau consent required", noConsent.data);
const young = await call("account/credit/check", { body: form(pan(0), { dob: `${new Date().getFullYear() - 10}-01-01` }), token: tokenA });
ok(young.status === 400 && young.data.fields?.dob, "under-18 date of birth refused", young.data);
const badDate = await call("account/credit/check", { body: form(pan(0), { dob: "1990-02-31" }), token: tokenA });
ok(badDate.status === 400 && badDate.data.fields?.dob, "impossible date refused");

console.log("Score check");
const P = pan(0);
const first = await call("account/credit/check", { body: form(P), token: tokenA });
const r = first.data.data;
ok(first.status === 200 && first.data.cached === false && r.score >= 300 && r.score <= 900 && r.band && r.bureau && r.panMasked === `${P.slice(0, 5)}****${P.slice(-1)}`,
  "score, band, bureau and masked PAN returned", first.data);
ok(r && Object.values(r.summary).filter((v) => Number.isInteger(v)).length === 5, "summary has the five figures", r?.summary);
ok(r && new Date(r.expiresAt) - new Date(r.fetchedAt) === 90 * 24 * 60 * 60 * 1000, "kept for exactly 90 days");
ok(!JSON.stringify(first.data).includes(P), "full PAN not in the response");
const again = await call("account/credit/check", { body: form(P), token: tokenA });
ok(again.status === 200 && again.data.cached === true && again.data.data.id === r.id, "same PAN within 90 days reuses the result (no new bureau pull)", again.data);
const latest = await get("credit/status", { token: tokenA });
ok(latest.data.data.latest?.id === r.id && latest.data.data.latest.report.ready === false, "status returns the latest result");

console.log("Lead");
const [row] = await findLead(phoneA);
ok(row?.type === "creditscore" && /^CS\d{4,}$/.test(row.ref || "") && row.convertedFrom === signin.leadRef && row.phoneVerified === true,
  `NUL lead became a credit score lead (${signin.leadRef} -> ${row?.ref}), verified`, row);
const d1 = row && (await detail(row));
ok(d1?.fields?.score === r.score && d1.fields.panMasked === r.panMasked && d1.fields.band === r.band, "admin sees score, band and masked PAN", d1?.fields);
const adminJson = JSON.stringify(d1 || {});
ok(!adminJson.includes(P) && !/panHash|pendingInput/.test(adminJson), "admin never sees the full PAN, its hash or the sealed input");
ok(d1?.notes?.some((n) => n.text.startsWith("Checked credit score:")), "activity: credit score checked", d1?.notes);
ok(/^Score \d+/.test(row?.detail || ""), "lead detail shows the score", row?.detail);

console.log("No credit record, another PAN, daily limit");
const none = await call("account/credit/check", { body: form("AAAAA0000A"), token: tokenA });
ok(none.status === 404 && /couldn't find a credit record/.test(none.data.message), "no credit history explained", none.data);
const second = await call("account/credit/check", { body: form(pan(1)), token: tokenA });
ok(second.status === 200 && second.data.cached === false, "a different PAN is a new check");
const limited = await call("account/credit/check", { body: form(pan(2)), token: tokenA });
ok(limited.status === 429, "fourth bureau pull in a day refused", limited.data);
const stillCached = await call("account/credit/check", { body: form(P), token: tokenA });
ok(stillCached.status === 200 && stillCached.data.cached === true, "a saved result still shows after the limit");
ok((await findLead(phoneA)).length === 1, "still one lead for the number");

console.log("Paid report (test payments)");
const target = second.data.data;
ok((await call("account/credit/report/link", { body: { id: target.id }, token: tokenA })).status === 404, "no report before paying");
if (!PRIVATE) {
  const refused = await call("account/credit/report/order", { body: { id: target.id }, token: tokenA });
  ok(refused.status === 503 && /call us/.test(refused.data.message), "no report sale while files would be public", refused.data);
} else {
const order = await call("account/credit/report/order", { body: { id: target.id }, token: tokenA });
ok(order.status === 200 && order.data.data.mode === "test" && /^CR[A-Z0-9]+$/.test(order.data.data.orderId), "order created (test mode)", order.data);
const orderId = order.data.data.orderId;
const phoneB = freshPhone(2);
const tokenB = (await signInPhone(phoneB)).accessToken;
ok((await call("account/credit/report/confirm", { body: { orderId }, token: tokenB })).status === 404, "another customer cannot confirm this order");
ok((await call("account/credit/report/order", { body: { id: target.id }, token: tokenB })).status === 404, "another customer cannot order on this result");
const confirmed = await call("account/credit/report/confirm", { body: { orderId }, token: tokenA });
ok(confirmed.status === 200 && confirmed.data.data.report.ready === true, "payment confirmed, report ready", confirmed.data);
ok((await call("account/credit/report/link", { body: { id: target.id }, token: tokenB })).status === 404, "another customer cannot get the report link");
const link = await call("account/credit/report/link", { body: { id: target.id }, token: tokenA });
ok(link.status === 200 && /^\/api\/files\/.+\.pdf$/.test(link.data.data?.url || ""), "signed report link", link.data);
if (link.data.data?.url) {
  const pdf = await fetch(`${BASE}${link.data.data.url}`);
  const bytes = Buffer.from(await pdf.arrayBuffer());
  ok(pdf.status === 200 && pdf.headers.get("content-type") === "application/pdf" && bytes.subarray(0, 5).toString() === "%PDF-", "report PDF downloads");
}
const reorder = await call("account/credit/report/order", { body: { id: target.id }, token: tokenA });
ok(reorder.status === 200 && reorder.data.data.ready === true, "ordering again says it's already bought");
const [row2] = await findLead(phoneA);
const d2 = row2 && (await detail(row2));
const sub = d2?.submissions?.find((s) => s.id === target.id)?.fields;
ok(sub?.reportStatus === "ready" && /^\/api\/files\//.test(sub.reportFile || "") && sub.reportAmount === 99, "admin sees the paid report and the PDF", sub);
ok(d2?.notes?.some((n) => n.text.startsWith("Bought the full credit report")), "activity: report bought", d2?.notes);

console.log("Cashfree webhook");
const body = JSON.stringify({ type: "PAYMENT_SUCCESS_WEBHOOK", data: { order: { order_id: orderId, order_amount: 99 }, payment: { payment_status: "SUCCESS" } } });
const ts = String(Math.floor(Date.now() / 1000));
ok((await call("cashfree/webhook", { raw: body, headers: { "x-webhook-timestamp": ts, "x-webhook-signature": "bm9wZQ==" } })).status === 401, "unsigned webhook refused");
if (process.env.CASHFREE_CLIENT_SECRET) {
  const sig = createHmac("sha256", process.env.CASHFREE_CLIENT_SECRET).update(ts + body).digest("base64");
  const hook = await call("cashfree/webhook", { raw: body, headers: { "x-webhook-timestamp": ts, "x-webhook-signature": sig } });
  ok(hook.status === 200, "signed webhook accepted (repeat is harmless)", hook.data);
  const after = await get("credit/status", { token: tokenA });
  ok(after.data.data.latest?.report?.ready === true, "report still ready after the repeat");
} else console.log("  (CASHFREE_CLIENT_SECRET not set; skipping the signed webhook)");
}

if (process.env.CREDIT_PURGE_DB) {
  console.log("90-day removal (in-process, separate database copy)");
  process.env.PGLITE_DIR = process.env.CREDIT_PURGE_DB;
  process.env.ALLOW_LOCAL_DB = "1";
  process.env.CREDIT_DEV_MODE = "1";
  const require = createRequire(import.meta.url);
  const CreditScore = require("../server/models/creditScore.model");
  const { storeFile, openPrivateFile } = require("../server/storage");
  const credit = require("../server/credit");
  // A real private file with private storage; otherwise only a reference (legacy storage would make it public).
  const file = PRIVATE
    ? await storeFile(Buffer.from("%PDF-1.4\n%%EOF\n"), { visibility: "private", mime: "application/pdf", ext: "pdf", originalName: "r.pdf" })
    : "pf:private/documents/credit-check-test.pdf";
  const old = await CreditScore.create({ name: "Old Check", mobile_no: freshPhone(9), status: "success", score: 700, band: "Good", activeAccounts: 2, panMasked: "ABCDE****F", panHash: "x", pendingInput: "y",
    fetchedAt: new Date(Date.now() - 91 * 86400000), expiresAt: new Date(Date.now() - 86400000), reportStatus: "ready", reportFile: file });
  const fresh = await CreditScore.create({ name: "New Check", mobile_no: freshPhone(8), status: "success", score: 710, fetchedAt: new Date(), expiresAt: new Date(Date.now() + 86400000) });
  const cleared = await credit.purgeExpired();
  const o = await CreditScore.findById(old._id).lean();
  ok(cleared >= 1 && o.status === "expired" && o.score == null && o.activeAccounts == null && o.panHash == null && o.pendingInput == null && o.reportFile == null, "expired result cleared", o);
  if (PRIVATE) ok(!(await openPrivateFile(file.slice(3)).catch(() => null)), "its report PDF deleted");
  ok((await CreditScore.findById(fresh._id).lean()).score === 710, "a recent result stays");
}

console.log(failures ? `\n${failures} check(s) failed.` : "\nAll credit checks passed.");
process.exit(failures ? 1 : 0);
