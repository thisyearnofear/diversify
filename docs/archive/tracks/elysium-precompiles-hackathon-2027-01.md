# Elysium Precompiles Hackathon 2027-01 — track note

> **Status: active preparation — entry intended, not yet submitted.**
> **Event material — not part of the core doc set.**
> Source: https://taikai.network/kinetiq/hackathons/ElysiumPrecompilesHackathon
> (checked 2026-12-18).
>
> Per the house rules, this lives in `archive/`; it must not leak a hackathon
> narrative into `guardian.md`, `product.md`, or `plan.md`. If build-window work
> becomes product work, `plan.md` names the bounded task in product terms.

---

## The program

The **Elysium Precompiles Hackathon**, organized by Kinetiq, runs its build
window from **21 January through 4 February 2027**. Submissions are due
**4 February 2027 at 11:59pm ET**.

Facts visible at preparation time:

- Every project must enter at least one sponsor bounty.
- The same project may enter several bounties and the main track, but each
  builder/team may enter only one project.
- Main-track entry requires deployment on Elysium testnet or mainnet,
  demonstration of precompile use, and the main-track checklist.
- Main-track prizes are substantially larger than the visible sponsor bounty,
  so the project shape must optimize for the main track first.
- Only the **CoinGecko bounty** was visible when this note was written. TAIKAI
  says the complete sponsor lineup will be posted by build start, so this plan
  must be re-checked before implementation freezes.

The visible CoinGecko bounty asks for a DeFi protocol where CoinGecko data
makes a product decision — for example sizing a rebalance using pool liquidity,
flagging a risky launch, or pausing lending after independent price checks. Its
submission requirements include a working demo, a video of at most three
minutes, a short writeup, a list of every endpoint used and the decision each
endpoint powers, and explicit naming of the CoinGecko bounty. Deployment is
optional for that bounty but not for the main track.

## Decision

DiversiFi is the portfolio candidate. Enter it as:

1. **Elysium main track**, and
2. **CoinGecko bounty**.

The wedge is:

## **Guardian mandates that refuse bad liquidity**

Not another AI trader. Not another generic vault. The product claim stays the
same as the core product: the user sets bounded rules, the Guardian operates
inside them, and every decision is explainable and verifiable. Elysium makes
one missing part contract-enforceable: the liquidity and price conditions under
which a bounded action is allowed to exist at all.

## The narrow demo

One mandate, one asset, one decision path:

1. The user defines a bounded hedge/rebalance mandate: asset, maximum notional,
   expiry, maximum slippage, and the Guardian evidence signer.
2. Off-chain Guardian evidence assembly queries CoinGecko for independent pool
   liquidity, volume/flow, and price context. Thin or abnormal liquidity lowers
   the external cap or blocks the action.
3. An Elysium contract reads HyperCore market state through EL1Read **in the
   same transaction** as the decision: freshness/status first, then mark/oracle
   and book depth or expected-slippage inputs. The on-chain read clamps the
   action again.
4. The contract emits the decision and evidence commitment: approved size or
   explicit refusal, the external cap, the HyperCore cap, the pin/height data,
   and the evidence hash.
5. The UI compares a normal market with a thin/stressed market:
   input → independent evidence → on-chain clamp → changed size or refusal.
6. Execution is a separate layer. Prefer real execution if a safe venue is
   verified, but do not make an undocumented writer interface the critical path.

## Proposed contract boundary

The new Elysium component should be narrow and non-custodial:

- `ElysiumLiquidityGate` — stores or validates user mandates, verifies the
  bounded Guardian evidence signature, reads EL1Read, computes the minimum of
  user cap / external liquidity cap / HyperCore depth cap, and either emits an
  approved execution envelope or reverts/records a refusal.
- No user deposit. No pooled custody. No asset withdrawal authority.
- The existing `StrategyVault` is **not** the default base. It is custodial and
  its accounting is not the product trust model; using it would require a
  separate redesign rather than a hackathon wrapper.
- `RecommendationLedger` remains useful as an evidence-anchor pattern, but the
  hackathon decision event on Elysium is the primary trace. Do not claim that a
  Celo/Arbitrum/0G ledger write proves an Elysium enforcement decision unless
  the exact cross-chain evidence bundle links them.

The working decision formula is:

```text
approvedNotional = min(
  mandate.maxNotional,
  coinGeckoExternalLiquidityCap,
  hyperCoreDepthOrSlippageCap
)

if approvedNotional < minimumExecutableNotional
   or freshness/status checks fail
   or slippage/price bounds fail:
  refuse; never treat missing data as zero risk or zero size available
```

CoinGecko evidence is off-chain independent evidence, not a trustless oracle.
The hackathon contract should make that boundary explicit: the Guardian signer
is accountable for the signed evidence bundle, while EL1Read supplies the
contract-enforced HyperCore check. Never describe the CoinGecko API response as
on-chain verified.

## Execution decision rule

Choose the thinnest execution path that is real and verifiable during the build
window:

1. **Best:** `ElysiumCoreWriter` or the documented keeper lane, if its address,
   interface, callback semantics, and testnet availability are verified. Use it
   only for a small trade-only action on the user's own HyperCore account.
2. **Acceptable:** a protected testnet swap/rebalance through a real Elysium
   DEX deployment, with the gate as the pre-trade enforcement contract.
3. **Fallback:** a commit-only decision transaction that proves EL1Read-dependent
   enforcement and records the refusal/clamp. This is evidence of precompile use,
   not trading execution, and must not be oversold.

Do not build around an unverified writer interface. The public docs still
describe the writer/keeper lane as a post-mainnet ArbOS upgrade; treat it as
optional upside until an executable testnet transaction proves otherwise.

## CoinGecko endpoint plan

Final submission documentation must list exactly what is used. The intended
small set is:

| Endpoint | Decision it powers |
|---|---|
| `GET /onchain/networks` | Verify the correct GeckoTerminal network id for HyperEVM/Hyperliquid coverage before hard-coding it. |
| `GET /onchain/search/pools?query=...&network=...` | Discover the canonical HYPE/USDC or asset pool rather than trusting a manually pasted pool address. |
| `GET /onchain/networks/{network}/pools/{address}` | External liquidity, volume, transaction count, price, and pool metadata used to compute the external liquidity cap. |
| `GET /onchain/networks/{network}/pools/{address}/trades` | Recent flow/imbalance and abnormal-activity check; include only if it materially changes the cap or refusal. |
| `GET /simple/price` or `GET /coins/markets` | Independent price cross-check against the pool/HyperCore price; choose one and document which one shipped. |

Use the user's own CoinGecko key, the hackathon Analyst plan, or the official
MCP path. Do not commit keys. Respect rate limits with caching, and make every
cached value carry its observation timestamp.

## EL1Read implementation plan

Only implement against interfaces verified at build time. The low-level reads
observed in the December documentation/search snapshots are:

| Address | Intended use |
|---|---|
| `0xE15` | EL1Read health/status/read-cost. Check freshness and outage state before relying on data. No access-list declaration needed for this health read. |
| `0x809` | HyperCore block number for the pinned read context. No access-list declaration needed according to the transaction guide. |
| `0x80A` | Perp asset metadata (`perpAssetInfo`) for symbol/decimals validation. |
| `0x806` / `0x807` | Perp mark/oracle price. |
| `0x80E` | Best bid/offer for a unified asset id. |
| `0x8F1` / book pages | Order-book metadata/depth where full depth is needed. Prefer a computed depth/slippage extension only after its exact interface is verified. |

Signed transactions that depend on data reads must declare each exact read in
an EIP-2930 access list, including nested calls, except the documented health
and block-number exceptions. Read-only `eth_call` needs no declaration. Never
use a successful preview as protection for a later transaction; the check must
run in the same transaction as the protected state change.

### Probe result, 2026-12-18

A read-only probe against `https://testnet-rpc.elysium.kinetiq.xyz` found:

- chain id `99801` responds;
- `status()` at `0xE15` returns a live-looking status tuple;
- `l1BlockNumber()` at `0x809` returns a value;
- `readCost` for a 32-byte-input/32-byte-output `markPx` shape returned gas
  cost `3112` and calldata gas `2112` in the probe;
- `markPx`, `oraclePx`, `perpAssetInfo`, and `bbo` for tested testnet perp
  indexes returned `EL1ReadUnavailable(2)`;
- mainnet `99901` did not expose the same read surface at that time.

Interpretation: testnet is the target, but market-data availability is not yet
assured. The first build-window task is a fresh probe matrix and a failing-safe
contract test. Do not write the demo around assumed market availability.

## Pre-window technical spike, 2026-12-18

The following artifacts now exist as disclosed pre-window preparation, not as a
submission claim:

- `scripts/elysium/probe-el1read.mjs` (`pnpm probe-elysium`) is a dependency-free
  read-only probe for chain id, EL1Read status, HyperCore block number, read
  cost, and mark/oracle/metadata/BBO availability. It supports `--json` and
  `--require-market`.
- `contracts/ElysiumLiquidityGate.sol` is an initial non-custodial mandate-gate
  spike. It verifies EIP-712-signed external evidence, checks EL1Read snapshot
  freshness/epoch/recovery state, reads mark/oracle/BBO, and clamps or refuses a
  notional based on the mandate and signed external cap.
- The spike does **not** implement full book-depth or expected-slippage reads.
  It only enforces spread and mark/oracle divergence. That limitation is
  deliberate until the exact depth interface is verified. It is a decision and
  commitment gate: it does not execute trades and is not yet composed with an
  executor contract.
- `contracts/test/ElysiumLiquidityGate.t.sol` covers approval, external-cap and
  mandate-cap clamping, thin-evidence refusal, wide spread, price deviation,
  builder-perp asset-id conversion, stale snapshot, epoch mismatch, inactive or
  expired mandates, expired evidence, wrong evidence signer, unauthorized
  caller, and empty evidence hash.
- `scripts/DeployElysiumLiquidityGate.s.sol` is the deployment script. A remote
  dry run against testnet chain `99801` compiled and simulated successfully
  (about 2.17m gas). Nothing was broadcast or deployed.
- Remote verification ran in the persistent Daytona sandbox named
  `diversifi-elysium`; the constrained Mac was not used for compilation. Command
  shape: `cd /work/diversifi && forge test --match-contract
  ElysiumLiquidityGateTest`. Result: **15 passed, 0 failed** on 2026-12-18;
  the full contract suite also passed **66/66**, and `forge fmt --check` passed
  for the new files.

This spike must be disclosed as pre-existing work if it is reused in the
submission. Build-window work still has to re-prove the chain surface, implement
the missing depth/slippage enforcement or narrow the pitch honestly, connect the
CoinGecko evidence assembler, deploy to testnet, and produce the demo evidence.

## Remote-first engineering constraint

This repository is being developed from a space- and CPU-constrained Mac. Treat
the Mac as a thin client. Heavy work belongs in remote environments.

Use **Daytona** as the default persistent development sandbox for:

- clean dependency installs;
- `forge build` / `forge test` / coverage / fork tests;
- `pnpm install`, workspace builds, root typecheck, lint, and large Vitest runs;
- testnet deployment rehearsals;
- browser-driven QA when needed.

Use **Modal** for stateless batch or burst jobs rather than as the primary dev
checkout:

- video/transcoding/rendering;
- large artifact generation;
- parallel backtests or data processing;
- GPU or high-CPU one-off work.

Use the existing long-lived servers only when the task is genuinely a service
deployment, not merely a build job.

Local-machine work is limited to editing, git inspection, small no-dependency
scripts, lightweight RPC probes, and documentation. Do not install multi-GB
toolchains or dependency trees locally just to satisfy a remote-capable task.

Operational rules:

1. Prefer a named sandbox such as `diversifi-elysium` so artifacts are easy to
   audit and clean up.
2. Never bake private keys or API keys into sandbox images, git commits, shell
   history, or docs. Use project secrets or per-command env injection.
3. Pause or delete remote sandboxes when a workstream checkpoints. Report any
   large artifact left behind.
4. A remote run is not verified until its exact command, commit/patch state,
   and result are recorded in the worklog or submission notes.

Reference commands live in `docs/reference.md` §1.7.

## Build-window shape

Pre-window work is research, documentation, donor-code inventory, and probes.
During the 21 January–4 February build window, keep the implementation narrow:

1. Re-verify the current hackathon rules, sponsor list, EL1Read interface,
   market availability, and writer status.
2. Run the probe matrix and record exact outputs.
3. Harden and extend the disclosed `ElysiumLiquidityGate` spike with the
   verified depth/slippage surface, fresh fail-closed tests, and executor
   composition; do not count the pre-window spike itself as build-window work.
4. Implement the smallest evidence assembler for the chosen asset/pool.
5. Build one demo surface that shows normal vs thin/stressed liquidity without
   fabricated market state.
6. Deploy to Elysium testnet and execute the chosen real path.
7. Produce the main-track checklist, CoinGecko endpoint table, short writeup,
   and ≤3-minute video.

## Pre-existing work disclosure

Preserve a clear boundary between work that existed before the build window and
work created inside it.

Existing donor material includes:

- the dormant Hyperliquid service and perp strategy code in
  `packages/shared/src/services/hyperliquid.service.ts` and
  `packages/shared/src/services/swap/strategies/hyperliquid-perp.strategy.ts`;
- the recommendation/evidence anchoring pattern in `RecommendationLedger`;
- DiversiFi's existing Guardian mandate, approval, and evidence-model product
  language;
- Claflin and Lenitnes CoinGecko integration patterns from other projects,
  which may inform design but must not be silently represented as new work.

The submission should state plainly what was reused, what was written in the
build window, and what was only rehearsed or probed before it.

## What we are not doing

- **Not** a generic AI trading agent.
- **Not** a custodial vault or pooled yield product.
- **Not** a claim that CoinGecko responses are trustlessly verified on-chain.
- **Not** a hard dependency on `ElysiumCoreWriter` before it is proven live.
- **Not** a broad multi-asset portfolio rebalance. One asset and one leg are
  enough if the enforcement contrast is undeniable.
- **Not** local heavyweight builds on the constrained Mac.

## Decision rule

Proceed only if the first build-window probe can produce at least one reliable
EL1Read market-data path on Elysium testnet. If every market read remains
unavailable, pivot to the strongest newly announced sponsor bounty or do not
submit rather than fabricating the precompile dependency.

---

*Added 2026-12-18 as an active preparation note.*
