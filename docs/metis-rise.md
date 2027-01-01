# Metis Rise — DiversiFi on Metis Andromeda

Status: building. Application target: February 2027 ranking cycle (applications
submitted in January 2027; user-activity indexing starts 2027-02-01).

## Program facts (researched 2026-12-31)

- Metis Rise is a monthly builder program: up to $1,500/month split across the
  top 3 qualifying projects ($800 / $450 / $250), paid in METIS or stablecoins.
- Ranking: valid monthly active users (80%) + METIS gas consumption (20%).
- Rules in force from 2027-01-01 (the tightened bar):
  - ≥ 25 valid users / month
  - each counted user: active on ≥ 2 separate calendar days, AND
    ≥ 5 qualifying transactions OR ≥ $5 settled volume (m.USDC, m.USDT, METIS)
  - users must transact from wallets they control (self-custodial or
    user-owned embedded/passkey). Server/project-controlled wallets excluded.
  - deployer-funded wallets, self-transfers, circular loops don't count.
- What is measured: user transactions, settled volume, gas burn on **Metis
  Andromeda mainnet (chain 1088)**. Framework/host agnostic; dual-chain
  architectures explicitly allowed (identity elsewhere, execution on Metis).
- One Top-3 slot per builder per month.
- Contracts must be verified on the Andromeda explorer.
- Application form responses are editable after submission.
- Application: https://www.metis.io/rise (Google Form).

## Chain facts (verified on-chain 2026-12-31)

- Chain ID 1088, gas token METIS (ERC-20 interface
  `0xDeadDeAddeAddEAddeadDEaDDEAdDeaDDeAD0000`, 18 decimals).
- m.USDC `0xEA32A96608495e54156Ae48931A7c20f0dcc1a21` (6 decimals, symbol `m.USDC`)
- m.USDT `0xbB06DCA3AE6887fAbF931640f67cab3e3a16F4dC` (6 decimals, symbol `m.USDT`)
- WETH `0x420000000000000000000000000000000000000A`
- RPC `https://andromeda.metis.io/?owner=1088`, explorer
  `https://andromeda-explorer.metis.io` (Blockscout).
- Fees: simple transfer ≈ 0.0006 METIS (~$0.001); RecommendationLedger deploy
  measured 1,315,601 gas ≈ 0.0377 METIS at ~28.7 gwei.
- LiFi routes live on Metis (verified with a real m.USDC→m.USDT quote via the
  SushiSwap aggregator through `LiFiSwapStrategy.getEstimate`); DefiLlama
  serves `metis:`-prefixed prices for m.USDC/METIS at high confidence.

## Integration surface (what was wired)

- `packages/shared/src/config/index.ts` — `NETWORKS.METIS_ANDROMEDA`,
  `METIS_ANDROMEDA_TOKENS` address map, token metadata + fallback rates,
  `NETWORK_TOKENS[1088]`, LiFi-only strategy scores for 1088.
- `config/chain-capabilities.ts` — token map + wallet-addable + swap-executable.
- `modules/wallet/core/chains.ts` — `wallet_addEthereumChain` parameters.
- `services/swap/chain-detection.service.ts` — `isMetis`.
- `services/swap/strategies/lifi-swap.strategy.ts` — same-chain Metis swaps.
- `services/swap/lifi-config.ts` — viem `metis` chain registered.
- `services/recommendation-ledger.service.ts` — ledger registry entry,
  env `METIS_ANDROMEDA_LEDGER_CONTRACT` + `METIS_RPC_URL`.
- `utils/api-services.ts` — DefiLlama `metis` prefix, CoinGecko/Paprika METIS ids.
- `foundry.toml` — `metis_andromeda` rpc endpoint (`${METIS_RPC_URL}`).

## Deployment

Deployer: `0x64074397C0243Bcdd68CE37F42DdefA3be8a7f22` (same key family as the
other-chain ledger deployments).

```bash
export METIS_RPC_URL="https://andromeda.metis.io/?owner=1088"
source .env.local   # PRIVATE_KEY
forge script scripts/DeployRecommendationLedger.s.sol \
  --rpc-url metis_andromeda --broadcast
# then verify on Blockscout (see below) and set in the web env:
#   METIS_ANDROMEDA_LEDGER_CONTRACT=0x...
```

Contract verification on Blockscout: `forge verify-contract <addr>
contracts/RecommendationLedger.sol:RecommendationLedger --chain-id 1088
--verifier blockscout --verifier-url https://andromeda-explorer.metis.io/api/`
(or flatten + verify via the explorer UI). Verification is a program
requirement.

## Product logic for qualifying users (the honest path)

Server-signed ledger writes do NOT count — users must sign from their own
wallets. What counts, in product-priority order:

1. **User-signed protection actions originating on Metis.** A Metis user's
   holdings are m.USDC/m.USDT/METIS/WETH — all USD-or-crypto exposed. The
   Guardian's diversification answer is cross-chain by nature (Mento regional
   stables live on Celo, RWAs on Arbitrum). The one-tap protection action is a
   LiFi bridge-swap *from* Metis — the user transaction, the settled m.USDC
   volume and the gas burn all land on Andromeda. This is the core loop.
2. **Same-chain rebalancing** between m.USDC / m.USDT / METIS / WETH via LiFi
   (SushiSwap liquidity) — thinner, but real for volatility management.
3. **x402 paid intelligence** settling in m.USDC on Andromeda (the Arc-rail
   pattern) — agent callers AND end users paying for deep analysis. Settled
   volume counts when the payer is a user-controlled wallet.
4. **Ledger anchoring stays server-signed** as on other chains — it is
   evidence, not counted user activity. Don't represent it as user activity
   in any program reporting.

## Open work before February indexing

- [ ] Deploy + verify RecommendationLedger; set `METIS_ANDROMEDA_LEDGER_CONTRACT`
- [ ] Web-app validation pass: chain switching, risk reading for Metis
      holdings, plan generation with cross-chain legs from Metis
- [ ] x402 m.USDC settlement on Andromeda for paid endpoints (optional Phase C)
- [ ] Submit/refresh the application with verified contract addresses
- [ ] January: user growth — the contest is traction, not deployment.
      25 valid users with 5+ tx or $5 each across 2+ days is the bar.

## Application status (submitted 2027-01-01)

- Google Form application SUBMITTED for the February 2027 ranking cycle (signed in as papaandthejimjams@gmail.com; copy of responses emailed).
- Edit-response link (needed to add contract addresses after deployment):
  https://docs.google.com/forms/u/0/d/e/1FAIpQLSdvn5euq-YFKF_sWAnnAUsBZp06W5vZcbOEG3GApFswaWDM7g/viewform?usp=form_confirm&edit2=2_ABaOnufI9eWOmRjsOv0BHqc2ce-kRlOIoTDld-WzCc7BcKAolxcFJNKA5oGklRlfoQ
- Submitted with an honest in-progress note for contract addresses (deployment paused pending product reframe per market research, see docs/research/metis-rise-market/).
- Submitted answers: name papa, telegram papajams, category DeFi, framework Custom MCP, rewards+deployer wallet 0x64074397C0243Bcdd68CE37F42DdefA3be8a7f22, Privy embedded-wallet answer for custody.
- DEPLOYMENT PAUSED 2027-01-01: market research (docs/research/metis-rise-market/) showed (a) Metis chain TVL down 97% with ~395 daily active addresses and an unresolved bridge-minting reconciliation incident, (b) the diversified-currency-basket thesis contradicted by demand evidence. Decision: fix product positioning first; Metis deployment is a cheap option to resume later, not a strategy.
