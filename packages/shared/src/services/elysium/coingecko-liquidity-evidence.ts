import { hashTypedData, keccak256, stringToHex, type Address, type Hex } from 'viem';

export const ELYSIUM_EVIDENCE_DOMAIN_NAME = 'DiversiFi Elysium Liquidity Gate';
export const ELYSIUM_EVIDENCE_DOMAIN_VERSION = '1';
export const ELYSIUM_EVIDENCE_SCHEMA = 'diversifi.elysium.coingecko-liquidity-evidence.v1';

export const DEFAULT_EVIDENCE_POLICY = {
  reserveParticipationBps: 100,
  volumeParticipationBps: 200,
  maxFlowTighteningBps: 5_000,
  minH1Transactions: 20,
  minH1UniqueTraders: 5,
  maxPriceDivergenceBps: 150,
  evidenceTtlSeconds: 180,
  maxMarketDataAgeMs: 300_000,
} as const;

export type EvidencePlan = 'pro' | 'demo' | 'geckoterminal';
export type FetchLike = typeof fetch;

export interface EvidencePolicy {
  reserveParticipationBps: number;
  volumeParticipationBps: number;
  maxFlowTighteningBps: number;
  minH1Transactions: number;
  minH1UniqueTraders: number;
  maxPriceDivergenceBps: number;
  evidenceTtlSeconds: number;
  maxMarketDataAgeMs: number;
}

export interface LiquidityEvidenceTypedDataArgs {
  domain: {
    name: typeof ELYSIUM_EVIDENCE_DOMAIN_NAME;
    version: typeof ELYSIUM_EVIDENCE_DOMAIN_VERSION;
    chainId: number;
    verifyingContract: Address;
  };
  types: {
    LiquidityEvidence: [
      { name: 'mandateId'; type: 'uint256' },
      { name: 'externalCapNotional'; type: 'uint256' },
      { name: 'evidenceHash'; type: 'bytes32' },
      { name: 'observedAt'; type: 'uint64' },
      { name: 'expiresAt'; type: 'uint64' },
    ];
  };
  primaryType: 'LiquidityEvidence';
  message: {
    mandateId: bigint;
    externalCapNotional: bigint;
    evidenceHash: Hex;
    observedAt: bigint;
    expiresAt: bigint;
  };
}

export type LiquidityEvidenceSigner = (args: LiquidityEvidenceTypedDataArgs) => Promise<Hex>;

export interface AssembleLiquidityEvidenceOptions {
  network: string;
  poolQuery: string;
  coinId: string;
  mandateId: bigint | number;
  chainId: number;
  verifyingContract: Address;
  poolAddress?: string;
  apiKey?: string;
  plan?: EvidencePlan;
  policy?: Partial<EvidencePolicy>;
  fetcher?: FetchLike;
  signer?: LiquidityEvidenceSigner;
  now?: number;
}

export interface CoinGeckoEndpointUse {
  endpoint: string;
  decision: string;
}

export interface LiquidityEvidenceAssembly {
  externalCapNotional: bigint;
  evidenceHash: Hex;
  observedAt: number;
  expiresAt: number;
  signature?: Hex;
  typedData: LiquidityEvidenceTypedDataArgs;
  bundle: Record<string, unknown>;
  canonicalJson: string;
  endpoints: CoinGeckoEndpointUse[];
  decision: {
    baseCapUsdMicro: bigint;
    baseCapQuoteMicro: bigint;
    finalCapQuoteMicro: bigint;
    reserveUsdMicro: bigint | null;
    h1VolumeUsdMicro: bigint;
    sustainedHourlyVolumeUsdMicro: bigint;
    h1Transactions: number;
    h1UniqueTraders: number;
    priceDivergenceBps: number;
    flowImbalanceBps: number;
    flowTighteningBps: number;
    refusalReasons: string[];
  };
}

interface PoolSelection {
  address: string;
  name: string;
  dexId?: string;
}

const BPS = 10_000n;
const MICRO = 1_000_000n;

function assertPolicy(policy: EvidencePolicy): void {
  const bpsFields = [
    policy.reserveParticipationBps,
    policy.volumeParticipationBps,
    policy.maxFlowTighteningBps,
    policy.maxPriceDivergenceBps,
  ];
  if (bpsFields.some((value) => !Number.isInteger(value) || value < 0 || value > 10_000)) {
    throw new Error('Evidence policy bps values must be integers between 0 and 10000');
  }
  if (
    !Number.isInteger(policy.minH1Transactions) || policy.minH1Transactions < 0 ||
    !Number.isInteger(policy.minH1UniqueTraders) || policy.minH1UniqueTraders < 0 ||
    !Number.isInteger(policy.evidenceTtlSeconds) || policy.evidenceTtlSeconds <= 0 ||
    !Number.isFinite(policy.maxMarketDataAgeMs) || policy.maxMarketDataAgeMs <= 0
  ) {
    throw new Error('Invalid evidence policy');
  }
}

function expandExponent(input: string): string {
  const match = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))[eE]([+-]?\d+)$/.exec(input);
  if (!match) return input;
  const [, coefficient, exponentText] = match;
  const exponent = Number(exponentText);
  const negative = coefficient.startsWith('-');
  const unsigned = coefficient.replace(/^[+-]/, '');
  const [whole, fraction = ''] = unsigned.split('.');
  const digits = `${whole}${fraction}`.replace(/^0+(?=\d)/, '');
  const point = whole.length + exponent;
  let out: string;
  if (point <= 0) out = `0.${'0'.repeat(-point)}${digits}`;
  else if (point >= digits.length) out = `${digits}${'0'.repeat(point - digits.length)}`;
  else out = `${digits.slice(0, point)}.${digits.slice(point)}`;
  return `${negative ? '-' : ''}${out}`;
}

export function parseUsdMicro(value: unknown): bigint | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  let text = typeof value === 'number' ? String(value) : value.trim();
  if (!/^-?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text)) return null;
  if (text.startsWith('-')) return null;
  text = expandExponent(text);
  const [wholeText, fractionText = ''] = text.split('.');
  const whole = BigInt(wholeText || '0') * MICRO;
  if (!fractionText) return whole;
  const scaled = fractionText.length <= 6
    ? BigInt(fractionText.padEnd(6, '0'))
    : BigInt(fractionText.slice(0, 6));
  return whole + scaled;
}

function ratioBpsCeil(numerator: bigint, denominator: bigint): number {
  if (denominator <= 0n) return 0;
  return Number((numerator * BPS + denominator - 1n) / denominator);
}

function bigintMin(values: bigint[]): bigint {
  return values.reduce((best, value) => (value < best ? value : best));
}

function canonicalize(value: unknown): unknown {
  if (typeof value === 'bigint') return value.toString();
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, entry]) => [key, canonicalize(entry)]),
    );
  }
  return value;
}

export function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalize(value));
}

function makeBases(plan: EvidencePlan): { onchain: string; market: string; keyHeader?: string } {
  if (plan === 'pro') {
    return {
      onchain: 'https://pro-api.coingecko.com/api/v3/onchain',
      market: 'https://pro-api.coingecko.com/api/v3',
      keyHeader: 'x-cg-pro-api-key',
    };
  }
  if (plan === 'demo') {
    return {
      onchain: 'https://api.coingecko.com/api/v3/onchain',
      market: 'https://api.coingecko.com/api/v3',
      keyHeader: 'x-cg-demo-api-key',
    };
  }
  return {
    onchain: 'https://api.geckoterminal.com/api/v2',
    market: 'https://api.coingecko.com/api/v3',
  };
}

function requireObject(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`Invalid ${label}`);
  return value as Record<string, unknown>;
}

function requireArray(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`Invalid ${label}`);
  return value;
}

function integerField(value: unknown): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : 0;
}

function choosePool(searchResults: unknown, requestedAddress: string | undefined): PoolSelection {
  const rows = requireArray(requireObject(searchResults, 'pool search response').data, 'pool search results');
  if (!rows.length) throw new Error('CoinGecko pool search returned no pools');
  const normalizedRequest = requestedAddress?.toLowerCase();
  const row = rows.find((candidate) => {
    const attributes = requireObject(candidate, 'pool search result').attributes as Record<string, unknown> | undefined;
    const address = typeof attributes?.address === 'string' ? attributes.address.toLowerCase() : undefined;
    return !normalizedRequest || address === normalizedRequest;
  });
  if (!row) throw new Error(`CoinGecko pool search did not return requested pool ${requestedAddress}`);
  const attributes = requireObject(requireObject(row, 'pool search result').attributes, 'pool search attributes');
  const address = attributes.address;
  if (typeof address !== 'string' || !/^0x[a-fA-F0-9]+$/.test(address)) throw new Error('CoinGecko pool search returned an invalid pool address');
  const relationships = requireObject(row, 'pool search result').relationships as Record<string, unknown> | undefined;
  const dexData = ((relationships?.dex as Record<string, unknown> | undefined)?.data ?? {}) as Record<string, unknown>;
  return {
    address,
    name: typeof attributes.name === 'string' ? attributes.name : address,
    dexId: typeof dexData.id === 'string' ? dexData.id : undefined,
  };
}

async function fetchJson(fetcher: FetchLike, url: string, headers: Record<string, string>): Promise<unknown> {
  const response = await fetcher(url, { headers, signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error(`CoinGecko evidence source HTTP ${response.status}`);
  return response.json();
}

async function verifyNetwork(
  fetcher: FetchLike,
  onchainBase: string,
  headers: Record<string, string>,
  network: string,
): Promise<Record<string, unknown>> {
  for (let page = 1; page <= 10; page += 1) {
    const body = requireObject(await fetchJson(fetcher, `${onchainBase}/networks?page=${page}`, headers), 'network list response');
    const rows = requireArray(body.data, 'network list');
    const match = rows.find((row) => requireObject(row, 'network row').id === network);
    if (match) return requireObject(match, 'network row');
    const links = (body.links ?? {}) as Record<string, unknown>;
    if (typeof links.next !== 'string' || !links.next) break;
  }
  throw new Error(`CoinGecko does not advertise network id ${network}`);
}

export function liquidityEvidenceTypes(): LiquidityEvidenceTypedDataArgs['types'] {
  return {
    LiquidityEvidence: [
      { name: 'mandateId', type: 'uint256' },
      { name: 'externalCapNotional', type: 'uint256' },
      { name: 'evidenceHash', type: 'bytes32' },
      { name: 'observedAt', type: 'uint64' },
      { name: 'expiresAt', type: 'uint64' },
    ],
  };
}

export async function assembleCoinGeckoLiquidityEvidence(
  options: AssembleLiquidityEvidenceOptions,
): Promise<LiquidityEvidenceAssembly> {
  const now = options.now ?? Date.now();
  if (!Number.isFinite(now) || now <= 0) throw new Error('Invalid evidence assembly time');
  if (!options.network || !options.poolQuery || !options.coinId) throw new Error('network, poolQuery and coinId are required');
  if (!Number.isInteger(options.chainId) || options.chainId <= 0) throw new Error('Invalid chainId');
  const mandateId = BigInt(options.mandateId);
  if (mandateId <= 0n) throw new Error('Invalid mandateId');
  const policy: EvidencePolicy = { ...DEFAULT_EVIDENCE_POLICY, ...options.policy };
  assertPolicy(policy);

  const plan = options.plan ?? (options.apiKey ? 'pro' : 'geckoterminal');
  const bases = makeBases(plan);
  if ((plan === 'pro' || plan === 'demo') && !options.apiKey) throw new Error(`CoinGecko ${plan} evidence requires an API key`);
  const headers: Record<string, string> = {
    accept: 'application/json;version=20230203',
  };
  if (options.apiKey && bases.keyHeader) headers[bases.keyHeader] = options.apiKey;
  const fetcher = options.fetcher ?? fetch;

  const networkRow = await verifyNetwork(fetcher, bases.onchain, headers, options.network);
  const searchUrl = `${bases.onchain}/search/pools?query=${encodeURIComponent(options.poolQuery)}&network=${encodeURIComponent(options.network)}`;
  const pool = choosePool(await fetchJson(fetcher, searchUrl, headers), options.poolAddress);
  const poolUrl = `${bases.onchain}/networks/${encodeURIComponent(options.network)}/pools/${pool.address}`;
  const tradesUrl = `${poolUrl}/trades`;
  const marketUrl = `${bases.market}/coins/markets?vs_currency=usd&ids=${encodeURIComponent(options.coinId)}`;

  const [poolBody, tradesBody, marketBody] = await Promise.all([
    fetchJson(fetcher, poolUrl, headers),
    fetchJson(fetcher, tradesUrl, headers),
    fetchJson(fetcher, marketUrl, headers),
  ]);

  const poolData = requireObject(requireObject(poolBody, 'pool response').data, 'pool data');
  const attributes = requireObject(poolData.attributes, 'pool attributes');
  const transactions = requireObject(attributes.transactions ?? {}, 'pool transaction counts');
  const h1 = requireObject(transactions.h1 ?? {}, 'pool h1 transaction counts');
  const h1Transactions = integerField(h1.buys) + integerField(h1.sells);
  const h1UniqueTraders = integerField(h1.unique_traders);
  const volumes = requireObject(attributes.volume_usd ?? {}, 'pool volume');
  const h1VolumeUsdMicro = parseUsdMicro(volumes.h1) ?? 0n;
  const h6VolumeUsdMicro = parseUsdMicro(volumes.h6) ?? 0n;
  const h24VolumeUsdMicro = parseUsdMicro(volumes.h24) ?? 0n;
  const reserveUsdMicro = parseUsdMicro(attributes.reserve_in_usd);
  const poolPriceUsdMicro = parseUsdMicro(attributes.base_token_price_usd);
  const quotePriceUsdMicro = parseUsdMicro(attributes.quote_token_price_usd);
  const sustainedHourlyVolumeUsdMicro = bigintMin([h1VolumeUsdMicro, h6VolumeUsdMicro / 6n, h24VolumeUsdMicro / 24n]);

  const marketRows = requireArray(marketBody, 'coin market response');
  const market = marketRows.length ? requireObject(marketRows[0], 'coin market row') : null;
  if (!market) throw new Error(`CoinGecko coin markets returned no row for ${options.coinId}`);
  const marketPriceUsdMicro = parseUsdMicro(market.current_price);
  const marketLastUpdated = typeof market.last_updated === 'string' ? Date.parse(market.last_updated) : Number.NaN;
  if (!Number.isFinite(marketLastUpdated) || marketLastUpdated > now || now - marketLastUpdated > policy.maxMarketDataAgeMs) {
    throw new Error('CoinGecko market price is missing, stale or from the future');
  }

  const priceDivergenceBps = poolPriceUsdMicro !== null && marketPriceUsdMicro !== null && marketPriceUsdMicro > 0n
    ? ratioBpsCeil(
      poolPriceUsdMicro > marketPriceUsdMicro
        ? poolPriceUsdMicro - marketPriceUsdMicro
        : marketPriceUsdMicro - poolPriceUsdMicro,
      marketPriceUsdMicro,
    )
    : 10_001;

  const candidates: bigint[] = [];
  if (reserveUsdMicro !== null && reserveUsdMicro > 0n) {
    candidates.push(reserveUsdMicro * BigInt(policy.reserveParticipationBps) / BPS);
  }
  if (sustainedHourlyVolumeUsdMicro > 0n) {
    candidates.push(sustainedHourlyVolumeUsdMicro * BigInt(policy.volumeParticipationBps) / BPS);
  }
  const baseCapUsdMicro = candidates.length ? bigintMin(candidates) : 0n;
  const baseCapQuoteMicro = quotePriceUsdMicro !== null && quotePriceUsdMicro > 0n
    ? baseCapUsdMicro * MICRO / quotePriceUsdMicro
    : 0n;

  const tradeRows = requireArray(requireObject(tradesBody, 'trades response').data, 'trade rows');
  let buyVolume = 0n;
  let sellVolume = 0n;
  let anomalousTrades = 0;
  for (const rowValue of tradeRows) {
    const row = requireObject(rowValue, 'trade row');
    const trade = requireObject(row.attributes, 'trade attributes');
    const volume = parseUsdMicro(trade.volume_in_usd) ?? 0n;
    if (trade.kind === 'buy') buyVolume += volume;
    if (trade.kind === 'sell') sellVolume += volume;
    if (trade.is_anomalous === true) anomalousTrades += 1;
  }
  const tradeVolume = buyVolume + sellVolume;
  const flowImbalanceBps = tradeVolume > 0n
    ? ratioBpsCeil(buyVolume > sellVolume ? buyVolume - sellVolume : sellVolume - buyVolume, tradeVolume)
    : 0;
  const flowTighteningBps = Math.ceil(flowImbalanceBps * policy.maxFlowTighteningBps / 10_000);

  let finalCapQuoteMicro = baseCapQuoteMicro * BigInt(10_000 - flowTighteningBps) / BPS;
  const refusalReasons: string[] = [];
  if (quotePriceUsdMicro === null || quotePriceUsdMicro <= 0n) refusalReasons.push('missing_quote_price');
  if (priceDivergenceBps > policy.maxPriceDivergenceBps) refusalReasons.push('independent_price_divergence');
  if (h1Transactions < policy.minH1Transactions) refusalReasons.push('thin_transaction_activity');
  if (h1UniqueTraders < policy.minH1UniqueTraders) refusalReasons.push('thin_unique_traders');
  if (anomalousTrades > 0) refusalReasons.push('anomalous_trade_flow');
  if (baseCapUsdMicro === 0n) refusalReasons.push('no_external_liquidity_signal');
  if (refusalReasons.length) finalCapQuoteMicro = 0n;

  const observedAt = Math.floor(now / 1000);
  const expiresAt = observedAt + policy.evidenceTtlSeconds;
  const endpoints: CoinGeckoEndpointUse[] = [
    {
      endpoint: 'GET /onchain/networks',
      decision: `verify that ${options.network} is a supported GeckoTerminal network id`,
    },
    {
      endpoint: 'GET /onchain/search/pools',
      decision: `select the canonical ${pool.name} pool instead of trusting a pasted address`,
    },
    {
      endpoint: `GET /onchain/networks/${options.network}/pools/{address}`,
      decision: 'read pool/quote prices, reserve when present, sustained volume, transaction count and unique-trader activity for the external cap',
    },
    {
      endpoint: `GET /onchain/networks/${options.network}/pools/{address}/trades`,
      decision: 'measure recent buy/sell flow imbalance and reject anomalous trade flow',
    },
    {
      endpoint: 'GET /coins/markets',
      decision: `cross-check the pool price against the independent ${options.coinId} market price`,
    },
  ];

  const bundle: Record<string, unknown> = {
    schema: ELYSIUM_EVIDENCE_SCHEMA,
    observedAt,
    expiresAt,
    network: {
      id: options.network,
      name: (networkRow.attributes as Record<string, unknown> | undefined)?.name ?? null,
    },
    pool: {
      address: pool.address,
      name: pool.name,
      dexId: pool.dexId ?? null,
    },
    coinId: options.coinId,
    inputs: {
      reserveUsdMicro,
      h1VolumeUsdMicro,
      h6VolumeUsdMicro,
      h24VolumeUsdMicro,
      sustainedHourlyVolumeUsdMicro,
      quotePriceUsdMicro,
      h1Transactions,
      h1UniqueTraders,
      poolPriceUsdMicro,
      marketPriceUsdMicro,
      marketLastUpdated: new Date(marketLastUpdated).toISOString(),
      buyVolumeUsdMicro: buyVolume,
      sellVolumeUsdMicro: sellVolume,
      anomalousTrades,
    },
    policy,
    calculation: {
      baseCapUsdMicro,
      baseCapQuoteMicro,
      priceDivergenceBps,
      flowImbalanceBps,
      flowTighteningBps,
      finalCapQuoteMicro,
      refusalReasons,
    },
    endpoints,
  };
  const canonical = canonicalJson(bundle);
  const evidenceHash = keccak256(stringToHex(canonical));
  const typedData: LiquidityEvidenceTypedDataArgs = {
    domain: {
      name: ELYSIUM_EVIDENCE_DOMAIN_NAME,
      version: ELYSIUM_EVIDENCE_DOMAIN_VERSION,
      chainId: options.chainId,
      verifyingContract: options.verifyingContract,
    },
    types: liquidityEvidenceTypes(),
    primaryType: 'LiquidityEvidence',
    message: {
      mandateId,
      externalCapNotional: finalCapQuoteMicro,
      evidenceHash,
      observedAt: BigInt(observedAt),
      expiresAt: BigInt(expiresAt),
    },
  };
  const signature = options.signer ? await options.signer(typedData) : undefined;

  return {
    externalCapNotional: finalCapQuoteMicro,
    evidenceHash,
    observedAt,
    expiresAt,
    signature,
    typedData,
    bundle,
    canonicalJson: canonical,
    endpoints,
    decision: {
      baseCapUsdMicro,
      baseCapQuoteMicro,
      finalCapQuoteMicro,
      reserveUsdMicro,
      h1VolumeUsdMicro,
      sustainedHourlyVolumeUsdMicro,
      h1Transactions,
      h1UniqueTraders,
      priceDivergenceBps,
      flowImbalanceBps,
      flowTighteningBps,
      refusalReasons,
    },
  };
}

export function liquidityEvidenceDigest(args: LiquidityEvidenceTypedDataArgs): Hex {
  return hashTypedData(args);
}
