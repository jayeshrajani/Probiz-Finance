import Link from "next/link";
import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { CaretDown, CheckCircle, Phone, Question } from "@phosphor-icons/react";
import QuickLead from "@/components/blocks/QuickLead";
import Seo from "@/components/site/Seo";
import { Button } from "@/components/ui/button";
import { productBySlug } from "@/lib/catalog";
import { useT } from "@/lib/i18n";
import { localeProps } from "@/lib/i18n-static";
import { site } from "@/lib/site";
import { useSiteSettings } from "@/lib/site-settings";
import { cn } from "@/lib/utils";

export const getStaticProps = localeProps;

// Landing page for Meta ads: no site nav, so visitors stay on the one form. Linked only from the footer.
const loan = (slug, name) => ({ slug, name: name || productBySlug[slug].name, Icon: productBySlug[slug].icon });

// Ordered by what people ask for most.
const MAIN = [
  loan("homeloan"),
  loan("mortrageloan", "Loan Against Property (Mortgage)"),
  loan("personalloan"),
  loan("buisnessloan"),
  loan("usedcarpurchase"),
  loan("carloan", "New Car Loan"),
  loan("projectfunding"),
];

const MORE = [
  "plotpurchaseloan",
  "plotpurchaseconstruction",
  "flatpurchase",
  "constructionloan",
  "homerennovation",
  "commercialproperty",
  "commercialpropertymortgage",
  "balancetransfer",
  "balancetransfertopup",
  "pradhanmantriloan",
  "carloanfunding",
  "educationloan",
  "goldloan",
  "kisancreditcard",
].map((slug) => loan(slug));

const NOT_SURE = { slug: "not-sure", name: "Not sure, help me choose", Icon: Question };

const POINTS = ["Helping borrowers since {year}", "Free advice, no obligation", "Help with low scores and cash income"];

function trackLead(interest) {
  import("react-facebook-pixel").then(({ default: ReactPixel }) => ReactPixel.track("Lead", { content_name: interest }));
}

const EASE = [0.22, 1, 0.36, 1];
const LAYOUT = { layout: { duration: 0.4, ease: EASE } };

// `order` > 0 marks a tile revealed by "More loans"; it staggers in after the card has started to grow.
function LoanTile({ item, onPick, wide, order = 0 }) {
  const t = useT();
  const { Icon } = item;
  return (
    <motion.button
      layout="position"
      initial={order ? { opacity: 0, y: 12, scale: 0.96 } : false}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.15 } }}
      transition={{ duration: 0.35, ease: EASE, delay: order * 0.03, ...LAYOUT }}
      type="button"
      onClick={() => onPick(item)}
      className={cn(
        "flex min-h-14 items-center gap-3 rounded-2xl border border-border bg-background p-3 text-left text-[0.9375rem] leading-tight font-medium transition-colors hover:border-brand/50 hover:bg-brand-soft/50 focus-visible:border-brand focus-visible:ring-[3px] focus-visible:ring-brand/25 focus-visible:outline-none",
        wide && "col-span-full"
      )}
    >
      <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand-ink">
        <Icon weight="duotone" className="size-5" />
      </span>
      {t(item.name)}
    </motion.button>
  );
}

export default function GetStartedPage() {
  const t = useT();
  const { primary } = useSiteSettings();
  const [picked, setPicked] = useState(null);
  const [showMore, setShowMore] = useState(false);

  return (
    <>
      <Seo
        title="Get a Loan Callback"
        description="Pick the loan you need and leave your number. An advisor calls you back for free."
        path="/get-started"
        noindex
      />
      <div className="flex min-h-dvh flex-col bg-[linear-gradient(170deg,var(--brand-soft),var(--cream)_45%,var(--background))]">
        <header className="container-page flex items-center justify-between gap-4 py-4">
          <img src="/brand/probiz-logo.png" alt={site.name} width={130} height={42} className="h-[30px] w-auto" />
          <Button asChild variant="outline" size="sm">
            <a href={primary.href}>
              <Phone weight="bold" /> <span className="hidden sm:inline">{primary.display}</span>
              <span className="sm:hidden">{t("Call")}</span>
            </a>
          </Button>
        </header>

        <main id="main" className="container-page grid flex-1 content-center gap-8 pt-4 pb-16 md:pt-10 lg:grid-cols-12 lg:items-center lg:gap-12 lg:py-12">
          <motion.div layout="position" transition={LAYOUT} className="lg:col-span-5">
            <h1 className="display-2 max-w-[18ch] text-balance">{t("The right loan, without the running around.")}</h1>
            <p className="lede mt-4 max-w-md">{t("Pick the loan you need and leave your number. An advisor calls you back, checks what you qualify for and handles the paperwork.")}</p>
            <ul className="mt-6 hidden gap-2.5 sm:grid">
              {POINTS.map((p) => (
                <li key={p} className="flex items-center gap-2 text-sm font-medium text-foreground/80">
                  <CheckCircle weight="fill" className="size-4.5 shrink-0 text-brand" />
                  {t(p, { year: site.since })}
                </li>
              ))}
            </ul>
          </motion.div>

          <section aria-labelledby="pick-loan" className="lg:col-span-7">
            <motion.div
              layout
              transition={LAYOUT}
              style={{ borderRadius: 28 }}
              className="border border-border bg-background p-5 shadow-[0_40px_100px_-56px_oklch(0.21_0.006_286/0.5)] sm:p-7"
            >
              {picked ? (
                <motion.div key="form" layout="position" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, ease: EASE, ...LAYOUT }}>
                  <div className="mb-5 flex items-center justify-between gap-3 rounded-2xl bg-brand-soft p-3">
                    <span className="flex items-center gap-3 font-medium">
                      <picked.Icon weight="duotone" className="size-6 shrink-0 text-brand-ink" />
                      {t(picked.name)}
                    </span>
                    <button type="button" onClick={() => setPicked(null)} className="shrink-0 text-sm font-medium text-brand-ink underline-offset-4 hover:underline">
                      {t("Change")}
                    </button>
                  </div>
                  <h2 id="pick-loan" className="headline text-xl">
                    {t("Where should we call you?")}
                  </h2>
                  <p className="mt-1.5 mb-5 text-sm text-muted-foreground">{t("Two details. We call you back and handle the rest.")}</p>
                  <QuickLead interest={picked.name} submitLabel="Submit" noticeConsent autoFocus onDone={() => trackLead(picked.name)} />
                </motion.div>
              ) : (
                <motion.div key="pick" layout="position" initial={false} animate={{ opacity: 1 }} transition={LAYOUT}>
                  <p className="inline-flex items-center gap-2 rounded-full bg-brand-soft px-3 py-1 text-xs font-medium text-brand-ink">
                    <span className="size-1.5 rounded-full bg-brand" /> {t("Free callback, no obligation")}
                  </p>
                  <h2 id="pick-loan" className="headline mt-4 text-xl">
                    {t("What do you need a loan for?")}
                  </h2>
                  <p className="mt-1.5 mb-5 text-sm text-muted-foreground">{t("Pick one to get a free callback.")}</p>
                  {/* 7 main + 14 more tiles; the toggle's span keeps every row full in 2 and 3 columns. */}
                  <div id="loan-list" className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                    {MAIN.map((item) => (
                      <LoanTile key={item.slug} item={item} onPick={setPicked} />
                    ))}
                    <AnimatePresence initial={false}>
                      {showMore && MORE.map((item, i) => <LoanTile key={item.slug} item={item} onPick={setPicked} order={i + 1} />)}
                    </AnimatePresence>
                    <motion.button
                      layout
                      transition={LAYOUT}
                      style={{ borderRadius: 16 }}
                      type="button"
                      aria-expanded={showMore}
                      aria-controls="loan-list"
                      onClick={() => setShowMore((v) => !v)}
                      className={cn(
                        "flex min-h-14 items-center justify-center border border-dashed border-border p-3 text-[0.9375rem] font-medium text-foreground/80 transition-colors hover:border-brand/50 hover:text-foreground",
                        showMore ? "sm:col-span-full" : "sm:col-span-2"
                      )}
                    >
                      <motion.span layout="position" transition={LAYOUT} className="inline-flex items-center gap-1.5">
                        {t(showMore ? "Fewer loans" : "More loans")}
                        <CaretDown weight="bold" className={cn("size-3.5 transition-transform duration-300", showMore && "rotate-180")} />
                      </motion.span>
                    </motion.button>
                    <LoanTile item={NOT_SURE} onPick={setPicked} wide />
                  </div>
                </motion.div>
              )}
            </motion.div>
          </section>
        </main>

        <footer className="container-page flex flex-col gap-2 border-t border-border py-6 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <p>
            © {new Date().getFullYear()} {site.legalName}
          </p>
          <div className="flex gap-x-5">
            <Link href="/privacy-policy" className="py-2 hover:text-foreground">
              {t("Privacy")}
            </Link>
            <Link href="/terms-conditions" className="py-2 hover:text-foreground">
              {t("Terms")}
            </Link>
          </div>
        </footer>
      </div>
    </>
  );
}
