"use client";

import { useRouter } from "next/router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { FilePdf, PencilSimple, Plus, SpinnerGap, Trash } from "@phosphor-icons/react";
import AdminShell from "@/components/admin/AdminShell";
import { AdminOnly, ConfirmDialog, Empty, ErrorNote, LoadingRows, PageHeader, Panel } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { fieldBase } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { adminFetch, formatDateTime, timeAgo, useAdminData } from "@/lib/admin-api";
import { cn } from "@/lib/utils";

const field = cn(fieldBase, "h-10 text-sm");
const area = cn(fieldBase, "min-h-24 py-2.5 text-sm leading-relaxed");
const TEAMS = ["Sales", "Marketing", "Operations", "Credit", "Technology", "HR"];
const TYPES = ["Full-time", "Part-time", "Contract", "Internship"];

const EMPTY = {
  jobId: "",
  title: "",
  team: "",
  location: "",
  employmentType: "Full-time",
  experience: "",
  vacancies: "",
  ctc: "",
  overview: "",
  responsibilities: "",
  idealCandidate: "",
  status: "open",
};

const toForm = (job) => ({
  ...EMPTY,
  ...job,
  responsibilities: (job.responsibilities || []).join("\n"),
  idealCandidate: (job.idealCandidate || []).join("\n"),
});

const toBody = (v) => ({
  ...Object.fromEntries(Object.keys(EMPTY).map((k) => [k, v[k]])),
  responsibilities: v.responsibilities.split("\n"),
  idealCandidate: v.idealCandidate.split("\n"),
});

function Field({ id, label, hint, error, as = "input", className, ...props }) {
  const Tag = as;
  const note = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  return (
    <div className={cn("grid content-start gap-1.5", className)}>
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <Tag
        id={id}
        className={cn(as === "textarea" ? area : field, error && "border-destructive")}
        aria-invalid={error ? true : undefined}
        aria-describedby={note}
        {...props}
      />
      {error ? (
        <p id={note} className="text-xs text-destructive">
          {error}
        </p>
      ) : (
        hint && (
          <p id={note} className="text-xs text-muted-foreground">
            {hint}
          </p>
        )
      )}
    </div>
  );
}

function JobDialog({ job, onClose, onSaved }) {
  const editing = Boolean(job?.id);
  const [v, setV] = useState(() => toForm(job || {}));
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setV({ ...v, [key]: e.target.value });

  async function onSubmit(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setErrors({});
    try {
      const res = await adminFetch(editing ? `admin/jobs/${encodeURIComponent(job.id)}` : "admin/jobs", { method: editing ? "PUT" : "POST", body: toBody(v) });
      toast.success(`${res.message} The careers page shows it within a minute.`);
      onSaved();
    } catch (err) {
      setErrors(err.data?.fields || {});
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{editing ? `Edit ${job.jobId}` : "Add a job"}</DialogTitle>
          <DialogDescription>Open jobs appear on the public careers page, where candidates apply with their details and resume (Applicants tab).</DialogDescription>
        </DialogHeader>
        <form id="job-form" onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
          <Field id="job-jobId" label="Job ID" required value={v.jobId} onChange={set("jobId")} error={errors.jobId} placeholder="PF-MKT-203" hint="Letters, numbers and dashes. Must be unique." autoComplete="off" />
          <Field id="job-team" label="Team" required value={v.team} onChange={set("team")} error={errors.team} list="job-teams" placeholder="Marketing" autoComplete="off" />
          <datalist id="job-teams">
            {TEAMS.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
          <Field id="job-title" label="Job title" required value={v.title} onChange={set("title")} error={errors.title} className="sm:col-span-2" autoComplete="off" />
          <Field id="job-location" label="Location" value={v.location} onChange={set("location")} error={errors.location} placeholder="Indore head office" autoComplete="off" />
          <Field id="job-type" label="Employment type" as="select" value={v.employmentType} onChange={set("employmentType")} error={errors.employmentType}>
            {TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </Field>
          <Field id="job-experience" label="Experience" value={v.experience} onChange={set("experience")} error={errors.experience} placeholder="1-3 years" autoComplete="off" />
          <Field id="job-vacancies" label="Vacancies" value={v.vacancies} onChange={set("vacancies")} error={errors.vacancies} placeholder="2" autoComplete="off" />
          <Field id="job-ctc" label="Pay (CTC)" value={v.ctc} onChange={set("ctc")} error={errors.ctc} placeholder="₹2.4 LPA - ₹4 LPA + Bonus" className="sm:col-span-2" autoComplete="off" />
          <Field id="job-overview" label="Overview" as="textarea" required value={v.overview} onChange={set("overview")} error={errors.overview} className="sm:col-span-2" />
          <Field id="job-responsibilities" label="What you'll do" as="textarea" value={v.responsibilities} onChange={set("responsibilities")} error={errors.responsibilities} hint="One point per line." className="sm:col-span-2" />
          <Field id="job-ideal" label="Who we're looking for" as="textarea" value={v.idealCandidate} onChange={set("idealCandidate")} error={errors.idealCandidate} hint="One point per line." className="sm:col-span-2" />
          <Field id="job-status" label="Status" as="select" value={v.status} onChange={set("status")} error={errors.status} hint="Closed jobs stay here but are hidden from the website.">
            <option value="open">Open: shown on the website</option>
            <option value="closed">Closed: hidden</option>
          </Field>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" form="job-form" disabled={busy} aria-busy={busy}>
            {busy && <SpinnerGap className="animate-spin" />} {editing ? "Save job" : "Add job"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Jobs({ jobs, appliedCount, onApplicants, editing, setEditing }) {
  const { data, error, loading, reload } = jobs;
  const [target, setTarget] = useState(null);
  const [busy, setBusy] = useState(false);
  const rows = data?.data || [];

  async function remove() {
    setBusy(true);
    try {
      await adminFetch(`admin/jobs/${encodeURIComponent(target.id)}`, { method: "DELETE" });
      toast.success(`${target.jobId} deleted`);
      setTarget(null);
      reload();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <ErrorNote error={error} onRetry={reload} />
      <Panel bodyClassName="p-0">
        {loading && !data ? (
          <LoadingRows />
        ) : rows.length === 0 ? (
          <Empty title="No jobs yet" body="Add a job and it appears on the careers page." action={<Button size="sm" onClick={() => setEditing({})}><Plus /> Add job</Button>} />
        ) : (
          <ul className="divide-y divide-border">
            {rows.map((r) => (
              <li key={r.id} className="flex items-center gap-4 px-5 py-3">
                <span className="w-28 shrink-0 font-mono text-xs text-muted-foreground">{r.jobId}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{r.title}</span>
                  <span className="block truncate text-xs text-muted-foreground">{[r.team, r.location, r.updatedAt && `updated ${timeAgo(r.updatedAt)}`].filter(Boolean).join(" · ")}</span>
                </span>
                <button type="button" onClick={() => onApplicants(`job:${r.id}`)} className="hidden text-sm whitespace-nowrap text-muted-foreground tabular-nums hover:text-foreground hover:underline sm:block">
                  {appliedCount(`job:${r.id}`)} applicants
                </button>
                <span className="inline-flex items-center gap-1.5 text-sm whitespace-nowrap">
                  <span aria-hidden className={cn("size-2 rounded-full", r.status === "open" ? "bg-emerald-500" : "bg-muted-foreground/40")} />
                  {r.status === "open" ? "Open" : "Closed"}
                </span>
                <Button size="icon-sm" variant="ghost" aria-label={`Edit ${r.jobId}`} onClick={() => setEditing(r)}>
                  <PencilSimple />
                </Button>
                <Button size="icon-sm" variant="ghost" aria-label={`Delete ${r.jobId}`} className="text-muted-foreground hover:text-destructive" onClick={() => setTarget(r)}>
                  <Trash />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      {editing && (
        <JobDialog
          job={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            reload();
          }}
        />
      )}
      <ConfirmDialog
        open={Boolean(target)}
        title={`Delete ${target?.jobId}?`}
        body="The job is removed from the careers page and this list. To hide it but keep it, set its status to Closed instead."
        busy={busy}
        onConfirm={remove}
        onClose={() => setTarget(null)}
      />
    </>
  );
}

const STATUS_LABEL = { new: "New", contacted: "Contacted", shortlisted: "Shortlisted", rejected: "Not selected", hired: "Hired" };
const forKey = (a) => (a.kind === "job" ? `job:${a.jobRef}` : `programme:${a.programme}`);
// Resume links are signed for 10 minutes; refreshing a little sooner keeps them working while the page is open.
const LINK_REFRESH_MS = 8 * 60 * 1000;

function Applicants({ apps, filter, setFilter }) {
  const { data, error, loading, reload } = apps;
  const [status, setStatus] = useState("");
  const [target, setTarget] = useState(null);
  const [busy, setBusy] = useState(false);
  const all = data?.data || [];
  const options = [...new Map(all.map((a) => [forKey(a), a.appliedFor])).entries()];
  const rows = all.filter((a) => (!filter || forKey(a) === filter) && (!status || a.status === status));

  useEffect(() => {
    const timer = setInterval(reload, LINK_REFRESH_MS);
    return () => clearInterval(timer);
  }, [reload]);

  async function setRowStatus(a, next) {
    try {
      await adminFetch(`admin/careers/applications/${encodeURIComponent(a.id)}`, { method: "PATCH", body: { status: next } });
      toast.success(`${a.name}: ${STATUS_LABEL[next]}`);
      reload();
    } catch (err) {
      toast.error(err.message);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      await adminFetch(`admin/careers/applications/${encodeURIComponent(target.id)}`, { method: "DELETE" });
      toast.success(`${target.name}'s application deleted`);
      setTarget(null);
      reload();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <ErrorNote error={error} onRetry={reload} />
      <Panel bodyClassName="p-0">
        <div className="flex flex-wrap gap-3 border-b border-border p-3">
          <select aria-label="Applied for" value={filter} onChange={(e) => setFilter(e.target.value)} className={cn(field, "w-full sm:w-64")}>
            <option value="">Every role and programme</option>
            {options.map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
          <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)} className={cn(field, "w-full sm:w-44")}>
            <option value="">Any status</option>
            {Object.entries(STATUS_LABEL).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
        {loading && !data ? (
          <LoadingRows />
        ) : rows.length === 0 ? (
          <Empty title={all.length ? "No applicants match" : "No applicants yet"} body={all.length ? "Try another role or status." : "Applications sent from the careers page show up here."} />
        ) : (
          <ul className="divide-y divide-border">
            {rows.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5">
                <span className="min-w-0 flex-1 basis-60">
                  <span className="flex items-center gap-2 text-sm font-medium">
                    <span className="truncate">{a.name}</span>
                    {a.status === "new" && <span className="shrink-0 rounded bg-brand-soft px-1.5 text-[0.625rem] leading-4 font-medium text-brand-ink">New</span>}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground" title={formatDateTime(a.createdAt)}>
                    {[a.appliedFor, a.city, timeAgo(a.createdAt)].filter(Boolean).join(" · ")}
                  </span>
                  {a.detail && <span className="block truncate text-xs text-muted-foreground" title={a.detail}>{a.detail}</span>}
                </span>
                <span className="min-w-0 basis-40 text-sm">
                  <a href={`tel:+91${a.mobile}`} className="block tabular-nums hover:underline">
                    {a.mobile}
                  </a>
                  {a.email && (
                    <a href={`mailto:${a.email}`} className="block truncate text-xs text-muted-foreground hover:underline">
                      {a.email}
                    </a>
                  )}
                </span>
                {a.resume ? (
                  <Button asChild size="sm" variant="outline">
                    <a href={a.resume} target="_blank" rel="noopener noreferrer">
                      <FilePdf /> Resume
                    </a>
                  </Button>
                ) : (
                  <span className="w-[5.75rem] text-xs text-muted-foreground">No resume</span>
                )}
                <select aria-label={`Status for ${a.name}`} value={a.status} onChange={(e) => setRowStatus(a, e.target.value)} className={cn(field, "h-8 w-36")}>
                  {Object.entries(STATUS_LABEL).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
                <Button size="icon-sm" variant="ghost" aria-label={`Delete ${a.name}'s application`} className="text-muted-foreground hover:text-destructive" onClick={() => setTarget(a)}>
                  <Trash />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <ConfirmDialog
        open={Boolean(target)}
        title={`Delete ${target?.name}'s application?`}
        body="The application and its resume are removed for good."
        busy={busy}
        onConfirm={remove}
        onClose={() => setTarget(null)}
      />
    </>
  );
}

function Careers() {
  const router = useRouter();
  const tab = router.query.tab === "applicants" ? "applicants" : "jobs";
  const filter = typeof router.query.for === "string" ? router.query.for : "";
  const jobs = useAdminData("admin/jobs");
  const apps = useAdminData("admin/careers/applications");
  const [editing, setEditing] = useState(null);
  const jobRows = jobs.data?.data || [];
  const appRows = apps.data?.data || [];
  const open = jobRows.filter((r) => r.status === "open").length;
  const fresh = appRows.filter((a) => a.status === "new").length;
  const appliedCount = (key) => appRows.filter((a) => forKey(a) === key).length;

  const go = (query) => router.replace({ pathname: router.pathname, query }, undefined, { shallow: true });

  return (
    <>
      <PageHeader
        title="Careers"
        description={tab === "jobs" ? `${open} open of ${jobRows.length} jobs. Open jobs are listed on the public careers page.` : `${appRows.length} applications, ${fresh} new.`}
      >
        {tab === "jobs" && (
          <Button size="sm" onClick={() => setEditing({})}>
            <Plus /> Add job
          </Button>
        )}
      </PageHeader>
      <Tabs value={tab} onValueChange={(v) => go(v === "jobs" ? {} : { tab: v })} className="mb-4">
        <TabsList aria-label="Careers">
          <TabsTrigger value="jobs" className="px-3">
            Jobs <span className="text-xs tabular-nums text-muted-foreground">{jobRows.length}</span>
          </TabsTrigger>
          <TabsTrigger value="applicants" className="px-3">
            Applicants <span className="text-xs tabular-nums text-muted-foreground">{appRows.length}</span>
          </TabsTrigger>
        </TabsList>
      </Tabs>
      {tab === "jobs" ? (
        <Jobs jobs={jobs} appliedCount={appliedCount} onApplicants={(key) => go({ tab: "applicants", for: key })} editing={editing} setEditing={setEditing} />
      ) : (
        <Applicants apps={apps} filter={filter} setFilter={(key) => go(key ? { tab: "applicants", for: key } : { tab: "applicants" })} />
      )}
    </>
  );
}

export default function CareersAdminPage() {
  return (
    <AdminShell title="Careers">
      <AdminOnly allowHr body="Job openings and applicants can only be managed by admins and HR.">
        <Careers />
      </AdminOnly>
    </AdminShell>
  );
}
