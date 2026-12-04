// Google Analytics 4 and Microsoft Clarity for the public site. Nothing loads without an ID and the visitor's consent,
// and nothing is sent from the admin panel. Event parameters never carry names, phone numbers or emails.
export const GA_ID = (process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID || "").trim();
export const gaConfigured = /^G-[A-Z0-9]+$/.test(GA_ID);
export const CLARITY_ID = (process.env.NEXT_PUBLIC_CLARITY_PROJECT_ID || "").trim();
export const clarityConfigured = /^[a-z0-9]{6,20}$/i.test(CLARITY_ID);
export const analyticsConfigured = gaConfigured || clarityConfigured;

const CONSENT_KEY = "probiz:analytics-consent";
export const CONSENT_EVENT = "probiz:analytics-consent";

const isAdminPath = () => typeof window !== "undefined" && window.location.pathname.startsWith("/admin-panel");

export function getConsent() {
  try {
    const value = window.localStorage.getItem(CONSENT_KEY);
    return value === "granted" || value === "denied" ? value : null;
  } catch {
    return null;
  }
}

export function setConsent(value) {
  try {
    if (value) window.localStorage.setItem(CONSENT_KEY, value);
    else window.localStorage.removeItem(CONSENT_KEY);
  } catch {
    // Private mode: the choice lasts for this page view only.
  }
  window.dispatchEvent(new CustomEvent(CONSENT_EVENT, { detail: value || null }));
}

export function track(name, params = {}) {
  if (typeof window === "undefined" || isAdminPath()) return;
  if (typeof window.gtag === "function") window.gtag("event", name, params);
  if (name !== "page_view" && clarityRunning) window.clarity("event", name);
}

export const trackPageView = () => track("page_view", { page_location: window.location.href, page_title: document.title });

let clarityRunning = false;
let clarityStopped = false;

// Queues calls until the Clarity tag (loaded by components/site/Analytics.jsx) arrives.
export function startClarity() {
  if (!clarityConfigured || clarityRunning) return;
  window.clarity =
    window.clarity ||
    function clarity() {
      (window.clarity.q = window.clarity.q || []).push(arguments);
    };
  window.clarity("consentv2", { ad_Storage: "denied", analytics_Storage: "granted" });
  if (clarityStopped) window.clarity("start");
  clarityRunning = true;
}

// Consent withdrawn or leaving the public site: erase Clarity cookies and stop recording.
export function stopClarity() {
  if (!clarityRunning) return;
  window.clarity("consent", false);
  window.clarity("stop");
  clarityRunning = false;
  clarityStopped = true;
}
