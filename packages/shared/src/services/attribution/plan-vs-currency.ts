/**
 * Plan-vs-currency attribution. Pure functions, no I/O — callers wire in
 * price series (curated, oracle, or market data) and rendering.
 *
 * The courage-test engine (docs/internal/external-critique-2027-01.md):
 * measure what the user's plan actually did against the counterfactual of
 * having held their local currency — from their own deposit dates, in both
 * units of account. The answer can be "the plan lost": in a local-currency
 * rally every USD-denominated leg falls together (gold and dollars are one
 * bet in local terms), and an honest product says so plainly rather than
 * only publishing the windows where the plan won.
 *
 * Model:
 *   Each deposit enters the plan at its deposit-date prices, minus the
 *   round-trip ramp cost (protection is never free — same convention as
 *   services/fx-drag). The counterfactual converts the deposit to local
 *   currency at the deposit-date mid rate and simply holds it.
 *
 *   Lines are expressed in BOTH units: USD terms (the saver's protection
 *   lens) and local terms (the lived-purchasing-power lens). They answer
 *   different questions and the verdict can differ between them — gold's
 *   dollar price can rise while the plan still loses in cedi terms during
 *   a rally. Both are reported; neither is hidden.
 *
 * Scope honestly excluded: euro legs (need a EURUSD series — add when a
 * user is actually on one), intra-day timing, taxes. Yield accrues at a
 * simple annualized rate, pro-rata by day — not compounded, documented
 * rather than precise.
 */

export interface AttributionDeposit {
  /** ISO date the deposit entered the plan */
  date: string;
  /** USD value of the deposit at the deposit date */
  amountUsd: number;
}

export interface DatedValue {
  /** ISO date, ascending order within a series */
  date: string;
  value: number;
}

export interface AttributionPlan {
  /** Percent of each deposit allocated to gold (0–100) */
  goldPct: number;
  /** Percent allocated to yield-bearing dollars (0–100) */
  yieldPct: number;
  /** Remainder is liquid dollars. Euro legs are out of scope for now. */
}

export interface AttributionInput {
  /** ISO 4217 local currency code, e.g. GHS */
  currency: string;
  deposits: AttributionDeposit[];
  plan: AttributionPlan;
  /** Local units per USD, ascending by date (e.g. 15.2 GHS per USD) */
  localPerUsd: DatedValue[];
  /** Gold price in USD per unit (any consistent unit), ascending by date */
  goldUsd: DatedValue[];
  /** Simple annualized rate for the yield leg, e.g. 0.045 for 4.5% */
  yieldAnnualRate?: number;
  /**
   * Round-trip cost of entering the plan, in basis points. Applied once to
   * every deposit's plan legs — never to the local-currency counterfactual,
   * matching the fx-drag convention that protection is never modeled free.
   */
  rampCostBps?: number;
}

export interface AttributionRow {
  date: string;
  /** Total plan value, USD terms */
  planUsd: number;
  /** Counterfactual held-local value, USD terms */
  localHeldUsd: number;
  /** Total plan value, local-currency terms */
  planLocal: number;
  /** Counterfactual held-local value, local-currency terms */
  localHeldLocal: number;
  /** planUsd − localHeldUsd: positive = plan ahead in USD terms */
  deltaUsd: number;
  /** planLocal − localHeldLocal: positive = plan ahead in local terms */
  deltaLocal: number;
}

export type AttributionVerdict = 'plan_ahead' | 'local_ahead' | 'even' | 'no_data';

export interface AttributionResult {
  currency: string;
  rows: AttributionRow[];
  /** Totals deposited, USD at deposit dates */
  depositedUsd: number;
  /** Endpoint verdict in each unit — they can honestly differ */
  verdictUsd: AttributionVerdict;
  verdictLocal: AttributionVerdict;
  /** Endpoint deltas; negative means the plan LOST — say so plainly */
  endDeltaUsd: number;
  endDeltaLocal: number;
  /** Endpoint values for rendering the two lines */
  endPlanUsd: number;
  endLocalHeldUsd: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function daysBetween(fromISO: string, toISO: string): number {
  return (new Date(toISO).getTime() - new Date(fromISO).getTime()) / DAY_MS;
}

/**
 * Step-interpolate a series: the most recent observation at or before the
 * date. Before the first observation the series is unreadable — returns
 * null so the caller can skip the row rather than invent a price.
 */
export function valueAt(series: DatedValue[], isoDate: string): number | null {
  let out: number | null = null;
  for (const point of series) {
    if (point.date <= isoDate) out = point.value;
    else break;
  }
  return out;
}

function verdictFor(delta: number, base: number): AttributionVerdict {
  // "Even" is a half-percent band on the portfolio scale, not a rounding
  // artifact — smaller differences are noise the user shouldn't read as
  // either outcome.
  if (Math.abs(delta) <= Math.max(1, base * 0.005)) return 'even';
  return delta > 0 ? 'plan_ahead' : 'local_ahead';
}

/**
 * Attribute every deposit forward and sum the portfolio lines. Rows exist
 * for every date where BOTH series are readable at or after the first
 * deposit — the measurement never extends beyond the data it has.
 */
export function attributePlanVsCurrency(input: AttributionInput): AttributionResult {
  const { currency, deposits, plan, localPerUsd, goldUsd } = input;
  const yieldRate = input.yieldAnnualRate ?? 0;
  const rampFactor = 1 - (input.rampCostBps ?? 0) / 10_000;
  const goldShare = plan.goldPct / 100;
  const yieldShare = plan.yieldPct / 100;
  const liquidShare = Math.max(0, 1 - goldShare - yieldShare);

  const depositedUsd = deposits.reduce((sum, d) => sum + d.amountUsd, 0);
  const empty: AttributionResult = {
    currency,
    rows: [],
    depositedUsd,
    verdictUsd: 'no_data',
    verdictLocal: 'no_data',
    endDeltaUsd: 0,
    endDeltaLocal: 0,
    endPlanUsd: 0,
    endLocalHeldUsd: 0,
  };
  if (deposits.length === 0 || localPerUsd.length === 0) return empty;

  // Per-deposit legs, struck at deposit-date prices. A deposit whose
  // deposit-date prices are unreadable is dropped rather than invented.
  interface Position {
    liquidUsd: number;
    goldUnits: number;
    yieldUsd0: number;
    localHeld: number;
    date: string;
  }
  const positions: Position[] = [];
  for (const deposit of deposits) {
    const rate0 = valueAt(localPerUsd, deposit.date);
    const gold0 = valueAt(goldUsd, deposit.date);
    if (rate0 == null || rate0 <= 0 || gold0 == null || gold0 <= 0) continue;
    const entering = deposit.amountUsd * rampFactor;
    positions.push({
      liquidUsd: entering * liquidShare,
      goldUnits: (entering * goldShare) / gold0,
      yieldUsd0: entering * yieldShare,
      localHeld: deposit.amountUsd * rate0,
      date: deposit.date,
    });
  }
  if (positions.length === 0) return empty;

  const firstDeposit = positions.map((p) => p.date).sort()[0];
  const dates = Array.from(
    new Set([
      ...localPerUsd.map((p) => p.date),
      ...goldUsd.map((p) => p.date),
    ].filter((d) => d >= firstDeposit)),
  ).sort();

  const rows: AttributionRow[] = [];
  for (const date of dates) {
    const rate = valueAt(localPerUsd, date);
    const gold = valueAt(goldUsd, date);
    if (rate == null || rate <= 0 || gold == null || gold <= 0) continue;
    let planUsd = 0;
    let localHeldUsd = 0;
    for (const pos of positions) {
      if (date < pos.date) continue; // not yet deposited
      const accrued = pos.yieldUsd0 * (1 + (yieldRate * daysBetween(pos.date, date)) / 365);
      planUsd += pos.liquidUsd + pos.goldUnits * gold + accrued;
      localHeldUsd += pos.localHeld / rate;
    }
    if (planUsd === 0 && localHeldUsd === 0) continue;
    const planLocal = planUsd * rate;
    const localHeldLocal = localHeldUsd * rate;
    rows.push({
      date,
      planUsd,
      localHeldUsd,
      planLocal,
      localHeldLocal,
      deltaUsd: planUsd - localHeldUsd,
      deltaLocal: planLocal - localHeldLocal,
    });
  }
  if (rows.length === 0) return empty;

  const end = rows[rows.length - 1];
  return {
    currency,
    rows,
    depositedUsd,
    verdictUsd: verdictFor(end.deltaUsd, end.planUsd),
    verdictLocal: verdictFor(end.deltaLocal, end.planLocal),
    endDeltaUsd: end.deltaUsd,
    endDeltaLocal: end.deltaLocal,
    endPlanUsd: end.planUsd,
    endLocalHeldUsd: end.localHeldUsd,
  };
}
