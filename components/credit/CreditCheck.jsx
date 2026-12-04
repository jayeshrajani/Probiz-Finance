"use client";

import Link from "next/link";
import { useRouter } from "next/router";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { ArrowRight, DownloadSimple, FilePdf, LockKey, SpinnerGap } from "@phosphor-icons/react";
import ScoreMeter from "@/components/fun/ScoreMeter";
import OtpForm from "@/components/forms/OtpForm";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { errorMessage, getJSON, postJSON } from "@/lib/api";
import { leadMeta } from "@/lib/attribution";
import { useT } from "@/lib/i18n";
import { signIn, useStoredUser } from "@/lib/use-user";

const CASHFREE_SDK = "https://sdk.cashfree.com/js/v3/cashfree.js";
const BOX = "grid gap-6 rounded-[2rem] border border-border bg-background p-6 shadow-[0_40px_100px_-56px_oklch(0.21_0.006_286/0.5)] sm:p-8";

function loadCashfree() {
  if (window.Cashfree) return Promise.resolve(window.Cashfree);
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = CASHFREE_SDK;
    s.onload = () => resolve(window.Cashfree);
    s.onerror = () => reject(new Error("Payment page didn't load."));
    document.head.appendChild(s);
  });
}

const day = (d) => new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

const SUMMARY = [
  ["activeAccounts", "Active loans and cards"],
  ["totalAccounts", "All accounts"],
  ["overdueAccounts", "Accounts overdue"],
  ["enquiriesLast6Months", "Lender enquiries (6 months)"],
  ["oldestAccountYears", "Credit history (years)"],
];

function Field({ id, label, error, children, help }) {
  const t = useT();
  return (
    <div className="grid gap-2">
      <label htmlFor={id} className="text-sm font-medium">
        {t(label)}
      </label>
      {children}
      {help && !error && <p className="text-xs text-muted-foreground">{t(help)}</p>}
      {error && (
        <p id={`${id}-error`} className="text-sm font-medium text-destructive">
          {t(error)}
        </p>
      )}
    </div>
  );
}

function CheckForm({ status, user, onResult }) {
  const t = useT();
  const id = useId().replace(/:/g, "");
  const [values, setValues] = useState({ name: user?.user_Name || "", pan: "", dob: "" });
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState({});
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setValues((v) => ({ ...v, [k]: k === "pan" ? e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10) : e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setError(null);
    setErrors({});
    setBusy(true);
    const res = await postJSON("account/credit/check", { ...values, consent, _meta: leadMeta({ consent, topic: "Instant credit score" }) });
    setBusy(false);
    if (!res.ok) {
      if (res.data?.fields) setErrors(res.data.fields);
      return setError(errorMessage(res.data));
    }
    onResult(res.data.data);
  }

  return (
    <form noValidate onSubmit={submit} className="grid gap-5">
      <Field id={`${id}-name`} label="Full name as on PAN" error={errors.name}>
        <Input id={`${id}-name`} autoComplete="name" value={values.name} onChange={set("name")} aria-invalid={Boolean(errors.name)} />
      </Field>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field id={`${id}-pan`} label="PAN" error={errors.pan}>
          <Input id={`${id}-pan`} autoComplete="off" spellCheck={false} placeholder="ABCDE1234F" value={values.pan} onChange={set("pan")} aria-invalid={Boolean(errors.pan)} className="uppercase tracking-wider" />
        </Field>
        <Field id={`${id}-dob`} label="Date of birth" error={errors.dob}>
          <Input id={`${id}-dob`} type="date" autoComplete="bday" value={values.dob} onChange={set("dob")} aria-invalid={Boolean(errors.dob)} max={new Date().toISOString().slice(0, 10)} />
        </Field>
      </div>
      <label htmlFor={`${id}-consent`} className="flex cursor-pointer items-start gap-3 text-sm leading-relaxed text-muted-foreground">
        <input id={`${id}-consent`} type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-1 size-4 shrink-0 accent-[var(--brand)]" />
        <span>
          {t("I authorise Probiz Finance to fetch my credit report from {bureau} through its partner Surepass, to show me my score and help me with loans. Checking your own score does not lower it. I agree to the", { bureau: status.bureau })}{" "}
          <Link href="/privacy-policy" className="underline underline-offset-2 hover:text-foreground">
            {t("privacy policy")}
          </Link>
          .
        </span>
      </label>
      {errors.consent && <p className="-mt-2 text-sm font-medium text-destructive">{t(errors.consent)}</p>}
      {error && !Object.keys(errors).length && (
        <p role="alert" className="text-sm font-medium text-destructive">
          {t(error)}
        </p>
      )}
      <Button type="submit" size="lg" disabled={busy} className="w-full">
        {busy ? <SpinnerGap className="animate-spin" /> : <LockKey weight="duotone" />} {t("Check my score")}
      </Button>
      <p className="text-center text-xs text-muted-foreground">{t("We keep your score and report for 90 days, then delete them. Your full PAN is never stored.")}</p>
    </form>
  );
}

function Result({ result, status, onChange }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const report = result.report || {};

  async function buy() {
    setError(null);
    setBusy(true);
    const res = await postJSON("account/credit/report/order", { id: result.id });
    if (!res.ok) {
      setBusy(false);
      return setError(errorMessage(res.data));
    }
    const order = res.data.data;
    if (order.ready || order.paid || order.mode === "test") {
      // Already bought, or test mode (no gateway): confirm straight away.
      const done = await postJSON("account/credit/report/confirm", { orderId: order.orderId });
      setBusy(false);
      if (order.ready) return onChange();
      if (!done.ok) return setError(errorMessage(done.data));
      return onChange(done.data.data);
    }
    try {
      const Cashfree = await loadCashfree();
      await Cashfree({ mode: order.mode === "production" ? "production" : "sandbox" }).checkout({ paymentSessionId: order.paymentSessionId, redirectTarget: "_self" });
    } catch (err) {
      setBusy(false);
      setError(err.message || "Payment page didn't load.");
    }
  }

  async function download() {
    setError(null);
    // Opened during the click, before any await, so popup blockers allow it; pointed at the signed link below.
    const tab = window.open("about:blank", "_blank");
    if (tab) tab.opener = null;
    setBusy(true);
    const res = await postJSON("account/credit/report/link", { id: result.id });
    setBusy(false);
    if (!res.ok) {
      tab?.close();
      return setError(errorMessage(res.data));
    }
    const url = new URL(res.data.data.url, window.location.origin).href;
    if (tab) tab.location.href = url;
    else window.location.href = url;
  }

  const items = SUMMARY.filter(([k]) => result.summary?.[k] !== null && result.summary?.[k] !== undefined);
  return (
    <div className="grid gap-6">
      <ScoreMeter compact value={result.score} />
      <p className="text-center text-xs text-muted-foreground">
        {t("{bureau} score for PAN {pan}, checked {date}.", { bureau: result.bureau, pan: result.panMasked, date: day(result.fetchedAt) })}{" "}
        {t("We delete it on {date}.", { date: day(result.expiresAt) })}
        {status.test && <span className="ml-1 font-medium text-destructive">{t("Test result, not from a bureau.")}</span>}
      </p>
      {items.length > 0 && (
        <dl className="grid grid-cols-2 gap-3">
          {items.map(([k, label]) => (
            <div key={k} className="rounded-2xl bg-secondary px-4 py-3">
              <dt className="text-xs text-muted-foreground">{t(label)}</dt>
              <dd className="mt-1 text-xl font-semibold tabular-nums">{result.summary[k]}</dd>
            </div>
          ))}
        </dl>
      )}
      <div className="grid gap-3 rounded-2xl border border-border p-5">
        <p className="flex items-center gap-2 font-medium">
          <FilePdf weight="duotone" className="size-5 text-brand-ink" /> {t("Full credit report")}
        </p>
        <p className="text-sm text-muted-foreground">{t("Every loan and card, payment history month by month, and all enquiries, as a PDF.")}</p>
        {report.ready ? (
          <Button onClick={download} disabled={busy} className="w-fit">
            {busy ? <SpinnerGap className="animate-spin" /> : <DownloadSimple weight="bold" />} {t("Download report")}
          </Button>
        ) : report.status === "paid" || report.status === "failed" ? (
          <>
            <p className="text-sm font-medium">{t("We've received your payment. Your report is being prepared.")}</p>
            <Button onClick={buy} disabled={busy} variant="outline" className="w-fit">
              {busy && <SpinnerGap className="animate-spin" />} {t("Try again")}
            </Button>
          </>
        ) : status.payments ? (
          <Button onClick={buy} disabled={busy} className="w-fit">
            {busy && <SpinnerGap className="animate-spin" />} {t("Get the full report for ₹{price}", { price: report.price || status.reportPrice })}
          </Button>
        ) : (
          <p className="text-sm text-muted-foreground">{t("Call us for the full report.")}</p>
        )}
        {error && (
          <p role="alert" className="text-sm font-medium text-destructive">
            {t(error)}
          </p>
        )}
      </div>
      <Button asChild variant="outline" className="w-full">
        <a href="#enquire">
          {t("Talk to an advisor about your score")} <ArrowRight weight="bold" />
        </a>
      </Button>
    </div>
  );
}

// Instant score for signed-in customers with a verified mobile; the slider meter where the service isn't set up.
export default function CreditCheck() {
  const t = useT();
  const router = useRouter();
  const user = useStoredUser();
  const [status, setStatus] = useState(null);
  const [result, setResult] = useState(null);
  const [notice, setNotice] = useState(null);
  const handledOrder = useRef(null);

  const load = useCallback(async () => {
    const res = await getJSON("credit/status");
    if (!res.ok) return setStatus({ available: false });
    setStatus(res.data.data);
    setResult(res.data.data.latest);
  }, []);

  useEffect(() => {
    if (user !== undefined) load();
  }, [user, load]);

  // Back from the Cashfree payment page.
  const orderId = typeof router.query.order_id === "string" ? router.query.order_id : null;
  useEffect(() => {
    if (!orderId || !user || handledOrder.current === orderId) return;
    handledOrder.current = orderId;
    (async () => {
      const res = await postJSON("account/credit/report/confirm", { orderId });
      if (res.ok) {
        setResult(res.data.data);
        if (res.data.paymentStatus && res.data.paymentStatus !== "PAID") setNotice("The payment didn't go through. You haven't been charged for the report.");
      } else setNotice(errorMessage(res.data));
      const query = { ...router.query };
      delete query.order_id;
      router.replace({ pathname: router.pathname, query }, undefined, { shallow: true, scroll: false });
    })();
  }, [orderId, user, router]);

  if (!status) return <div className={`${BOX} min-h-72 animate-pulse`} aria-hidden />;
  if (!status.available) return <ScoreMeter compact />;

  const banner = notice && (
    <p role="status" className="rounded-xl bg-secondary px-4 py-3 text-sm">
      {t(notice)}
    </p>
  );
  if (result) {
    return (
      <div className="grid gap-4" data-clarity-mask="true">
        {banner}
        <Result result={result} status={status} onChange={(r) => (r ? setResult(r) : load())} />
      </div>
    );
  }

  let body;
  if (!user || !status.signedIn) {
    body = (
      <>
        <p className="text-sm text-muted-foreground">{t("First, confirm your mobile number. The bureau matches it to your credit record.")}</p>
        <OtpForm purpose="signin" submitLabel="Verify and continue" onDone={(data) => signIn({ ...data.data, accessToken: data.accessToken })} />
      </>
    );
  } else if (!status.mobileVerified) {
    body = (
      <>
        <p className="text-sm text-muted-foreground">{t("Verify your mobile number first. The bureau matches it to your credit record.")}</p>
        <OtpForm purpose="account" onDone={load} />
      </>
    );
  } else body = <CheckForm status={status} user={user} onResult={setResult} />;

  return (
    <div className={BOX}>
      <div>
        <p className="font-display text-xl font-semibold tracking-[-0.02em]">{t("Check your credit score free")}</p>
        <p className="mt-1 text-sm text-muted-foreground">{t("Instant score from {bureau}. It doesn't affect your score.", { bureau: status.bureau })}</p>
      </div>
      {banner}
      {body}
    </div>
  );
}
