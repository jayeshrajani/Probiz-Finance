"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Phone } from "@phosphor-icons/react";
import { toast } from "sonner";
import QuickLead from "@/components/blocks/QuickLead";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CALLBACK_EVENT, recalledContact } from "@/lib/callback";
import { useT } from "@/lib/i18n";
import { useSiteSettings } from "@/lib/site-settings";
import { useTyping } from "@/lib/use-typing";
import { cn } from "@/lib/utils";

const TOPICS = ["Home loan", "Business loan", "Personal loan", "Loan against property", "Insurance", "Investments", "Something else"];
const NUDGE_DELAY = 60 * 1000;
const NUDGE_OFF = "probiz:callback-nudge-off";
const ease = [0.22, 1, 0.36, 1];

const nudgeOff = () => {
  try {
    return window.localStorage.getItem(NUDGE_OFF) === "1";
  } catch {
    return false;
  }
};

// Never interrupt someone typing, another open dialog (the assistant, a form), or a background tab.
const busy = () => document.hidden || Boolean(document.activeElement?.matches?.("input, select, textarea")) || Boolean(document.querySelector('[role="dialog"]'));

const item = { hidden: { opacity: 0, y: 14 }, show: { opacity: 1, y: 0, transition: { duration: 0.45, ease } } };

function RingingPhone({ className, ripples = true }) {
  return (
    <span className={cn("relative inline-flex items-center justify-center rounded-full bg-brand text-brand-foreground", className)}>
      {ripples && <span aria-hidden="true" className="cb-ripple absolute inset-0 rounded-full bg-brand" />}
      {ripples && <span aria-hidden="true" className="cb-ripple cb-ripple-2 absolute inset-0 rounded-full bg-brand" />}
      <Phone weight="fill" className="cb-ring relative size-[45%]" />
    </span>
  );
}

// One dialog for the whole site, opened by openCallback() from the header, menus, pages and the floating button.
// With `nudge`, it also opens itself a minute after the last close until the visitor opts out or asks for a call.
export default function CallbackDialog({ nudge = true }) {
  const t = useT();
  const { primary, whatsappPhone } = useSiteSettings();
  const typing = useTyping();
  const [open, setOpen] = useState(false);
  const [auto, setAuto] = useState(false);
  const [interest, setInterest] = useState(null);
  const [stopped, setStopped] = useState(true);

  useEffect(() => {
    setStopped(nudgeOff() || Boolean(recalledContact()));
    const onOpen = (e) => {
      setInterest(e.detail?.interest || null);
      setAuto(false);
      setOpen(true);
    };
    window.addEventListener(CALLBACK_EVENT, onOpen);
    return () => window.removeEventListener(CALLBACK_EVENT, onOpen);
  }, []);

  useEffect(() => {
    if (!nudge || open || stopped) return;
    let timer;
    const wait = () => {
      timer = setTimeout(() => {
        // The assistant can take a callback too; once anyone has asked, stop asking.
        if (recalledContact()) return setStopped(true);
        if (busy()) return wait();
        setInterest(null);
        setAuto(true);
        setOpen(true);
      }, NUDGE_DELAY);
    };
    wait();
    return () => clearTimeout(timer);
  }, [nudge, open, stopped]);

  function turnOff() {
    try {
      window.localStorage.setItem(NUDGE_OFF, "1");
    } catch {
      // Private mode: stops for this visit only.
    }
    setStopped(true);
    setOpen(false);
    toast(t("No more pop-ups. Tap the Get a callback button whenever you want a call."));
  }

  return (
    <>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-x-hidden overflow-y-auto sm:max-w-md sm:p-7">
          <div aria-hidden="true" className="cb-glow pointer-events-none absolute -top-24 -right-20 size-56 rounded-full bg-brand/20 blur-3xl" />
          <motion.div initial="hidden" animate="show" variants={{ show: { transition: { staggerChildren: 0.08, delayChildren: 0.05 } } }} className="relative grid gap-5">
            <DialogHeader>
              <motion.div variants={{ hidden: { opacity: 0, scale: 0.4, rotate: -30 }, show: { opacity: 1, scale: 1, rotate: 0, transition: { type: "spring", stiffness: 320, damping: 16 } } }} className="mb-2">
                <RingingPhone className="size-14" />
              </motion.div>
              <motion.div variants={item}>
                <DialogTitle className="headline text-2xl">{t("Get a free callback")}</DialogTitle>
              </motion.div>
              <motion.div variants={item}>
                <DialogDescription>
                  {t("Leave your name and number and an advisor will call you back.")}{" "}
                  {t("Or call us now on {phone}.", { phone: primary.display })}
                </DialogDescription>
              </motion.div>
            </DialogHeader>
            <motion.div variants={item}>
              {open && <QuickLead key={interest || "any"} interest={interest || ""} topics={interest ? null : TOPICS} autoFocus={!auto} onDone={() => setStopped(true)} />}
            </motion.div>
            {auto && !stopped && (
              <motion.div variants={item} className="-mt-1 text-center">
                <button type="button" onClick={turnOff} className="text-xs text-muted-foreground underline underline-offset-2 transition-colors hover:text-foreground">
                  {t("Don't show this again")}
                </button>
              </motion.div>
            )}
          </motion.div>
        </DialogContent>
      </Dialog>

      <AnimatePresence>
        {nudge && !open && (
          <motion.div
            initial={{ opacity: 0, x: -40, scale: 0.6 }}
            animate={{ opacity: 1, x: 0, scale: 1, transition: { type: "spring", stiffness: 260, damping: 18, delay: 0.8 } }}
            exit={{ opacity: 0, scale: 0.6, transition: { duration: 0.15 } }}
            className={cn(
              "fixed left-4 z-40 sm:left-5",
              // Stacked above the WhatsApp button when there is one.
              whatsappPhone ? "bottom-[calc(max(1rem,env(safe-area-inset-bottom))+4.25rem)] sm:bottom-[6.25rem]" : "bottom-[max(1rem,env(safe-area-inset-bottom))] sm:bottom-5",
              typing && "max-sm:hidden"
            )}
          >
            <span aria-hidden="true" className="cb-halo pointer-events-none absolute inset-0 rounded-full" />
            <motion.button
              type="button"
              onClick={() => {
                setInterest(null);
                setAuto(false);
                setOpen(true);
              }}
              aria-label={t("Get a callback")}
              whileHover={{ y: -3 }}
              whileTap={{ scale: 0.95 }}
              className="relative flex h-14 items-center gap-2.5 overflow-hidden rounded-full bg-brand p-2 text-brand-foreground shadow-[0_18px_40px_-16px_oklch(0.21_0.006_286/0.6)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 sm:pr-5"
            >
              <span aria-hidden="true" className="cb-shine pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/35 to-transparent" />
              <RingingPhone ripples={false} className="size-10 bg-white/15" />
              <span className="relative hidden text-sm font-semibold sm:inline">{t("Get a callback")}</span>
            </motion.button>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
