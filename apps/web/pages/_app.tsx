import "../styles/globals.css";
import type { AppProps } from "next/app";
import { useRouter } from "next/router";
import { useEffect, useState } from "react";
import { captureLandingSource } from "@/lib/attribution";
import Head from "next/head";
import dynamic from "next/dynamic";
import { Inter } from "next/font/google";

import { useAppInit } from "../hooks/use-app-init";
import ProviderTree from "../components/app/ProviderTree";
import { InstrumentWait } from "../components/shared/InstrumentWait";
import { OfflineBanner } from "../components/ui/OfflineBanner";

// Self-hosted at build time (no runtime request to Google), with a
// metric-matched fallback so the swap doesn't shift layout. Exposed as
// --font-sans on :root so portalled sheets and dialogs inherit it too.
const inter = Inter({
  subsets: ["latin"],
  display: "swap",
});

const AIChat = dynamic(() => import("../components/agent/AIChat"), {
  ssr: false,
});

// Headless effect runner (renders null). Loaded dynamically so its agent
// chain (use-advisor → use-agent-chat → IntentDiscovery/AgentAction/ledger
// → ethers + AI providers) stays out of the first-load bundle.
const ProactiveAgentRunner = dynamic(
  () => import("../components/agent/ProactiveAgentRunner").then((m) => m.ProactiveAgentRunner),
  { ssr: false },
);

const headMeta = (
  <Head>
    <title>DiversiFi - Shield Your Savings</title>
    <meta name="description" content="Measure what currency movement does to your savings — protection in dollars, gold and yield, with verifiable on-chain proof" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
    <meta name="mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
    <link rel="icon" href="/icon.png" />
    <link rel="apple-touch-icon" href="/icon.png" />
    <style
      dangerouslySetInnerHTML={{
        __html: `:root{--font-sans:${inter.style.fontFamily};}`,
      }}
    />
  </Head>
);

// Public content pages — no wallet providers, no boot gate. Server-rendered
// in full so crawlers and link-unfurlers see real content and OG tags (the
// boot shell would hide both). These pages never touch wallet context; their
// hand-offs navigate into the app, which loads providers there.
const PUBLIC_CONTENT_PATHS = new Set(["/fx-drag-calculator"]);

export default function App({ Component, pageProps }: AppProps) {
  const [ready, setReady] = useState(false);
  const { isInMiniPay } = useAppInit();
  const router = useRouter();

  // Gate hydration until client-side init is complete.
  // Privy, Wagmi, and wallet hooks access localStorage/window during hydration.
  useEffect(() => {
    // Content-attribution capture runs for every entry path — the public
    // artifact pages are exactly where content traffic lands.
    captureLandingSource();
    setReady(true);
  }, []);

  if (PUBLIC_CONTENT_PATHS.has(router.pathname)) {
    return (
      <>
        {headMeta}
        <Component {...pageProps} isInMiniPay={isInMiniPay} />
      </>
    );
  }

  if (!ready) {
    // Server-rendered boot shell: the same waiting object the tabs use, so
    // first paint is the brand coin + one line instead of a blank page.
    // Static (no spring-in) — framer would serialise opacity 0 into the HTML.
    return (
      <>
        {headMeta}
        <main className="min-h-screen flex items-center justify-center">
          <InstrumentWait label="Opening DiversiFi" animateIn={false} />
        </main>
      </>
    );
  }

  return (
    <>
      {headMeta}
      <ProviderTree>
        <ProactiveAgentRunner />
        <Component {...pageProps} isInMiniPay={isInMiniPay} />
        <AIChat />
        <OfflineBanner />
      </ProviderTree>
    </>
  );
}
