/**
 * plan-vs-currency attribution — the pins that matter are the honest ones:
 * the module must plainly report when the plan LOST to the local currency
 * (the 2025 cedi-rally case), in the user's own units, without rounding it
 * into a win.
 */
import { describe, expect, it } from 'vitest';
import { attributePlanVsCurrency, valueAt } from '../plan-vs-currency';

const GHS_DEPRECIATING = [
  { date: '2025-01-01', value: 12 },
  { date: '2025-06-01', value: 15 },
  { date: '2026-01-01', value: 18 },
];

const GHS_RALLYING = [
  { date: '2025-01-01', value: 15 },
  { date: '2025-06-01', value: 12 },
  { date: '2026-01-01', value: 10 },
];

const GOLD_FLAT = [
  { date: '2025-01-01', value: 2000 },
  { date: '2026-01-01', value: 2000 },
];

describe('valueAt — step interpolation', () => {
  it('returns the most recent observation at or before the date', () => {
    expect(valueAt(GHS_DEPRECIATING, '2025-01-01')).toBe(12);
    expect(valueAt(GHS_DEPRECIATING, '2025-03-15')).toBe(12);
    expect(valueAt(GHS_DEPRECIATING, '2025-06-01')).toBe(15);
  });

  it('returns null before the first observation — never invents a price', () => {
    expect(valueAt(GHS_DEPRECIATING, '2024-12-31')).toBeNull();
  });
});

describe('attributePlanVsCurrency — depreciation scenario', () => {
  it('the plan wins in both units when the currency depreciates', () => {
    const result = attributePlanVsCurrency({
      currency: 'GHS',
      deposits: [{ date: '2025-01-01', amountUsd: 1000 }],
      plan: { goldPct: 30, yieldPct: 0 },
      localPerUsd: GHS_DEPRECIATING,
      goldUsd: GOLD_FLAT,
    });
    expect(result.verdictUsd).toBe('plan_ahead');
    expect(result.verdictLocal).toBe('plan_ahead');
    // Plan holds ~$1000 (gold flat, dollars flat); the cedi counterfactual
    // fell to 1000 × 12/18 ≈ $667.
    expect(result.endPlanUsd).toBeCloseTo(1000, 0);
    expect(result.endLocalHeldUsd).toBeCloseTo(1000 * (12 / 18), 1);
    expect(result.endDeltaUsd).toBeGreaterThan(0);
  });
});

describe('attributePlanVsCurrency — the courage test', () => {
  it('plainly reports the plan LOSING in a currency rally', () => {
    const result = attributePlanVsCurrency({
      currency: 'GHS',
      deposits: [{ date: '2025-01-01', amountUsd: 1000 }],
      plan: { goldPct: 15, yieldPct: 0 },
      localPerUsd: GHS_RALLYING,
      goldUsd: GOLD_FLAT,
    });
    expect(result.verdictUsd).toBe('local_ahead');
    expect(result.verdictLocal).toBe('local_ahead');
    // The counterfactual: GHS 15,000 held, now worth $1,500. The plan sat
    // still in dollar terms. The delta is negative and stays negative.
    expect(result.endLocalHeldUsd).toBeCloseTo(1500, 0);
    expect(result.endDeltaUsd).toBeLessThan(0);
    expect(result.endDeltaLocal).toBeLessThan(0);
  });

  it('a gold drop deepens the honest loss rather than being smoothed away', () => {
    const goldDropping = [
      { date: '2025-01-01', value: 2000 },
      { date: '2026-01-01', value: 1600 },
    ];
    const result = attributePlanVsCurrency({
      currency: 'GHS',
      deposits: [{ date: '2025-01-01', amountUsd: 1000 }],
      plan: { goldPct: 50, yieldPct: 0 },
      localPerUsd: GHS_RALLYING,
      goldUsd: goldDropping,
    });
    // Plan: 500 liquid + 500 in gold now worth 400 → $900 vs $1500 held-local.
    expect(result.endPlanUsd).toBeCloseTo(900, 0);
    expect(result.endDeltaUsd).toBeCloseTo(-600, 0);
    expect(result.verdictUsd).toBe('local_ahead');
  });
});

describe('attributePlanVsCurrency — mechanics', () => {
  it('the yield leg accrues simply by day count', () => {
    const result = attributePlanVsCurrency({
      currency: 'GHS',
      deposits: [{ date: '2025-01-01', amountUsd: 1000 }],
      plan: { goldPct: 0, yieldPct: 100 },
      localPerUsd: GHS_DEPRECIATING,
      goldUsd: GOLD_FLAT,
      yieldAnnualRate: 0.05,
    });
    // Exactly one year at 5% simple: $1000 → $1050.
    expect(result.endPlanUsd).toBeCloseTo(1050, 0);
  });

  it('the ramp cost is charged to the plan, never the counterfactual', () => {
    const result = attributePlanVsCurrency({
      currency: 'GHS',
      deposits: [{ date: '2025-01-01', amountUsd: 1000 }],
      plan: { goldPct: 0, yieldPct: 0 },
      localPerUsd: GOLD_FLAT.map((p) => ({ ...p, value: 12 })), // flat FX
      goldUsd: GOLD_FLAT,
      rampCostBps: 150,
    });
    expect(result.endPlanUsd).toBeCloseTo(985, 0);
    expect(result.endLocalHeldUsd).toBeCloseTo(1000, 0);
    expect(result.verdictUsd).toBe('local_ahead'); // flat world + entry cost = honest small loss
  });

  it('multiple deposits strike their legs at their own deposit-date prices', () => {
    const result = attributePlanVsCurrency({
      currency: 'GHS',
      deposits: [
        { date: '2025-01-01', amountUsd: 1000 },
        { date: '2025-06-01', amountUsd: 1000 },
      ],
      plan: { goldPct: 0, yieldPct: 0 },
      localPerUsd: GHS_DEPRECIATING,
      goldUsd: GOLD_FLAT,
    });
    expect(result.depositedUsd).toBe(2000);
    // First deposit's counterfactual: GHS 12,000 → $667 at 18.
    // Second: GHS 15,000 → $833 at 18. Total ≈ $1,500 vs plan $2,000.
    expect(result.endLocalHeldUsd).toBeCloseTo(12000 / 18 + 15000 / 18, 0);
    expect(result.endPlanUsd).toBeCloseTo(2000, 0);
  });

  it('rows never predate a deposit inside the lines', () => {
    const result = attributePlanVsCurrency({
      currency: 'GHS',
      deposits: [{ date: '2025-06-01', amountUsd: 1000 }],
      plan: { goldPct: 0, yieldPct: 0 },
      localPerUsd: GHS_DEPRECIATING,
      goldUsd: GOLD_FLAT,
    });
    for (const row of result.rows) {
      expect(row.date >= '2025-06-01').toBe(true);
    }
  });

  it('a deposit before the series starts is dropped, not invented', () => {
    const result = attributePlanVsCurrency({
      currency: 'GHS',
      deposits: [{ date: '2024-01-01', amountUsd: 1000 }],
      plan: { goldPct: 0, yieldPct: 0 },
      localPerUsd: GHS_DEPRECIATING,
      goldUsd: GOLD_FLAT,
    });
    expect(result.verdictUsd).toBe('no_data');
    expect(result.rows).toHaveLength(0);
  });

  it('even verdict inside the tolerance band', () => {
    const flatFx = [
      { date: '2025-01-01', value: 12 },
      { date: '2026-01-01', value: 12 },
    ];
    const result = attributePlanVsCurrency({
      currency: 'GHS',
      deposits: [{ date: '2025-01-01', amountUsd: 1000 }],
      plan: { goldPct: 0, yieldPct: 0 },
      localPerUsd: flatFx,
      goldUsd: GOLD_FLAT,
    });
    expect(result.verdictUsd).toBe('even');
  });
});
