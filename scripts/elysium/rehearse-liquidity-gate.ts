import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  encodeFunctionData,
  formatEther,
  http,
  parseAbi,
  parseEventLogs,
  type AccessList,
  type Address,
  type Hex,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { assembleCoinGeckoLiquidityEvidence } from '@diversifi/shared/src/services/elysium/coingecko-liquidity-evidence';
import {
  accessListIntrinsicGas,
  elysiumLiquidityGateReads,
  encodeDeclaredEl1Reads,
} from '@diversifi/shared/src/services/elysium/el1read-access-list';

const GATE_ABI = parseAbi([
  'function createMandate(address evidenceSigner,uint32 asset,uint8 side,uint256 maxNotional,uint256 minNotional,uint64 expiresAt,uint16 maxSpreadBps,uint16 maxPriceDeviationBps,uint16 maxSlippageBps) returns (uint256 mandateId)',
  'function evaluateMandate(uint256 mandateId,uint256 externalCapNotional,bytes32 evidenceHash,uint64 evidenceObservedAt,uint64 evidenceExpiresAt,bytes evidenceSignature,uint64 expectedEpoch,uint64 maxCoreAgeMs,uint64 deadline) returns ((bool approved,uint256 approvedNotional,uint256 externalCapNotional,uint256 depthCapNotional,bytes32 evidenceHash,uint64 evidenceObservedAt,uint64 evidenceExpiresAt,bytes32 decisionHash,uint64 coreHeight,uint64 coreTimeMs,uint64 epoch,uint64 mark,uint64 oracle,uint64 bid,uint64 ask,uint256 spreadBps,uint256 priceDeviationBps,uint256 expectedSlippageBps,uint64 bookLevelsRead,uint64 bookPagesRead,uint64 bookLevelsAvailable) decision)',
  'function mandates(uint256 mandateId) view returns (address owner,address evidenceSigner,uint32 asset,uint8 side,uint256 maxNotional,uint256 minNotional,uint64 expiresAt,uint16 maxSpreadBps,uint16 maxPriceDeviationBps,uint16 maxSlippageBps,bool active)',
  'event MandateCreated(uint256 indexed mandateId,address indexed owner,address indexed evidenceSigner,uint32 asset,uint8 side,uint256 maxNotional,uint256 minNotional,uint64 expiresAt,uint16 maxSpreadBps,uint16 maxPriceDeviationBps,uint16 maxSlippageBps)',
  'event DecisionCommitted(uint256 indexed decisionId,uint256 indexed mandateId,address indexed caller,bool approved,uint256 approvedNotional,uint256 externalCapNotional,uint256 depthCapNotional,bytes32 evidenceHash,uint64 evidenceObservedAt,uint64 evidenceExpiresAt,bytes32 decisionHash,uint64 coreHeight,uint64 coreTimeMs,uint64 epoch,uint64 mark,uint64 oracle,uint64 bid,uint64 ask,uint256 spreadBps,uint256 priceDeviationBps,uint256 expectedSlippageBps,uint64 bookLevelsRead,uint64 bookPagesRead,uint64 bookLevelsAvailable)',
]);

const HEALTH_ABI = parseAbi([
  'function status() view returns (uint8 statusCode,uint8 reason,uint64 since,uint64 coreHeight,uint64 coreTimeMs,uint64 blocksSincePin,uint64 coreAgeMs,uint64 epoch)',
]);

const EL1_HEALTH = '0x0000000000000000000000000000000000000e15' as Address;

let activeArtifact: Record<string, unknown> | null = null;
let activeOut: string | null = null;
let activeRpcUrl = '';

async function persistActiveArtifact(): Promise<void> {
  if (!activeArtifact || !activeOut) return;
  await mkdir(dirname(activeOut), { recursive: true });
  await writeFile(activeOut, `${JSON.stringify(jsonSafe(activeArtifact), null, 2)}
`);
}

interface MandateView {
  owner: Address;
  evidenceSigner: Address;
  asset: number;
  side: number;
  maxNotional: bigint;
  minNotional: bigint;
  expiresAt: bigint;
  maxSpreadBps: number;
  maxPriceDeviationBps: number;
  maxSlippageBps: number;
  active: boolean;
}

interface HealthView {
  statusCode: number;
  reason: number;
  since: bigint;
  coreHeight: bigint;
  coreTimeMs: bigint;
  blocksSincePin: bigint;
  coreAgeMs: bigint;
  epoch: bigint;
}

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function hasFlag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

function integerArg(name: string, fallback: number): number {
  const value = arg(name);
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0) throw new Error(`--${name} must be a nonnegative integer`);
  return parsed;
}

function bigintArg(name: string, fallback: bigint): bigint {
  const value = arg(name);
  if (value === undefined) return fallback;
  if (!/^\d+$/.test(value)) throw new Error(`--${name} must be a nonnegative integer`);
  return BigInt(value);
}

function keyAccount(envName: string) {
  const value = process.env[envName];
  if (!value || !/^0x[0-9a-fA-F]{64}$/.test(value)) throw new Error(`${envName} must be a 32-byte hex private key`);
  return privateKeyToAccount(value as Hex);
}

function rpcHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return 'invalid-url';
  }
}

function sanitizeRpcText(text: string, rpcUrl: string): string {
  return text.split(rpcUrl).join('<rpc-url>');
}

function jsonSafe(value: unknown): unknown {
  if (typeof value === 'bigint') return value.toString();
  if (Array.isArray(value)) return value.map(jsonSafe);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, entry]) => [key, jsonSafe(entry)]));
  }
  return value;
}

function addressArg(name: string, envName?: string): Address {
  const value = arg(name) ?? (envName ? process.env[envName] : undefined);
  if (!value) throw new Error(`Missing --${name}${envName ? ` or ${envName}` : ''}`);
  if (!/^0x[a-fA-F0-9]{40}$/.test(value)) throw new Error(`--${name} must be a 20-byte EVM address`);
  return value as Address;
}

function normalizeMandate(value: unknown): MandateView {
  const row = value as readonly unknown[];
  return {
    owner: row[0] as Address,
    evidenceSigner: row[1] as Address,
    asset: Number(row[2]),
    side: Number(row[3]),
    maxNotional: row[4] as bigint,
    minNotional: row[5] as bigint,
    expiresAt: row[6] as bigint,
    maxSpreadBps: Number(row[7]),
    maxPriceDeviationBps: Number(row[8]),
    maxSlippageBps: Number(row[9]),
    active: Boolean(row[10]),
  };
}

function normalizeHealth(value: unknown): HealthView {
  const row = value as readonly unknown[];
  return {
    statusCode: Number(row[0]),
    reason: Number(row[1]),
    since: row[2] as bigint,
    coreHeight: row[3] as bigint,
    coreTimeMs: row[4] as bigint,
    blocksSincePin: row[5] as bigint,
    coreAgeMs: row[6] as bigint,
    epoch: row[7] as bigint,
  };
}

function defaultAsset(chainId: number): number {
  if (chainId === 99_801) return 135;
  if (chainId === 99_901) return 159;
  return 0;
}

function usage() {
  console.log(`Usage: pnpm rehearse-elysium-gate -- --gate <address> (--mandate-id <id> | --create-mandate) [options]

Options:
  --gate <address>              Deployed ElysiumLiquidityGate (or ELYSIUM_GATE_ADDRESS)
  --mandate-id <id>             Existing mandate id
  --create-mandate              Explicitly create a mandate (a separate chain write)
  --broadcast                   Broadcast the evaluation after successful simulation
  --chain-id <id>               99801 testnet (default) or 99901 mainnet
  --asset <index>               HyperCore perp index (default: HYPE 135 testnet, 159 mainnet)
  --allow-evidence-asset-mismatch  Permit non-HYPE asset with HYPE evidence (not recommended)
  --side <buy|sell>             Mandate side (default: buy)
  --max-notional <micro>        Quote-token micro-unit mandate cap (default: 100000000)
  --min-notional <micro>        Quote-token micro-unit minimum (default: 1000000)
  --max-spread-bps <bps>        Default 50
  --max-price-deviation-bps <bps>  Default 100
  --max-slippage-bps <bps>      Default 50
  --expires-in <seconds>        New mandate lifetime (default: 3600)
  --deadline-seconds <seconds>  Evaluation deadline (default: 120)
  --max-core-age-ms <ms>        Snapshot freshness bound (default: 1000)
  --rpc-url <url>               Override the network RPC
  --out <path>                  Artifact path (default: .perch/elysium/rehearsal-*.json)
  --help                        Show this help

Required env: PRIVATE_KEY (mandate owner/caller) and ELYSIUM_EVIDENCE_SIGNER_KEY.
`);
}

async function main() {
  if (hasFlag('help')) {
    usage();
    return;
  }
  const gate = addressArg('gate', 'ELYSIUM_GATE_ADDRESS');
  const chainId = integerArg('chain-id', 99_801);
  if (![99_801, 99_901].includes(chainId)) throw new Error('--chain-id must be 99801 or 99901');
  const asset = integerArg('asset', defaultAsset(chainId));
  if (asset !== defaultAsset(chainId) && !hasFlag('allow-evidence-asset-mismatch')) {
    throw new Error('The built-in evidence is HYPE-specific; pass the environment HYPE asset default or --allow-evidence-asset-mismatch');
  }
  const sideText = arg('side') ?? 'buy';
  if (!['buy', 'sell'].includes(sideText)) throw new Error('--side must be buy or sell');
  const side = sideText === 'buy' ? 0 : 1;
  const maxNotional = bigintArg('max-notional', 100_000_000n);
  const minNotional = bigintArg('min-notional', 1_000_000n);
  const maxSpreadBps = integerArg('max-spread-bps', 50);
  const maxPriceDeviationBps = integerArg('max-price-deviation-bps', 100);
  const maxSlippageBps = integerArg('max-slippage-bps', 50);
  const expiresInSeconds = integerArg('expires-in', 3_600);
  const deadlineSeconds = integerArg('deadline-seconds', 120);
  const maxCoreAgeMs = integerArg('max-core-age-ms', 1_000);
  const broadcast = hasFlag('broadcast');
  const forceCreateMandate = hasFlag('create-mandate');
  const rpcUrl = arg('rpc-url') ?? process.env[chainId === 99_801 ? 'ELYSIUM_TESTNET_RPC_URL' : 'ELYSIUM_MAINNET_RPC_URL'] ??
    (chainId === 99_801 ? 'https://testnet-rpc.elysium.kinetiq.xyz' : 'https://rpc.elysium.kinetiq.xyz');

  const owner = keyAccount('PRIVATE_KEY');
  const evidenceSigner = keyAccount('ELYSIUM_EVIDENCE_SIGNER_KEY');
  const chain = defineChain({
    id: chainId,
    name: chainId === 99_801 ? 'Elysium Testnet' : 'Elysium',
    nativeCurrency: { name: 'HYPE', symbol: 'HYPE', decimals: 18 },
    rpcUrls: { default: { http: [rpcUrl] } },
    testnet: chainId === 99_801,
  });
  const publicClient = createPublicClient({ chain, transport: http(rpcUrl, { timeout: 20_000 }) });
  const walletClient = createWalletClient({ chain, account: owner, transport: http(rpcUrl, { timeout: 20_000 }) });

  const remoteChainId = await publicClient.getChainId();
  if (remoteChainId !== chainId) throw new Error(`RPC chain id ${remoteChainId} does not match --chain-id ${chainId}`);
  const code = await publicClient.getBytecode({ address: gate });
  if (!code || code === '0x') throw new Error(`No gate bytecode at ${gate}`);

  const out = arg('out') ?? `.perch/elysium/rehearsal-${chainId}-${Date.now()}.json`;
  const artifact: Record<string, unknown> = {
    schema: 'diversifi.elysium.liquidity-gate-rehearsal.v1',
    startedAt: new Date().toISOString(),
    chainId,
    rpcEndpointHost: rpcHost(rpcUrl),
    gate,
    owner: owner.address,
    evidenceSigner: evidenceSigner.address,
    asset,
    side: sideText,
    broadcast,
    positivePrecompileProof: false,
  };
  activeArtifact = artifact;
  activeOut = out;
  activeRpcUrl = rpcUrl;

  const mandateIdText = arg('mandate-id');
  if (mandateIdText !== undefined && !/^\d+$/.test(mandateIdText)) throw new Error('--mandate-id must be a nonnegative integer');
  let mandateId = mandateIdText === undefined ? 0n : BigInt(mandateIdText);
  if (mandateId === 0n && !forceCreateMandate) {
    throw new Error('Pass --mandate-id or explicitly pass --create-mandate; creating a mandate is a separate chain write');
  }
  let mandateTxHash: Hex | undefined;
  if (forceCreateMandate) {
    const expiresAt = BigInt(Math.floor(Date.now() / 1000) + expiresInSeconds);
    const hash = await walletClient.writeContract({
      address: gate,
      abi: GATE_ABI,
      functionName: 'createMandate',
      args: [
        evidenceSigner.address,
        asset,
        side,
        maxNotional,
        minNotional,
        expiresAt,
        maxSpreadBps,
        maxPriceDeviationBps,
        maxSlippageBps,
      ],
      account: owner,
      chain,
    });
    artifact.mandateTxHash = hash;
    const receipt = await publicClient.waitForTransactionReceipt({ hash, timeout: 30_000 });
    if (receipt.status !== 'success') throw new Error(`createMandate transaction reverted: ${hash}`);
    const events = parseEventLogs({ abi: GATE_ABI, logs: receipt.logs, eventName: 'MandateCreated' });
    const created = events[0]?.args.mandateId;
    if (!created) throw new Error('createMandate receipt did not contain MandateCreated');
    mandateId = created;
    mandateTxHash = hash;
    artifact.mandateGasUsed = receipt.gasUsed;
  }
  artifact.mandateId = mandateId;

  const mandate = normalizeMandate(await publicClient.readContract({
    address: gate,
    abi: GATE_ABI,
    functionName: 'mandates',
    args: [mandateId],
  }));
  artifact.mandate = mandate;
  if (mandate.owner.toLowerCase() !== owner.address.toLowerCase()) throw new Error('PRIVATE_KEY account is not the mandate owner');
  if (mandate.evidenceSigner.toLowerCase() !== evidenceSigner.address.toLowerCase()) {
    throw new Error(`Mandate evidence signer is ${mandate.evidenceSigner}, not ${evidenceSigner.address}`);
  }
  if (!mandate.active) throw new Error('Mandate is inactive');
  if (mandate.asset !== asset || mandate.side !== side) {
    throw new Error(`Mandate asset/side ${mandate.asset}/${mandate.side} does not match requested ${asset}/${side}`);
  }

  const evidence = await assembleCoinGeckoLiquidityEvidence({
    network: 'hyperliquid',
    poolQuery: 'HYPE USDC',
    poolAddress: '0x13ba5fea7078ab3798fbce53b4d0721c',
    coinId: 'hyperliquid',
    mandateId,
    chainId,
    verifyingContract: gate,
    apiKey: process.env.COINGECKO_API_KEY,
    signer: (typedData) => evidenceSigner.signTypedData(typedData),
  });
  if (!evidence.signature) throw new Error('Evidence signer did not produce a signature');
  artifact.evidence = {
    externalCapNotional: evidence.externalCapNotional,
    evidenceHash: evidence.evidenceHash,
    signature: evidence.signature,
    typedData: evidence.typedData,
    observedAt: evidence.observedAt,
    expiresAt: evidence.expiresAt,
    decision: evidence.decision,
    endpoints: evidence.endpoints,
    canonicalJson: evidence.canonicalJson,
    bundle: evidence.bundle,
  };

  const health = normalizeHealth(await publicClient.readContract({
    address: EL1_HEALTH,
    abi: HEALTH_ABI,
    functionName: 'status',
  }));
  artifact.health = health;

  const deadline = BigInt(Math.floor(Date.now() / 1000) + deadlineSeconds);
  const evaluateArgs = [
    mandateId,
    evidence.externalCapNotional,
    evidence.evidenceHash,
    BigInt(evidence.observedAt),
    BigInt(evidence.expiresAt),
    evidence.signature,
    health.epoch,
    BigInt(maxCoreAgeMs),
    deadline,
  ] as const;
  const data = encodeFunctionData({ abi: GATE_ABI, functionName: 'evaluateMandate', args: evaluateArgs });

  let simulation: unknown;
  try {
    const simulated = await publicClient.simulateContract({
      address: gate,
      abi: GATE_ABI,
      functionName: 'evaluateMandate',
      args: evaluateArgs,
      account: owner,
    });
    simulation = simulated.result;
    artifact.simulation = simulation;
  } catch (error) {
    artifact.simulationError = sanitizeRpcText(error instanceof Error ? error.message : String(error), rpcUrl);
  }

  const requesterCode = await publicClient.getBytecode({ address: owner.address });
  artifact.requesterHasCode = Boolean(requesterCode && requesterCode !== '0x');
  if (artifact.requesterHasCode) {
    artifact.heavyReadSenderWarning = 'EL1Read heavy-tier transactions require a plain EOA sender with no code or EIP-7702 delegation';
  }

  const reads = elysiumLiquidityGateReads(asset, sideText as 'buy' | 'sell');
  const accessList: AccessList = encodeDeclaredEl1Reads(reads);
  const declaredSlots = accessList.reduce((total, entry) => total + entry.storageKeys.length, 0);
  artifact.accessList = {
    mode: 'offline-maximum-seven-pages',
    distinctReads: reads.length,
    tuples: accessList.length,
    slots: declaredSlots,
    intrinsicGas: accessListIntrinsicGas(accessList),
    entries: accessList,
  };

  if (simulation) {
    try {
      const discovered = await publicClient.request({
        method: 'eth_createAccessList',
        params: [{ from: owner.address, to: gate, data }, 'latest'],
      } as never) as { accessList?: AccessList; error?: string };
      if (discovered.error) throw new Error(discovered.error);
      const declaredKeys = new Set(accessList.flatMap((entry) => entry.storageKeys.map((key) => `${entry.address.toLowerCase()}:${key.toLowerCase()}`)));
      const discoveredKeys = (discovered.accessList ?? []).flatMap((entry) => entry.storageKeys.map((key) => `${entry.address.toLowerCase()}:${key.toLowerCase()}`));
      artifact.accessList = {
        ...(artifact.accessList as Record<string, unknown>),
        discovered: discovered.accessList ?? [],
        discoveredSlots: discoveredKeys.length,
        discoveredReadsCoveredByOfflineList: discoveredKeys.every((key) => declaredKeys.has(key)),
      };
    } catch (error) {
      artifact.accessList = {
        ...(artifact.accessList as Record<string, unknown>),
        discoveryError: sanitizeRpcText(error instanceof Error ? error.message : String(error), rpcUrl),
      };
    }
  }

  if (!simulation) {
    artifact.completedAt = new Date().toISOString();
    artifact.result = 'simulation-failed-no-transaction-sent';
  } else {
    const estimatedGas = await publicClient.estimateGas({
      account: owner.address,
      to: gate,
      data,
      accessList,
    });
    artifact.estimatedGas = estimatedGas;
    if (!broadcast) {
      artifact.result = 'simulated-only-no-transaction-sent';
    } else {
      const gas = estimatedGas + estimatedGas / 5n;
      const hash = await walletClient.sendTransaction({
        account: owner,
        chain,
        to: gate,
        data,
        accessList,
        gas,
      });
      artifact.evaluationTxHash = hash;
      const receipt = await publicClient.waitForTransactionReceipt({ hash, timeout: 30_000 });
      artifact.evaluationReceipt = {
        status: receipt.status,
        gasUsed: receipt.gasUsed,
        effectiveGasPrice: receipt.effectiveGasPrice,
        feeHype: formatEther(receipt.gasUsed * receipt.effectiveGasPrice),
        blockNumber: receipt.blockNumber,
      };
      const events = parseEventLogs({ abi: GATE_ABI, logs: receipt.logs, eventName: 'DecisionCommitted' });
      artifact.decisionEvent = events[0]?.args ?? null;
      artifact.result = receipt.status === 'success' ? 'evaluation-transaction-success' : 'evaluation-transaction-reverted';
      artifact.positivePrecompileProof = receipt.status === 'success';
    }
  }
  artifact.completedAt = new Date().toISOString();

  await persistActiveArtifact();
  console.log(JSON.stringify(jsonSafe({
    out,
    result: artifact.result,
    mandateId,
    mandateTxHash: mandateTxHash ?? null,
    evaluationTxHash: artifact.evaluationTxHash ?? null,
    positivePrecompileProof: artifact.positivePrecompileProof,
    simulationError: artifact.simulationError ?? null,
    evidenceRefusals: evidence.decision.refusalReasons,
  }), null, 2));
  if (artifact.simulationError) process.exitCode = 2;
}

main().catch(async (error) => {
  const message = error instanceof Error ? error.message : String(error);
  if (activeArtifact && activeOut) {
    activeArtifact.fatalError = sanitizeRpcText(message, activeRpcUrl);
    activeArtifact.completedAt = new Date().toISOString();
    activeArtifact.result = 'fatal-error-before-completion';
    try {
      await persistActiveArtifact();
      console.error(JSON.stringify({ out: activeOut, fatalError: activeArtifact.fatalError }, null, 2));
    } catch {
      console.error(message);
    }
  } else {
    console.error(message);
  }
  process.exit(1);
});
