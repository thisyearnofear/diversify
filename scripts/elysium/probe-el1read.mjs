#!/usr/bin/env node

const RPCS = {
  testnet: 'https://testnet-rpc.elysium.kinetiq.xyz',
  mainnet: 'https://rpc.elysium.kinetiq.xyz',
};

const STATUS = '0x0000000000000000000000000000000000000e15';
const L1_BLOCK = '0x0000000000000000000000000000000000000809';
const MARK_PX = '0x0000000000000000000000000000000000000806';
const ORACLE_PX = '0x0000000000000000000000000000000000000807';
const PERP_ASSET_INFO = '0x000000000000000000000000000000000000080a';
const BBO = '0x000000000000000000000000000000000000080e';

const STATUS_SELECTOR = '200d2ed2';
const READ_COST_SELECTOR = 'f11ede47';

function usage() {
  console.log(`Usage: node scripts/elysium/probe-el1read.mjs [options]

Options:
  --rpc <url|testnet|mainnet>  Elysium RPC (default: testnet or ELYSIUM_TESTNET_RPC_URL)
  --indices <list>             Perp indexes to probe (default: 0,3,4)
  --timeout-ms <ms>            RPC timeout per request (default: 10000)
  --json                       Print machine-readable JSON only
  --require-market             Exit 2 if no markPx read succeeds
  --help                       Show this help
`);
}

function parseArgs(argv) {
  const args = {
    rpc: process.env.ELYSIUM_TESTNET_RPC_URL || RPCS.testnet,
    indices: [0, 3, 4],
    timeoutMs: 10_000,
    json: false,
    requireMarket: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      usage();
      process.exit(0);
    } else if (arg === '--rpc') {
      args.rpc = argv[++i];
    } else if (arg === '--indices') {
      args.indices = String(argv[++i] || '')
        .split(',')
        .map((part) => Number(part.trim()))
        .filter((n) => Number.isInteger(n) && n >= 0);
    } else if (arg === '--timeout-ms') {
      args.timeoutMs = Number(argv[++i]);
    } else if (arg === '--json') {
      args.json = true;
    } else if (arg === '--require-market') {
      args.requireMarket = true;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (args.rpc === 'testnet') args.rpc = process.env.ELYSIUM_TESTNET_RPC_URL || RPCS.testnet;
  if (args.rpc === 'mainnet') args.rpc = process.env.ELYSIUM_MAINNET_RPC_URL || RPCS.mainnet;
  if (!/^https?:\/\//.test(args.rpc)) throw new Error(`Invalid RPC URL: ${args.rpc}`);
  if (!args.indices.length) throw new Error('--indices produced an empty list');
  if (!Number.isFinite(args.timeoutMs) || args.timeoutMs <= 0) throw new Error('Invalid --timeout-ms');
  return args;
}

function word(value) {
  return BigInt(value).toString(16).padStart(64, '0');
}

function addressWord(address) {
  return address.replace(/^0x/, '').padStart(64, '0');
}

function strip0x(hex) {
  return hex.startsWith('0x') ? hex.slice(2) : hex;
}

function words(hex) {
  const raw = strip0x(hex || '0x');
  const out = [];
  for (let i = 0; i + 64 <= raw.length; i += 64) out.push(BigInt(`0x${raw.slice(i, i + 64)}`));
  return out;
}

function displayBigInt(value) {
  return value <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(value) : value.toString();
}

function decodeHexQuantity(value) {
  if (typeof value !== 'string' || !/^0x[0-9a-fA-F]+$/.test(value)) return null;
  return displayBigInt(BigInt(value));
}

async function rpcCall(rpcUrl, method, params, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(rpcUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      signal: controller.signal,
    });
    const body = await response.json();
    if (body.error) return { ok: false, error: body.error };
    return { ok: true, result: body.result };
  } catch (error) {
    return { ok: false, error: { message: error instanceof Error ? error.message : String(error) } };
  } finally {
    clearTimeout(timer);
  }
}

async function ethCall(rpcUrl, to, data, timeoutMs) {
  const response = await rpcCall(rpcUrl, 'eth_call', [{ to, data }, 'latest'], timeoutMs);
  if (!response.ok) return response;
  return { ok: true, result: response.result };
}

function errorMessage(result) {
  return result.error?.message || JSON.stringify(result.error);
}

function decodeStatus(hex) {
  const fields = [
    'statusCode',
    'reason',
    'since',
    'coreHeight',
    'coreTimeMs',
    'blocksSincePin',
    'coreAgeMs',
    'epoch',
  ];
  const values = words(hex);
  return Object.fromEntries(fields.map((field, index) => [field, displayBigInt(values[index] ?? 0n)]));
}

function decodeUints(hex) {
  return words(hex).map(displayBigInt);
}

async function probeMarketRead(rpcUrl, timeoutMs, index) {
  const input = `0x${word(index)}`;
  const markPx = await ethCall(rpcUrl, MARK_PX, input, timeoutMs);
  const oraclePx = await ethCall(rpcUrl, ORACLE_PX, input, timeoutMs);
  const perpAssetInfo = await ethCall(rpcUrl, PERP_ASSET_INFO, input, timeoutMs);
  const bbo = await ethCall(rpcUrl, BBO, input, timeoutMs);
  return {
    index,
    markPx: markPx.ok ? { ok: true, raw: decodeUints(markPx.result)[0] ?? null } : { ok: false, error: errorMessage(markPx) },
    oraclePx: oraclePx.ok ? { ok: true, raw: decodeUints(oraclePx.result)[0] ?? null } : { ok: false, error: errorMessage(oraclePx) },
    perpAssetInfo: perpAssetInfo.ok ? { ok: true, rawHex: perpAssetInfo.result } : { ok: false, error: errorMessage(perpAssetInfo) },
    bbo: bbo.ok ? { ok: true, raw: decodeUints(bbo.result) } : { ok: false, error: errorMessage(bbo) },
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const chainId = await rpcCall(args.rpc, 'eth_chainId', [], args.timeoutMs);
  const blockNumber = await rpcCall(args.rpc, 'eth_blockNumber', [], args.timeoutMs);
  const status = await ethCall(args.rpc, STATUS, `0x${STATUS_SELECTOR}`, args.timeoutMs);
  const l1BlockNumber = await ethCall(args.rpc, L1_BLOCK, '0x', args.timeoutMs);

  const readCostInput = `0x${READ_COST_SELECTOR}${addressWord(MARK_PX)}${word(32)}${word(32)}`;
  const markReadCost = await ethCall(args.rpc, STATUS, readCostInput, args.timeoutMs);

  const markets = [];
  for (const index of args.indices) {
    markets.push(await probeMarketRead(args.rpc, args.timeoutMs, index));
  }

  const report = {
    probedAt: new Date().toISOString(),
    rpcUrl: args.rpc,
    chainId: chainId.ok
      ? decodeHexQuantity(chainId.result) ?? { error: 'missing or invalid eth_chainId result' }
      : { error: errorMessage(chainId) },
    elysiumBlockNumber: blockNumber.ok
      ? decodeHexQuantity(blockNumber.result) ?? { error: 'missing or invalid eth_blockNumber result' }
      : { error: errorMessage(blockNumber) },
    status: status.ok && status.result !== '0x'
      ? decodeStatus(status.result)
      : { ok: false, error: status.ok ? 'empty response' : errorMessage(status) },
    l1BlockNumber: l1BlockNumber.ok && l1BlockNumber.result !== '0x'
      ? decodeUints(l1BlockNumber.result)[0]
      : { ok: false, error: l1BlockNumber.ok ? 'empty response' : errorMessage(l1BlockNumber) },
    markReadCost: markReadCost.ok && markReadCost.result !== '0x'
      ? decodeUints(markReadCost.result)
      : { ok: false, error: markReadCost.ok ? 'empty response' : errorMessage(markReadCost) },
    markets,
  };

  const successfulMarkReads = markets.filter((market) => market.markPx.ok).length;
  report.summary = {
    marketIndexesProbed: markets.length,
    successfulMarkReads,
    marketDataAvailable: successfulMarkReads > 0,
  };

  if (args.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`Elysium EL1Read probe — ${report.probedAt}`);
    console.log(`rpc: ${args.rpc}`);
    console.log(`chainId: ${report.chainId}`);
    console.log(`elysiumBlockNumber: ${report.elysiumBlockNumber}`);
    console.log(`status: ${JSON.stringify(report.status)}`);
    console.log(`l1BlockNumber: ${JSON.stringify(report.l1BlockNumber)}`);
    console.log(`markReadCost[gas, calldata]: ${JSON.stringify(report.markReadCost)}`);
    for (const market of markets) {
      console.log(`perp ${market.index}:`);
      for (const key of ['markPx', 'oraclePx', 'perpAssetInfo', 'bbo']) {
        const value = market[key];
        console.log(`  ${key}: ${value.ok ? JSON.stringify(value) : `unavailable — ${value.error}`}`);
      }
    }
    console.log(`marketDataAvailable: ${report.summary.marketDataAvailable}`);
  }

  if (args.requireMarket && successfulMarkReads === 0) process.exit(2);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
