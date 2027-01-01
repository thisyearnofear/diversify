import { NETWORKS } from '../../../config';
import { getChainCapabilities, WALLET_ADDABLE_CHAIN_IDS } from '../../../config/chain-capabilities';

export interface AddEthereumChainParameter {
  chainId: string;
  chainName: string;
  nativeCurrency: { name: string; symbol: string; decimals: number };
  rpcUrls: string[];
  blockExplorerUrls: string[];
}

// Wallet-addable chains — one table: config/chain-capabilities.ts.
export const SUPPORTED_CHAIN_IDS: readonly number[] = WALLET_ADDABLE_CHAIN_IDS;

// Default chain selection is environment-sensitive for onboarding/test-drive.
// - Farcaster Mini App: prefer Celo mainnet
// - Otherwise: prefer Arbitrum One mainnet
export function getDefaultChainId(opts?: { isFarcaster?: boolean }): number {
  if (opts?.isFarcaster) return NETWORKS.CELO_MAINNET.chainId;
  return NETWORKS.ARBITRUM_ONE.chainId;
}

// Back-compat: keep a constant export, but DO NOT use it for onboarding defaults.
// (Some non-onboarding flows may still import it.)
export const DEFAULT_CHAIN_ID = NETWORKS.ARBITRUM_ONE.chainId;

export function isSupportedChainId(chainId: number): boolean {
  return getChainCapabilities(chainId).walletAddable;
}

export function getAddChainParameter(targetChainId: number): AddEthereumChainParameter {
  if (targetChainId === NETWORKS.CELO_SEPOLIA.chainId) {
    return {
      chainId: toHexChainId(NETWORKS.CELO_SEPOLIA.chainId),
      chainName: NETWORKS.CELO_SEPOLIA.name,
      nativeCurrency: { name: 'CELO', symbol: 'CELO', decimals: 18 },
      rpcUrls: [NETWORKS.CELO_SEPOLIA.rpcUrl],
      blockExplorerUrls: [NETWORKS.CELO_SEPOLIA.explorerUrl],
    };
  }

  if (targetChainId === NETWORKS.ARC_TESTNET.chainId) {
    return {
      chainId: '0x4cef52',
      chainName: 'Arc Testnet',
      // Arc's native gas asset is USDC (18-decimal native accounting; the
      // ERC-20 interface at 0x3600… is 6 decimals).
      nativeCurrency: { name: 'USDC', symbol: 'USDC', decimals: 18 },
      rpcUrls: [NETWORKS.ARC_TESTNET.rpcUrl],
      blockExplorerUrls: [NETWORKS.ARC_TESTNET.explorerUrl],
    };
  }

  // Arc mainnet (5042) — settlement rail only. Included here so the x402
  // transfer-fallback path can add the chain when needed; it is deliberately
  // NOT in SUPPORTED_CHAIN_IDS (not a user savings/execution venue).
  if (targetChainId === NETWORKS.ARC_MAINNET.chainId) {
    return {
      chainId: toHexChainId(NETWORKS.ARC_MAINNET.chainId),
      chainName: NETWORKS.ARC_MAINNET.name,
      nativeCurrency: { name: 'USDC', symbol: 'USDC', decimals: 18 },
      rpcUrls: [NETWORKS.ARC_MAINNET.rpcUrl],
      blockExplorerUrls: [NETWORKS.ARC_MAINNET.explorerUrl],
    };
  }

  if (targetChainId === NETWORKS.ARBITRUM_ONE.chainId) {
    return {
      chainId: '0xa4b1',
      chainName: 'Arbitrum One',
      nativeCurrency: { name: 'ETH', symbol: 'ETH', decimals: 18 },
      rpcUrls: [NETWORKS.ARBITRUM_ONE.rpcUrl],
      blockExplorerUrls: [NETWORKS.ARBITRUM_ONE.explorerUrl],
    };
  }

  if (targetChainId === NETWORKS.ARBITRUM_SEPOLIA.chainId) {
    return {
      chainId: toHexChainId(NETWORKS.ARBITRUM_SEPOLIA.chainId),
      chainName: NETWORKS.ARBITRUM_SEPOLIA.name,
      nativeCurrency: { name: 'ETH', symbol: 'ETH', decimals: 18 },
      rpcUrls: [NETWORKS.ARBITRUM_SEPOLIA.rpcUrl],
      blockExplorerUrls: [NETWORKS.ARBITRUM_SEPOLIA.explorerUrl],
    };
  }

  if (targetChainId === NETWORKS.RH_TESTNET.chainId) {
    return {
      chainId: `0x${NETWORKS.RH_TESTNET.chainId.toString(16)}`,
      chainName: 'Robinhood Chain Testnet',
      nativeCurrency: { name: 'ETH', symbol: 'ETH', decimals: 18 },
      rpcUrls: [NETWORKS.RH_TESTNET.rpcUrl],
      blockExplorerUrls: [NETWORKS.RH_TESTNET.explorerUrl],
    };
  }

  if (targetChainId === NETWORKS.RH_MAINNET.chainId) {
    return {
      chainId: `0x${NETWORKS.RH_MAINNET.chainId.toString(16)}`,
      chainName: 'Robinhood Chain',
      nativeCurrency: { name: 'ETH', symbol: 'ETH', decimals: 18 },
      rpcUrls: [NETWORKS.RH_MAINNET.rpcUrl],
      blockExplorerUrls: [NETWORKS.RH_MAINNET.explorerUrl],
    };
  }

  if (targetChainId === NETWORKS.HASHKEY_MAINNET.chainId) {
    return {
      chainId: `0x${NETWORKS.HASHKEY_MAINNET.chainId.toString(16)}`,
      chainName: 'HashKey Chain',
      nativeCurrency: { name: 'HSK', symbol: 'HSK', decimals: 18 },
      rpcUrls: [NETWORKS.HASHKEY_MAINNET.rpcUrl],
      blockExplorerUrls: [NETWORKS.HASHKEY_MAINNET.explorerUrl],
    };
  }

  if (targetChainId === NETWORKS.HASHKEY_TESTNET.chainId) {
    return {
      chainId: `0x${NETWORKS.HASHKEY_TESTNET.chainId.toString(16)}`,
      chainName: 'HashKey Testnet',
      nativeCurrency: { name: 'HSK', symbol: 'HSK', decimals: 18 },
      rpcUrls: [NETWORKS.HASHKEY_TESTNET.rpcUrl],
      blockExplorerUrls: [NETWORKS.HASHKEY_TESTNET.explorerUrl],
    };
  }

  if (targetChainId === NETWORKS.METIS_ANDROMEDA.chainId) {
    return {
      chainId: toHexChainId(NETWORKS.METIS_ANDROMEDA.chainId),
      chainName: 'Metis Andromeda',
      nativeCurrency: { name: 'METIS', symbol: 'METIS', decimals: 18 },
      rpcUrls: [NETWORKS.METIS_ANDROMEDA.rpcUrl],
      blockExplorerUrls: [NETWORKS.METIS_ANDROMEDA.explorerUrl],
    };
  }

  return {
    chainId: '0xa4ec',
    chainName: 'Celo',
    nativeCurrency: { name: 'CELO', symbol: 'CELO', decimals: 18 },
    rpcUrls: [NETWORKS.CELO_MAINNET.rpcUrl],
    blockExplorerUrls: [NETWORKS.CELO_MAINNET.explorerUrl],
  };
}

export function toHexChainId(chainId: number): string {
  return `0x${chainId.toString(16)}`;
}
