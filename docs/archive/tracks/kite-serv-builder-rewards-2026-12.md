# Kite × SERV Builder Rewards 2026-12 — track note

> **Status: active evaluation — not entered, not on the product roadmap.**
> **Event material — not part of the core doc set.**
> Source: https://gokite.community/online/kite-serv-builder-rewards-2026-12
> (checked 2026-12-13).
>
> Per the house rules, this lives in `archive/`; it must not leak a rewards
> narrative into `guardian.md`, `product.md`, or `plan.md`. If it becomes real
> work, `plan.md` names the bounded task in product terms.

---

## The program

Kite × SERV Builder Rewards runs from **December 2026 through February 2027**.
A qualifying team can earn:

| Reward | Requirement |
|---|---|
| **5 USDC per month** | Merge at least one meaningful feature, fix or test into the branch named `main`, and post progress on X every two weeks |
| **15 USDC streak bonus** | Earn the monthly reward in all three months |
| **100 USDC Best Improvement** | Monthly winner picked by Kite and OpenServ; runner-up receives 50 USDC |

The published requirements are:

1. Build with a **SERV Graph** and **Kite** — the page gives Kite Passport or
   x402 payments as examples — in a public repository with a licence.
2. Register the repository with Electric Capital's `open-dev-data` under the
   **KiteAI** ecosystem. Work counts only after Electric Capital merges the
   registration.
3. Each month, merge at least one meaningful feature, fix or test into `main`
   from a real personal GitHub account. Bot/account-farm submissions do not
   count; README-only, whitespace, empty and version-bump commits do not count.
4. Post progress on X every two weeks, including the stack and a **SERV Graph
   screenshot**, tagging `@openservai` and `@GoKiteAI`.
5. Submit the month-end claim form shared by OpenServ.

## Why DiversiFi is a plausible candidate

The two hard ingredients already exist in the codebase, although not yet in the
exact shape the program asks for.

- **x402 is real infrastructure, not a bolt-on.** `docs/reference.md` § 4.2
  describes the x402 gateway as the billing surface for decision-artifact
  generation, with configurable settlement rails and
  `pages/api/agent/x402-gateway.ts` issuing challenges, verifying payment and
  returning paid evidence.
- **SERV is already integrated in a bounded product surface.** `docs/reference.md`
  § 5.3 documents the opt-in SERV path for the RWA vault allocator:
  `POST /api/agent/rwa-allocation` with `?serv=1` / `{ serv: true }`, strict
  validation, and deterministic fallback on every failure mode.
- **The repo shape fits.** GitHub reports the repository as public, MIT-licensed,
  and using `main` as the default branch.
- **Electric Capital already knows the repo, but not necessarily as KiteAI.**
  `https://github.com/thisyearnofear/diversify` appears in
  `migrations/2026-06-30T120000_add_celo_ai_repos_h1_2026` in
  `electric-capital/open-dev-data`. That is evidence of prior EC indexing under
  Celo, not proof of the required KiteAI registration.

## Gaps before it would qualify

1. **Explicit SERV Graph.** The current integration is the OpenAI-compatible
   SERV Reasoning API. The rewards page asks for a SERV Graph and requires a
   graph screenshot in each progress post. Treat direct API use as insufficient
   until OpenServ confirms otherwise. The bounded task is to represent the RWA
   allocation review as a named graph in the OpenServ console and capture the
   screenshot without changing the product's trust model.
2. **Kite-specific payment proof.** x402 exists, but the wording does not make
   clear whether any x402 rail qualifies or whether they expect Kite Passport /
   Kite-chain usage. Before registering, confirm with OpenServ. If strict, add a
   narrow Passport-paid verification path for an external-agent Protection
   Review rather than reworking user custody or swap execution.
3. **KiteAI registration.** Add the repo to `electric-capital/open-dev-data`
   with `repadd KiteAI https://github.com/thisyearnofear/diversify` unless EC
   confirms the existing Celo entry is sufficient.
4. **Operating cadence.** The owner must be willing to make the biweekly X posts
   and month-end claims. The engineering reward is small; the value is OpenServ /
   Kite distribution, not the 5 USDC itself.

## Smallest honest qualifying slice

If entered, keep it boring and bounded:

1. Add one named SERV Graph for the existing RWA allocation review path; do not
   put SERV into the Guardian chat or execution authority chain.
2. Prove one x402-paid external-agent call against the existing gateway, or add
   the narrow Kite Passport variant if required.
3. Register the repo under KiteAI and wait for the EC merge before counting work.
4. Make the December/January meaningful merge a real improvement to the existing
   allocator or gateway — for example stronger receipt evidence, tests around
   SERV degradation, or a documented external-agent replay — never a cosmetic
   rewards commit.
5. Post the required stack + SERV Graph screenshot twice per month and submit the
   claim form.

## What we are not doing

- **Not** making this a new product headline. The product claim remains: users
  set the rules, the Guardian operates within them, and every decision is
  explainable and verifiable.
- **Not** re-animating the closed SERV Ed. 01 track narrative. Its useful
  machinery is already in the product; this note only evaluates the new rewards
  program.
- **Not** weakening the fallback contract. SERV remains opt-in, bounded, validated,
  and outside the deterministic risk/execution authority path unless a separately
  reviewed product decision says otherwise.
- **Not** doing rewards-only commits, robotic posting, or cosmetic repository churn.

## Decision rule

Enter only if the registration and graph work can be completed without displacing
the active `plan.md` priorities, and if the owner accepts the recurring X-post /
claim-form cadence. Otherwise record the evaluation and stop.

---

*Added 2026-12-13 as an active evaluation note.*
