# Product

> **Current UI state (2026-10-01):** Home, Shield, Exchange, and Guardian remain four instruments. Home and Shield now use expressive clarity—readable financial meaning and values-led selection without extra card stacks. Counterparty matching has separate Your need and Details views; wallet guidance reflects configured connection paths. This is a UI release, not a claim that production login, autonomy, or payment activation has been re-verified. Dated change history: [`history/roadmap-log.md`](./history/roadmap-log.md).

> Production smoke check (2026-10-01): the public app served the release’s UI markers and opened configured Privy login options without authentication. The immutable Vercel deployment URL required SSO, so alias-to-commit identity was not independently proven. No signature, payment, or settlement was performed.

## Core Story

**You set the rules. The Guardian operates within them. Every decision is
explainable and verifiable.**

That sentence is the product. Everything else — the FX data, the protection
plans, the philosophy layer, the chains — is machinery in service of it.

In the first 30 seconds a user should be able to answer exactly three
questions, and each one is a claim we can prove rather than assert:

1. **Is my money losing purchasing power?** Quantified from the curated
   depreciation and inflation datasets, in the user's own currency and against
   the benchmarks that matter to them (USD, EUR, gold) — never a chart to
   interpret, always a reading ("your NGN bought 72% less").
2. **What can I do about it?** A protection plan whose allocation you choose,
   inside limits you set. A move arrives as one artifact — proposed action,
   quantified stakes, why it fits your plan, evidence one tap behind, bounds
   state — and you approve it in your own wallet.
3. **Why can I trust the thing doing it?** Because the risk arithmetic is code,
   the caps are enforced in code and (for autonomy) by your own smart account
   on-chain, your consent is a cryptographic signature, and the decision is
   recorded where the money moves with its reasoning anchored as durable
   evidence. [`guardian.md`](./guardian.md) is the evidence for that answer.

**The AI is the interface, not the authority.**
`data → deterministic risk calculation → constrained strategy → AI explanation →
your approval → on-chain execution`. The model explains and ranks; it does not
authorize. The four legacy authority paths now fail closed: paid research
returns HOLD without financial estimates; measured allocation repair uses the
separate authenticated endpoint, and scraped text cannot establish materiality. The [authority audit](./guardian.md#where-the-model-still-decides)
describes the measured allocation-repair optimizer and dated stablecoin-price
adapter, alongside source coverage and on-chain policy still requiring work.

**Two things make this hard to copy. Everything else is commodity:**

1. **Verifiable bounded autonomy** — an agent that protects capital inside
   user-set limits, with each decision leaving something a third party can
   inspect. Most "AI treasury" products ask for trust; this one ships receipts.
   It is a hard engineering claim, and it is the one we lead with.
2. **The philosophy/values system** — choosing Africapitalism, Buen Vivir, or
   Islamic Finance declares a cultural identity, not a risk tolerance, and it
   reshapes the allocation. Nobody else in DeFi or fintech builds that into the
   product. It is the **retention layer** — the reason someone stays when the
   yield is identical elsewhere — and it is deliberately *not* the headline.

**One primary audience, one engine — measured honestly.** Savers in
volatile-currency economies protect purchasing power, and an SME that earns in
one currency while owing a supplier in another can see exactly what that window
costs it per payment cycle. The demand evidence is unambiguous
(`research/metis-rise-market/`): savers answer currency debasement with dollars
plus simple trusted hedges — gold above all — not multi-currency baskets, and
the regional-currency instruments a basket would need are too thin to execute
(KESm's entire market depth is hundreds of dollars). So the saver's home
currency is what the product *measures* — the exposure being protected against —
never an allocation target, and the allocation menu spans only what can
actually fill: liquid dollars, treasury yield, gold, euros. Developed-market
users still appear — as measurers of emerging-market exposure they already
carry (trade, family, payroll), not as basket buyers. The persona changes the
frame, not the engine.

The **Guardian** is the agent that executes the protection. It monitors markets,
detects inflation and FX shifts, and routes between **Celo/Mento** (dollar
and euro stablecoins, low-cost savings) and **Arbitrum** (deep liquidity,
gold and RWA yield)
today; the **HashKey** APAC ledger is deployed and seeded but stays behind an
"APAC rail — coming soon" banner until its frontend env var is set, and savings
decisions do not route to it before then. Walletless visitors can inspect a
labeled instructional decision before connecting.

**What it is:** the measurement layer for currency risk — a bounded,
verifiable Guardian whose per-cycle FX-drag report leads for import
businesses (`/fx-drag-calculator` is the public wedge), whose savings
protection earns the retail trust that funnels into it, and whose
intelligence other products can consume.
**What it is not:** a payment rail, a trading terminal, a DeFi control panel,
or a yield farming dashboard.

## Current State vs. Vision

**Delivered today:**
- **Philosophy/values system** — live and deeply integrated. Strategy configs, AI prompts, asset filtering, compliance, and Shield's plan ring all adapt to the user's chosen philosophy.
- **Retail FX-risk awareness** — the country/currency risk moment, the curated depreciation dataset, the gold counterfactual, and the wealth-protection calculator (Shield's empty-wallet inspector) are live in the app.
- **SME FX-risk intelligence (consumer app)** — Shield's payment-cycle inspector is live, walletless: a per-cycle FX drag report for the next supplier payment ("Next payment") and a historical report for the last cycle ("Last cycle", trailing window, open-dataset mid-market rates). Connected users save purchase cycles and record payment outcomes; opting into monitoring lets the Guardian loop propose protection within 14 days of the payment date, and a separate consent allows supported execution (Celo local stable → USDm, within active Guardian limits).
- **Retail → business graduation** — a behaviour-based prompt on Home (from the wallet's own swaps and saved cycles, phrased as a question, dismissible, instrumented) and a persona morph where the payment cycle IS the business user's Shield — their resting stage is the cycle report itself, never a savings-allocation ring.
- **Guardian execution** — the Guardian loop proposes moves the user approves in one tap on Exchange; autonomous execution exists only through ERC-7715/7710 permissions enforced on-chain by the user's own smart account on supported chains. Every decision is recorded on the chain-aware ledger + 0G evidence.
- **Best-yield engine** — vaults.fyi and GMX GM-pool deposits are integrated on Arbitrum.
- **Enterprise audit** — the `x-api-key` enterprise gateway and audit export are implemented for B2B licensing.

**North star / in progress:**
- **SME FX-risk intelligence layer — remaining phases** — a GHS on/off-ramp partner, a rails design partner, and a measured graduation funnel ([`plan.md`](./plan.md) § 5, [`archive/strategy-2026-07.md`](./archive/strategy-2026-07.md)). The concierge FX drag report (`scripts/fx-drag-report.ts`) keeps validating the math with real traders.

The bounded, verifiable Guardian is the product. The savings app is where that
bound earns trust; the FX-risk intelligence it runs on is the highest-value
application of it and the revenue destination.

## One trust model, two layers of consumption

| Layer | What it is | Who consumes it |
|---|---|---|
| **FX-risk intelligence layer (the lead surface, the highest-value application, and the revenue destination)** | Quantifies per-purchase-cycle currency drag for SMEs and autonomously flattens it. The public wedge is the interactive drag report itself — no sign-up, four numbers, one honest cost. Chain-aware settlement ledger, 0G evidence anchoring, open SDK, and enterprise gateway for rails players. | SME importers/traders; external agents and rails players that license the intelligence |
| **Guardian savings app (where the bound is proven)** | The DiversiFi Guardian — a savings protection agent for volatile economies. Exercises the full loop end-to-end and funnels retail trust into the business tier. | End users in emerging markets who want protection without complexity; developed-market savers and businesses who trade with emerging markets or want values/philosophy-aligned diversification; individual entrepreneurs who graduate their working capital into the payment-cycle tier |

Both layers rest on the same claim in [`guardian.md`](./guardian.md) — bounds
first, evidence after. The app is not a demo of the business layer and the
business layer is not a rebrand of the app: they are one engine with two
consumers. External agents and rails players are
consumers #2+. This is what makes DiversiFi infrastructure other teams
depend on, not a consumer app with infrastructure framing.

## The product object: the decision artifact

Users do not buy research. They buy a decision they can approve. The unit
that reaches the approval surface is a **Protection Review** — a single
artifact carrying five things: the proposed action (hold / rotate /
hedge), the quantified stakes ("unhedged, this exposure cost ~$18 last
month"), the alignment note (why it fits the user's stated philosophy and
goals), the evidence footnote (sources + freshness + on-chain receipt —
one tap behind, never the headline), and the bounds state (within Guardian
permissions or needs approval).

- **Sources are COGS; artifacts are the product.** Per-source prices
  ($0.001–$0.01) are internal cost accounting bundled into an artifact —
  never surfaced. Retail and B2B license the same object (`fx_protection`
  at $1 is the prototype); only presentation differs.
- **Charge for decisions, not data.** The intended product model is that
  ambient monitoring is free and a Protection Balance funds artifact
  generation only when there is something worth deciding. "Nothing
  actionable" reviews stay free. This balance model is product direction;
  it should not be read as proof that cross-chain Gateway funding or a
  production prepaid balance is currently deployed.
- **Funding is the consent moment.** In the intended flow, the user signs
  once at top-up and the Guardian draws the funded balance within user-set
  bounds (per-call cap, daily cap). Escalate to the user only on empty
  balance or out-of-bounds action — never a signature per call. When a
  review needs funding, the app quotes it and shows the price **in-app
  first** — "Fund & run · $1.00" with the evidence provenance listed — so
  the wallet prompt is never the first place a number appears. This
  describes product intent, not confirmed production activation.
- **Evidence is empirical first.** Social proof ("68% of Lagos savers
  rotated") is staged behind real aggregate Guardian activity — per the
  honesty contract, it does not ship hollow.

## Primary Persona (Guardian app)

A stablecoin saver who wants to protect purchasing power but does not want
to manually monitor macro data, risk signals, and yield opportunities.
They want one practical answer — hold, rebalance, or de-risk — with
attached proof, not a verbose AI explanation.

A secondary persona exists in developed markets: a saver or small business
that trades with emerging economies and already carries that exposure —
supplier invoices, family support, payroll — or simply wants their savings
arranged along their cultural values or philosophy (Sharia-compliant,
Africapitalist, community-first) rather than generic yield. For them the FX
line is measurement first — what emerging-market exposure they already hold
and what it costs — and the product surface is identical: one practical
answer, with proof. What the evidence does not support is the inverse trade:
there is no demonstrated retail demand for buying *into* emerging-market
currency baskets, and no liquid instruments to do it with.

## North Star — The Importer & the Retail→Business Funnel

The long-term market opportunity is the **import/export SME in a
volatile-currency market** — crystallized by a real Ghanaian importer who
buys in USD abroad (China, US, UK), sells locally in cedis, and bleeds
margin invisibly in the window between local sales and the next supplier
payment. The rails for moving that money (Waza, Juicyway, Cedar Money,
Yellow Card…) are crowded and well-capitalized; **the FX risk
quantification + autonomous protection layer on top of them is unserved
— and it is exactly what DiversiFi has built.**

Retail and enterprise are not competing priorities; they are one funnel:

1. **Retail (trust)** — the individual entrepreneur tries the Guardian
   with personal savings, sees their currency risk quantified, builds
   trust in the autonomy and the on-chain proof.
2. **Business (revenue)** — the same person graduates their working
   capital: for payment-purpose users the per-cycle FX drag report and its
   protection ARE the product surface — no savings-plan ring underneath.
   For this persona, personal savings *is* working capital —
   the funnel is one person at two levels of trust.
3. **Protocol (scale)** — rails players license the intelligence +
   Guardian via the enterprise gateway (Track 1d) as embedded "treasury
   autopilot."

Market evidence, competitive gap, archetype design, regulatory posture
(Ghana VASP Act 1154), and sequencing: [`archive/strategy-2026-07.md`](./archive/strategy-2026-07.md).

## How It Works (Guardian app)

1. **Connect** — Explore currency risk and preview a protection plan without connecting. Connect an existing supported wallet when ready; email/social and embedded-wallet onboarding are available only where Privy is configured.
2. **Pick a Protection Plan** — Savings stay in your own wallet; the Guardian starts proposing moves
3. **Approve a move** — One tap opens Exchange prefilled; you sign in your wallet. On supported chains, add a wallet-enforced limit (ERC-7715/7710, enforced on-chain by your own smart account) and the Guardian can act within those limits
4. **Monitor** — Review holdings, plan-target gaps, Guardian decisions, and settlement receipts in their respective instruments.
5. **Your keys, always** — No deposit, no custodial account, revoke anytime

## Protection Plans

A protection plan is the user's own exposure: explicit target weights across
currencies and assets — what to hold, in what proportions — owned by the
user and changed only by the user. A **philosophy** is the durable choice
underneath it: values and priorities, not a risk slider. Naming a philosophy
supplies an editable starting mix — the resulting plan is the user's to
reshape (legs, weights, the risk-floor dial). Hard constraints exist only
where code enforces them: the Islamic mix excludes yield-bearing legs
(`STRATEGY_PLANS.islamic`, `validateAllocationPlan`); no philosophy currently
encodes venue-level or on-chain allocation enforcement.

| Philosophy | Priority | Sample starting mix (editable) |
|-----------|----------|-------------------------------|
| **Africapitalism** | African prosperity | USD 45 liquid · XAU 30 · USD 25 yield |
| **Buen Vivir** | Latin American balance | USD 50 liquid · XAU 25 · USD 25 yield |
| **Pan-Caribbean** | Imported-inflation defence | USD 50 · XAU 30 · EUR 20 |
| **Confucian** | East Asian prudence | USD 70 liquid · USD 30 yield |
| **Gotong Royong** | Southeast Asian mutual aid | USD 50 liquid · USD 30 yield · XAU 20 |
| **Islamic Finance** | Sharia-compliant | XAU 50 · USD 50 — no interest-bearing legs |
| **Global Diversification** | Maximum spread | USD 40 · XAU 25 · EUR 20 · USD 15 yield |

Every leg resolves only to instruments that can actually fill at savings
scale — liquid dollars, treasury yield, gold, euros. Regional currencies
(KES, NGN, BRL, COP, PHP…) are *measured* exposures — what a saver's income
and expenses are denominated in, what the plan protects against — and are
counted when held, but never recommended as allocation targets while their
on-chain instruments stay too thin to execute (evidence:
`research/metis-rise-market/`). Philosophy is the emphasis layer: which hard
anchor leads, how much yield, and the copy that carries the identity.

**Custom** sits outside the philosophies: it is a construction path seeded
from a named plan or existing holdings (walletless starts from a valid
editable starting mix), never an empty committed plan.

A plan names targets, not holdings: the plan may differ from what the wallet
actually holds, and nothing moves until the user signs on Exchange (or the
Guardian acts inside an on-chain-enforced grant the user issued). The
Guardian's measured allocation review reads a separately synced, validated
saved plan (`/api/agent/deep-analyze`); the scheduled Guardian loop reads
queued decisions, not the plan itself — a mix that exists only on-device is
not yet a Guardian plan, and an authenticated sync grants eligibility for
measured read-only allocation review only: the scheduled loop does not
currently evaluate this vector, so no surface may claim the Guardian is
following it.

## What Makes It Different

1. **Verifiable, bounded autonomy — the claim everything else serves.** A server-side Guardian loop monitors markets 24/7 and proposes moves the user approves in one tap; it acts on its own only inside an ERC-7715 grant that the **user's own smart account** enforces on-chain, and chains that can't enforce it fall back to one-tap and journal the decline. Risk arithmetic, allocation bands and spending caps are deterministic code — the model explains and ranks, it does not authorize. Every decision is recorded on a `RecommendationLedger` at the one `0x3BCf…369C` address on the chain where the money moves (Celo for savings, Arbitrum for yield), with reasoning anchored to 0G Storage as tamper-proof evidence. `LiveProofCard` surfaces those receipts before wallet connect: proof-first, not splash-first. What is enforced where — and how the four legacy authority paths now fail closed — is stated plainly in [`guardian.md`](./guardian.md). Each chain has an irreplaceable role — see [`architecture.md`](./architecture.md).

2. **FX-risk intelligence for working capital — the highest-value application, and the revenue destination.** We quantify the currency drag on a business that earns in one currency and owes a supplier in another, per purchase cycle, and protect it autonomously. The savings app is where that capability earns trust first; the business layer is where it scales. This is a *claim about the product's shape*, not a second headline — see [`plan.md`](./plan.md) § 5.

3. **The philosophy/values system — the retention layer.** No other DeFi or fintech product builds cultural identity into the product. Africapitalism, Buen Vivir, Islamic Finance, Confucian, Gotong Royong — these are not risk-tolerance sliders; they are identity markers that drive retention and community. Protection plans target specific emerging-market inflation profiles, not generic "crypto yields." This is the reason someone stays when the yield is identical elsewhere. It shapes the allocation; it is not the pitch.

4. **Expressive instrument UX.** A savings protection app, not a trading terminal: Home makes the stakes land, Shield makes the plan feel like yours, Exchange makes the choice tangible, and Guardian makes the agent present and accountable. Each tab keeps one manipulable object and one primary action; discovery invites, exploration responds, commitment settles. Simple shows Shield, Home, and Exchange; Full adds Guardian. A hand-off to Guardian promotes Simple to Full, and the mode control lives in Home’s settings.

5. **Currencies as stories — the engagement layer is the literacy layer.** Every token carries a curated provenance answering three questions — who controls it (origin, backing, keys), what has happened to it (dated geopolitical events), and what might happen next (the cadence and mechanism to watch, never a prediction). The memetic/cultural/political texture of money is surfaced at the moment of choice: the ticket's pair sentence, the coin-back flip in the picker, the pair inspector's event trail and watch lines. Facts are hand-sourced and dated (`packages/shared/src/constants/token-provenance.ts`), re-verified on a 90-day cycle — engagement built on understanding, never on tickers, leaderboards, or invented forecasts. The timeline teaches mechanism, not prediction.

6. **Purchasing-power vocabulary, not trading vocabulary.** A DEX shows price impact in basis points and a dollar equivalent; this ticket answers in staples and drift — "≈ 6 bags of rice · $292.80" sending, "≈ 6 bags of rice where it lands" receiving — priced from the curated `goodsAnchor` staples in `currency-risk.ts` (NGN/GHS rice, KES maize flour; absent where none is curated). The ticket also reacts to the world: a real dated `MACRO_SIGNAL:*` event from the anchored ledger supersedes the side's standing watch cadence for its freshness window ("Sep 18 🇳🇬: CBN held the benchmark rate"), read via the shared proof feed at zero incremental Firecrawl cost. Settlement is already sealed as a `PairReceipt` artifact on the pair itself — the spent coin travels the beam, the destination seals with a ✓, and the story, goods equivalent, and verified tx link replace any toast. The wallet's own capital history is shipped too: the journey rail under the pair stage reads the wallet's Celo transfers (Blockscout, mapped by contract address) and shows where the savings have lived — stations per currency received, settled swap legs in the inspector. The resting pair also carries a time machine: a 1y/3y/5y control on the corridor line re-weighs the beam to that window's drift and pins a labelled what-if ("moved to the dollar in 2020, 10 bags of rice would be ~25") — computed from curated depreciation ratios only, honest in both directions. Ask Guardian is shipped too: "Ask Guardian about this pair →" in the inspector sends only the two symbols and the server grounds the answer in the same registry facts (`formatPairFacts`), with rules that forbid uncurated claims and predictions. The remaining piece of the anti-DEX stack is the inspector naming that Mento routes at the reserve oracle — no bonding curve.

## Vocabulary

One name per concept in anything a user reads (UI, toasts, emails, the
Guardian's own replies). Internal code may keep its identifiers.
Tripwire: `apps/web/lib/__tests__/vocabulary.test.ts`.

| Concept | User-facing name | Never say | Internal |
|---|---|---|---|
| The agent | **Guardian** ("Ask Guardian") | Advisor, Agent, Auto-Saver, AI assistant | `advisor-core`, `useAdvisor`, `agent` tab id |
| Its permission (EIP-712, `COPILOT`) | **Daily limit** — proposal-only, you approve each move | "Auto-Saver is on", "Guardian may swap" | `requestPermission('COPILOT')` |
| Optional ERC-7715 grant + GUARDIAN re-sign (the one autonomy path) | **Let Guardian act for you** (wallet-enforced limit) | "Stronger protection", "Advanced Permissions" (except MetaMask's own errors) | `requestAdvancedPermission`, `delegationContext` |
| Pausing it | **Pause Guardian** | Revoke, stop Auto-Saver | `revokePermission` |
| The values/priority choice | **Philosophy** (Africapitalism, Buen Vivir, …) — names the starting mix | Diversification strategy | `financialStrategy`, `LensCoinSelector` |
| The allocation choice | **Protection plan** — the user's own exposure mix (a philosophy supplies the start; Custom builds it) | Strategy, diversification strategy | `FinancialStrategy`, `vault.strategy` |
| Moving between currencies | **Move savings** | Rebalance, Re-protect, Execute | `rebalance` action type |
| Tabs | **Shield · Home · Exchange · Guardian** | Shield, Home, Exchange, Guardian as tab names | `protect / overview / exchange / agent` |
| Prepaid review credit | **Protection Balance** (intended; deployment-dependent) | Agent Fuel | x402 |
| Where money sits | **Your wallet** / **Savings** | Vault, deposit | `vault` |

"Protect" stays a verb ("Protect this", "Protect my savings"); it is never a
tab or a noun. Tab labels have one source — `TAB_LABELS` in
`apps/web/constants/tabs.ts` — and personas never rename tabs.

## Core Capabilities (What's Shipped)

| Area | Status |
|------|--------|
| **Intelligence gateway** | x402-gated Mento depeg + inflation + yield intelligence. HTTP 402 challenge → real USDC settlement → paid evidence with on-chain tx proof. Open to external agents. |
| **AI inference** | Multi-provider chain (code order in `ai-service.ts`): Venice → Gemini → AI·ML API → Featherless → 0G Serving → Modal → OpenAI → ElevenLabs → NVIDIA → DashScope, with circuit breakers and 5-min caching |
| **Swap execution** | 11 strategies: Mento v3 (Celo), LiFi, 1inch, Uniswap V3, Hyperliquid perps, GMX deposits, Curve Arc, Emerging Markets |
| **Guardian loop** | Cron-driven proposals with a one-tap user-signed default; opt-in autonomy via ERC-7715/7710 (MetaMask Advanced Permissions) enforced on-chain by the user's own smart account — kit-derived chain set, atomic approve+swap batches, confidence thresholds, and daily caps |
| **Chain-aware ledger** | `RecommendationLedger` records decisions on the chain where the action settles — Celo for savings, Arbitrum for yield, HashKey for APAC savings, Robinhood for RWA/stock-token legs, Arc for x402-settled intelligence, 0G as the evidence mirror. One `0x3BCf…369C` address on Celo, Arbitrum, 0G, HashKey and Robinhood; Arc has its own (`0xB393…2996`); the canonical fan-out is `PROOF_FEED_CHAIN_IDS`. Each ledger entry references a 0G Storage evidence CID. |
| **0G verifiability** | Evidence layer: Storage (reasoning CIDs) + Compute (TEE-verified inference) + Guardian-state snapshots on 0G Storage. 0G DA is **not** integrated — see `architecture.md`. 0G is not the ledger of record — it is the tamper-proof evidence layer that the ledgers reference. |
| **Live data** | 11+ sources feed the Guardian's macro awareness: World Bank, FRED, CoinGecko, DeFiLlama, SynthData, BrightData, Tavily + TinyFish Search, Firecrawl |
| **Agent memory** | Opt-in, default Off: device-local facts or signature-verified cross-device facts with user-selected Tablestore/Cognee; no implicit transcript memory. |
| **Multi-chain** | Celo (EM savings ledger), Arbitrum (yield ledger), HashKey (APAC ledger **deployed and seeded** on chain 177 since 2026-07-10 — but the savings rail is not user-facing until `NEXT_PUBLIC_HASHKEY_LEDGER_CONTRACT` is set; see `architecture.md` § HashKey), Robinhood (RWA ledger, chain 4663 — env-gated), 0G (evidence/anchoring), Arc (x402 settlement rail, chain 5042 — env-gated) |
| **Wallet** | User's own wallet (MetaMask/MiniPay/Farcaster-compatible) + Privy for login and embedded-wallet onboarding — Privy never executes |
| **Best-yield engine** | Arbitrum yield is a dynamic engine, not a fixed menu: vaults.fyi per-wallet best-deposit recommendations across 1,000+ risk-rated vaults (paid, engagement-gated), **GMX GM-pool deposits — LIVE** (`GmxGmDepositStrategy`, validated with a real deposit on Arbitrum One, blue-chip pools only, slippage-protected), free LI.FI Earn + DefiLlama base. Yield opportunities are reached through the current instrument/inspector surfaces, not a standalone yield-dashboard tab. Dated implementation history: [Yield Engine Strategy](./history/roadmap-log.md#yield-engine-strategy-arbitrum--strategy--shipped-detail-2026-07-1112). |
| **Voice** | Guardian voice output (ElevenLabs TTS) + voice input (ElevenLabs Scribe STT) — runs on ElevenLabs alone, no OpenAI. Live in prod. |
| **Cited web/news search** | Tavily (preferred) or TinyFish (free fallback) feeds region-specific context (FX news, central-bank moves). Walletless, the currency story shows up to 3 cited headlines at L2, and Ask Guardian receives them as sources to attribute, never as forecasts. |
| **Cost discipline** | Paid insights (e.g. vaults.fyi) are engagement-gated (`insight-tier.ts`): Free → Saver (≥$100 or 7-day streak) → Committed. Default-deny; free data open to all. |

## Product Principles

1. **Enhancement first** — Improve existing flows before adding new ones
2. **Consolidation** — Merge duplicate surfaces, reduce cognitive load
3. **Prevent bloat** — Say no to features that don't serve the core story
4. **DRY, clean, modular** — Code quality enables product clarity
5. **Performant** — Fast loads, smooth interactions
6. **Delete, don't deprecate** — Remove unused code paths once the replacement is live

## What We Cut / Deferred

- Trading-terminal identity (no charts, no order books)
- Protocol-first messaging (user outcomes first)
- Voice/automation features (until core flow is polished)
- Separate research dashboards that duplicate advisor output

## Navigation

| Tab | Purpose |
|-----|---------|
| **Shield** | Choose a protection plan, see its allocation ring — savings stay in your wallet |
| **Home** | Risk Theater: your currency's moment + holdings coins |
| **Exchange** | Move savings between currencies (pair stage → ticket → receipt) |
| **Guardian** | The Guardian: daily limit, latest decision, journal and proof |

Tab IDs are `protect / overview / exchange / agent`; labels come only from `TAB_LABELS` (`apps/web/constants/tabs.ts`). The dock order is fixed — personas never reorder it.

**Simple mode**: Shield → Home → Exchange only. **Full mode** adds Guardian. Any hand-off to Guardian switches Simple → Full, as do three swaps or the Simple | Full control in Home's settings (sm+). There is no Learn tab — the calculator lives as the Shield empty-wallet inspector + optional Home amount-inspect. See `design-language.md` §5.

New users land on Shield. Swipe/tap discovery hint animates in above the tab bar on first visit — dismissed after 2 tabs visited or first swipe gesture.

### Comprehension sessions — next validation

Invite emerging-market savers and importers/business users only with their consent. Use a sample account or walletless view; do not ask participants to disclose balances, connect a personal wallet, sign, or trade. Explain that the interface—not the participant—is being tested and that they may stop at any time. Ask them to think aloud without explaining the controls first.

1. Choose a currency relevant to you and explain what Home’s number means, including its benchmark and time period.
2. Choose a philosophy that fits your priorities and explain what changed.
3. Show which Shield numbers describe holdings and which describe targets.
4. Preview a currency need and explain what Find a match does—and does not do.
5. Find what Guardian needs your approval for and where you would check its evidence.

Record consented observations, unexpected interpretations, hesitation points, and task outcomes verbatim; do not invent conversion metrics, representative findings, or completed sessions. Use neutral follow-ups: What do you expect to happen? What tells you that? Where would you look next? Recruitment and scheduling remain pending until participants are provided.

## Fees

| Fee | Amount | When |
|-----|--------|------|
| Management / performance | Under review — presupposed a custodial vault that no longer exists | — |
| Swap fee | None charged today | A disclosed, tiered fee is planned and goes live only after legal review — see [`plan.md`](./plan.md) § 2 |

## Target Users

People in emerging and APAC markets who:
- Experience high local inflation (>10% annually) or currency/regulatory uncertainty
- Want to protect savings, not speculate
- Need guidance without DeFi complexity
- Value cultural alignment with their financial philosophy (Africapitalism, Buen Vivir, Confucian, Gotong Royong, etc.)

**North-star persona (funnel target):** the individual entrepreneur /
importer / exporter whose "savings" are actually cyclical working capital
— local-currency proceeds exposed between purchase cycles. They enter as
retail savers and graduate their business. See [`archive/strategy-2026-07.md`](./archive/strategy-2026-07.md).

**Regional execution:** EM savers route through Celo (local Mento stables). Global yield legs route through Arbitrum. APAC savers on Confucian or Gotong Royong plans are where the **HashKey** rail is aimed: its ledger is already deployed and seeded on chain 177, but savings decisions do **not** route there yet — until `NEXT_PUBLIC_HASHKEY_LEDGER_CONTRACT` is set, an honest "APAC rail — coming soon" banner explains that protection still runs on global chains today. See [`architecture.md`](./architecture.md).

## Current Priorities

See [`plan.md`](./plan.md) for active priorities (the 14-day quality plan is closed — detail in [`roadmap-log.md`](./history/roadmap-log.md)).

## Adaptive experience

The same backend serves all personas; the frontend is a configuration. Signals (geo, wallet, history, device) resolve an `AdaptivePersona` → `AdaptiveConfig` that morphs surfaces (`shieldMorph`: for business personas the payment cycle is Shield's resting object — the report itself, not a link under a savings ring) — never the dock order, no forks, no separate products. Phase 0 (FX drag calculator — now the payment-cycle inspector's "Last cycle" mode, with `/fx-drag-calculator` as a doorway; no wallet required) and Phase 1 (signal detection + the Shield business morph) are live, as is the behaviour-based graduation prompt; multi-corridor learning is planned.

Full design doc — signal schema, per-persona routing examples, implementation phases: [`internal/adaptive-experience.md`](./internal/adaptive-experience.md).
