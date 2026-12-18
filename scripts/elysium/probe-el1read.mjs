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
const L2_BOOK = '0x00000000000000000000000000000000000008f0';
const L2_BOOK_INFO = '0x00000000000000000000000000000000000008f1';
const ARB_SYS = '0x0000000000000000000000000000000000000064';
const ARB_OWNER_PUBLIC = '0x000000000000000000000000000000000000006b';

const STATUS_SELECTOR = '200d2ed2';
const READ_COST_SELECTOR = 'f11ede47';
const ARBOS_VERSION_SELECTOR = '051038f2';
const SCHEDULED_UPGRADE_SELECTOR = '81ef944c';

function usage() {
  console.log(`Usage: node scripts/elysium/probe-el1read.mjs [options]

Options:
  --rpc <url|testnet|mainnet>  Elysium RPC (default: testnet or ELYSIUM_TESTNET_RPC_URL)
  --indices <list>             Perp indexes to probe (default: 0,3,4,135)
  --timeout-ms <ms>            RPC timeout per request (default: 10000)
  --json                       Print machine-readable JSON only
  --require-market             Exit 2 if no markPx read succeeds
  --help                       Show this help
`);
}

function parseArgs(argv) {
  const args = {
    rpc: process.env.ELYSIUM_TESTNET_RPC_URL || RPCS.testnet,
    indices: [0, 3, 4, 135],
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

function byteLength(hex) {
  return strip0x(hex || '0x').length / 2;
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

function rpcEndpointHost(rpcUrl) {
  try {
    return new URL(rpcUrl).host;
  } catch {
    return 'invalid-url';
  }
}

function unifiedPerpAsset(perp) {
  return perp < 10_000 ? perp : 100_000 + perp;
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

function failure(error) {
  return { ok: false, error };
}

function fixedUintRead(response, expectedBytes) {
  if (!response.ok) return failure(errorMessage(response));
  const bytes = byteLength(response.result);
  if (bytes !== expectedBytes) return failure(`empty or unexpected response (${bytes} bytes, expected ${expectedBytes})`);
  return { ok: true, raw: decodeUints(response.result)[0] ?? null };
}

function dynamicReadResult(response, minBytes, maxBytes) {
  if (!response.ok) return failure(errorMessage(response));
  const bytes = byteLength(response.result);
  if (bytes < minBytes || bytes > maxBytes) {
    return failure(`empty or unexpected response (${bytes} bytes, expected ${minBytes}..${maxBytes})`);
  }
  return { ok: true, bytes, rawHex: response.result };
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
  const unifiedInput = `0x${word(unifiedPerpAsset(index))}`;
  const firstBookPageInput = `0x${word(unifiedPerpAsset(index))}${word(0)}${word(0)}`;

  const markPx = fixedUintRead(await ethCall(rpcUrl, MARK_PX, input, timeoutMs), 32);
  const oraclePx = fixedUintRead(await ethCall(rpcUrl, ORACLE_PX, input, timeoutMs), 32);
  const perpAssetInfo = dynamicReadResult(await ethCall(rpcUrl, PERP_ASSET_INFO, input, timeoutMs), 64, 512);
  const bboResponse = dynamicReadResult(await ethCall(rpcUrl, BBO, unifiedInput, timeoutMs), 64, 64);
  const bbo = bboResponse.ok
    ? { ok: true, raw: decodeUints(bboResponse.rawHex).slice(0, 2) }
    : bboResponse;
  const bookInfoResponse = dynamicReadResult(await ethCall(rpcUrl, L2_BOOK_INFO, unifiedInput, timeoutMs), 128, 128);
  const l2BookInfo = bookInfoResponse.ok
    ? { ok: true, raw: decodeUints(bookInfoResponse.rawHex) }
    : bookInfoResponse;
  const firstBidPageResponse = dynamicReadResult(await ethCall(rpcUrl, L2_BOOK, firstBookPageInput, timeoutMs), 64, 64 + 20 * 96);
  const firstBidPage = firstBidPageResponse.ok
    ? { ok: true, bytes: firstBidPageResponse.bytes, levelCount: Number(words(firstBidPageResponse.rawHex)[1] ?? 0n) }
    : firstBidPageResponse;

  return {
    index,
    unifiedAssetId: unifiedPerpAsset(index),
    markPx,
    oraclePx,
    perpAssetInfo,
    bbo,
    l2BookInfo,
    firstBidPage,
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const chainId = await rpcCall(args.rpc, 'eth_chainId', [], args.timeoutMs);
  const blockNumber = await rpcCall(args.rpc, 'eth_blockNumber', [], args.timeoutMs);
  const status = await ethCall(args.rpc, STATUS, `0x${STATUS_SELECTOR}`, args.timeoutMs);
  const l1BlockNumber = await ethCall(args.rpc, L1_BLOCK, '0x', args.timeoutMs);
  const arbOsVersion = await ethCall(args.rpc, ARB_SYS, `0x${ARBOS_VERSION_SELECTOR}`, args.timeoutMs);
  const scheduledUpgrade = await ethCall(args.rpc, ARB_OWNER_PUBLIC, `0x${SCHEDULED_UPGRADE_SELECTOR}`, args.timeoutMs);

  const readCostInput = `0x${READ_COST_SELECTOR}${addressWord(MARK_PX)}${word(32)}${word(32)}`;
  const markReadCost = await ethCall(args.rpc, STATUS, readCostInput, args.timeoutMs);

  const markets = [];
  for (const index of args.indices) {
    markets.push(await probeMarketRead(args.rpc, args.timeoutMs, index));
  }

  const report = {
    probedAt: new Date().toISOString(),
    rpcEndpointHost: rpcEndpointHost(args.rpc),
    chainId: chainId.ok
      ? decodeHexQuantity(chainId.result) ?? { error: 'missing or invalid eth_chainId result' }
      : { error: errorMessage(chainId) },
    elysiumBlockNumber: blockNumber.ok
      ? decodeHexQuantity(blockNumber.result) ?? { error: 'missing or invalid eth_blockNumber result' }
      : { error: errorMessage(blockNumber) },
    status: status.ok && byteLength(status.result) === 256
      ? decodeStatus(status.result)
      : { ok: false, error: status.ok ? `empty or unexpected response (${byteLength(status.result)} bytes)` : errorMessage(status) },
    l1BlockNumber: fixedUintRead(l1BlockNumber, 32),
    arbOsVersion: arbOsVersion.ok && byteLength(arbOsVersion.result) === 32
      ? decodeUints(arbOsVersion.result)[0]
      : { ok: false, error: arbOsVersion.ok ? `empty or unexpected response (${byteLength(arbOsVersion.result)} bytes)` : errorMessage(arbOsVersion) },
    scheduledUpgrade: scheduledUpgrade.ok && byteLength(scheduledUpgrade.result) === 64
      ? decodeUints(scheduledUpgrade.result)
      : { ok: false, error: scheduledUpgrade.ok ? `empty or unexpected response (${byteLength(scheduledUpgrade.result)} bytes)` : errorMessage(scheduledUpgrade) },
    markReadCost: markReadCost.ok && byteLength(markReadCost.result) === 64
      ? decodeUints(markReadCost.result)
      : { ok: false, error: markReadCost.ok ? `empty or unexpected response (${byteLength(markReadCost.result)} bytes)` : errorMessage(markReadCost) },
    markets,
  };

  const successfulMarkReads = markets.filter((market) => market.markPx.ok).length;
  const controlPlaneActive = byteLength(status.ok ? status.result : '0x') === 256 && Array.isArray(report.markReadCost);
  report.summary = {
    controlPlaneActive,
    marketIndexesProbed: markets.length,
    successfulMarkReads,
    marketDataAvailable: successfulMarkReads > 0,
    scheduledUpgrade: Array.isArray(report.scheduledUpgrade) ? report.scheduledUpgrade : null,
  };

  if (args.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`Elysium EL1Read probe — ${report.probedAt}`);
    console.log(`rpc endpoint host: ${report.rpcEndpointHost}`);
    console.log(`chainId: ${report.chainId}`);
    console.log(`elysiumBlockNumber: ${report.elysiumBlockNumber}`);
    console.log(`arbOsVersion(raw): ${JSON.stringify(report.arbOsVersion)}`);
    console.log(`scheduledUpgrade[version,timestamp]: ${JSON.stringify(report.scheduledUpgrade)}`);
    console.log(`status: ${JSON.stringify(report.status)}`);
    console.log(`l1BlockNumber: ${JSON.stringify(report.l1BlockNumber)}`);
    console.log(`markReadCost[gas, calldata]: ${JSON.stringify(report.markReadCost)}`);
    for (const market of markets) {
      console.log(`perp ${market.index} (unified asset ${market.unifiedAssetId}):`);
      for (const key of ['markPx', 'oraclePx', 'perpAssetInfo', 'bbo', 'l2BookInfo', 'firstBidPage']) {
        const value = market[key];
        console.log(`  ${key}: ${value.ok ? JSON.stringify(value) : `unavailable — ${value.error}`}`);
      }
    }
    console.log(`controlPlaneActive: ${report.summary.controlPlaneActive}`);
    console.log(`marketDataAvailable: ${report.summary.marketDataAvailable}`);
  }

  if (args.requireMarket && successfulMarkReads === 0) process.exit(2);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
