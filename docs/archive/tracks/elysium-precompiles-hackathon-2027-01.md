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
- Main-track judging weights are **Delivery 40%**, **Design rationale 25%**,
  **Usefulness 25%**, and **Intuitiveness 10%**.
- The main-track checklist requires a working demo, steps for one complete
  action, a video no longer than three minutes, the network and deployment
  link, an example transaction, and evidence that a precompile changes app
  behavior. Public links must work signed out.
- Teams are 1–5 people. The submission must separate pre-existing work from
  build-window work.
- Only the **CoinGecko bounty** was visible when this note was first written.
  QuickNode, Novora, and Codex were announced as additional sponsors on
  2026-12-17, but their bounty briefs still need verification when TAIKAI
  publishes them. Re-check before implementation freezes.

The visible CoinGecko bounty asks for a DeFi protocol where CoinGecko data
makes a product decision — for example sizing a rebalance using pool liquidity,
flagging a risky launch, or pausing lending after independent price checks. Its
submission requirements include a working demo, a video of at most three
minutes, a short writeup, a list of every endpoint used and the decision each
endpoint powers, and explicit naming of the CoinGecko bounty. Deployment is
optional for that bounty but not for the main track.

API access registration (2026-12-21): the complimentary CoinGecko Analyst plan
for hackathon participants was claimed through the organizer's Tally form
(`tally.so/r/o9yqQO`) using the entrant's TAIKAI-matched identity. The key is
emailed to the registrant; Analyst access covers REST API and WebSocket (not
webhooks) and ends **15 February 2027**. The form's terms require the key to
stay private and out of public repositories, keyed to one hackathon project,
with no reselling of data or rate-limit workarounds. The same registration
confirmed the final submission deadline as **5 February 2027, 04:59 UTC**
(= 4 February, 11:59pm ET). Until the key arrives, the assembler's keyless
GeckoTerminal path remains the integration default.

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

## Winner bar and visible competition

The official guide's own CoinGecko example is a vault that caps a rebalance
from CoinGecko liquidity and then adjusts size using HyperCore order-book depth
through Elysium. That means the basic two-source liquidity clamp is likely to
be crowded, not novel.

Two visible December projects make the bar concrete:

- **Gimbal** already pitches a hedged HYPE/USDC PropAMM priced from HyperCore,
  with spread from expected slippage/flow imbalance, CoinGecko aggregate
  liquidity caps tightened by HyperCore depth, and hedging through
  `ElysiumCoreWriter`. Do not imitate the AMM shape.
- **Palantis** pitches a broad prediction-market/range-vault/liquidation-shield
  suite, claims production HyperEVM precompile verification, strict
  empty-return guards, dynamic metadata decoding, and an adapter ready for
  native Elysium EL1Read. Breadth is its risk; depth and credibility are ours.

DiversiFi's differentiation must therefore be **user-authored protection
rather than venue infrastructure**: a non-custodial mandate with explicit
bounds, signed external evidence, exact refusal behavior, decision hashes, and
an audit trail a saver can understand. One leg done rigorously is stronger
than many half-verified features. The demo must make every integration
individually legible: CoinGecko input, EL1Read input, mandate rule, clamped
output, transaction proof, and user-visible explanation.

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
| `GET /onchain/networks` | Verify that `hyperliquid` is a supported GeckoTerminal network id before using it in pool calls. Implemented with pagination. |
| `GET /onchain/search/pools?query=HYPE%20USDC&network=hyperliquid` | Select the canonical HYPE/USDC pool (`0x13ba5fea7078ab3798fbce53b4d0721c` in the current rehearsal) rather than trusting a pasted pool address. |
| `GET /onchain/networks/hyperliquid/pools/{address}` | Read pool/quote prices, reserve when present, h1/h6/h24 volume, h1 transaction count, and unique-trader activity. The assembler uses the minimum of h1, h6/6, and h24/24 as sustained hourly volume; a missing or zero window zeroes the volume signal, and a one-hour spike cannot loosen the cap by itself. |
| `GET /onchain/networks/hyperliquid/pools/{address}/trades` | Measure recent buy/sell volume imbalance, tighten the cap by up to 50% for one-sided flow, and refuse when any included trade is marked anomalous. |
| `GET /coins/markets?vs_currency=usd&ids=hyperliquid` | Cross-check the pool's HYPE price against the independent CoinGecko market price; divergence over 150 bps refuses the evidence. |

Important HYPE nuance verified on 2026-12-18: the HYPE/USDC Hyperliquid
pool reports `reserve_in_usd: null` and token `total_reserve_in_usd` of zero
because the venue is an order book rather than an AMM reserve pool. The
external evidence therefore uses sustained traded volume/activity as a
conservative liquidity-context cap, while the actual executable depth must
come from EL1Read book depth inside the Elysium transaction. Do not describe
the CoinGecko volume heuristic as order-book depth.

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
| `0x8F1` | `l2BookInfo(asset)` order-book metadata. Input is raw `abi.encode(unifiedAssetId)`; output decodes as `(uint8,uint8,uint64 bids,uint64 asks)`. |
| `0x8F0` | `l2Book(asset, side, page)` order-book pages. Input is raw `abi.encode(unifiedAssetId, side, page)`; side `0` is bids and side `1` is asks in the official example. Each page has up to 20 levels and decodes as `(uint64 px,uint64 sz,uint64 n)[]`. |

Encoding rules confirmed from the official examples: data precompiles
`0x800`–`0x814` and `0x8F0`–`0x8FF` take raw `abi.encode(args...)` with no
four-byte selector; dispatcher `0x8EF` and health contract `0xE15` use normal
ABI calls with selectors. Calls are zero-value `staticcall`s. `markPx` and
`oraclePx` take the perp index, while `bbo` and the book reads use the unified
asset id (`perp < 10000 ? perp : 100000 + perp`).

Signed transactions that depend on data reads must declare each exact read in
an EIP-2930 access list, including nested calls, except the documented health
and block-number exceptions. Read-only `eth_call` needs no declaration. Never
use a successful preview as protection for a later transaction; the check must
run in the same transaction as the protected state change. A transaction can
declare at most 32 distinct reads, at most 8 heavy reads, and at most 256
EL1Read access-list slots. Book metadata plus seven 20-level pages exactly
consumes the eight-heavy-read budget; that is the gate's scan bound.

The pre-release transaction guide says exact 32-byte inputs are declared as one
storage key under the target precompile address, while other input lengths are
chunked under `0xE16`. The referenced TypeScript SDK was not publicly installable
on 2026-12-18, so the repository carries a small offline encoder inferred from
that guide. The chunked layout is unit-tested, and the rehearsal CLI compares it
with `eth_createAccessList` whenever simulation succeeds, but it must still be
treated as unvalidated until a live precompile transaction confirms it. The
maximum seven-page gate declaration uses 11 distinct reads, 32 slots, and about
72,800 intrinsic gas: three fixed price/BBO reads, one book-metadata read, and
seven 96-byte book-page reads (four chunks each).

Perpetual number scaling matters: price raw units scale as
`10^(6 - szDecimals)` and size raw units as `10^szDecimals`, so
`rawSize * rawPrice` is already quote-token 1e6 notional. The contract uses
mid-marked notional for mandate caps and reports average execution slippage
separately.

Perp indexes are environment-specific. On 2026-12-18 HyperCore testnet `meta`
reported SOL `0`, BTC `3`, ETH `4`, and HYPE `135`; mainnet reported BTC `0`
and HYPE `159`. Never hard-code a mainnet index into a testnet rehearsal. The
rehearsal CLI defaults to HYPE `135` on Elysium testnet `99801` and HYPE `159`
on Elysium mainnet `99901`; both still need live `perpAssetInfo` validation
after activation. Encoding of the raw 32-byte mark/oracle/BBO calldata shape was
cross-checked against live HyperEVM mainnet reads on 2026-12-18, but that does
not prove Elysium's extension reads or the chunked access-list format.

### Probe result, 2026-12-18

A read-only probe against `https://testnet-rpc.elysium.kinetiq.xyz` found:

- chain id `99801` responds;
- `status()` at `0xE15` returns a live-looking tuple (`statusCode=0`,
  `reason=0`, nonzero core height, sub-second `coreAgeMs`, epoch `0` when
  observed);
- `l1BlockNumber()` at `0x809` returns a value close to the status height;
- `readCost` for a 32-byte-input/32-byte-output `markPx` shape returned gas
  cost `3112` and calldata gas `2112`;
- `markPx`, `oraclePx`, `perpAssetInfo`, `bbo`, `l2BookInfo`, and the first
  book page for tested testnet perp indexes returned `EL1ReadUnavailable(2)`;
- both testnet and mainnet reported ArbOS raw version `116` and no scheduled
  network upgrade (`getScheduledUpgrade() = [0,0]`) when probed;
- mainnet `99901` returned empty bytes for the control and market precompile
  addresses. The probe now treats empty responses as inactive/failed reads;
  an earlier version could misclassify those empty successful EVM calls as
  market data.

Interpretation: this is **not primarily an encoding failure**. The control
plane is partially present on testnet, calldata shapes match the official
examples, read-only calls need no access list, and even the documented BTC
index `0` fails uniformly. Public launch reporting around 2026-12-15/17 said
the precompiles were still being prepared for testnet deployment, with a
third-party event listing suggesting activation around 20 December. Treat that
date as unconfirmed. The working hypothesis is staged/pre-activation exposure:
the status/read-cost surface answers, but market data is not yet served.
Re-probe after any ArbOS upgrade or official activation notice; do not write
the demo around assumed market availability.

## Pre-window technical spike, 2026-12-18

The following artifacts now exist as disclosed pre-window preparation, not as a
submission claim:

- `scripts/elysium/probe-el1read.mjs` (`pnpm probe-elysium`) is a dependency-free
  read-only probe for chain id, ArbOS version, scheduled upgrade state, EL1Read
  status, HyperCore block number, read cost, mark/oracle/metadata/BBO, book
  metadata, and first-page book availability. It uses the correct unified asset
  id for BBO/book reads, treats empty responses as inactive rather than as data,
  defaults to testnet SOL/BTC/ETH/HYPE indexes `0,3,4,135`, redacts custom RPC
  paths while retaining the endpoint host, and supports `--json` and
  `--require-market`.
- `contracts/ElysiumLiquidityGate.sol` is a non-custodial mandate-gate spike.
  It verifies EIP-712-signed external evidence, checks EL1Read snapshot
  freshness/epoch/recovery state, reads mark/oracle/BBO, walks up to seven
  20-level HyperCore book pages, and clamps or refuses a mid-marked notional
  using mandate cap, signed external cap, spread, mark/oracle divergence,
  insufficient depth, and average execution-slippage bounds.
- The gate explicitly supports buy and sell mandates: buys consume asks and
  sells consume bids. It reports depth-limited notional, expected slippage,
  pages/levels read, and book levels available in the committed decision. It is
  still a decision and commitment gate: it does not execute trades and is not
  yet composed with an executor contract.
- `contracts/test/ElysiumLiquidityGate.t.sol` covers approval, external-cap and
  mandate-cap clamping, shallow-depth clamping, insufficient-depth refusal,
  slippage-tail clamping, sell-side book selection, the seven-page scan bound,
  thin-evidence refusal, wide spread, price deviation, builder-perp asset-id
  conversion, stale snapshot, epoch mismatch, inactive or expired mandates,
  expired evidence, wrong evidence signer, unauthorized caller, empty evidence
  hash, and invalid mandate parameters.
- `scripts/DeployElysiumLiquidityGate.s.sol` is the deployment script. A remote
  dry run of the depth-aware version against testnet chain `99801` compiled and
  simulated successfully (about 3.48m script gas; estimated roughly
  0.000696 HYPE at the observed fee shape). Nothing was broadcast or deployed.
- `packages/shared/src/services/elysium/coingecko-liquidity-evidence.ts`
  implements the signed external-evidence assembler. It verifies the network,
  discovers the exact pool, reads pool/trade/market data, converts the
  conservative USD cap into quote-token micro-units, fails closed on thin
  activity/anomalous flow/price divergence/missing quote price, canonicalizes
  the evidence bundle, hashes it, and can sign the exact EIP-712 struct the
  gate verifies.
- `scripts/elysium/assemble-coingecko-evidence.ts`
  (`pnpm assemble-elysium-evidence`) is the evidence CLI. It defaults to the
  keyless GeckoTerminal mirror for integration testing and supports keyed
  CoinGecko `pro`/`demo` plans through server-side env vars. `--sign` requires
  `ELYSIUM_EVIDENCE_SIGNER_KEY`; use only a testnet key. The key is never placed
  in the canonical evidence or output artifact.
- `packages/shared/src/services/elysium/el1read-access-list.ts` implements the
  offline declared-read encoder and the gate's maximum seven-page declaration
  set. Its focused unit suite passes **6/6**, including the exact 27+30-byte
  chunk layout inferred for a 96-byte `l2Book` input and the documented
  fixed-input tuple shape.
- `scripts/elysium/rehearse-liquidity-gate.ts`
  (`pnpm rehearse-elysium-gate`) is the end-to-end rehearsal CLI. Given
  `PRIVATE_KEY`, `ELYSIUM_EVIDENCE_SIGNER_KEY`, and `ELYSIUM_GATE_ADDRESS` or
  `--gate`, it creates or reuses a mandate, assembles and signs live evidence,
  reads the snapshot epoch, simulates `evaluateMandate`, builds the maximum
  offline access list, optionally compares RPC-discovered declarations, and
  writes a gitignored `.perch/elysium` artifact. It never broadcasts the evaluation unless
  `--broadcast` is present; `--create-mandate` is a separate explicit chain
  write. It records simulation failure instead of sending bad
  transactions, warns if the heavy-read sender has code/EIP-7702 delegation,
  and persists partial artifacts after a mandate transaction even if a later
  step fails. No live rehearsal has been run because the deployer candidates
  have zero testnet gas and market-data reads remain unavailable.
- Remote verification for the assembler on 2026-12-18: focused Vitest suite
  **12/12**, `@diversifi/shared` TypeScript build clean, root typecheck clean,
  ESLint clean for changed TypeScript files, and a live keyless assembly against
  HYPE/USDC succeeded. One live run observed approximately `$1.075m` of
  sustained hourly volume and 3,879 bps of one-sided recent flow, tightening an
  approximately `$21.5k` base external cap to approximately `$17.3k` in
  quote-token units; this is a point-in-time example, not a fixed market
  expectation.
- Remote verification ran in the persistent Daytona sandbox named
  `diversifi-elysium`; the constrained Mac was not used for compilation. After
  the depth implementation and rounding review, `/root/.foundry/bin/forge test
  --match-contract ElysiumLiquidityGateTest` passed **23/23**, the full
  contract suite passed **74/74**, and `forge fmt --check` passed on
  2026-12-18. The review corrected raw-size rounding so a fractional minimum
  size increment can never approve more notional than the mandate/evidence cap,
  added a sub-increment refusal case, and fuzzed the slippage/cap invariant for
  256 runs.

This spike must be disclosed as pre-existing work if it is reused in the
submission. Build-window work still has to re-prove the chain surface, verify
live decoding and access-list behavior, connect the CoinGecko evidence
assembler, deploy to testnet, compose or honestly omit execution, and produce
the demo evidence.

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
3. Harden the disclosed depth-aware `ElysiumLiquidityGate` spike against live
   decoding, fresh fail-closed tests, access-list generation, and executor
   composition; do not count the pre-window spike itself as build-window work.
4. Harden the disclosed CoinGecko evidence assembler against the live keyed
   plan, response caching/provenance storage, and the exact mandate lifecycle;
   do not count the pre-window assembler itself as build-window work.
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
