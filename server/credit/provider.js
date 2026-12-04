// Credit bureau provider: Surepass (live) or a test provider (CREDIT_DEV_MODE=1, never in production).
// Surepass needs full name, the mobile number on the credit profile, PAN, date of birth and consent ("Y").
// Endpoint paths and response fields are configurable because they are confirmed against the Surepass sandbox
// at onboarding (docs are behind their console login).
const { createHash } = require('crypto');

const BUREAUS = { cibil: 'CIBIL', experian: 'Experian', equifax: 'Equifax', crif: 'CRIF High Mark' };

const env = () => {
  const bureau = String(process.env.SUREPASS_BUREAU || 'experian').toLowerCase();
  return {
    token: process.env.SUREPASS_TOKEN,
    base: (process.env.SUREPASS_BASE_URL || 'https://kyc-api.surepass.io/api/v1').replace(/\/$/, ''),
    bureau: BUREAUS[bureau] ? bureau : 'experian',
    scorePath: process.env.SUREPASS_SCORE_PATH || `credit-report-${bureau}/fetch-report`,
    pdfPath: process.env.SUREPASS_PDF_PATH || `credit-report-${bureau}/fetch-report-pdf`,
  };
};

const devMode = () => process.env.CREDIT_DEV_MODE === '1' && process.env.NODE_ENV !== 'production';
const live = () => Boolean(env().token);
const available = () => live() || devMode();
const bureauName = () => BUREAUS[env().bureau];

// First numeric value found under any of these keys, searching nested objects (provider payloads vary by bureau).
function find(obj, keys, depth = 0) {
  if (!obj || typeof obj !== 'object' || depth > 6) return undefined;
  for (const k of keys) {
    const v = obj[k];
    if (v !== undefined && v !== null && v !== '' && Number.isFinite(Number(v))) return Number(v);
  }
  for (const v of Object.values(obj)) {
    const hit = typeof v === 'object' ? find(v, keys, depth + 1) : undefined;
    if (hit !== undefined) return hit;
  }
  return undefined;
}

function findString(obj, keys, depth = 0) {
  if (!obj || typeof obj !== 'object' || depth > 6) return undefined;
  for (const k of keys) if (typeof obj[k] === 'string' && obj[k]) return obj[k];
  for (const v of Object.values(obj)) {
    const hit = typeof v === 'object' ? findString(v, keys, depth + 1) : undefined;
    if (hit) return hit;
  }
  return undefined;
}

function summaryOf(data) {
  const pick = (keys) => {
    const v = find(data, keys);
    return v === undefined ? null : Math.max(0, Math.round(v));
  };
  return {
    totalAccounts: pick(['total_accounts', 'totalAccounts', 'no_of_accounts', 'accounts_count']),
    activeAccounts: pick(['active_accounts', 'activeAccounts', 'open_accounts', 'no_of_active_accounts']),
    overdueAccounts: pick(['overdue_accounts', 'overdueAccounts', 'accounts_overdue', 'no_of_overdue_accounts']),
    enquiriesLast6Months: pick(['enquiries_last_6_months', 'enquiry_count_6m', 'enquiries6m', 'inquiries_last_6_months', 'enquiry_count']),
    oldestAccountYears: pick(['credit_age_years', 'oldest_account_years', 'credit_age']),
  };
}

async function call(path, body, fetchImpl = fetch) {
  const e = env();
  const res = await fetchImpl(`${e.base}/${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${e.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.success === false) {
    const err = new Error(`Surepass ${res.status}: ${json.message || 'request failed'}`);
    err.code = res.status === 404 || /not found|no record/i.test(json.message || '') ? 'NO_RECORD' : 'PROVIDER_ERROR';
    throw err;
  }
  return json.data || json;
}

const requestBody = ({ name, mobile, pan, dob }) => ({ name, mobile, pan, date_of_birth: dob, consent: 'Y' });

// Test provider: the same PAN always gives the same score; PAN "AAAAA0000A" behaves as "no credit history".
function testResult(pan) {
  if (pan === 'AAAAA0000A') {
    const err = new Error('No credit history found');
    err.code = 'NO_RECORD';
    throw err;
  }
  const n = createHash('sha256').update(pan).digest().readUInt32BE(0);
  const score = 560 + (n % 300);
  return {
    score,
    reference: `TEST-${n.toString(16)}`,
    summary: { totalAccounts: 3 + (n % 6), activeAccounts: 1 + (n % 4), overdueAccounts: score < 650 ? 1 : 0, enquiriesLast6Months: n % 5, oldestAccountYears: 2 + (n % 9) },
  };
}

// { score, bureau, reference, summary }
async function fetchScore(input) {
  if (!live()) return { bureau: bureauName(), ...testResult(input.pan) };
  const data = await call(env().scorePath, requestBody(input));
  const score = find(data, ['credit_score', 'score', 'creditScore']);
  if (!Number.isFinite(score) || score < 300 || score > 900) {
    const err = new Error('No credit score in the bureau response');
    err.code = 'NO_RECORD';
    throw err;
  }
  return { score: Math.round(score), bureau: bureauName(), reference: findString(data, ['client_id', 'reference_id', 'request_id']) || null, summary: summaryOf(data) };
}

// Full report as a PDF Buffer: a link (downloaded over HTTPS) or base64 in the response.
async function fetchReportPdf(input) {
  if (!live()) return Buffer.from(`%PDF-1.4\n% Probiz test credit report for ${input.pan.slice(0, 2)}***\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n`);
  const data = await call(env().pdfPath, requestBody(input));
  const link = findString(data, ['credit_report_link', 'pdf_url', 'report_link', 'pdf_link', 'url']);
  if (link && /^https:\/\//i.test(link)) {
    const res = await fetch(link, { redirect: 'follow', signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(`Report download failed (${res.status})`);
    return Buffer.from(await res.arrayBuffer());
  }
  const b64 = findString(data, ['pdf_base64', 'base64', 'pdf']);
  if (b64) return Buffer.from(b64, 'base64');
  throw new Error('No report PDF in the provider response');
}

module.exports = { fetchScore, fetchReportPdf, available, live, devMode, bureauName };
