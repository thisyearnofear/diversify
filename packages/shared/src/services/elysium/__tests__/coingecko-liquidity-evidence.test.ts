import { describe, expect, it, vi } from 'vitest';
import { hashTypedData, keccak256, recoverAddress, stringToHex, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import {
  assembleCoinGeckoLiquidityEvidence,
  canonicalJson,
  parseUsdMicro,
  type AssembleLiquidityEvidenceOptions,
} from '../coingecko-liquidity-evidence';

const NOW = Date.parse('2026-12-18T20:00:00.000Z');
const POOL = '0x13ba5fea7078ab3798fbce53b4d0721c';
const CONTRACT = '0x1111111111111111111111111111111111111111' as const;
const MICRO = 1_000_000n;

function poolAttributes(overrides: Record<string, unknown> = {}) {
  return {
    base_token_price_usd: '65.0',
    quote_token_price_usd: '1.0',
    address: POOL,
    name: 'HYPE / USDC',
    reserve_in_usd: null,
    volume_usd: { h1: '1000000', h6: '6000000', h24: '24000000' },
    transactions: {
      h1: { buys: 100, sells: 80, unique_traders: 30 },
    },
    ...overrides,
  };
}

function trade(kind: 'buy' | 'sell', volume: string, anomalous = false) {
  return {
    type: 'trade',
    attributes: {
      kind,
      volume_in_usd: volume,
      is_anomalous: anomalous,
    },
  };
}

function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

interface FixtureOverrides {
  pool?: Record<string, unknown>;
  trades?: unknown[];
  marketPrice?: number | string;
  searchEmpty?: boolean;
  networkMissing?: boolean;
}

function mockEvidenceFetch(overrides: FixtureOverrides = {}) {
  const calls: Array<{ url: string; headers: Record<string, string> }> = [];
  const fetcher = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const text = String(url);
    calls.push({ url: text, headers: (init?.headers ?? {}) as Record<string, string> });
    if (text.includes('/networks?')) {
      return response({
        data: overrides.networkMissing ? [] : [{ id: 'hyperliquid', type: 'network', attributes: { name: 'Hyperliquid' } }],
        links: { next: null },
      });
    }
    if (text.includes('/search/pools')) {
      return response({
        data: overrides.searchEmpty ? [] : [{
          id: `hyperliquid_${POOL}`,
          type: 'pool',
          attributes: { address: POOL, name: 'HYPE / USDC' },
          relationships: { dex: { data: { id: 'hyperliquid', type: 'dex' } } },
        }],
      });
    }
    if (text.endsWith('/trades')) {
      return response({ data: overrides.trades ?? [trade('buy', '55000'), trade('sell', '45000')] });
    }
    if (text.includes(`/pools/${POOL}`)) {
      return response({
        data: {
          id: `hyperliquid_${POOL}`,
          type: 'pool',
          attributes: poolAttributes(overrides.pool),
        },
      });
    }
    if (text.includes('/coins/markets')) {
      return response([{ current_price: overrides.marketPrice ?? 65, last_updated: new Date(NOW - 30_000).toISOString() }]);
    }
    return response({ error: `unexpected ${text}` }, 404);
  }) as typeof fetch;
  return { fetcher, calls };
}

function optionsFor(fetcher: typeof fetch, overrides: Partial<AssembleLiquidityEvidenceOptions> = {}): AssembleLiquidityEvidenceOptions {
  return {
    network: 'hyperliquid',
    poolQuery: 'HYPE USDC',
    poolAddress: POOL,
    coinId: 'hyperliquid',
    mandateId: 1,
    chainId: 99801,
    verifyingContract: CONTRACT,
    fetcher,
    now: NOW,
    ...overrides,
  };
}

describe('parseUsdMicro', () => {
  it('parses decimal strings and exponents conservatively to micro units', () => {
    expect(parseUsdMicro('1')).toBe(MICRO);
    expect(parseUsdMicro('1.000001')).toBe(1_000_001n);
    expect(parseUsdMicro('1.0000019')).toBe(1_000_001n);
    expect(parseUsdMicro('1e6')).toBe(1_000_000n * MICRO);
    expect(parseUsdMicro(null)).toBeNull();
    expect(parseUsdMicro('-1')).toBeNull();
  });
});

describe('canonicalJson', () => {
  it('sorts object keys and serializes bigint values deterministically', () => {
    expect(canonicalJson({ z: 1n, b: { d: 2, c: 3 }, a: [2n, 1] })).toBe(
      '{"a":["2",1],"b":{"c":3,"d":2},"z":"1"}',
    );
  });
});

describe('assembleCoinGeckoLiquidityEvidence', () => {
  it('assembles a normal-market cap, canonical hash and recoverable mandate signature', async () => {
    const { fetcher, calls } = mockEvidenceFetch();
    const account = privateKeyToAccount(keccak256(stringToHex('elysium evidence test signer')));
    const evidence = await assembleCoinGeckoLiquidityEvidence(optionsFor(fetcher, {
      signer: (args) => account.signTypedData(args),
    }));

    expect(evidence.decision.baseCapUsdMicro).toBe(20_000n * MICRO);
    expect(evidence.decision.flowImbalanceBps).toBe(1000);
    expect(evidence.decision.flowTighteningBps).toBe(500);
    expect(evidence.externalCapNotional).toBe(19_000n * MICRO);
    expect(evidence.decision.refusalReasons).toEqual([]);
    expect(evidence.observedAt).toBe(Math.floor(NOW / 1000));
    expect(evidence.expiresAt).toBe(evidence.observedAt + 180);
    expect(evidence.evidenceHash).toMatch(/^0x[0-9a-f]{64}$/);
    expect(evidence.signature).toMatch(/^0x[0-9a-f]{130}$/i);

    const digest = hashTypedData(evidence.typedData);
    const recovered = await recoverAddress({ hash: digest, signature: evidence.signature as Hex });
    expect(recovered.toLowerCase()).toBe(account.address.toLowerCase());
    expect(evidence.endpoints.map((entry) => entry.endpoint)).toEqual([
      'GET /onchain/networks',
      'GET /onchain/search/pools',
      'GET /onchain/networks/hyperliquid/pools/{address}',
      'GET /onchain/networks/hyperliquid/pools/{address}/trades',
      'GET /coins/markets',
    ]);
    expect(calls.some((call) => call.url.includes('/search/pools?query=HYPE%20USDC&network=hyperliquid'))).toBe(true);
  });

  it('reduces the cap for one-sided recent flow', async () => {
    const { fetcher } = mockEvidenceFetch({ trades: [trade('buy', '100000')] });
    const evidence = await assembleCoinGeckoLiquidityEvidence(optionsFor(fetcher));

    expect(evidence.decision.flowImbalanceBps).toBe(10_000);
    expect(evidence.decision.flowTighteningBps).toBe(5_000);
    expect(evidence.externalCapNotional).toBe(10_000n * MICRO);
    expect(evidence.decision.refusalReasons).toEqual([]);
  });


  it('uses sustained hourly volume so a one-hour volume spike cannot loosen the cap', async () => {
    const { fetcher } = mockEvidenceFetch({
      pool: { volume_usd: { h1: '10000000', h6: '600000', h24: '1200000' } },
      trades: [trade('buy', '50000'), trade('sell', '50000')],
    });
    const evidence = await assembleCoinGeckoLiquidityEvidence(optionsFor(fetcher));

    expect(evidence.decision.h1VolumeUsdMicro).toBe(10_000_000n * MICRO);
    expect(evidence.decision.sustainedHourlyVolumeUsdMicro).toBe(50_000n * MICRO);
    expect(evidence.externalCapNotional).toBe(1_000n * MICRO);
  });

  it('converts the USD liquidity cap into quote-token units and fails closed without a quote price', async () => {
    const converted = mockEvidenceFetch({
      pool: { quote_token_price_usd: '0.5' },
      trades: [trade('buy', '50000'), trade('sell', '50000')],
    });
    const convertedEvidence = await assembleCoinGeckoLiquidityEvidence(optionsFor(converted.fetcher));
    expect(convertedEvidence.decision.baseCapUsdMicro).toBe(20_000n * MICRO);
    expect(convertedEvidence.externalCapNotional).toBe(40_000n * MICRO);

    const missing = mockEvidenceFetch({ pool: { quote_token_price_usd: null } });
    const missingEvidence = await assembleCoinGeckoLiquidityEvidence(optionsFor(missing.fetcher));
    expect(missingEvidence.externalCapNotional).toBe(0n);
    expect(missingEvidence.decision.refusalReasons).toContain('missing_quote_price');
  });

  it('uses reserve liquidity as the binding cap when it is tighter than volume', async () => {
    const { fetcher } = mockEvidenceFetch({
      pool: { reserve_in_usd: '1000000' },
      trades: [trade('buy', '50000'), trade('sell', '50000')],
    });
    const evidence = await assembleCoinGeckoLiquidityEvidence(optionsFor(fetcher));

    expect(evidence.decision.baseCapUsdMicro).toBe(10_000n * MICRO);
    expect(evidence.externalCapNotional).toBe(10_000n * MICRO);
  });

  it('fails closed when activity is thin', async () => {
    const { fetcher } = mockEvidenceFetch({
      pool: {
        transactions: { h1: { buys: 2, sells: 1, unique_traders: 1 } },
      },
    });
    const evidence = await assembleCoinGeckoLiquidityEvidence(optionsFor(fetcher));

    expect(evidence.externalCapNotional).toBe(0n);
    expect(evidence.decision.refusalReasons).toEqual(
      expect.arrayContaining(['thin_transaction_activity', 'thin_unique_traders']),
    );
  });

  it('fails closed when pool and independent market prices diverge', async () => {
    const { fetcher } = mockEvidenceFetch({ marketPrice: 60 });
    const evidence = await assembleCoinGeckoLiquidityEvidence(optionsFor(fetcher));

    expect(evidence.decision.priceDivergenceBps).toBeGreaterThan(150);
    expect(evidence.externalCapNotional).toBe(0n);
    expect(evidence.decision.refusalReasons).toContain('independent_price_divergence');
  });

  it('fails closed on anomalous flow or missing liquidity signal', async () => {
    const anomalous = mockEvidenceFetch({ trades: [trade('buy', '1000', true)] });
    const anomalousEvidence = await assembleCoinGeckoLiquidityEvidence(optionsFor(anomalous.fetcher));
    expect(anomalousEvidence.externalCapNotional).toBe(0n);
    expect(anomalousEvidence.decision.refusalReasons).toContain('anomalous_trade_flow');

    const noLiquidity = mockEvidenceFetch({ pool: { volume_usd: { h1: '0' }, reserve_in_usd: null } });
    const emptyEvidence = await assembleCoinGeckoLiquidityEvidence(optionsFor(noLiquidity.fetcher));
    expect(emptyEvidence.externalCapNotional).toBe(0n);
    expect(emptyEvidence.decision.refusalReasons).toContain('no_external_liquidity_signal');
  });

  it('rejects missing pools, unsupported networks and stale market data', async () => {
    const noPool = mockEvidenceFetch({ searchEmpty: true });
    await expect(assembleCoinGeckoLiquidityEvidence(optionsFor(noPool.fetcher))).rejects.toThrow('no pools');

    const noNetwork = mockEvidenceFetch({ networkMissing: true });
    await expect(assembleCoinGeckoLiquidityEvidence(optionsFor(noNetwork.fetcher))).rejects.toThrow('network id');

    const stale = mockEvidenceFetch();
    const staleMarketFetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const text = String(url);
      if (text.includes('/coins/markets')) {
        return response([{ current_price: 65, last_updated: new Date(NOW - 301_000).toISOString() }]);
      }
      return stale.fetcher(url, init);
    }) as typeof fetch;
    await expect(assembleCoinGeckoLiquidityEvidence(optionsFor(staleMarketFetch))).rejects.toThrow('stale');
  });

  it('uses keyed CoinGecko bases without leaking the key into evidence', async () => {
    const { fetcher, calls } = mockEvidenceFetch();
    const evidence = await assembleCoinGeckoLiquidityEvidence(optionsFor(fetcher, {
      plan: 'pro',
      apiKey: 'test-coingecko-key',
    }));

    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every((call) => call.headers['x-cg-pro-api-key'] === 'test-coingecko-key')).toBe(true);
    expect(calls.some((call) => call.url.startsWith('https://pro-api.coingecko.com/api/v3/onchain/networks'))).toBe(true);
    expect(evidence.canonicalJson).not.toContain('test-coingecko-key');
  });
});
