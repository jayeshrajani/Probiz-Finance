import "@/styles/globals.css";
import { useEffect } from "react";
import Head from "next/head";
import dynamic from "next/dynamic";
import { useRouter } from "next/router";
import { Inter, Noto_Sans_Devanagari } from "next/font/google";
import { MotionConfig } from "motion/react";
import { Toaster } from "@/components/ui/sonner";
import Analytics from "@/components/site/Analytics";
import WhatsAppButton from "@/components/site/WhatsAppButton";
import { captureAttribution } from "@/lib/attribution";
import { I18nProvider } from "@/lib/i18n";
import { SiteSettingsProvider } from "@/lib/site-settings";

const Assistant = dynamic(() => import("@/components/assistant/Assistant"), { ssr: false });
const CallbackDialog = dynamic(() => import("@/components/site/CallbackDialog"), { ssr: false });
const LocationPrompt = dynamic(() => import("@/components/site/LocationPrompt"), { ssr: false });

// Apple devices render SF Pro through the system stack; Inter is the fallback elsewhere.
const inter = Inter({ subsets: ["latin"], display: "swap", variable: "--font-inter" });
// Hindi text: unicode-range keeps English pages from downloading it.
const devanagari = Noto_Sans_Devanagari({ subsets: ["devanagari"], weight: ["400", "500", "600", "700"], display: "swap", preload: false, variable: "--font-deva" });

export default function App({ Component, pageProps }) {
  const router = useRouter();
  const isAdmin = router.pathname.startsWith("/admin-panel");
  const isLanding = router.pathname === "/get-started";
  const { messages, ...props } = pageProps;

  useEffect(() => {
    if (window.location.pathname.startsWith("/admin-panel")) return;
    captureAttribution();
    let onRoute;
    import("react-facebook-pixel").then(({ default: ReactPixel }) => {
      ReactPixel.init("5323417621055552");
      ReactPixel.pageView();
      onRoute = (url) => !url.startsWith("/admin-panel") && ReactPixel.pageView();
      router.events.on("routeChangeComplete", onRoute);
    });
    return () => onRoute && router.events.off("routeChangeComplete", onRoute);
  }, [router.events]);

  return (
    <>
      <Head>
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <meta name="theme-color" content="#ffffff" />
      </Head>
      <style jsx global>{`
        :root {
          --font-inter: ${inter.style.fontFamily};
          --font-deva: ${devanagari.style.fontFamily};
        }
      `}</style>
      <MotionConfig reducedMotion="user">
        {isAdmin ? (
          <Component {...props} />
        ) : (
          <I18nProvider locale={router.locale} messages={messages}>
            <SiteSettingsProvider>
              <Component {...props} />
              <WhatsAppButton />
              {!isLanding && <Assistant />}
              <CallbackDialog nudge={!isLanding} />
              <Analytics />
              {!isLanding && <LocationPrompt />}
            </SiteSettingsProvider>
          </I18nProvider>
        )}
      </MotionConfig>
      <Toaster />
    </>
  );
}
