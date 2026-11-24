"use client";

import Link from "next/link";
import { useId, useMemo, useState } from "react";
import { ArrowLeft, DownloadSimple, FileCsv, SpinnerGap, UploadSimple } from "@phosphor-icons/react";
import { toast } from "sonner";
import AdminShell, { useAdmin } from "@/components/admin/AdminShell";
import { AdminOnly, ErrorNote, PageHeader, Panel } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { adminFetch, downloadCsv, useAdminData } from "@/lib/admin-api";

const MAX_FILE = 5 * 1024 * 1024;
const PREVIEW_ROWS = 8;
const ANSWER = "_answer";
const IGNORE = "_ignore";

// Header names Meta (and hand-edited sheets) use for each field; matched after key().
const FIELDS = [
  { id: "phone", label: "Mobile number", aliases: ["phone_number", "phone", "mobile", "mobile_number", "contact_number", "whatsapp_number"] },
  { id: "name", label: "Name", aliases: ["full_name", "name", "customer_name"] },
  { id: "loanType", label: "Loan type", aliases: ["loan_category", "loan_type", "product", "loan"] },
  { id: "amount", label: "Loan amount", aliases: ["lonee_amount", "loan_amount", "amount", "loan_amount_required"] },
  { id: "pincode", label: "Pincode", aliases: ["zip_code", "zip", "pincode", "pin_code", "post_code", "postal_code"] },
  { id: "city", label: "City", aliases: ["city", "district", "location"] },
  { id: "email", label: "Email", aliases: ["email", "email_address"] },
  { id: "leadId", label: "Meta lead ID", aliases: ["id", "lead_id", "leadgen_id"] },
  { id: "createdTime", label: "Filled in at", aliases: ["created_time", "created_at", "submitted_at"] },
  { id: "platform", label: "Platform", aliases: ["platform"] },
  { id: "organic", label: "Organic", aliases: ["is_organic"] },
  { id: "campaign", label: "Campaign", aliases: ["campaign_name"] },
  { id: "adset", label: "Ad set", aliases: ["adset_name", "ad_set_name"] },
  { id: "ad", label: "Ad", aliases: ["ad_name"] },
  { id: "form", label: "Meta form", aliases: ["form_name"] },
];
// Meta ids and bookkeeping columns that mean nothing to the team.
const NOISE = new Set(["ad_id", "adset_id", "campaign_id", "form_id", "lead_status", "time", "date"]);

const key = (v) => String(v || "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
const mobileOf = (v) => {
  const digits = String(v || "").replace(/^\s*[a-z]{1,2}:/i, "").replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : null;
};

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  const src = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (src[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = false;
    } else if (c === '"' && field === "") quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((v) => v.trim() !== ""));
}

function guessMapping(headers) {
  const used = new Set();
  return headers.map((h) => {
    const k = key(h);
    if (!k || NOISE.has(k)) return IGNORE;
    const field = FIELDS.find((f) => !used.has(f.id) && f.aliases.includes(k));
    if (!field) return ANSWER;
    used.add(field.id);
    return field.id;
  });
}

function buildRows(headers, body, mapping) {
  return body.map((cells, i) => {
    const out = { row: i + 1, answers: {} };
    mapping.forEach((m, c) => {
      const value = (cells[c] || "").trim();
      if (!value || m === IGNORE) return;
      if (m === ANSWER) out.answers[headers[c].trim()] = value;
      else out[m] = value;
    });
    return out;
  });
}

function Import() {
  const { config } = useAdmin();
  const idPrefix = useId();
  const { data: options, error: optionsError, reload } = useAdminData("admin/leads-import/meta");
  const [file, setFile] = useState(null);
  const [headers, setHeaders] = useState([]);
  const [body, setBody] = useState([]);
  const [mapping, setMapping] = useState([]);
  const [defaultType, setDefaultType] = useState("");
  const [progress, setProgress] = useState(null);
  const [result, setResult] = useState(null);

  const typeByValue = useMemo(() => {
    const map = new Map();
    for (const t of options?.types || []) {
      const formKey = config.types.find((c) => c.type === t.type)?.formKey;
      for (const v of [t.type, t.label, formKey]) if (v) map.set(key(v), t);
    }
    return map;
  }, [options, config.types]);

  const rows = useMemo(() => buildRows(headers, body, mapping), [headers, body, mapping]);
  const check = (r) => {
    if (Object.values(r).some((v) => typeof v === "string" && v.includes("<test lead"))) return "Meta test lead";
    if (!/^[6-9]\d{9}$/.test(mobileOf(r.phone) || "")) return "Invalid mobile number";
    if (!(r.loanType && typeByValue.get(key(r.loanType))) && !typeByValue.get(key(defaultType))) return r.loanType ? `Unknown loan type "${r.loanType}"` : "No loan type";
    return null;
  };
  const problems = rows.map(check);
  const ready = problems.filter((p) => !p).length;
  const hasPhone = mapping.includes("phone");

  async function pick(e) {
    const picked = e.target.files?.[0];
    e.target.value = "";
    setResult(null);
    if (!picked) return;
    if (picked.size > MAX_FILE) return toast.error("That file is over 5 MB. Export a shorter date range.");
    const parsed = parseCsv(await picked.text());
    if (parsed.length < 2) return toast.error("No rows found in that file.");
    const [head, ...rest] = parsed;
    setFile(picked);
    setHeaders(head);
    setBody(rest);
    setMapping(guessMapping(head));
  }

  const setColumn = (index, value) =>
    setMapping((m) => m.map((v, i) => (i === index ? value : v === value && !value.startsWith("_") ? IGNORE : v)));

  async function run() {
    const size = options?.maxRows || 25;
    const total = { created: 0, merged: 0, duplicates: 0, skipped: [] };
    setProgress({ done: 0, total: rows.length });
    try {
      for (let i = 0; i < rows.length; i += size) {
        const batch = rows.slice(i, i + size);
        const res = await adminFetch("admin/leads-import/meta", { method: "POST", body: { rows: batch, defaultType: defaultType || undefined } });
        total.created += res.created;
        total.merged += res.merged;
        total.duplicates += res.duplicates;
        total.skipped.push(...res.skipped);
        setProgress({ done: Math.min(i + size, rows.length), total: rows.length });
      }
      setResult(total);
      toast.success(`${total.created} new lead${total.created === 1 ? "" : "s"} added.`);
    } catch (err) {
      setResult({ ...total, stopped: err.message });
      toast.error(err.message);
    } finally {
      setProgress(null);
    }
  }

  function downloadSkipped() {
    const byRow = new Map(rows.map((r) => [r.row, r]));
    downloadCsv("meta-leads-skipped.csv", [
      { label: "Row", value: (s) => s.row },
      { label: "Reason", value: (s) => s.reason },
      { label: "Name", value: (s) => byRow.get(s.row)?.name },
      { label: "Mobile", value: (s) => byRow.get(s.row)?.phone },
      { label: "Loan type", value: (s) => byRow.get(s.row)?.loanType },
      { label: "Meta lead ID", value: (s) => byRow.get(s.row)?.leadId },
    ], result.skipped);
  }

  const busy = Boolean(progress);

  return (
    <div className="grid gap-6">
      <ErrorNote error={optionsError} onRetry={reload} />
      <Panel title="1. Choose the CSV" description="In Meta Ads Manager or Business Suite, download the leads of your lead form as CSV. Rows already imported are skipped, so the full export can be uploaded again.">
        <div className="flex flex-wrap items-center gap-3">
          <Button asChild variant="outline" disabled={busy}>
            <label htmlFor={`${idPrefix}-file`} className="cursor-pointer">
              <FileCsv /> {file ? "Choose another file" : "Choose CSV file"}
            </label>
          </Button>
          <input id={`${idPrefix}-file`} type="file" accept=".csv,text/csv" className="sr-only" onChange={pick} disabled={busy} />
          {file && (
            <span className="text-sm text-muted-foreground">
              {file.name}, {body.length} row{body.length === 1 ? "" : "s"}
            </span>
          )}
        </div>
      </Panel>

      {file && (
        <Panel title="2. Check the columns" description="Columns were matched by their names. Change any that are wrong; columns kept as other answers show on the lead page.">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {headers.map((h, i) =>
              h.trim() ? (
                <div key={i} className="grid gap-1.5">
                  <label htmlFor={`${idPrefix}-col-${i}`} className="truncate text-sm font-medium" title={h}>
                    {h}
                    <span className="ml-2 font-normal text-muted-foreground">{body.find((r) => r[i]?.trim())?.[i]?.slice(0, 40)}</span>
                  </label>
                  <NativeSelect id={`${idPrefix}-col-${i}`} className="h-10" value={mapping[i]} onChange={(e) => setColumn(i, e.target.value)} disabled={busy}>
                    {FIELDS.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.label}
                      </option>
                    ))}
                    <option value={ANSWER}>Keep as other answer</option>
                    <option value={IGNORE}>Ignore</option>
                  </NativeSelect>
                </div>
              ) : null
            )}
          </div>
          <div className="mt-5 grid max-w-sm gap-1.5">
            <label htmlFor={`${idPrefix}-type`} className="text-sm font-medium">
              Loan type when the file has none or an unknown one
            </label>
            <NativeSelect id={`${idPrefix}-type`} className="h-10" value={defaultType} onChange={(e) => setDefaultType(e.target.value)} disabled={busy}>
              <option value="">Skip those rows</option>
              {(options?.types || []).map((t) => (
                <option key={t.type} value={t.type}>
                  {t.label}
                </option>
              ))}
            </NativeSelect>
          </div>
          {!hasPhone && <p className="mt-4 text-sm text-destructive">Pick the column that has the mobile number.</p>}
        </Panel>
      )}

      {file && hasPhone && (
        <Panel
          title="3. Import"
          description={`${ready} of ${rows.length} rows look ready. New leads go to the unassigned Operations L1 pool, without WhatsApp alerts.`}
          actions={
            <Button onClick={run} disabled={busy || !ready || !options}>
              {busy ? (
                <>
                  <SpinnerGap className="animate-spin" /> {progress.done} of {progress.total}
                </>
              ) : (
                <>
                  <UploadSimple /> Import {rows.length} rows
                </>
              )}
            </Button>
          }
        >
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Row</TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead>Mobile</TableHead>
                  <TableHead>Loan type</TableHead>
                  <TableHead>Amount</TableHead>
                  <TableHead>Check</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.slice(0, PREVIEW_ROWS).map((r, i) => (
                  <TableRow key={r.row}>
                    <TableCell className="tabular-nums">{r.row}</TableCell>
                    <TableCell>{r.name}</TableCell>
                    <TableCell className="tabular-nums">{mobileOf(r.phone) || r.phone}</TableCell>
                    <TableCell>{(typeByValue.get(key(r.loanType)) || typeByValue.get(key(defaultType)))?.label || r.loanType}</TableCell>
                    <TableCell>{r.amount}</TableCell>
                    <TableCell className={problems[i] ? "text-destructive" : "text-emerald-700 dark:text-emerald-400"}>{problems[i] || "Ready"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          {rows.length > PREVIEW_ROWS && <p className="mt-3 text-sm text-muted-foreground">Showing the first {PREVIEW_ROWS} rows.</p>}
        </Panel>
      )}

      {result && (
        <Panel
          title="Result"
          actions={
            result.skipped.length > 0 && (
              <Button variant="outline" size="sm" onClick={downloadSkipped}>
                <DownloadSimple /> Skipped rows
              </Button>
            )
          }
        >
          <dl className="grid gap-3 text-sm sm:grid-cols-4">
            {[
              ["New leads", result.created],
              ["Added to an open lead", result.merged],
              ["Already imported", result.duplicates],
              ["Skipped", result.skipped.length],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="text-muted-foreground">{k}</dt>
                <dd className="text-2xl font-semibold tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
          {result.stopped && <p className="mt-4 text-sm text-destructive">Stopped early: {result.stopped} Upload the file again to continue; imported rows are skipped.</p>}
          <Button asChild variant="link" className="mt-2 px-0">
            <Link href="/admin-panel/leads?channel=meta_ads">See Meta leads</Link>
          </Button>
        </Panel>
      )}
    </div>
  );
}

export default function ImportLeadsPage() {
  return (
    <AdminShell title="Import Meta leads">
      <PageHeader title="Import Meta leads" description="Leads from Facebook and Instagram lead ads, from the CSV export.">
        <Button asChild variant="outline" size="sm">
          <Link href="/admin-panel/leads">
            <ArrowLeft /> All leads
          </Link>
        </Button>
      </PageHeader>
      <AdminOnly body="Importing leads is limited to admins.">
        <Import />
      </AdminOnly>
    </AdminShell>
  );
}
