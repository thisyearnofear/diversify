import { describe, expect, it } from 'vitest';
import { scorePlanAlignment } from '../plan-alignment';
import { STRATEGY_ALLOCATIONS, type PlanLeg } from '@/components/protection-cards/plan-preview';

const BUEN_VIVIR = STRATEGY_ALLOCATIONS.buen_vivir; // cUSD 50 / PAXG 25 / USDY-yield 25

describe('scorePlanAlignment', () => {
  it('returns a null score for an empty wallet', () => {
    const result = scorePlanAlignment(BUEN_VIVIR, new Map(), 0);
    expect(result.score).toBeNull();
    expect(result.biggestGap).toBeNull();
    expect(result.legs.every((l) => l.held === 0)).toBe(true);
  });

  it('returns a null score when the plan has no legs', () => {
    const result = scorePlanAlignment([], new Map([['USDC', 100]]), 1000);
    expect(result.score).toBeNull();
    expect(result.biggestGap).toBeNull();
  });

  it('scores 100 on an exact fill', () => {
    const held = new Map([
      ['cUSD', 50],
      ['PAXG', 25],
      ['USDY', 25],
    ]);
    expect(scorePlanAlignment(BUEN_VIVIR, held, 1000).score).toBe(100);
  });

  it('scores a cUSD-only wallet under buen_vivir at 50 and flags the gold gap', () => {
    const result = scorePlanAlignment(BUEN_VIVIR, new Map([['cUSD', 100]]), 1000);
    expect(result.score).toBe(50);
    expect(result.biggestGap?.token).toBe('PAXG');
    expect(result.biggestGap?.gap).toBe(25);
  });

  it('clamps within 0..100 when a single token is over-held', () => {
    const legs: PlanLeg[] = [
      { token: 'USDC', region: 'Global', percent: 10, why: 'x' },
    ];
    const result = scorePlanAlignment(legs, new Map([['USDC', 100]]), 1000);
    expect(result.score).toBeGreaterThanOrEqual(0);
    expect(result.score).toBeLessThanOrEqual(100);
    expect(result.score).toBe(55); // 100 - 0.5*(90 + 0)
  });

  it('scores held balances reported under the config ticker (USDm → cUSD)', () => {
    const result = scorePlanAlignment(BUEN_VIVIR, new Map([['USDm', 100]]), 1000);
    expect(result.score).toBe(50); // identical to holding cUSD directly
    expect(result.legs.find((l) => l.token === 'cUSD')?.held).toBe(100);
  });

  it('sums both names of the same asset into one bucket', () => {
    const held = new Map([
      ['USDm', 30], // config ticker
      ['cUSD', 20],  // plan-facing name — same contract
      ['PAXG', 25],
      ['USDY', 25],
    ]);
    expect(scorePlanAlignment(BUEN_VIVIR, held, 1000).score).toBe(100);
  });

  it('scores demo tickers through the alias map (cKES → KESm)', () => {
    const legs: PlanLeg[] = [{ token: 'KESm', region: 'Africa', percent: 100, why: 'x' }];
    const result = scorePlanAlignment(legs, new Map([['cKES', 100]]), 1000);
    expect(result.score).toBe(100);
  });

  it('reports null biggestGap when every gap is within ±2', () => {
    const held = new Map([
      ['cUSD', 51],
      ['PAXG', 24],
      ['USDY', 25],
    ]);
    expect(scorePlanAlignment(BUEN_VIVIR, held, 1000).biggestGap).toBeNull();
  });
});

describe('scorePlanAlignment — exposure against exposure', () => {
  const ISLAMIC = STRATEGY_ALLOCATIONS.islamic; // USD 85 / XAU 15 (floor-first)
  const CONFUCIAN = STRATEGY_ALLOCATIONS.confucian; // USD 70 / USD-yield 30

  it('counts USDC, USDT and USDG toward the Dollar slice', () => {
    const held = new Map([
      ['PAXG', 15],
      ['USDC', 35],
      ['USDT', 30],
      ['USDG', 20],
    ]);
    const result = scorePlanAlignment(ISLAMIC, held, 1000, { excludeYield: true });
    expect(result.score).toBe(100);
    expect(result.legs.find((l) => l.token === 'cUSD')?.heldAs.map((h) => h.symbol)).toEqual([
      'USDC',
      'USDT',
      'USDG',
    ]);
  });

  it('counts Hyperliquid GOLD as gold when held', () => {
    const result = scorePlanAlignment(ISLAMIC, new Map([['GOLD', 15], ['USDm', 85]]), 1000);
    expect(result.score).toBe(100);
  });

  it('a yield dollar never counts toward an Islamic plan', () => {
    const result = scorePlanAlignment(
      ISLAMIC,
      new Map([['PAXG', 15], ['USDY', 85]]),
      1000,
      { excludeYield: true },
    );
    expect(result.legs.find((l) => l.token === 'cUSD')?.held).toBe(0);
    expect(result.score).toBe(15); // 100 − 0.5 × (85 gap + 85 outside)
  });

  it('splits one exposure across a liquid and a yield leg by instrument', () => {
    const result = scorePlanAlignment(
      CONFUCIAN,
      new Map([['USDC', 70], ['SYRUPUSDC', 30]]),
      1000,
    );
    expect(result.score).toBe(100);
    expect(result.legs.map((l) => l.held)).toEqual([70, 30]);
  });

  it('non-currency holdings sit outside the plan', () => {
    const result = scorePlanAlignment(BUEN_VIVIR, new Map([['ETH', 100]]), 1000);
    expect(result.legs.every((l) => l.held === 0)).toBe(true);
  });
});
