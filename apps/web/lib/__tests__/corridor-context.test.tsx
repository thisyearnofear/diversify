/**
 * Tests for corridor-context — the token pair → currency relationship lib.
 *
 * Pins the honesty contract:
 *   - The line is always derived from CURRENCY_RISK_DATA, never fabricated.
 *   - Pairs with no fiat meaning (crypto↔crypto, same-fiat stables) return
 *     null and render nothing — absence is honest.
 *   - Cross-rates name the weaker side correctly.
 */

// @vitest-environment jsdom

import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, act, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { corridorFor, corridorSideFor, goodsEquivalentFor, corridorSignalsFor, corridorSignalForCurrency, pairWhatIfFor, liveOneYearOverlay } from '../corridor-context';
import { CorridorLine, CorridorDetail, StoryPairStrip, leadForStrategy, corridorReturnLead } from '@/components/swap/CorridorContext';
import { resolveStamps } from '@/lib/stamps';
import { DemoModeProvider, useDemoMode } from '@/context/app/DemoModeContext';
import { NavigationProvider } from '@/context/app/NavigationContext';
import { useEffect } from 'react';
import { CURRENCY_BY_CODE, CURRENCY_RISK_DATA_AS_OF, riskEventAge } from '@/constants/currency-risk';

afterEach(() => cleanup());

describe('corridorSideFor', () => {
  it('maps Mento regionals and stablecoins to fiat codes', () => {
    expect(corridorSideFor('KESm')?.code).toBe('KES');
    expect(corridorSideFor('BRLm')?.code).toBe('BRL');
    expect(corridorSideFor('cREAL')?.code).toBe('BRL');
    expect(corridorSideFor('USDC')?.code).toBe('USD');
    expect(corridorSideFor('EURm')?.code).toBe('EUR');
  });

  it('maps PAXG to the gold side with no dataset entry', () => {
    const side = corridorSideFor('PAXG');
    expect(side?.code).toBe('XAU');
    expect(side?.name).toBe('Gold');
    expect(side?.entry).toBeNull();
  });

  it('returns null for crypto with no fiat mirror', () => {
    expect(corridorSideFor('CELO')).toBeNull();
    expect(corridorSideFor('ETH')).toBeNull();
    expect(corridorSideFor('G$')).toBeNull();
    expect(corridorSideFor('WAKANDA')).toBeNull();
    expect(corridorSideFor(null)).toBeNull();
  });

  it('returns null for fiat codes outside the curated dataset', () => {
    // XOFm maps to XOF but the dataset has no XOF entry — honest absence.
    expect(corridorSideFor('XOFm')).toBeNull();
  });
});

describe('corridorFor', () => {
  it('names the weaker side in a local-vs-dollar pair', () => {
    const c = corridorFor('KESm', 'USDC');
    expect(c).not.toBeNull();
    expect(c!.line).toContain('🇰🇪 KES ⇄ 🇺🇸 USD');
    expect(c!.line).toMatch(/KES lost ~\d+% to USD in 5 years/);
  });

  it('computes the cross-rate between two non-USD currencies', () => {
    // NGN fell far harder than KES — a real spread names the weaker side.
    const ngn = CURRENCY_BY_CODE['NGN'].depreciation.vsUSD['5yr'];
    const kes = CURRENCY_BY_CODE['KES'].depreciation.vsUSD['5yr'];
    const c = corridorFor('NGNm', 'KESm');
    expect(c).not.toBeNull();
    const expected = Math.abs(Math.round(((1 + ngn / 100) / (1 + kes / 100) - 1) * 100));
    expect(c!.line).toContain(`NGN lost ~${expected}% to KES`);
  });

  it('says "roughly held level" when two currencies tracked each other', () => {
    // KES and BRL both depreciated vs USD by nearly the same amount —
    // the honest line is that they held level, not a padded winner.
    const c = corridorFor('KESm', 'BRLm');
    expect(c).not.toBeNull();
    expect(c!.line).toContain('roughly held level');
  });

  it('says "roughly held level" for near-parity pairs', () => {
    // USD vs EUR 5yr spread is 8pts vs the 0 anchor — above threshold, so
    // check GBP vs USD instead: GBP.vsUSD5yr −12 vs USD 0 → −13.6%… also
    // above. Use EURm→GBPm: EUR −8 vs GBP −12 → cross ≈ +4.5% < 5.
    const c = corridorFor('EURm', 'GBPm');
    expect(c).not.toBeNull();
    expect(c!.line).toContain('roughly held level');
  });

  it('frames gold pairs against the vs-gold track', () => {
    const c = corridorFor('NGNm', 'PAXG');
    expect(c).not.toBeNull();
    expect(c!.line).toContain('to gold in 5 years');
    const ngn = CURRENCY_BY_CODE['NGN'].depreciation.vsXAU['5yr'];
    expect(c!.line).toContain(`~${Math.abs(Math.round(ngn))}%`);
  });

  it('returns null for same-fiat pairs — nothing to say', () => {
    expect(corridorFor('USDC', 'USDm')).toBeNull();
    expect(corridorFor('cUSD', 'USDT')).toBeNull();
  });

  it('returns null when either side has no fiat meaning', () => {
    expect(corridorFor('ETH', 'CELO')).toBeNull();
    expect(corridorFor('KESm', 'WAKANDA')).toBeNull();
    expect(corridorFor(null, 'USDC')).toBeNull();
  });
});

describe('corridor drift — which side lost ground (feeds the beam tilt)', () => {
  it('names the weaker side from the cross-rate sign', () => {
    // NGN fell far harder than KES → from side is weaker.
    const c = corridorFor('NGNm', 'KESm');
    expect(c!.drift).not.toBeNull();
    expect(c!.drift!.weaker).toBe('from');
    const ngn = CURRENCY_BY_CODE['NGN'].depreciation.vsUSD['5yr'];
    const kes = CURRENCY_BY_CODE['KES'].depreciation.vsUSD['5yr'];
    const cross = Math.abs(((1 + ngn / 100) / (1 + kes / 100) - 1) * 100);
    expect(c!.drift!.points).toBeCloseTo(cross);
  });

  it('flips the weaker side when the pair order flips', () => {
    const c = corridorFor('KESm', 'NGNm');
    expect(c!.drift!.weaker).toBe('to');
  });

  it('reports the same loss either way round — never over 100%', () => {
    for (const [a, b] of [['NGNm', 'USDm'], ['NGNm', 'KESm'], ['GHSm', 'EURm']] as const) {
      const fwd = corridorFor(a, b)!;
      const rev = corridorFor(b, a)!;
      expect(rev.drift!.points).toBeCloseTo(fwd.drift!.points);
      expect(rev.drift!.points).toBeLessThan(100);
      expect(rev.line.match(/lost ~(\d+)%/)![1]).toBe(fwd.line.match(/lost ~(\d+)%/)![1]);
    }
  });

  it('is null when the pair roughly held level', () => {
    // EUR vs GBP cross ≈ +4.5% — under the 5pt threshold.
    expect(corridorFor('EURm', 'GBPm')!.drift).toBeNull();
  });

  it('uses the vs-gold track for fiat↔gold pairs, whichever side is fiat', () => {
    const ngn = Math.abs(CURRENCY_BY_CODE['NGN'].depreciation.vsXAU['5yr']);
    const fiatFirst = corridorFor('NGNm', 'PAXG')!;
    expect(fiatFirst.drift).toEqual({ weaker: 'from', points: ngn });
    const goldFirst = corridorFor('PAXG', 'NGNm')!;
    expect(goldFirst.drift).toEqual({ weaker: 'to', points: ngn });
  });
});

describe('corridorFor horizons — the same weighing at other windows', () => {
  it('uses the chosen horizon in the line and drift', () => {
    // NGN's 1yr figure is live-derived and positive (the naira firmed
    // through 2025–26) — the honest 1y line names USD the weaker side.
    const ngn = CURRENCY_BY_CODE['NGN'].depreciation.vsUSD;
    const usd = CURRENCY_BY_CODE['USD'].depreciation.vsUSD;
    const cross = ((1 + ngn['1yr'] / 100) / (1 + usd['1yr'] / 100) - 1) * 100;
    const loss = cross < 0 ? -cross : (1 - 1 / (1 + cross / 100)) * 100;
    const weaker = cross < 0 ? 'NGN' : 'USD';
    const stronger = cross < 0 ? 'USD' : 'NGN';
    const one = corridorFor('NGNm', 'USDC', '1yr')!;
    expect(one.line).toContain(`${weaker} lost ~${Math.abs(Math.round(loss))}% to ${stronger}`);
    expect(one.line).toContain('in 1 year');
    expect(one.drift).not.toBeNull();
    const three = corridorFor('NGNm', 'USDC', '3yr')!;
    expect(three.line).toContain('in 3 years');
  });

  it('keeps the default at 5 years', () => {
    expect(corridorFor('NGNm', 'USDC')!.line).toContain('in 5 years');
  });
});

describe('pairWhatIfFor — the pair time machine (ratios only, no FX)', () => {
  it('multiplies the move: NGN→USD 5y grew naira savings ~2.5×', () => {
    const w = pairWhatIfFor('NGNm', 'USDm', '5yr')!;
    const ngn = CURRENCY_BY_CODE['NGN'].depreciation.vsUSD['5yr'];
    expect(w.multiplier).toBeCloseTo(1 / (1 + ngn / 100)); // ≈ 2.5
    expect(w.fromCode).toBe('NGN');
    expect(w.toName).toBe('the dollar');
  });

  it('is honest in reverse: USD→NGN shows a multiplier below 1', () => {
    const w = pairWhatIfFor('USDm', 'NGNm', '5yr')!;
    expect(w.multiplier).toBeLessThan(1); // ~0.4 — leaving dollars cost you
    expect(w.toName).toBe('the naira');
  });

  it('uses the vs-gold track for PAXG pairs both ways', () => {
    const toGold = pairWhatIfFor('NGNm', 'PAXG', '5yr')!;
    const vsXau = CURRENCY_BY_CODE['NGN'].depreciation.vsXAU['5yr'];
    expect(toGold.multiplier).toBeCloseTo(1 / (1 + vsXau / 100)); // ≈ 3.57
    expect(toGold.toName).toBe('gold');
    const fromGold = pairWhatIfFor('PAXG', 'NGNm', '5yr')!;
    expect(fromGold.multiplier).toBeCloseTo(1 + vsXau / 100); // ≈ 0.28
  });

  it('computes EUR↔USD through the shared USD anchor', () => {
    const eur = CURRENCY_BY_CODE['EUR'].depreciation.vsUSD['5yr'];
    expect(pairWhatIfFor('EURm', 'USDm', '5yr')!.multiplier).toBeCloseTo(
      1 / (1 + eur / 100),
    );
    expect(pairWhatIfFor('USDm', 'EURm', '5yr')!.multiplier).toBeCloseTo(
      1 + eur / 100,
    );
  });

  it('dates each horizon from the dataset as-of', () => {
    // startYear is derived from the dataset's review year (2026), not
    // hardcoded — the horizon window has to move with the data.
    expect(pairWhatIfFor('NGNm', 'USDm', '1yr')!.startYear).toBe(2025);
    expect(pairWhatIfFor('NGNm', 'USDm', '3yr')!.startYear).toBe(2023);
    expect(pairWhatIfFor('NGNm', 'USDm', '5yr')!.startYear).toBe(2021);
    expect(pairWhatIfFor('NGNm', 'USDm', '5yr')!.dataAsOfLabel).toBe('Sep 2026');
  });

  it('returns null where there is nothing honest to say', () => {
    expect(pairWhatIfFor('USDC', 'USDm', '5yr')).toBeNull(); // same fiat
    expect(pairWhatIfFor('XOFm', 'USDm', '5yr')).toBeNull(); // uncovered
    expect(pairWhatIfFor('EURm', 'GBPm', '5yr')).toBeNull(); // held level
    expect(pairWhatIfFor('ETH', 'CELO', '5yr')).toBeNull();
  });

  it('prices the what-if in the from-side staple, rounded by size', () => {
    const w = pairWhatIfFor('NGNm', 'USDm', '5yr')!;
    expect(w.goods).toEqual({
      unit: 'bags of rice',
      today: 10,
      moved: 25, // 10 × 2.5
    });
    // Under 10 units keeps one decimal — 10 × ~0.556 ≈ 5.6.
    const smaller = pairWhatIfFor('KESm', 'NGNm', '5yr')!;
    expect(smaller.goods!.moved).toBeCloseTo(5.6, 1);
    // No staple on the from side → no goods line.
    expect(pairWhatIfFor('USDm', 'NGNm', '5yr')!.goods).toBeNull();
  });
});

describe('CorridorLine', () => {
  it('renders the line as a tappable affordance when onInspect is provided', () => {
    const onInspect = vi.fn();
    render(<CorridorLine fromToken="KESm" toToken="USDC" onInspect={onInspect} />);
    const line = screen.getByTestId('corridor-line');
    expect(line).toHaveTextContent('KES ⇄');
    fireEvent.click(line);
    expect(onInspect).toHaveBeenCalledTimes(1);
  });

  it('leads with the provenance story, corridor line underneath', () => {
    render(<CorridorLine fromToken="KESm" toToken="PAXG" />);
    const line = screen.getByTestId('corridor-line');
    expect(line).toHaveTextContent("From Kenya's floating shilling to allocated gold in a London vault");
    expect(line).toHaveTextContent('to gold in 5 years');
  });

  it('renders a story with no corridor for same-fiat pairs', () => {
    render(<CorridorLine fromToken="USDC" toToken="USDm" />);
    const line = screen.getByTestId('corridor-line');
    expect(line).toHaveTextContent("From Circle's cash-and-Treasuries dollar to Mento's reserve-backed dollar");
    expect(line.textContent).not.toContain('⇄');
  });

  it('renders as plain text without an inspector', () => {
    render(<CorridorLine fromToken="KESm" toToken="USDC" />);
    const line = screen.getByTestId('corridor-line');
    expect(line.tagName).toBe('P');
  });

  it('renders nothing for a pair with no fiat meaning and no story', () => {
    const { container } = render(<CorridorLine fromToken="ETH" toToken="CELO" />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('CorridorLine browsing state (§5: alive while browsing, still while acting)', () => {
  it('rotates the top line through the story then each side\u2019s watch beat', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-10T00:00:00Z'));
    try {
      render(<CorridorLine fromToken="NGNm" toToken="USDC" alive />);
      const line = screen.getByTestId('corridor-line');
      expect(line).toHaveTextContent("From Nigeria's naira to Circle's");
      act(() => { vi.advanceTimersByTime(7000); });
      // The sourced calendar leads after the story — each side's
      // nearest coming event within 120 days.
      expect(line).toHaveTextContent('Jan 16 🇳🇬: Nigeria presidential');
      act(() => { vi.advanceTimersByTime(7000); });
      expect(line).toHaveTextContent('Dec 8 🇺🇸: Fed rate decision');
      act(() => { vi.advanceTimersByTime(7000); });
      expect(line).toHaveTextContent('Watch');
      expect(line).toHaveTextContent('CBN Monetary Policy Committee');
      act(() => { vi.advanceTimersByTime(7000); });
      expect(line).toHaveTextContent("From Nigeria's naira");
    } finally {
      vi.useRealTimers();
    }
  });

  it('stays on the story when not alive — stillness is the action state', () => {
    vi.useFakeTimers();
    try {
      render(<CorridorLine fromToken="NGNm" toToken="USDC" />);
      const line = screen.getByTestId('corridor-line');
      act(() => { vi.advanceTimersByTime(30000); });
      expect(line).toHaveTextContent("From Nigeria's naira");
      expect(line.textContent).not.toContain('Watch');
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the resting line inside the word budget (density contract)', () => {
    render(<CorridorLine fromToken="NGNm" toToken="USDC" alive />);
    const words = screen
      .getByTestId('corridor-line')
      .textContent!.split(/\s+/)
      .filter(Boolean);
    expect(words.length).toBeLessThanOrEqual(45);
  });

  it('rotates a live dated signal in place of the standing watch cadence', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-10T00:00:00Z'));
    try {
      render(
        <CorridorLine
          fromToken="NGNm"
          toToken="USDC"
          alive
          signals={{
            from: { dateLabel: 'Sep 18', text: 'CBN held the benchmark rate', timestamp: 1_758_153_600_000 },
            to: null,
          }}
        />,
      );
      const line = screen.getByTestId('corridor-line');
      // Story → each side's coming event → the live signal supersedes
      // the NGN watch cadence.
      act(() => { vi.advanceTimersByTime(21000); });
      // The dated event beat — dateline-led, not "Watch"-led.
      expect(line).toHaveTextContent('Sep 18 🇳🇬: CBN held the benchmark rate');
      expect(line.textContent).not.toContain('CBN Monetary Policy Committee');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('corridorSignalsFor — fresh dated beats from the anchored ledger', () => {
  const NOW = Date.parse('2026-09-23T12:00:00Z');
  const daysAgo = (d: number) => Math.floor((NOW - d * 86_400_000) / 1000);
  // Fixtures mirror the real /api/agent/zero-g-ledger record shape: the
  // chain read returns `reasoningHash`, and readable `reasoning` arrives
  // only when an off-chain echo was joined by txHash.
  const signal = (
    targetToken: string,
    oneLiner: string,
    days: number,
    action = 'MACRO_SIGNAL:RATE_HIKE',
  ) => ({
    id: 1,
    user: '0x0000000000000000000000000000000000000000',
    action,
    targetToken,
    reasoningHash: '0xabc123',
    evidenceCid: '',
    servingModel: 'firecrawl-monitor',
    settlementTxHash: '0xdeadbeef',
    confidence: 0.8,
    reasoning: `${oneLiner}. Source: https://cb.example/page`,
    timestamp: daysAgo(days),
  });

  it('matches a signal to a side by fiat code, not token symbol', () => {
    // A cUSD-anchored Fed signal belongs to the USDC side of KESm→USDC.
    const out = corridorSignalsFor(
      [signal('cUSD', 'The Fed held the benchmark rate steady', 2)],
      'KESm',
      'USDC',
      NOW,
    );
    expect(out.from).toBeNull();
    expect(out.to?.text).toBe('The Fed held the benchmark rate steady');
    expect(out.to?.dateLabel).toMatch(/^[A-Z][a-z]{2} \d{1,2}$/);
  });

  it('does not promote an unverified page observation into a market signal', () => {
    const out = corridorSignalsFor(
      [signal('cEUR', 'Unverified page update', 0, 'MACRO_OBSERVATION')],
      'EURm', 'USDm', NOW,
    );
    expect(out.from).toBeNull();
    expect(out.to).toBeNull();
  });

  it('skips MACRO_SIGNAL:REHEARSAL by action even when the text reads clean', () => {
    const out = corridorSignalsFor(
      [
        signal(
          'cEUR',
          'Central bank cut benchmark rates by 50bps citing cooling inflation',
          0,
          'MACRO_SIGNAL:REHEARSAL',
        ),
      ],
      'EURm',
      'USDm',
      NOW,
    );
    expect(out.from).toBeNull();
    expect(out.to).toBeNull();
  });

  it('never renders a rehearsal record as a market event, even when the label was dropped', () => {
    const rehearsal = {
      ...signal('cEUR', 'Central bank cut benchmark rates by 50bps citing cooling inflation', 0),
      reasoning:
        'Central bank cut benchmark rates by 50bps citing cooling inflation.. Source: https://rehearsal.local/diversifi/macro-signal-check',
    };
    const out = corridorSignalsFor([rehearsal], 'EURm', 'USDm', NOW);
    expect(out.from).toBeNull();
    expect(out.to).toBeNull();
  });

  it('takes the freshest matching signal per side', () => {
    const out = corridorSignalsFor(
      [
        signal('KESm', 'Older CBK signal', 9),
        signal('KESm', 'Newer CBK signal', 1),
      ],
      'KESm',
      'PAXG',
      NOW,
    );
    expect(out.from?.text).toBe('Newer CBK signal');
    expect(out.to).toBeNull(); // gold has no fiat-mapped signal source
  });

  it('carries the record timestamp in unix ms', () => {
    const out = corridorSignalsFor(
      [signal('KESm', 'CBK moved', 2)],
      'KESm',
      'USDC',
      NOW,
    );
    expect(out.from?.timestamp).toBe(daysAgo(2) * 1000);
  });

  it('drops signals outside the freshness window and non-macro actions', () => {
    const out = corridorSignalsFor(
      [
        signal('KESm', 'Too old to be a beat', 20),
        signal('KESm', 'A rebalance, not a macro signal', 1, 'REBALANCE'),
      ],
      'KESm',
      'USDC',
      NOW,
    );
    expect(out.from).toBeNull();
    expect(out.to).toBeNull();
  });

  it('lets a same-fiat pair take two different events of its currency', () => {
    const out = corridorSignalsFor(
      [
        signal('USDC', 'Fed held rates', 1),
        signal('USDm', 'CPI print cooled', 4),
      ],
      'USDC',
      'USDm',
      NOW,
    );
    expect(out.from?.text).toBe('Fed held rates');
    expect(out.to?.text).toBe('CPI print cooled');
  });

  it('returns nulls when the feed is empty or the pair has no fiat side', () => {
    expect(corridorSignalsFor([], 'KESm', 'USDC', NOW)).toEqual({ from: null, to: null });
    expect(corridorSignalsFor(null, 'KESm', 'USDC', NOW)).toEqual({ from: null, to: null });
    expect(
      corridorSignalsFor([signal('KESm', 'CBK moved', 1)], 'ETH', 'CELO', NOW),
    ).toEqual({ from: null, to: null });
  });

  it('skips hash-only records (no off-chain echo) without crashing', () => {
    // The chain read path returns only `reasoningHash` — a fresh, matching
    // MACRO_SIGNAL with no echo must degrade to the standing cadence, not
    // throw inside the render path.
    const { reasoning: _echo, ...hashOnly } = signal('KESm', 'CBK moved', 1);
    expect(_echo).toBeDefined(); // fixture sanity: the echo existed before removal
    expect(
      corridorSignalsFor([hashOnly], 'KESm', 'USDC', NOW),
    ).toEqual({ from: null, to: null });
  });

  it('strips a trailing source URL even without the marker', () => {
    const rec = {
      ...signal('KESm', 'x', 1),
      reasoning: 'CBK held the benchmark rate https://cbk.example/page',
    };
    const out = corridorSignalsFor([rec], 'KESm', 'USDC', NOW);
    expect(out.from?.text).toBe('CBK held the benchmark rate');
  });
});

describe('corridorSignalForCurrency — the fiat-side trail beat', () => {
  const NOW = Date.parse('2026-09-23T12:00:00Z');
  const daysAgo = (d: number) => Math.floor((NOW - d * 86_400_000) / 1000);
  const signal = (targetToken: string, oneLiner: string, days: number) => ({
    action: 'MACRO_SIGNAL:RATE_DECISION',
    targetToken,
    reasoning: `${oneLiner}. Source: https://cb.example/page`,
    timestamp: daysAgo(days),
  });

  it('returns the freshest fresh signal for a bare fiat code', () => {
    const out = corridorSignalForCurrency(
      [
        signal('NGNm', 'Older CBN signal', 9),
        signal('NGNm', 'CBN held the benchmark rate', 2),
      ],
      'NGN',
      NOW,
    );
    expect(out?.text).toBe('CBN held the benchmark rate');
    // Fiat matching is symbol-agnostic — a cUSD Fed signal lands on USD.
    expect(
      corridorSignalForCurrency([signal('cUSD', 'Fed held rates', 1)], 'USD', NOW)?.text,
    ).toBe('Fed held rates');
  });

  it('returns null for stale, unmatched, or uncovered currencies', () => {
    expect(
      corridorSignalForCurrency([signal('KESm', 'Too old', 20)], 'KES', NOW),
    ).toBeNull();
    expect(
      corridorSignalForCurrency([signal('KESm', 'CBK moved', 1)], 'NGN', NOW),
    ).toBeNull();
    expect(corridorSignalForCurrency([], 'NGN', NOW)).toBeNull();
    // XOF has no dataset entry and XAU is the benchmark — honest absence.
    expect(corridorSignalForCurrency([signal('XOFm', 'BCEAO held', 1)], 'XOF', NOW)).toBeNull();
  });
});

describe('liveOneYearOverlay — the 1yr figure names its source', () => {
  it('prefers the live figure with the feed date when the feed answered', () => {
    const o = liveOneYearOverlay(-40, {
      depreciation1yr: 13,
      asOf: '2026-09-26',
      series: null,
    });
    expect(o).toEqual({ value: 13, live: true, asOf: '2026-09-26' });
  });

  it('falls back to the curated figure and dataset date on a feed miss', () => {
    expect(liveOneYearOverlay(-40, null)).toEqual({
      value: -40,
      live: false,
      asOf: CURRENCY_RISK_DATA_AS_OF,
    });
    // A feed that answered but has no 1yr still falls back — never blends.
    expect(
      liveOneYearOverlay(-40, { depreciation1yr: null, asOf: '2026-09-26', series: null }),
    ).toEqual({ value: -40, live: false, asOf: CURRENCY_RISK_DATA_AS_OF });
  });
});

describe('CorridorDetail', () => {
  it('shows both sides with their 5y tracks and latest risk event', () => {
    render(<CorridorDetail fromToken="NGNm" toToken="USDC" />);
    const detail = screen.getByTestId('corridor-detail');
    const ngn = CURRENCY_BY_CODE['NGN'];
    expect(detail).toHaveTextContent(`${ngn.flag} ${ngn.countryName} — NGN`);
    expect(detail).toHaveTextContent(`${ngn.depreciation.vsUSD['5yr']}% vs USD`);
    // The USD side has a dataset entry too — rendered as the anchor, not
    // a trivial "0% vs USD".
    const usd = CURRENCY_BY_CODE['USD'];
    expect(detail).toHaveTextContent(`${usd.countryName} — USD`);
    expect(detail).toHaveTextContent('The anchor —');
    // Word-boundary check — "-60% vs USD" must not satisfy this.
    expect(detail.textContent).not.toMatch(/(^|\s)0% vs USD/);
  });

  it('renders the full dated event trail, newest first', () => {
    render(<CorridorDetail fromToken="NGNm" toToken="USDC" />);
    const detail = screen.getByTestId('corridor-detail');
    // Nigeria's curated events render newest first — year + age label,
    // then the event and its impact. Ages are computed so the test
    // stays honest in any year.
    const t = detail.textContent!;
    const newest = t.indexOf(`2026 (${riskEventAge(2026)}): Rate-cut test`);
    const older = t.indexOf(`2023 (${riskEventAge(2023)}): Tinubu unification`);
    expect(newest).toBeGreaterThanOrEqual(0);
    expect(older).toBeGreaterThanOrEqual(0);
    expect(newest).toBeLessThan(older);
  });

  it('discloses when the trail was last verified — freshness is not implied', () => {
    render(<CorridorDetail fromToken="NGNm" toToken="USDC" />);
    const detail = screen.getByTestId('corridor-detail');
    // NGN's trail was refreshed 2026-09-26; USD's too.
    expect(detail).toHaveTextContent('Checked 2026-09-26 · curated, not a feed');
  });

  it('falls back to the dataset review date for trails that predate per-event verification', () => {
    // GHS was not part of the freshness refresh — its trail honestly
    // reports the dataset-level review date, not a check it never got.
    render(<CorridorDetail fromToken="GHSm" toToken="USDC" />);
    expect(screen.getByTestId('corridor-detail')).toHaveTextContent(
      'Checked 2026-09-26 · curated, not a feed',
    );
  });

  it('labels the gold side as the benchmark rather than inventing a track', () => {
    render(<CorridorDetail fromToken="PAXG" toToken="NGNm" />);
    expect(screen.getByTestId('corridor-detail')).toHaveTextContent(
      'The benchmark everything here is measured against.',
    );
  });

  it('shows provenance for both sides alongside the corridor', () => {
    render(<CorridorDetail fromToken="KESm" toToken="PAXG" />);
    const detail = screen.getByTestId('provenance-detail');
    expect(detail).toHaveTextContent('KESm · Mento');
    expect(detail).toHaveTextContent('PAXG · Paxos Trust Company');
    expect(detail).toHaveTextContent('Origin');
    expect(detail).toHaveTextContent('Keys');
    expect(detail).toHaveTextContent('Paxos can freeze addresses');
    // The forward-looking half: cadence + mechanism, no invented date.
    expect(detail).toHaveTextContent('Watch');
    expect(detail).toHaveTextContent('Paxos attestations of the vaulted bars (Monthly)');
    expect(detail).toHaveTextContent('Checked 2026-09-23');
    expect(
      screen.getByRole('link', { name: 'Mento Reserve' }),
    ).toHaveAttribute('href', 'https://reserve.mento.org/');
    // The corridor track still renders above the provenance grid.
    expect(screen.getByTestId('corridor-detail')).toHaveTextContent('⇄');
  });

  it('reorders the provenance rows for the persona lead', () => {
    render(<CorridorDetail fromToken="USDC" toToken="PAXG" lead="backing" />);
    const detail = screen.getByTestId('provenance-detail');
    const backingPos = detail.textContent!.indexOf('Backing');
    const originPos = detail.textContent!.indexOf('Origin');
    expect(backingPos).toBeGreaterThanOrEqual(0);
    expect(backingPos).toBeLessThan(originPos);
    // All three rows still render — the lead reorders, it doesn't hide.
    expect(detail).toHaveTextContent('Keys');
  });

  it('maps philosophies to their provenance lead', () => {
    expect(leadForStrategy('islamic')).toBe('backing');
    expect(leadForStrategy('buen_vivir')).toBe('keys');
    expect(leadForStrategy('africapitalism')).toBe('origin');
    expect(leadForStrategy(null)).toBe('origin');
  });

  it('still renders provenance when the pair has no corridor', () => {
    render(<CorridorDetail fromToken="USDC" toToken="USDm" />);
    const detail = screen.getByTestId('provenance-detail');
    expect(detail).toHaveTextContent('USDC · Circle');
    expect(detail).toHaveTextContent('USDm · Mento');
    expect(screen.getByTestId('corridor-detail').textContent).not.toContain('⇄');
  });

  it('renders nothing for a pair with no fiat meaning', () => {
    const { container } = render(<CorridorDetail fromToken="ETH" toToken="CELO" />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('goodsEquivalentFor — the ticket answers in staples, not just dollars', () => {
  it('prices an amount in the fiat\u2019s curated staple', () => {
    // ₦480,000 at ₦80,000/bag → 6 bags of rice.
    expect(goodsEquivalentFor('NGNm', 480_000)).toBe('6 bags of rice');
    // KSh 2,200 at KSh 220/2kg bag → 10 bags of maize flour.
    expect(goodsEquivalentFor('KESm', 2_200)).toBe('10 2kg bags of maize flour');
    expect(goodsEquivalentFor('GHSm', 1_750)).toBe('5 bags of rice');
  });

  it('keeps one decimal under 10 units and commas above', () => {
    expect(goodsEquivalentFor('NGNm', 500_000)).toBe('6.3 bags of rice');
    expect(goodsEquivalentFor('KESm', 500_000)).toBe('2,273 2kg bags of maize flour');
  });

  it('handles legacy tickers via the side lookup', () => {
    expect(goodsEquivalentFor('cKES', 440)).toBe('2 2kg bags of maize flour');
  });

  it('returns null for tokens without a staple — absence is honest', () => {
    expect(goodsEquivalentFor('USDC', 1_000)).toBeNull();
    expect(goodsEquivalentFor('USDm', 1_000)).toBeNull();
    expect(goodsEquivalentFor('PAXG', 1)).toBeNull();
    expect(goodsEquivalentFor('ETH', 2)).toBeNull();
    expect(goodsEquivalentFor('XOFm', 100_000)).toBeNull(); // XOF has no dataset entry
  });

  it('returns null for non-positive or non-finite amounts', () => {
    expect(goodsEquivalentFor('NGNm', 0)).toBeNull();
    expect(goodsEquivalentFor('NGNm', -5)).toBeNull();
    expect(goodsEquivalentFor('NGNm', Number.NaN)).toBeNull();
    expect(goodsEquivalentFor('NGNm', 5_000)).toBeNull(); // under 0.1 of a bag
  });
});

describe('StoryPairStrip', () => {
  it('marks the active pair and picking a chip rewrites the ticket', () => {
    const onPick = vi.fn();
    render(
      <StoryPairStrip
        pairs={[['NGNm', 'USDm'], ['XOFm', 'EURm']]}
        active={{ from: 'NGNm', to: 'USDm' }}
        onPick={onPick}
      />,
    );
    expect(screen.getByRole('button', { name: 'NGNm to USDm' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('button', { name: 'XOFm to EURm' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    fireEvent.click(screen.getByRole('button', { name: 'XOFm to EURm' }));
    expect(onPick).toHaveBeenCalledWith('XOFm', 'EURm');
  });
});

// § 2e — the decision window: a still state of the corridor line,
// entered from the status tier's prompt, left via ← Story. Fresh dated
// macro beats + standing mechanism only — never a forecast.
describe('CorridorLine — decision window', () => {
  const sig = (dateLabel: string, text: string, timestamp = 1_700_000_000_000) => ({
    dateLabel,
    text,
    timestamp,
  });
  const SIGNALS = {
    from: sig('Sep 18', 'CBN held the benchmark rate at 27.5%'),
    to: sig('Sep 20', 'Fed kept rates unchanged'),
  };

  it('renders both fresh sides with their mechanism lines', () => {
    render(
      <CorridorLine
        fromToken="NGNm"
        toToken="USDC"
        signals={SIGNALS}
        decisionWindow
      />,
    );
    const win = screen.getByTestId('decision-window');
    expect(win.textContent).toContain('Decision window');
    expect(win.textContent).toContain(
      'Sep 18 🇳🇬: CBN held the benchmark rate at 27.5%',
    );
    expect(win.textContent).toContain('Sep 20 🇺🇸: Fed kept rates unchanged');
    // Standing mechanism — past event's venue + cadence, no forecast.
    expect(win.textContent).toContain(
      'Decided at CBN Monetary Policy Committee',
    );
    expect(win.textContent).toContain('Circle reserve attestations');
  });

  it('omits the mechanism line for a side with no watch in its provenance', () => {
    render(
      <CorridorLine
        fromToken="NGNm"
        toToken="ZARm"
        signals={{ from: SIGNALS.from, to: sig('Sep 21', 'SARB paused') }}
        decisionWindow
      />,
    );
    const win = screen.getByTestId('decision-window');
    expect(win.textContent).toContain('Sep 21 🇿🇦: SARB paused');
    // NGNm carries a watch; ZARm has no provenance entry at all.
    expect(win.textContent).toContain(
      'Decided at CBN Monetary Policy Committee',
    );
    expect(within(win).getAllByText(/^Decided at/)).toHaveLength(1);
  });

  it('does not rotate while the window is open, even when alive', () => {
    vi.useFakeTimers();
    render(
      <CorridorLine
        fromToken="NGNm"
        toToken="USDC"
        alive
        signals={SIGNALS}
        decisionWindow
      />,
    );
    act(() => {
      vi.advanceTimersByTime(15_000);
    });
    const win = screen.getByTestId('decision-window');
    expect(win.textContent).toContain('Sep 18');
    expect(win.textContent).toContain('Sep 20');
    vi.useRealTimers();
  });

  it('takes precedence over a pinned what-if', () => {
    render(
      <CorridorLine
        fromToken="NGNm"
        toToken="USDC"
        signals={SIGNALS}
        whatIf={pairWhatIfFor('NGNm', 'USDC', '5yr')}
        decisionWindow
      />,
    );
    expect(screen.getByTestId('decision-window')).toBeInTheDocument();
    expect(screen.queryByText('What if')).not.toBeInTheDocument();
  });

  it('← Story calls onExitDecisionWindow without opening the inspector', () => {
    const onExit = vi.fn();
    const onInspect = vi.fn();
    render(
      <CorridorLine
        fromToken="NGNm"
        toToken="USDC"
        signals={SIGNALS}
        decisionWindow
        onExitDecisionWindow={onExit}
        onInspect={onInspect}
      />,
    );
    fireEvent.click(screen.getByTestId('decision-window-back'));
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(onInspect).not.toHaveBeenCalled();
  });

  it('renders the normal corridor line when signals are gone', () => {
    render(
      <CorridorLine
        fromToken="NGNm"
        toToken="USDC"
        signals={null}
        decisionWindow
      />,
    );
    expect(screen.queryByTestId('decision-window')).not.toBeInTheDocument();
    expect(
      screen.getByText(/NGN lost ~60% to USD in 5 years/),
    ).toBeInTheDocument();
  });
});

describe('corridor return-visit lead', () => {
  const KEY = 'diversifi:last-visit:corridor:NGNm-USDm';
  const DAY = 86_400_000;

  // Node ≥22 exposes `window` without the Web Storage backend (the
  // --localstorage-file flag is not set in CI or pre-push), so the
  // snapshot tests get an in-memory surface instead of crashing.
  if (typeof window !== 'undefined' && !window.localStorage) {
    const mem = new Map<string, string>();
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => mem.get(k) ?? null,
        setItem: (k: string, v: string) => void mem.set(k, v),
        removeItem: (k: string) => void mem.delete(k),
        clear: () => mem.clear(),
      },
    });
  }

  const seed = (ageMs: number, value: unknown) =>
    window.localStorage.setItem(
      KEY,
      JSON.stringify({ value, at: Date.now() - ageMs }),
    );

  const readStored = () => JSON.parse(window.localStorage.getItem(KEY) ?? 'null');

  // Pinned: scheduled events enter the 14-day "imminent" window as the real
  // date advances, so an unpinned clock makes these assertions rot.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-01T12:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
    window.localStorage.removeItem(KEY);
  });

  it('a snapshot younger than 6h is not a return — no lead', () => {
    seed(3 * 3_600_000, { beatKeys: ['story'], imminent: [] });
    render(<CorridorLine fromToken="NGNm" toToken="USDm" />);
    expect(screen.getByTestId('corridor-line').textContent).not.toContain('Since');
  });

  it('a coming event newly within 14 days leads with the prefix', () => {
    // Pretend the snapshot predates the FOMC entering the 14-day window:
    // as of "now" for this test we fake the clock to Oct 20 (7d out).
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-10-20T12:00:00Z'));
      seed(3 * DAY, {
        beatKeys: ['story', 'coming-ng-2027-presidential', 'coming-us-fomc-2026-10', 'watch-NGNm'],
        imminent: [],
      });
      render(<CorridorLine fromToken="NGNm" toToken="USDm" onStamp={vi.fn()} />);
      const line = screen.getByTestId('corridor-line');
      expect(line).toHaveTextContent('Since 3d ago · Oct 27 🇺🇸: Fed rate decision');
      // The keepable ✦ survives — the lead beat keeps its stampId.
      expect(screen.getByRole('button', { name: 'Keep this fact as a stamp' })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('a new signal beat leads when nothing is newly imminent', () => {
    seed(3 * DAY, {
      beatKeys: ['story', 'coming-ng-2027-presidential', 'coming-us-fomc-2026-10', 'watch-NGNm'],
      imminent: [],
    });
    render(
      <CorridorLine
        fromToken="NGNm"
        toToken="USDm"
        signals={{ from: { dateLabel: 'Sep 28', text: 'CBN posted updated external reserves', timestamp: Date.now() }, to: null }}
      />,
    );
    expect(screen.getByTestId('corridor-line')).toHaveTextContent(
      'Since 3d ago · Sep 28 🇳🇬: CBN posted updated external reserves',
    );
  });

  it('prefers a newly-imminent event over a new signal', () => {
    const beats = [
      { key: 'coming-us-fomc-2026-10', text: 'Oct 27 🇺🇸: Fed rate decision (FOMC) · in 7 days', stampId: 'coming-us-fomc-2026-10' },
      { key: 'signal-NGNm', text: 'Sep 18 🇳🇬: CBN held the benchmark rate' },
    ];
    const prev = {
      value: { beatKeys: ['story', 'coming-us-fomc-2026-10'], imminent: [] },
      at: Date.now() - 3 * DAY,
    };
    const lead = corridorReturnLead(beats, prev, new Date('2026-10-20T12:00:00Z'));
    expect(lead?.stampId).toBe('coming-us-fomc-2026-10');
    expect(lead?.text).toMatch(/^Since \d+d ago · /);
    // The lead stamp id still resolves for the pair.
    expect(resolveStamps('NGNm', 'USDm', [lead!.stampId!], new Date('2026-10-20T12:00:00Z'))).toHaveLength(1);
  });

  it('nothing new → no lead, unchanged order', () => {
    const current = ['story', 'coming-ng-2027-presidential', 'coming-us-fomc-2026-10', 'watch-NGNm'];
    seed(2 * DAY, { beatKeys: current, imminent: [] });
    render(<CorridorLine fromToken="NGNm" toToken="USDm" />);
    expect(screen.getByTestId('corridor-line').textContent).not.toContain('Since');
    expect(screen.getByTestId('corridor-line')).toHaveTextContent("From Nigeria's naira");
  });

  it('the prefix appears only on the first shown beat, then rotation is plain', () => {
    vi.useRealTimers();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-01T12:00:00Z'));
    try {
      seed(3 * DAY, { beatKeys: ['story'], imminent: [] });
      render(
        <CorridorLine
          fromToken="NGNm"
          toToken="USDm"
          alive
          signals={{ from: { dateLabel: 'Sep 28', text: 'CBN posted updated external reserves', timestamp: Date.now() }, to: null }}
        />,
      );
      const line = screen.getByTestId('corridor-line');
      expect(line).toHaveTextContent('Since 3d ago · Sep 28');
      // One dwell, then the lead hands back to the plain rotation —
      // the prefix appears once, never per cycle.
      act(() => { vi.advanceTimersByTime(8000); });
      expect(line.textContent).not.toContain('Since');
      expect(line).toHaveTextContent("From Nigeria's naira");
      // And the stored snapshot now knows this signal key.
      expect(readStored().value.beatKeys).toContain('signal-NGNm');
    } finally {
      vi.useRealTimers();
    }
  });

  it('demo mode never reads or writes the corridor snapshot', () => {
    function DemoOn() {
      const { demoMode, enableDemoMode } = useDemoMode();
      useEffect(() => enableDemoMode(), [enableDemoMode]);
      if (!demoMode.isActive) return null;
      return <CorridorLine fromToken="NGNm" toToken="USDm" />;
    }
    seed(3 * DAY, { beatKeys: ['story'], imminent: [] });
    render(
      <NavigationProvider>
        <DemoModeProvider>
          <DemoOn />
        </DemoModeProvider>
      </NavigationProvider>,
    );
    const line = screen.getByTestId('corridor-line');
    expect(line.textContent).not.toContain('Since');
    // The seeded snapshot is untouched — no write happened.
    expect(readStored().value.beatKeys).toEqual(['story']);
  });
});
