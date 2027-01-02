import type { Exposure } from './exposures';

export type SlicePreference = 'yield' | 'liquid';
export interface PlanSlice {
  exposure: Exposure;
  target: number;
  region: string;
  why: string;
  prefer?: SlicePreference;
}
export interface PlanRules { excludeYield?: boolean }
export interface ExposurePlan { slices: PlanSlice[]; rules: PlanRules }

/**
 * Saved strategy baselines. Shield risk adjustments remain explicit overrides.
 *
 * Evidence-first reshape (2027-01-01, docs/research/metis-rise-market/):
 * plans allocate only across exposures with instruments that can actually
 * fill at savings scale — dollars (liquid and yield-bearing), gold, euros.
 * The earlier currency-basket shapes (60% KES, 45% BRL, …) targeted Mento
 * regional stablecoins whose entire market depth is hundreds of dollars;
 * executing them would have destroyed more value than the debasement they
 * were meant to escape, and demand evidence says savers overwhelmingly
 * choose dollars plus simple, trusted hedges (gold) — not baskets.
 *
 * A saver's regional currency does not disappear from the product: it is
 * what their income and expenses are denominated in, so it stays in the
 * measurement layer as the exposure they are protecting *against* — never
 * an allocation target until liquidity is real. Philosophy survives as the
 * emphasis layer: which hard anchor leads, how much yield, and the honest
 * copy that carries the identity.
 */
export const STRATEGY_PLANS: Record<string, ExposurePlan> = {
  africapitalism: { rules: {}, slices: [
    { exposure: 'USD', target: 45, region: 'Savings core', why: 'Liquid dollar core — savings already moved out of harm’s way stay reachable' },
    { exposure: 'XAU', target: 30, region: 'Global', why: 'Gold — the anchor generations of savers across the continent have trusted' },
    { exposure: 'USD', target: 25, region: 'Treasury yield', why: 'Treasury yield — community wealth that compounds while it waits', prefer: 'yield' },
  ] },
  buen_vivir: { rules: {}, slices: [
    { exposure: 'USD', target: 50, region: 'Savings core', why: 'Liquid dollar core — stability first, the base of communal wellbeing' },
    { exposure: 'XAU', target: 25, region: 'Global', why: 'Gold — a shared store of value no single government prints' },
    { exposure: 'USD', target: 25, region: 'Treasury yield', why: 'Treasury yield — the collective upside, compounding for the community', prefer: 'yield' },
  ] },
  pan_caribbean: { rules: {}, slices: [
    { exposure: 'USD', target: 50, region: 'US', why: 'USD-pegged core against imported inflation' },
    { exposure: 'XAU', target: 30, region: 'Global', why: 'Gold — hedge for food and fuel shocks' },
    { exposure: 'EUR', target: 20, region: 'EU', why: 'Euro leg — a second anchor' },
  ] },
  confucian: { rules: {}, slices: [
    { exposure: 'USD', target: 70, region: 'Savings core', why: 'Liquid dollar savings core' },
    { exposure: 'USD', target: 30, region: 'Treasury yield', why: 'Treasury yield, low volatility', prefer: 'yield' },
  ] },
  gotong_royong: { rules: {}, slices: [
    { exposure: 'USD', target: 50, region: 'Savings core', why: 'Liquid dollar savings core' },
    { exposure: 'USD', target: 30, region: 'Treasury yield', why: 'Treasury yield — the shared upside, gotong royong compounding for everyone', prefer: 'yield' },
    { exposure: 'XAU', target: 20, region: 'Global', why: 'Gold — the reserve of mutual protection' },
  ] },
  global: { rules: {}, slices: [
    { exposure: 'USD', target: 40, region: 'Global', why: 'Global liquid dollar core' },
    { exposure: 'XAU', target: 25, region: 'Global', why: 'Gold — the borderless hard anchor' },
    { exposure: 'EUR', target: 20, region: 'EU', why: 'Euro — the second hard currency with real liquidity' },
    { exposure: 'USD', target: 15, region: 'Treasury yield', why: 'Treasury yield — the compounding leg', prefer: 'yield' },
  ] },
  islamic: { rules: { excludeYield: true }, slices: [
    // Floor-first: a currency earns no interest, so the liquid dollar floor
    // IS the riba-free base — gold is the discretionary layer on top, sized
    // by the risk dial, never the lead. The earlier 50/50 shape handed the
    // most conservative segment the riskiest allocation (gold fell ~28% in
    // 2011–15), and since both legs are USD-denominated a local-currency
    // rally hits them together — the inversion the 2027-01 external critique
    // (docs/internal/external-critique-2027-01.md) rightly flagged.
    { exposure: 'USD', target: 85, region: 'US', why: 'Dollar floor — a currency earns no interest; the riba-free base' },
    { exposure: 'XAU', target: 15, region: 'Global', why: 'Gold — asset-backed, no riba; volatile and optional, sized by the risk dial' },
  ] },
};
