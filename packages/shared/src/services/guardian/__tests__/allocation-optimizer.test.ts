import { describe, expect, it } from 'vitest';
import { getTokenAddresses } from '../../../config';
import { STRATEGY_PLANS } from '../../../config/allocation-plans';
import { optimizeAllocation, type AllocationHolding, type AllocationSnapshot } from '../allocation-optimizer';

// Plan under test: africapitalism — 45% liquid USD / 30% gold / 25% USD yield.
// Gold and yield instruments are executable only on Arbitrum; Celo fills USD
// legs only. Regional-currency instruments (KESm…) are shallow-market
// tracked-only: never a target, but rotating OUT of them is the protective
// direction and must stay proposable.
const now = 1800000000000;
const ARBITRUM = 42161;
const holding = (symbol: string, valueUsd: number, chainId = 42220): AllocationHolding => ({
  symbol, valueUsd, chainId, tokenAddress: getTokenAddresses(chainId)[symbol],
  balance: valueUsd, rawBalance: String(valueUsd * 1e6), decimals: 6, priceUsd: 1, priceAsOf: now, priceSource: 'measured-test-price',
});
const snapshot = (holdings: AllocationHolding[]): AllocationSnapshot => ({
  address: `0x${'1'.repeat(40)}`, capturedAt: now, complete: true, estimated: false, holdings,
});
const decide = (s: AllocationSnapshot, maxMoveUsd = 100) => optimizeAllocation({
  snapshot: s, plan: STRATEGY_PLANS.africapitalism, maxMoveUsd, now,
});

describe('deterministic allocation repair', () => {
  it('selects a real same-chain move and reports drift, not savings', () => {
    const result = decide(snapshot([holding('USDC', 1000, ARBITRUM)]));
    expect(result).toMatchObject({ action: 'SWAP', fromToken: 'USDC', targetToken: 'PAXG',
      chainId: ARBITRUM, amountUsd: 100, amountIn: '100.0', gapUsd: 300,
      driftBeforeUsd: 1100, driftAfterUsd: 900, executionEligibility: 'manual_review' });
    expect(result).not.toHaveProperty('expectedSavings');
  });
  it('holds at exact alignment', () => {
    expect(decide(snapshot([holding('USDC', 450, ARBITRUM), holding('PAXG', 300, ARBITRUM), holding('USDY', 250, ARBITRUM)]))).toMatchObject({ action: 'HOLD' });
  });
  it('caps a move by the underweight gap when the limit allows more', () => {
    const result = decide(snapshot([holding('USDC', 1000, ARBITRUM)]), 1000);
    expect(result).toMatchObject({ action: 'SWAP', amountUsd: 300, gapUsd: 300 });
  });
  it.each([
    { complete: false }, { estimated: true }, { capturedAt: now - 300001 },
    { capturedAt: now + 1 }, { capturedAt: NaN },
  ])('rejects unreliable snapshot %o', (override) => {
    expect(decide({ ...snapshot([holding('USDC', 1000, ARBITRUM)]), ...override })).toMatchObject({ action: 'HOLD' });
  });
  it('rejects duplicate or spoofed token addresses and inconsistent values', () => {
    const h = holding('USDC', 1000, ARBITRUM);
    for (const holdings of [[h, h], [{ ...h, tokenAddress: `0x${'2'.repeat(40)}` }], [{ ...h, valueUsd: 999 }]]) {
      expect(decide(snapshot(holdings))).toMatchObject({ action: 'HOLD' });
    }
  });
  it('never chooses a target on another chain', () => {
    // A Celo-only dollar wallet cannot reach the gold/yield legs, which are
    // executable only on Arbitrum — so it holds rather than bridging.
    const result = decide(snapshot([holding('USDm', 1000)]));
    expect(result.action).toBe('HOLD');
  });
  it('rotates out of a shallow-market regional stablecoin into dollars', () => {
    // KESm is never a target, but a wallet holding it is exactly who the
    // Guardian protects: the off-plan position counts as drift and the
    // protective exit into USDm is proposable on the same chain.
    const result = decide(snapshot([holding('KESm', 1000)]));
    expect(result).toMatchObject({ action: 'SWAP', fromToken: 'KESm', targetToken: 'USDm',
      chainId: 42220, amountUsd: 100, gapUsd: 450, executionEligibility: 'manual_review' });
  });
  it('invalid targets and zero limits fail closed', () => {
    expect(decide(snapshot([holding('USDC', 1000, ARBITRUM)]), 0)).toMatchObject({ action: 'HOLD' });
    expect(optimizeAllocation({ snapshot: snapshot([holding('USDC', 1000, ARBITRUM)]),
      plan: { rules: {}, slices: [{ exposure: 'USD', target: 101, region: '', why: '' }] },
      maxMoveUsd: 10, now })).toMatchObject({ action: 'HOLD' });
  });
  it('does not fund a gap by selling an already underweight leg', () => {
    // USD-liquid is underweight (100 of 450 target), gold overweight — the
    // repair must be funded by selling PAXG, never the underweight leg.
    expect(decide(snapshot([holding('USDC', 100, ARBITRUM), holding('PAXG', 600, ARBITRUM), holding('USDY', 300, ARBITRUM)])))
      .toMatchObject({ action: 'SWAP', fromToken: 'PAXG', targetToken: 'USDC' });
  });
});
