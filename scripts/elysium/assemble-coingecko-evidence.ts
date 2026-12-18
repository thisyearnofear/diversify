/**
 * Assemble CoinGecko/GeckoTerminal liquidity evidence for an Elysium mandate.
 *
 * Defaults to the keyless GeckoTerminal mirror so the decision path can be
 * rehearsed without a key. Set COINGECKO_API_KEY and pass --plan pro or demo
 * for keyed CoinGecko API evidence. Pass --sign with ELYSIUM_EVIDENCE_SIGNER_KEY
 * set to produce the EIP-712 signature expected by ElysiumLiquidityGate.
 *
 * Example:
 *   npx tsx scripts/elysium/assemble-coingecko-evidence.ts \
 *     --mandate-id 1 --chain-id 99801 \
 *     --contract 0x1111111111111111111111111111111111111111
 */

import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { privateKeyToAccount } from 'viem/accounts';
import type { Hex } from 'viem';
import {
  assembleCoinGeckoLiquidityEvidence,
  type EvidencePlan,
} from '@diversifi/shared/src/services/elysium/coingecko-liquidity-evidence';

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function hasFlag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

function requiredArg(name: string): string {
  const value = arg(name);
  if (!value || value.startsWith('--')) throw new Error(`Missing --${name}`);
  return value;
}

function jsonSafe(value: unknown): unknown {
  if (typeof value === 'bigint') return value.toString();
  if (Array.isArray(value)) return value.map(jsonSafe);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, entry]) => [key, jsonSafe(entry)]));
  }
  return value;
}

async function main() {
  const contract = requiredArg('contract');
  if (!/^0x[a-fA-F0-9]{40}$/.test(contract)) throw new Error('--contract must be a 20-byte EVM address');
  const mandateId = requiredArg('mandate-id');
  if (!/^\d+$/.test(mandateId) || BigInt(mandateId) <= 0n) throw new Error('--mandate-id must be a positive integer');
  const chainId = Number(arg('chain-id') ?? '99801');
  if (!Number.isInteger(chainId) || chainId <= 0) throw new Error('--chain-id must be a positive integer');
  const planText = arg('plan');
  if (planText && !['pro', 'demo', 'geckoterminal'].includes(planText)) {
    throw new Error('--plan must be pro, demo or geckoterminal');
  }
  const plan = planText as EvidencePlan | undefined;

  const shouldSign = hasFlag('sign');
  const signerKey = process.env.ELYSIUM_EVIDENCE_SIGNER_KEY;
  if (shouldSign && (!signerKey || !/^0x[0-9a-fA-F]{64}$/.test(signerKey))) {
    throw new Error('--sign requires ELYSIUM_EVIDENCE_SIGNER_KEY as a 32-byte hex private key');
  }
  const account = shouldSign ? privateKeyToAccount(signerKey as Hex) : undefined;

  const evidence = await assembleCoinGeckoLiquidityEvidence({
    network: arg('network') ?? 'hyperliquid',
    poolQuery: arg('pool-query') ?? 'HYPE USDC',
    poolAddress: arg('pool-address') ?? '0x13ba5fea7078ab3798fbce53b4d0721c',
    coinId: arg('coin-id') ?? 'hyperliquid',
    mandateId: BigInt(mandateId),
    chainId,
    verifyingContract: contract as `0x${string}`,
    apiKey: process.env.COINGECKO_API_KEY,
    plan,
    signer: account ? (typedData) => account.signTypedData(typedData) : undefined,
  });

  const payload = jsonSafe({
    generatedAt: new Date().toISOString(),
    input: {
      network: arg('network') ?? 'hyperliquid',
      poolQuery: arg('pool-query') ?? 'HYPE USDC',
      poolAddress: arg('pool-address') ?? '0x13ba5fea7078ab3798fbce53b4d0721c',
      coinId: arg('coin-id') ?? 'hyperliquid',
      mandateId,
      chainId,
      contract,
      plan: plan ?? (process.env.COINGECKO_API_KEY ? 'pro' : 'geckoterminal'),
      signed: Boolean(evidence.signature),
      signer: account?.address ?? null,
    },
    externalCapNotional: evidence.externalCapNotional,
    evidenceHash: evidence.evidenceHash,
    observedAt: evidence.observedAt,
    expiresAt: evidence.expiresAt,
    signature: evidence.signature ?? null,
    typedData: evidence.typedData,
    decision: evidence.decision,
    endpoints: evidence.endpoints,
    canonicalJson: evidence.canonicalJson,
    bundle: evidence.bundle,
  });

  const text = `${JSON.stringify(payload, null, 2)}\n`;
  const out = arg('out');
  if (out) {
    await mkdir(dirname(out), { recursive: true });
    await writeFile(out, text);
    console.log(JSON.stringify({
      out,
      externalCapNotional: evidence.externalCapNotional.toString(),
      evidenceHash: evidence.evidenceHash,
      refusalReasons: evidence.decision.refusalReasons,
      signed: Boolean(evidence.signature),
    }, null, 2));
  } else {
    process.stdout.write(text);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
