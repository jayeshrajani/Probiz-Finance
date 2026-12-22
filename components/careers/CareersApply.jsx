import Link from "next/link";
import { useId, useState } from "react";
import { Buildings, Check, CheckCircle, EnvelopeSimple, FilePdf, Info, MapPin, PaperPlaneTilt, Paperclip, Phone, SpinnerGap, X } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { errorMessage, postForm } from "@/lib/api";
import { cleanMobile } from "@/lib/callback";
import { careersOffice, CONSENT, DISCLAIMER, hiringAreas, programmes } from "@/lib/careers";
import { useT } from "@/lib/i18n";
import { site } from "@/lib/site";
import { useSiteSettings } from "@/lib/site-settings";
import { cn } from "@/lib/utils";

const placeNames = [...new Set(hiringAreas.flatMap((d) => [d.district, ...d.areas]))].sort();
// Hosting rejects request bodies above 4.5 MB.
const MAX_RESUME = 4 * 1024 * 1024;
const HONEYPOT = "company_website";
const JOB_FIELD = { label: "Current role and experience", placeholder: "e.g. Sales officer at an NBFC, 3 years" };

function ResumeSlot({ id, file, onChange, error }) {
  const t = useT();
  return (
    <div className="grid gap-1.5">
      <div
        className={cn(
          "relative flex items-center gap-3 rounded-xl border px-4 py-3.5 transition-colors",
          error ? "border-destructive/50 bg-destructive/5" : file ? "border-brand/40 bg-brand-soft" : "border-dashed border-input hover:border-foreground/30 hover:bg-secondary"
        )}
      >
        {file ? <FilePdf weight="duotone" className="size-6 shrink-0 text-brand-ink" /> : <Paperclip weight="duotone" className="size-6 shrink-0 text-muted-foreground" />}
        <div className="min-w-0 flex-1">
          <label htmlFor={id} className="block cursor-pointer text-sm font-medium after:absolute after:inset-0">
            {t("Attach your resume (optional)")}
          </label>
          <p className="truncate text-xs text-muted-foreground">{file ? file.name : t("PDF, up to 4 MB")}</p>
        </div>
        {file && (
          <button
            type="button"
            onClick={() => onChange(null)}
            aria-label={t("Remove resume")}
            className="relative z-10 inline-flex size-8 items-center justify-center rounded-full text-muted-foreground hover:bg-background hover:text-foreground"
          >
            <X weight="bold" className="size-3.5" />
          </button>
        )}
        <input
          id={id}
          type="file"
          accept="application/pdf"
          className="sr-only"
          onChange={(e) => {
            const picked = e.target.files?.[0] || null;
            e.target.value = "";
            onChange(picked);
          }}
        />
      </div>
      {error && <p className="text-xs font-medium text-destructive">{t(error)}</p>}
    </div>
  );
}

// Saved for the hiring team (admin panel, Careers > Applicants). `job` applies for a published job, otherwise
// for `programme`; on the main page `onProgrammeChange` lets the candidate pick the programme.
export function ApplyForm({ programme, onProgrammeChange, job }) {
  const t = useT();
  const id = useId().replace(/:/g, "");
  const blank = { name: "", mobile: "", city: "", email: "", detail: "", [HONEYPOT]: "" };
  const [values, setValues] = useState(blank);
  const [resume, setResume] = useState(null);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState("");
  const field = job ? JOB_FIELD : programme.field;

  const set = (key, value) => {
    setValues((v) => ({ ...v, [key]: value }));
    setErrors((x) => ({ ...x, [key]: null }));
  };

  const pickResume = (file) => {
    setErrors((x) => ({ ...x, resume: null }));
    if (!file) return setResume(null);
    if (file.type !== "application/pdf") return setErrors((x) => ({ ...x, resume: "Attach a PDF file." }));
    if (file.size > MAX_RESUME) return setErrors((x) => ({ ...x, resume: "Attach a PDF of up to 4 MB." }));
    setResume(file);
  };

  async function onSubmit(e) {
    e.preventDefault();
    if (busy) return;
    const mobile = cleanMobile(values.mobile);
    const next = {};
    if (values.name.trim().length < 2) next.name = "Please add your name.";
    if (!mobile) next.mobile = "Enter a 10-digit mobile number";
    if (values.city.trim().length < 2) next.city = "Please add your city or town.";
    if (!job && values.detail.trim().length < 2) next.detail = "Please fill this in.";
    setErrors(next);
    const first = Object.keys(next)[0];
    if (first) {
      document.getElementById(`${id}-${first}`)?.focus();
      return;
    }
    const body = new FormData();
    for (const [k, v] of Object.entries({ ...values, mobile })) body.append(k, typeof v === "string" ? v.trim() : v);
    if (job) body.append("job", job.id);
    else body.append("programme", programme.slug);
    if (resume) body.append("resume", resume);
    setBusy(true);
    const { ok, data } = await postForm("careers/apply", body);
    setBusy(false);
    if (!ok) {
      setErrors(data?.fields || { form: errorMessage(data) });
      return;
    }
    setSent(data.message);
    setValues(blank);
    setResume(null);
  }

  const error = (key) => errors[key] && <p className="text-xs font-medium text-destructive">{t(errors[key])}</p>;

  if (sent) {
    return (
      <div role="status" className="grid justify-items-start gap-4 rounded-xl bg-brand-soft p-5 text-brand-ink">
        <p className="flex items-start gap-2 font-medium">
          <CheckCircle weight="fill" className="mt-0.5 size-5 shrink-0" /> {t(sent)}
        </p>
        <Button type="button" variant="outline" size="sm" onClick={() => setSent("")}>
          {t("Send another application")}
        </Button>
      </div>
    );
  }

  return (
    <form noValidate onSubmit={onSubmit} className="grid gap-5">
      {onProgrammeChange && !job && (
        <fieldset className="grid gap-2">
          <legend className="mb-2 text-sm font-medium">{t("I am applying as")}</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {programmes.map((p) => (
              <label
                key={p.slug}
                className={cn(
                  "flex cursor-pointer items-center gap-2 rounded-xl border px-3.5 py-3 text-sm font-medium transition-colors has-focus-visible:ring-[3px] has-focus-visible:ring-brand/25",
                  p.slug === programme.slug ? "border-brand bg-brand-soft text-brand-ink" : "border-input hover:border-brand/40"
                )}
              >
                <input type="radio" name={`${id}-role`} value={p.slug} checked={p.slug === programme.slug} onChange={() => onProgrammeChange(p.slug)} className="sr-only" />
                {p.slug === programme.slug ? <Check weight="bold" className="size-4 shrink-0" /> : <span className="size-4 shrink-0 rounded-full border border-input" />}
                {t(p.role)}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <div className="grid gap-5 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <label htmlFor={`${id}-name`} className="text-sm font-medium">
            {t("Full name")}
          </label>
          <Input id={`${id}-name`} value={values.name} onChange={(e) => set("name", e.target.value)} autoComplete="name" maxLength={120} aria-invalid={errors.name ? true : undefined} />
          {error("name")}
        </div>
        <div className="grid gap-1.5">
          <label htmlFor={`${id}-mobile`} className="text-sm font-medium">
            {t("Mobile number")}
          </label>
          <div className="relative">
            <span className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-[0.9375rem] text-muted-foreground">+91</span>
            <Input
              id={`${id}-mobile`}
              value={values.mobile}
              onChange={(e) => set("mobile", e.target.value.replace(/[^\d\s+-]/g, ""))}
              type="tel"
              inputMode="numeric"
              autoComplete="tel-national"
              maxLength={14}
              aria-invalid={errors.mobile ? true : undefined}
              className="pl-12 tabular-nums"
            />
          </div>
          {error("mobile")}
        </div>
      </div>
      <div className="grid gap-1.5">
        <label htmlFor={`${id}-city`} className="text-sm font-medium">
          {t("City or town in MP")}
        </label>
        <Input id={`${id}-city`} value={values.city} onChange={(e) => set("city", e.target.value)} list={`${id}-places`} autoComplete="address-level2" maxLength={80} aria-invalid={errors.city ? true : undefined} />
        <datalist id={`${id}-places`}>
          {placeNames.map((p) => (
            <option key={p} value={p} />
          ))}
        </datalist>
        {error("city")}
      </div>
      <div className="grid gap-1.5">
        <label htmlFor={`${id}-detail`} className="text-sm font-medium">
          {t(field.label)}
          {job && <span className="font-normal text-muted-foreground"> ({t("optional")})</span>}
        </label>
        <Input
          id={`${id}-detail`}
          value={values.detail}
          onChange={(e) => set("detail", e.target.value)}
          placeholder={t(field.placeholder)}
          maxLength={200}
          aria-invalid={errors.detail ? true : undefined}
        />
        {error("detail")}
        {!job && programme.formNote && (
          <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
            <Info weight="bold" className="mt-px size-3.5 shrink-0" /> {t(programme.formNote)}
          </p>
        )}
      </div>
      {job && (
        <div className="grid gap-1.5">
          <label htmlFor={`${id}-email`} className="text-sm font-medium">
            {t("Email")} <span className="font-normal text-muted-foreground">({t("optional")})</span>
          </label>
          <Input id={`${id}-email`} type="email" value={values.email} onChange={(e) => set("email", e.target.value)} autoComplete="email" maxLength={120} aria-invalid={errors.email ? true : undefined} />
          {error("email")}
        </div>
      )}
      <ResumeSlot id={`${id}-resume`} file={resume} onChange={pickResume} error={errors.resume} />
      <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label htmlFor={`${id}-${HONEYPOT}`}>Company website</label>
        <input id={`${id}-${HONEYPOT}`} tabIndex={-1} autoComplete="off" value={values[HONEYPOT]} onChange={(e) => set(HONEYPOT, e.target.value)} />
      </div>
      <p className="text-xs leading-relaxed text-muted-foreground">
        {t(CONSENT)}{" "}
        <Link href="/privacy-policy" className="underline underline-offset-2 hover:text-foreground">
          {t("Privacy policy")}
        </Link>
      </p>
      {errors.form && (
        <p role="alert" className="rounded-xl bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {t(errors.form)}
        </p>
      )}
      <Button type="submit" size="lg" className="h-12 w-full sm:w-fit" disabled={busy} aria-busy={busy}>
        {busy ? <SpinnerGap className="animate-spin" /> : <PaperPlaneTilt weight="fill" />} {t("Send application")}
      </Button>
    </form>
  );
}

// Form plus the company details and disclaimer the sheet asks for on every careers page.
export default function CareersApply({ programme, onProgrammeChange, title }) {
  const t = useT();
  const { primary, secondary, contactEmail, emailHref } = useSiteSettings();
  return (
    <section id="apply" className="section scroll-mt-20 border-t border-border bg-secondary/50">
      <div className="container-page grid gap-10 lg:grid-cols-12 lg:gap-14">
        <div className="lg:col-span-7">
          <h2 className="display-2 max-w-[20ch]">{t(title)}</h2>
          <p className="mt-4 max-w-xl text-muted-foreground">{t("Send your details and resume. Our hiring team will call you.")}</p>
          <div className="mt-8 rounded-[1.75rem] border border-border bg-background p-5 shadow-[0_24px_60px_-40px_oklch(0.21_0.006_286/0.35)] sm:p-8">
            <ApplyForm programme={programme} onProgrammeChange={onProgrammeChange} />
          </div>
        </div>
        <aside className="lg:col-span-5 lg:pt-2">
          <h3 className="headline">{t("Talk to us")}</h3>
          <ul className="mt-6 grid gap-4 text-[0.9375rem]">
            <li className="flex gap-3">
              <Buildings weight="duotone" className="mt-0.5 size-5 shrink-0 text-brand-ink" />
              <span>{site.legalName}</span>
            </li>
            <li className="flex gap-3">
              <MapPin weight="duotone" className="mt-0.5 size-5 shrink-0 text-brand-ink" />
              <span>
                {t(careersOffice)} <span className="text-muted-foreground">({t("head office")})</span>
              </span>
            </li>
            {[primary, secondary].filter(Boolean).map((p) => (
              <li key={p.number} className="flex gap-3">
                <Phone weight="duotone" className="mt-0.5 size-5 shrink-0 text-brand-ink" />
                <a href={p.href} className="tabular-nums hover:underline">
                  {p.display}
                </a>
              </li>
            ))}
            <li className="flex gap-3">
              <EnvelopeSimple weight="duotone" className="mt-0.5 size-5 shrink-0 text-brand-ink" />
              <a href={emailHref} className="hover:underline">
                {contactEmail}
              </a>
            </li>
          </ul>
          <p className="mt-8 rounded-2xl border border-border bg-background p-4 text-sm text-muted-foreground">{t(DISCLAIMER)}</p>
        </aside>
      </div>
    </section>
  );
}
