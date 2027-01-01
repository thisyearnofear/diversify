/**
 * /fx-drag-calculator — the SME wedge's front door. The interactive
 * historical FX-drag report IS the page: an importer lands, types four
 * numbers, and reads what currency timing cost — no wallet, no sign-up,
 * no app shell in the way. The forward hand-off ("Track your next
 * payment") carries the draft into the product, where cycle monitoring
 * and bounded Guardian protection live.
 */

import { useEffect, useState } from 'react';
import Head from 'next/head';
import { useRouter } from 'next/router';
import { LastCycleDrag } from '@/components/tabs/protect/LastCycleDrag';
import { CURRENCY_BY_CODE, getCurrencyRisk } from '@/constants/currency-risk';
import { readPaymentCycleDraft, seedPaymentCycleDraft } from '@/hooks/use-payment-cycle';

const HANDOFF_TARGET = '/?tab=protect&cycle=next';

export default function FxDragCalculatorPage() {
  const router = useRouter();
  const [currency, setCurrency] = useState('GHS');

  // Currency memory: the saved draft wins, then the old calculator cookie,
  // then onboarding's country — never over a draft the visitor already has.
  useEffect(() => {
    if (!router.isReady) return;
    try {
      const draft = readPaymentCycleDraft();
      if (draft.localCurrency) {
        setCurrency(draft.localCurrency);
        return;
      }
      const saved = localStorage.getItem('fx-drag-currency');
      const remembered = saved && CURRENCY_BY_CODE[saved] ? saved : null;
      const country = localStorage.getItem('user-country-code');
      const fromCountry = country ? getCurrencyRisk(country)?.code : null;
      const code = remembered ?? (fromCountry && fromCountry !== 'USD' && CURRENCY_BY_CODE[fromCountry] ? fromCountry : null);
      if (code) setCurrency(code);
    } catch { /* ignore */ }
  }, [router.isReady]);

  useEffect(() => {
    try { localStorage.setItem('fx-drag-currency', currency); } catch { /* ignore */ }
  }, [currency]);

  return (
    <>
      <Head>
        <title>FX Drag Calculator — what currency timing costs your import business</title>
        <meta name="description" content="Free FX drag report for import businesses. You earn in local currency and pay suppliers in dollars — measure exactly what the window between them costs you per cycle. No sign-up." />
        <meta property="og:title" content="FX Drag Calculator — what currency timing costs your import business" />
        <meta property="og:description" content="Measure exactly what the window between earning local currency and paying suppliers in dollars costs you per cycle. Free, no sign-up." />
        <meta property="og:type" content="website" />
        <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1" />
        <link rel="icon" href="/favicon.ico" />
      </Head>
      <div className="min-h-screen bg-gray-50 dark:bg-gray-950">
        <main className="mx-auto max-w-xl px-4 py-10 space-y-10">
          <header className="space-y-3 text-center">
            <p className="text-3xs font-black uppercase tracking-widest text-action">
              DiversiFi · FX drag report
            </p>
            <h1 className="text-2xl font-black text-gray-900 dark:text-white leading-tight">
              What did currency timing cost your last supplier payment?
            </h1>
            <p className="text-sm text-gray-600 dark:text-gray-400 leading-relaxed">
              You earn in local currency. Your supplier invoices in dollars.
              Inside the window between the two, the exchange rate moves —
              and the bleed is invisible unless someone measures it. This
              does, in four numbers.
            </p>
          </header>

          <section className="rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-4 shadow-sm">
            <LastCycleDrag
              currency={currency}
              onCurrencyChange={(c) => setCurrency(c.toUpperCase().slice(0, 3))}
              onTrackNext={({ currency: code, paymentUsd }) => {
                seedPaymentCycleDraft({
                  localCurrency: code,
                  targetAmountUsd: String(Math.round(paymentUsd)),
                });
                void router.push(HANDOFF_TARGET);
              }}
            />
          </section>

          <section className="space-y-3 text-sm text-gray-600 dark:text-gray-400 leading-relaxed">
            <h2 className="text-base font-bold text-gray-900 dark:text-white">
              How the estimate works
            </h2>
            <p>
              The report reconstructs a representative purchase cycle over a
              trailing 73-day window using open mid-market rates, then splits
              your cost into three honest parts: <strong className="text-gray-800 dark:text-gray-200">timing</strong> (what
              the rate did while you waited), <strong className="text-gray-800 dark:text-gray-200">bank spread</strong> (the
              rate your bank gave you versus mid-market), and <strong className="text-gray-800 dark:text-gray-200">explicit
              fees</strong>. It is indicative — a measurement, never a quote.
            </p>
            <p>
              Who this is for: importers, traders, and any business that earns
              in one currency and must purchase in another. The drag scales
              with volatility, not geography — it is sharpest where the local
              currency moves fastest.
            </p>
          </section>

          <section className="space-y-3 text-sm text-gray-600 dark:text-gray-400 leading-relaxed border-t border-gray-200 dark:border-gray-800 pt-6">
            <h2 className="text-base font-bold text-gray-900 dark:text-white">
              What happens after the number
            </h2>
            <p>
              Measurement is the start, not the product. Carry the cycle
              forward and DiversiFi&rsquo;s Guardian watches the window before your
              next payment: it quantifies the drag as it forms, and — inside
              limits you set, with every decision recorded on-chain — protects
              the payment by moving early when waiting is the expensive side.
              Unsupported corridors and closed markets stay advisory-only;
              the agent never widens its own authority.
            </p>
            <p className="text-2xs text-gray-400 dark:text-gray-500">
              DiversiFi is non-custodial intelligence, not a payment rail —
              your money never moves without your signature or an on-chain
              grant you issued.
            </p>
          </section>
        </main>
      </div>
    </>
  );
}
