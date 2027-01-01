/**
 * Shield — instrument tab: pick or correct a protection plan, then act.
 *
 * Four shapes of the same screen (deriveShieldShape). Token selection
 * opens InspectorSheet. Persona morphs inspector content (payment cycle
 * when moneyPurpose is upcoming_payment). Leftover jobs go to Ask Guardian.
 */

import React, { useState, useMemo, useCallback, useEffect, useRef } from "react";
import type { Region } from "@/hooks/use-user-region";
import type { MultichainPortfolio, TokenBalance } from "@/hooks/use-multichain-balances";
import { useWalletContext } from "../wallet/WalletProvider";
import { useNavigationOptional } from "@/context/app/NavigationContext";
import { StellarModePanel } from "@/components/stellar/StellarModePanel";
import { NETWORK_TOKENS, NETWORKS } from "@/config";
import { useNavigation } from "@/context/app/NavigationContext";
import { useAdaptiveContext } from "@/context/app/AdaptiveContext";
import { useDemoMode } from "@/context/app/DemoModeContext";
import { useExperience } from "@/context/app/ExperienceContext";
import { useBalanceVisibility } from "@/context/app/BalanceVisibilityContext";
import { useProtectionProfile, consumeRetiredPhilosophyNotice, isNamedPhilosophy } from "@/hooks/use-protection-profile";
import { useAnchorCurrency } from "@/hooks/use-anchor-currency";
import { useLatestAdvice } from "@/hooks/use-agent-analysis";
import { applyTilt, tiltLabel } from "@/lib/guardian-tilts";
import {
  CUSTOM_MAX_SLICES,
  CUSTOM_STEP,
  addSlice,
  addableExposures,
  customFromHoldings,
  customFromLegs,
  sliceIndexForLeg,
  stepSlice,
} from "@/lib/custom-plan";
import { guardianPlanForShield, sameGuardianPlan } from "@/lib/plan-sync";
import { useAdvisor } from "@/hooks/use-advisor";
import { useFinancialStrategies, STRATEGIES } from "@/hooks/useFinancialStrategies";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useToast } from "@/components/ui/Toast";
import { haptics } from "@/lib/haptics";
import { useSinceLastVisit } from "@/hooks/use-since-last-visit";
import { MIN_SNAPSHOT_AGE_MS, formatElapsed } from "@/lib/since-last-visit";
import { useGuardianVisibility } from "@/context/app/GuardianVisibilityContext";
import { trackFunnelEvent } from "@/lib/analytics";
import { shareLandingFor } from "@/hooks/use-share-landing";
import { useLensOffered } from "@/hooks/use-lens-offered";
import { useShieldIntent } from "./protect/use-shield-intent";
import { useShieldMode } from "./protect/use-shield-mode";
import { useVoiceVerbRegistry } from "@/context/app/VoiceVerbContext";
import { ShieldSliceInspector } from "./protect/ShieldSliceInspector";
import { PaymentCycleReport } from "./protect/PaymentCycleReport";
import { ShieldGuardianBand } from "./protect/ShieldGuardianBand";
import { DEMO_PORTFOLIO } from "@/lib/demo-data";

import { ProtectionNotConnected } from "./protect/ProtectionNotConnected";
import { ProtectionPlanRing } from "./protect/ProtectionPlanRing";
import { PhilosophyCoinRail, FocusedPlanLine } from "./protect/PhilosophyCoinRail";
import { useAmbientOrigin } from "./protect/ProtectionAmbient";
import { ARCHETYPE_ORDER, archetypeToStrategy } from "@/components/protection-cards/tokens";
import { identityAccent } from "@/components/shared/palette";
import { shieldPatternFor } from "./protect/shield-pattern";
import {
  compactPlanDelta,
  floorPercent,
  reserveLabel,
  resolvePlan,
  allocationPlanFromResolved,
  type RiskTolerance,
} from "@/components/protection-cards/plan-preview";
import { scorePlanAlignment } from "@/lib/plan-alignment";
import { configTokenFor, displayToken, isLegFillable, pickBiggestFillableGap } from "@/lib/plan-legs";
import { strongerFloorOffer } from "@/lib/shield-lens";
import { PlanFloorControl } from "./protect/PlanFloorControl";
import { deriveShieldShape } from "./protect/shield-shape";
import { useGuardianTierSnapshotFrom } from "../agent/AgentTierStatus";
import { useCurrencyRisk } from "@/hooks/use-currency-risk";
import { useStrategy } from "@/context/app/StrategyContext";
import { useVault } from "@/hooks/use-vault";
import { getCachedWalletAuth } from "@/lib/wallet-auth";
import { useSessionKey } from "@/hooks/use-session-key";
import { useStreakRewards } from "@/hooks/use-streak-rewards";
import { useFirstUseCue } from "@/hooks/use-first-use-cue";
import type { FinancialStrategy } from "@/context/app/types";
import { exampleSavingsFor } from "@/constants/currency-risk";
import { FALLBACK_INFLATION_DATA } from "@/constants/inflation";
import {
  localInflationRate,
  mixForPhilosophy,
  mixFromLegs,
  mixLabelFor,
  seriesFor,
  type InflationRates,
} from "@/lib/learn/protection-calculator";
import ProtectionSkeleton from "../ui/skeletons/ProtectionSkeleton";
import { InstrumentShell } from "../shared/InstrumentShell";
import { buildWalletPortfolioView, heldAsLine } from "@/lib/wallet-portfolio-view";
import { rwaLegFor } from "./protect/rwa-assets";
import { SLEEVE_ID, TILT_ID, isSleeveSelection } from "./protect/ProtectionPlanRing";
import { useRwaAllocation } from "@/hooks/use-rwa-allocation";
import { useRwaMarket } from "@/hooks/use-rwa-market";
import { useProofFeed } from "@/hooks/use-proof-feed";
import { shieldBeats } from "@/lib/live-lines";
import { useBeatImpulse, useBeatReporter, useInstrumentDwell } from "@/hooks/use-beat-impulse";
import { LiveLine } from "@/components/shared/LiveLine";
import { StageBands, type StageBandOption } from "@/components/shared/StageBands";
import { VerifierSealChip } from "@/components/shared/VerifiedEvidence";
import { ShieldVerifyBand } from "./protect/ShieldVerifyBand";
import { ledgerViewFrom } from "@/lib/shield-ledger-view";
import { useReservedHeight } from "@/hooks/use-reserved-height";
import StatusBadge from "@/components/shared/StatusBadge";
import { useRouter } from "next/router";

type ShieldBand = "live" | "guardian" | "verify";

interface ProtectionTabProps {
  userRegion: Region;
  portfolio: MultichainPortfolio;
  isLoading?: boolean;
  onSelectStrategy?: (strategy: string) => void;
  setActiveTab?: (tab: import("@/constants/tabs").TabId) => void;
  refreshBalances?: () => Promise<void>;
}

export default function ProtectionTab({
  userRegion,
  portfolio,
  isLoading,
  setActiveTab,
  refreshBalances,
}: ProtectionTabProps) {
  const { address, chainId, isMiniPay } = useWalletContext();
  const stellarMode = useNavigationOptional()?.exchangeNetwork === 'stellar:testnet';
  const { navigateToSwap, navigateToGuardian } = useNavigation();
  const { demoMode, enableDemoMode, setDemoStrategy } = useDemoMode();
  const { experienceMode } = useExperience();
  const { config: adaptiveConfig } = useAdaptiveContext();
  const { visibility } = useGuardianVisibility();
  const reducedMotion = useReducedMotion();
  const { askAdvisor } = useAdvisor();
  const isDemo = demoMode.isActive;

  const activePortfolio = (isDemo ? DEMO_PORTFOLIO : portfolio) as MultichainPortfolio;

  const { financialStrategy, setFinancialStrategy } = useStrategy();
  const { recordActivity } = useStreakRewards();
  const vault = useVault();
  const { signedPermission, sessionInfo, deriveGuardianState } =
    useSessionKey();
  const { guardianState } = useGuardianTierSnapshotFrom(vault, {
    signedPermission,
    sessionInfo,
    deriveGuardianState,
  });

  const { totalValue, chains } = activePortfolio;
  const { config, currentGoalLabel, setRiskTolerance, setMultipleConfig } = useProtectionProfile();
  const { anchorCurrency } = useAnchorCurrency(activePortfolio);
  const { riskData } = useCurrencyRisk();
  const { selectedStrategy, getStrategyById } = useFinancialStrategies();
  const { showToast } = useToast();
  const strategyKey = (isDemo
    ? demoMode.previewStrategy ?? selectedStrategy ?? financialStrategy ?? 'global'
    : selectedStrategy || financialStrategy) as string | null;

  // One machine owns which surface is live: resting ring, slice
  // inspector, floor dial, compare, Guardian tilt, custom editor, or the
  // payment-cycle report. Collisions are impossible by construction.
  const { mode, dispatch } = useShieldMode();
  const comparing = mode.kind === "compare";
  const focusedToken =
    mode.kind === "slice" || mode.kind === "floor"
      ? (mode.token ?? null)
      : mode.kind === "compare" || mode.kind === "custom"
        ? mode.token
        : null;
  // The second tap on the already-focused coin opens the details sheet
  // ("About {plan}") — a first tap only previews in the ring.
  const focusedPhilosophy =
    mode.kind === "rest" || mode.kind === "compare" ? mode.focus.id : null;
  const philosophyDetailsOpen =
    (mode.kind === "rest" || mode.kind === "compare") && mode.focus.details;
  const customDraft = mode.kind === "custom" ? mode.draft : null;
  const customSeed = mode.kind === "custom" ? mode.seed : null;
  const customSeedLabel = mode.kind === "custom" ? mode.seedLabel : null;
  const customSeededFromWallet = mode.kind === "custom" ? mode.seededFromWallet : false;
  const addingSlice = mode.kind === "custom" ? mode.addingSlice : false;
  // Payment-cycle inspector — opened by the `cycle` intent (Home's
  // graduation / payment-cycle transition). Independent of any slice.
  const cycleOpen = mode.kind === "cycle";
  // The inspector's two engines — the `cycle` intent and ?cycle=1 open the
  // forward report; /fx-drag-calculator hands off into 'next' with the draft seeded.
  const cycleMode = mode.kind === "cycle" ? mode.report : "next";
  const openCycle = useCallback(
    (m: "next" | "last" = "next") => dispatch({ type: "openCycle", report: m }),
    [dispatch],
  );
  // The floor dial's risk draft — a draft different from the saved floor
  // IS the balance preview.
  const savedRisk: RiskTolerance = config.riskTolerance ?? "Balanced";
  const balanceRisk = mode.kind === "floor" && mode.draft ? mode.draft : savedRisk;
  const balancePreviewing = balanceRisk !== savedRisk;
  const balance = useMemo(
    () => ({
      risk: balanceRisk,
      isPreviewing: balancePreviewing,
      select: (risk: RiskTolerance) => dispatch({ type: "previewFloor", risk }),
      cancel: () => dispatch({ type: "closeFloor" }),
      commit: () => {
        if (!balancePreviewing || isDemo) return false;
        setRiskTolerance(balanceRisk);
        dispatch({ type: "reset" });
        return true;
      },
    }),
    [balanceRisk, balancePreviewing, isDemo, setRiskTolerance, dispatch],
  );
  // Inspector/state-tier adapters — they keep their setter-shaped props.
  const setFocusedToken = useCallback(
    (token: string | null) => dispatch({ type: "selectSlice", token }),
    [dispatch],
  );
  const setFocusedPhilosophy = useCallback(
    (v: React.SetStateAction<FinancialStrategy | null>) => {
      const next = typeof v === "function" ? v(focusedPhilosophy) : v;
      dispatch(
        next === null
          ? { type: "clearPhilosophy" }
          : { type: "focusPhilosophy", id: next },
      );
    },
    [focusedPhilosophy, dispatch],
  );
  const ambient = useAmbientOrigin();
  const [learnYear, setLearnYear] = useState(5);
  const [learnAmountOverride, setLearnAmountOverride] = useState<number | null>(null);
  const handleMarqueeSelect = useCallback((token: string | null) => {
    // The suggestion wedge is the tilt's door — tapping it previews the
    // reshaped ring instead of focusing a slice.
    if (token === TILT_ID) {
      dispatch({ type: "showTilt" });
      haptics.tap();
      return;
    }
    dispatch({ type: "selectSlice", token });
    if (token) trackFunnelEvent("marquee_select", { token, source: "shield_ring" });
  }, [dispatch]);

  // RWA vault sleeve — the hatched wedge fans into the IXS allocation.
  // Free heuristic is local + instant; SERV Reasoning is an opt-in rail in
  // the inspector, fetched only while the sleeve view is open.
  const [rwaServOn, setRwaServOn] = useState(false);
  // SERV Reasoning is connected-only: the sleeve never offers it
  // walletless, and the fetch stays gated on an address even if a
  // ?serv=1 deep link arms the flag — anonymous clicks must not burn
  // a metered reasoning call. The local heuristic stays free for all.
  const rwaServAllowed = Boolean(address) && !isDemo;

  // URL hand-off: ?sleeve=rwa opens the inspector on the vault sleeve;
  // ?serv=1 arms the SERV Reasoning rail. The /rwa-vaults doorway lands
  // here — same deep-link contract as Exchange's ?netting=1.
  const router = useRouter();
  useEffect(() => {
    if (!router.isReady) return;
    if (router.query.sleeve === "rwa") {
      dispatch({ type: "selectSlice", token: SLEEVE_ID });
    } else if (router.query.cycle === "1" || router.query.cycle === "next" || router.query.cycle === "last") {
      // ?cycle=1 / ?cycle=next opens the payment-cycle inspector's forward
      // report — "next" is the /fx-drag-calculator wedge's hand-off shape,
      // carrying a seeded draft the visitor must see the moment they land;
      // ?cycle=last is the historical engine (the fx-drag deep-link shape).
      openCycle(router.query.cycle === "last" ? "last" : "next");
    }
    if (router.query.serv === "1" || router.query.serv === "true") {
      setRwaServOn(true);
    }
    // A shared plan card lands here: ?plan= previews the philosophy in
    // the same focused state the picker's flick/compare uses — never a
    // commit, never persisted. Two focusPhilosophy dispatches replay the
    // first-tap/second-tap rule so the card lands on the details sheet.
    const plan = router.query.plan;
    if (typeof plan === "string" && STRATEGIES.some((s) => s.id === plan)) {
      dispatch({ type: "focusPhilosophy", id: plan as FinancialStrategy });
      dispatch({ type: "focusPhilosophy", id: plan as FinancialStrategy });
    }
    // One-shot URL consumption on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router.isReady]);

  const sleeveOpen = mode.kind === "slice" && isSleeveSelection(mode.token);
  const rwa = useRwaAllocation(
    useMemo(
      () => ({
        philosophy: config.philosophy,
        riskTolerance: config.riskTolerance,
        region: config.userRegion,
        amountUsd: totalValue > 0 ? Math.round(totalValue) : null,
      }),
      [config.philosophy, config.riskTolerance, config.userRegion, totalValue],
    ),
    rwaServOn && sleeveOpen && rwaServAllowed,
    address,
  );

  const hasPlan = Boolean(strategyKey);
  const planName =
    STRATEGIES.find((s) => s.id === strategyKey)?.name ?? currentGoalLabel;
  // One grant path: Shield never signs a permission itself. It hands off to
  // the Guardian tab, whose object owns "Set daily limit".
  const setUpGuardian = useCallback(
    () =>
      navigateToGuardian({
        summary: `Set a daily limit and Guardian will propose moves that keep your ${planName} plan aligned. You approve each one.`,
        prompt: `How would Guardian keep my ${planName} plan aligned, and what does a daily limit let it do?`,
      }),
    [navigateToGuardian, planName],
  );
  const planRingVisible = useMemo(() => {
    return resolvePlan({ customPlan: config.customPlan, strategy: strategyKey }).legs.length > 0;
  }, [strategyKey, config.customPlan]);

  const allocations = useMemo(() => {
    return resolvePlan({ customPlan: config.customPlan, strategy: strategyKey, riskTolerance: config.riskTolerance, anchorCurrency }).legs;
  }, [strategyKey, config.riskTolerance, anchorCurrency, config.customPlan]);
  const { rules: planRules, floor: planFloor } = useMemo(
    () => resolvePlan({ customPlan: config.customPlan, strategy: strategyKey, anchorCurrency }),
    [config.customPlan, strategyKey, anchorCurrency],
  );
  const walletView = useMemo(
    () => buildWalletPortfolioView(activePortfolio, allocations, planRules),
    [activePortfolio, allocations, planRules],
  );
  const latestAdvice = useLatestAdvice();
  const guardianTilt = useMemo(() => {
    const plan = latestAdvice?.guardianPlan;
    if (!plan || plan.strategy !== strategyKey) return null;
    const tilt = plan.tilts.find((t) => t.delta > 0 && t.instrument);
    if (!tilt?.instrument) return null;
    const move = plan.nextMove?.exposure === tilt.exposure ? plan.nextMove : null;
    return {
      tilt,
      instrument: tilt.instrument,
      amountUsd: move?.amountUsd,
      legs: applyTilt(allocations, tilt.exposure, tilt.delta),
    };
  }, [latestAdvice, strategyKey, allocations]);
  // If the suggestion disappears while its preview owns the ring, fall
  // back to the resting surface.
  useEffect(() => {
    if (mode.kind === "tilt" && guardianTilt === null) {
      dispatch({ type: "hideTilt" });
    }
  }, [mode.kind, guardianTilt, dispatch]);
  const walletHoldings = useMemo(
    () =>
      (chains ?? []).flatMap((c) =>
        (c.balances as TokenBalance[]).map((b) => ({
          symbol: b.symbol,
          chainId: b.chainId ?? c.chainId,
          value: b.value,
        })),
      ),
    [chains],
  );
  const tiltShowing = mode.kind === "tilt" && guardianTilt !== null;
  const balanceAllocations = useMemo(() => {
    return resolvePlan({ customPlan: config.customPlan, strategy: strategyKey, riskTolerance: balance.risk, anchorCurrency }).legs;
  }, [strategyKey, balance.risk, anchorCurrency, config.customPlan]);

  const heldPctByToken = useMemo(
    () => new Map(walletView.holdings.map((holding) => [holding.symbol, holding.percent])),
    [walletView.holdings],
  );

  // The tokenized-asset lens reads the plan the visitor actually sees: the
  // committed strategy, else the onboarding philosophy (walletless ghost).
  const sleeveLegs = useMemo(() => {
    if (allocations.length > 0) return allocations;
    return resolvePlan({ customPlan: config.customPlan, strategy: config.philosophy, riskTolerance: config.riskTolerance, anchorCurrency }).legs;
  }, [allocations, config.philosophy, config.riskTolerance, anchorCurrency, config.customPlan]);
  const sleevePhilosophy = isNamedPhilosophy(strategyKey)
    ? strategyKey
    : config.valuesPhilosophy ?? null;
  const planPctBySymbol = useMemo(
    () => Object.fromEntries(sleeveLegs.map((l) => [l.token, l.percent])),
    [sleeveLegs],
  );
  const heldPctBySymbol = useMemo(() => Object.fromEntries(heldPctByToken), [heldPctByToken]);
  const planRwaSymbols = useMemo(
    () => [...new Set(sleeveLegs.flatMap((l) => rwaLegFor(l.token)?.symbol ?? []))],
    [sleeveLegs],
  );
  const walletOnlyRwaSymbols = useMemo(
    () => [...new Set([...heldPctByToken.keys()].flatMap((t) => rwaLegFor(t)?.symbol ?? []))]
      .filter((symbol) => !planRwaSymbols.includes(symbol)),
    [heldPctByToken, planRwaSymbols],
  );
  const previewRwaSymbols = useMemo(
    () => [...new Set(balanceAllocations.flatMap((l) => rwaLegFor(l.token)?.symbol ?? []))],
    [balanceAllocations],
  );
  const rwaMarket = useRwaMarket(sleeveOpen);

  // Compare/picker mode: the ring previews the focused philosophy's plan
  // without committing it — the committed alignment/shape/since-last-visit
  // stay on strategyKey; only the ring and its hole read the preview.
  const previewKey =
    (comparing || !hasPlan) && focusedPhilosophy
      ? focusedPhilosophy
      : strategyKey;
  const previewAllocations = useMemo(() => {
    return resolvePlan({ customPlan: config.customPlan, strategy: previewKey, riskTolerance: config.riskTolerance, anchorCurrency }).legs;
  }, [previewKey, config.riskTolerance, anchorCurrency, config.customPlan]);
  const { rules: previewRules, floor: previewFloor } = resolvePlan({ customPlan: config.customPlan, strategy: previewKey, anchorCurrency });
  const previewAlignment = useMemo(
    () => scorePlanAlignment(previewAllocations, heldPctByToken, totalValue, previewRules),
    [previewAllocations, heldPctByToken, totalValue, previewRules],
  );
  const exitCompare = useCallback(() => dispatch({ type: "exitCompare" }), [dispatch]);
  const toggleCompare = useCallback(() => dispatch({ type: "toggleCompare" }), [dispatch]);
  // A coin tap previews; a second tap on the already-focused coin opens
  // the details sheet. The ambient layer blooms from the tap point.
  const handlePhilosophySelect = useCallback(
    (id: string) => {
      const strategyId = id as FinancialStrategy;
      // Custom never starts empty: with no saved plan it opens the editor
      // on the wallet's current exposures.
      if (strategyId === "custom" && !config.customPlan) {
        const global = resolvePlan({ strategy: "global", anchorCurrency });
        const walletDraft = customFromHoldings(walletHoldings);
        const draft = walletDraft ?? customFromLegs(global.legs, {}, null);
        dispatch({
          type: "startCustom",
          draft,
          seed: draft,
          seedLabel: `Starting from ${walletDraft ? "your wallet" : "a global mix"} · you set targets`,
          seededFromWallet: Boolean(walletDraft),
          resume: null,
        });
        return;
      }
      dispatch({ type: "focusPhilosophy", id: strategyId });
      if (strategyId === focusedPhilosophy) {
        trackFunnelEvent("philosophy_details_opened", { strategy: strategyId });
      } else {
        trackFunnelEvent("marquee_select", {
          strategy: strategyId,
          source: hasPlan ? "shield_compare" : "shield_picker",
        });
      }
    },
    [focusedPhilosophy, hasPlan, config.customPlan, walletHoldings, anchorCurrency, dispatch],
  );
  // While comparing, a slice tap only reads the previewed plan's leg —
  // the inspector stays on the philosophy, not the token.
  const handleCompareSliceSelect = useCallback(
    (token: string | null) => dispatch({ type: "selectSlice", token }),
    [dispatch],
  );

  const openProtectionFlow = (
    targetToken: string,
    fromToken?: string,
    amount?: string,
  ) => {
    if (isDemo) {
      showToast("Sign in or connect a wallet to execute real swaps.", "info");
      return;
    }

    const sourceToken = fromToken || getBestFromToken(targetToken);
    const swapAmount = amount !== undefined ? amount : getSwapAmount(sourceToken);

    const sourceTokenObj = chains
      .flatMap((c) => c.balances as TokenBalance[])
      .find((t) => t.symbol === sourceToken && t.value > 0);

    const fromChainId = sourceTokenObj?.chainId;
    // The Exchange speaks config tickers (USDm/BRLm); the plan leg speaks the
    // wallet-facing name (cUSD/cREAL) for the same contract.
    const swapToken = configTokenFor(
      targetToken,
      fromChainId ?? NETWORKS.CELO_MAINNET.chainId,
    );
    let toChainId: number | undefined;

    if (fromChainId && NETWORK_TOKENS[fromChainId]?.includes(swapToken)) {
      toChainId = fromChainId;
    } else {
      const PREFERRED_CHAINS = [
        NETWORKS.CELO_MAINNET.chainId,
        NETWORKS.ARBITRUM_ONE.chainId,
      ];
      for (const id of PREFERRED_CHAINS) {
        if (NETWORK_TOKENS[id]?.includes(swapToken)) {
          toChainId = id;
          break;
        }
      }
      if (!toChainId) {
        for (const [chainIdStr, tokens] of Object.entries(NETWORK_TOKENS)) {
          if (tokens.includes(swapToken)) {
            toChainId = Number(chainIdStr);
            break;
          }
        }
      }
    }

    navigateToSwap({
      fromToken: sourceToken,
      toToken: swapToken,
      amount: swapAmount,
      reason: `Review protection move to ${targetToken} for ${planName}`,
      fromChainId,
      toChainId,
      origin: { source: "shield", asset: targetToken, label: planName },
    });
  };

  const reviewGuardianTilt = () => {
    if (!guardianTilt) return;
    const { instrument, tilt, amountUsd } = guardianTilt;
    dispatch({ type: "hideTilt" });
    navigateToSwap({
      fromToken: getBestFromToken(instrument.symbol),
      toToken: instrument.symbol,
      toChainId: instrument.chainId,
      amount: amountUsd ? String(amountUsd) : undefined,
      reason: tilt.reason,
      origin: { source: "guardian" },
    });
  };

  const getBestFromToken = (targetToken: string): string => {
    const allTokens = chains.flatMap((c) => c.balances as TokenBalance[]);
    const tokensWithBalances = allTokens
      .filter((t) => t.value > 0)
      .sort((a, b) => b.value - a.value);
    if (tokensWithBalances.length === 0) return "USDC";
    if (targetToken === "PAXG") {
      const highInflationTokens = ["KESm", "COPm", "ZARm", "BRLm", "XOFm", "GHSm", "NGNm"];
      const found = tokensWithBalances.find((t) =>
        highInflationTokens.some((hit) => t.symbol.toUpperCase().includes(hit.toUpperCase())),
      );
      if (found) return found.symbol;
    }
    const largestNonTarget = tokensWithBalances.find(
      (t) => t.symbol.toUpperCase() !== targetToken.toUpperCase(),
    );
    return largestNonTarget?.symbol || tokensWithBalances[0]?.symbol || "USDC";
  };

  const getSwapAmount = (fromToken: string): string => {
    const token = chains
      .flatMap((c) => c.balances as TokenBalance[])
      .find((t) => t.symbol === fromToken);
    const balance = token?.value || 0;
    if (balance <= 0) return "10";
    const percentage = config.userGoal === "geographic_diversification" ? 0.25 : 0.5;
    return (balance * percentage).toFixed(2);
  };

  // One truth: the ring's own slices are the plan. The score is exposure
  // overlap — how much of the wallet already follows it.
  const alignment = useMemo(
    () => scorePlanAlignment(allocations, heldPctByToken, totalValue, planRules),
    [allocations, heldPctByToken, totalValue, planRules],
  );

  const prevStrategyRef = useRef(selectedStrategy);
  useEffect(() => {
    if (
      prevStrategyRef.current &&
      selectedStrategy &&
      prevStrategyRef.current !== selectedStrategy
    ) {
      const data = getStrategyById(selectedStrategy);
      const score = alignment.score;
      const msg =
        score == null
          ? `${data?.icon ?? ""} Switched to ${data?.name ?? selectedStrategy}.`
          : `${data?.icon ?? ""} Switched to ${
              data?.name ?? selectedStrategy
            } — ${score}% aligned.`;
      showToast(msg, score != null && score < 50 ? "warning" : "success");
    }
    prevStrategyRef.current = selectedStrategy;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedStrategy]);

  // One-shot notice when a retired HALO/TACO philosophy was migrated to
  // Global on load (see use-protection-profile).
  useEffect(() => {
    if (consumeRetiredPhilosophyNotice()) {
      showToast(
        "HALO/TACO plans were retired — you're on Global Diversification. Tap the ring centre to compare philosophies.",
        "info",
      );
    }
  }, [showToast]);

  const identityKeyFor = useCallback(
    (planKey: string | null | undefined) =>
      planKey === "custom"
        ? config.valuesPhilosophy ?? null
        : isNamedPhilosophy(planKey)
          ? planKey
          : null,
    [config.valuesPhilosophy],
  );
  // Single source of truth: the pattern layer tints with the archetype's
  // own accent token — the same color the ring badge and plan cards use
  // (Sylva's "one palette, derived facets" discipline). Shared with the
  // unconnected morph via shieldPatternFor.
  const pattern = useMemo(() => shieldPatternFor(identityKeyFor(strategyKey)), [strategyKey, identityKeyFor]);

  // Quiet memory: last session's alignment for this plan, so a returning
  // visitor sees the drift without anyone claiming fresh insight.
  const previousAlignment = useSinceLastVisit(
    `shield-alignment:${strategyKey ?? "none"}`,
    hasPlan && alignment.score != null ? Math.round(alignment.score) : null,
  );
  const alignmentSinceHint = (() => {
    if (!hasPlan || !previousAlignment || alignment.score == null) return null;
    const now = Date.now();
    if (now - previousAlignment.at < MIN_SNAPSHOT_AGE_MS) return null;
    const current = Math.round(alignment.score);
    const elapsed = formatElapsed(previousAlignment.at, now);
    if (previousAlignment.value === current) return `steady · ${elapsed}`;
    const dir = current > previousAlignment.value ? "up" : "down";
    return `${dir} from ${previousAlignment.value}% · ${elapsed}`;
  })();

  const shape = deriveShieldShape({
    hasPlan,
    hasFunds: totalValue > 0,
    alignmentScore: alignment.score ?? 0,
    guardianMonitoring: guardianState === "monitoring",
  });

  // "Try a stronger floor" lens — only helps when the wallet already holds
  // MORE dollars than the plan asks for. Under-reserved is the gap CTA's
  // job. The offer opens the existing balance preview — nothing commits.
  const floorOffer = useMemo(
    () =>
      strongerFloorOffer({
        savedRisk: config.riskTolerance,
        planLegs: allocations,
        heldPctByToken,
        floor: planFloor,
      }),
    [config.riskTolerance, allocations, heldPctByToken, planFloor],
  );
  // Resting surfaces only — a resting ring, a tilt preview, or the open
  // floor dial without a draft all count as "nothing else owns the
  // surface" (the machine makes compare/slice/custom/cycle impossible to
  // combine with these anyway).
  const resting =
    mode.kind === "rest" ||
    mode.kind === "tilt" ||
    (mode.kind === "floor" && !balancePreviewing);
  // First-use verb for the hatched wedge — the teaser has no visible
  // verb of its own, so one line names it once, then never again.
  const sleeveCue = useFirstUseCue("shield-sleeve");
  const showFloorPrompt =
    floorOffer !== null &&
    hasPlan &&
    planRingVisible &&
    shape !== "picker" &&
    shape !== "fund" &&
    resting &&
    !sleeveOpen;
  // Offered = the prompt is actually the chosen transition (sleeve back
  // and the compare row are already excluded by showFloorPrompt) on a
  // live, non-demo surface.
  useLensOffered("protect", "floor", showFloorPrompt && !isDemo);
  const selectedAlloc = allocations.find((a) => a.token === focusedToken) ?? null;
  const selectedHeld = focusedToken ? heldPctByToken.get(focusedToken) ?? 0 : 0;
  const gapPct = selectedAlloc ? selectedAlloc.percent - selectedHeld : 0;
  const isPaymentCycle = config.moneyPurpose === "upcoming_payment";
  // Business morph (§5 rail 4): Shield's status rail offers the
  // payment-cycle entry instead of the RWA rail — connected and
  // walletless. The cycle is plan-independent; it needs no ring.
  const businessMorph =
    adaptiveConfig.content.shieldMorph === "cycle" || isPaymentCycle;
  // The CTA offers a gap the user's network can actually fill when one
  // exists — it never disappears because a leg lives elsewhere.
  const sleeveTeaserShowing =
    !businessMorph && !sleeveOpen && !tiltShowing && (resting || mode.kind === "slice");
  const sleeveCueShowing = sleeveTeaserShowing && sleeveCue.show;
  // Opening the sleeve counts as having found it.
  const markSleeveCueSeen = sleeveCue.markSeen;
  useEffect(() => {
    if (sleeveOpen) markSleeveCueSeen();
  }, [sleeveOpen, markSleeveCueSeen]);
  const biggestGap = useMemo(
    () => pickBiggestFillableGap(alignment.legs, chainId),
    [alignment.legs, chainId],
  );

  // The live line — dated macro beats on plan-leg currencies and the
  // local leg's watch cadence. Resting states only: it vanishes while
  // comparing, previewing, or when a slice/cycle or the gap CTA owns the
  // attention (two competing lines never share the surface).
  const {
    data: liveFeed,
    isLoading: feedLoading,
    isStale: feedStale,
    error: feedError,
  } = useProofFeed();
  // The measure the Verify band draws: the ledger's own counts, no invention,
  // and no more rows than the plan legend it replaces (stage floor, §5).
  const ledgerView = useMemo(
    () =>
      ledgerViewFrom(liveFeed, {
        isLoading: feedLoading,
        isStale: feedStale,
        error: feedError,
        maxLegs: shape === "picker" ? undefined : allocations.length,
      }),
    [liveFeed, feedLoading, feedStale, feedError, allocations, shape],
  );
  const liveBeats = useMemo(
    () => shieldBeats({ records: liveFeed?.recent, legs: allocations }),
    [liveFeed, allocations],
  );
  // Rim strikes — one hallmark per anchored record for THIS wallet.
  // Only records carrying a tx hash earn a mark; sample/walletless
  // rings get none.
  const ledgerStrikes = useMemo(
    () =>
      address && !isDemo
        ? (liveFeed?.recent ?? [])
            .filter(
              (r) =>
                r.user?.toLowerCase() === address.toLowerCase() &&
                typeof r.settlementTxHash === 'string' &&
                r.settlementTxHash.length > 0,
            )
            .map((r) => r.settlementTxHash)
        : [],
    [liveFeed, address, isDemo],
  );
  const [acted, setActed] = useState(false);
  // Commits seat the object — the die presses the new metal once.
  const [seatNonce, setSeatNonce] = useState(0);
  // The engraved affordance etches in once per mount — a graver's cut
  // sweeping left to right, never a loop, never replayed.
  const etchedRef = useRef(false);
  // A new wallet or plan discards whatever mode owned the surface
  // (covers the old balance-preview scopeKey reset too).
  const scopeRef = useRef({ address, strategyKey });
  useEffect(() => {
    if (scopeRef.current.address !== address || scopeRef.current.strategyKey !== strategyKey) {
      scopeRef.current = { address, strategyKey };
      dispatch({ type: "reset" });
    }
    setActed(false);
  }, [address, strategyKey, dispatch]);
  const gapCtaShowing =
    resting &&
    shape === "gap" &&
    biggestGap &&
    address &&
    guardianState !== "monitoring";
  const liveLineShowing = resting && !gapCtaShowing;
  const restingText =
    sleeveOpen || comparing
      ? null
      : shape === "quiet"
        ? "Plan aligned."
        : shape === "gap"
          ? !focusedToken && biggestGap
            ? null
            : "Tap a slice to close the gap."
          : shape === "fund"
            ? "Add funds to start. Nothing moves without your approval."
            : "Pick a plan to see what it would hold.";
  // The floor is only a floor when it has something to read.
  const liveBandOffered =
    (liveLineShowing && !sleeveCueShowing && liveBeats.length > 0) ||
    Boolean(restingText) ||
    Boolean(!comparing && alignmentSinceHint) ||
    (businessMorph && !focusedToken && !cycleOpen);

  // The ring is a presenter: one reading slot beneath it, one pill row to
  // choose what fills it — the same grammar Exchange's stage uses (§5: modes
  // transform, never append). Live is the floor the other bands return to,
  // and a band with nothing to read withdraws its pill.
  const [band, setBand] = useState<ShieldBand>("live");
  const guardianBandOffered =
    Boolean(address) &&
    !isDemo &&
    (guardianState === "monitoring" ||
      shape === "quiet" ||
      (alignment.score != null && alignment.score >= 80));
  const bandOptions: StageBandOption<ShieldBand>[] = [
    ...(liveBandOffered ? [{ id: "live" as const, label: "Live" }] : []),
    ...(guardianBandOffered
      ? [{ id: "guardian" as const, label: "Guardian" }]
      : []),
    // Shield keeps no foot tier, so the Verify pill never withdraws: it is
    // the only trust host this tab has, connected or not.
    { id: "verify", label: "Verify" },
  ];
  // A band whose pill has withdrawn falls back to the floor — the reading
  // slot never keeps showing what the row no longer offers.
  const activeBand: ShieldBand =
    band === "guardian" && !guardianBandOffered ? "live" : band;
  // The presenter sits on every resting surface — including the gap CTA,
  // where the dated line itself steps aside but the plan's other readings
  // stay one tap away.
  const presenterShowing = resting && !tiltShowing;
  useEffect(() => {
    if (!presenterShowing) setBand("live");
  }, [presenterShowing]);

  // The slot keeps the height of the tallest band it holds, so opening
  // Verify moves nothing but the ring's own slices. Declared before the
  // loading early return below — hooks must run in the same order on every
  // render.
  const { ref: bandSlotRef, style: bandSlotFloor } = useReservedHeight();

  // The beat→object event: a fresh signal on a plan leg's currency
  // tremors the ring, the standing cadence breathes it — the caption
  // below explains. Silent on the first beat (the ring's arrival owns
  // that move), dead the moment the user acts.
  const { beatKey: activeBeatKey, reportBeat } = useBeatReporter("shield");
  const ringBeat = useBeatImpulse(
    activeBeatKey,
    liveLineShowing && !acted && !tiltShowing,
    { surface: "shield" },
  );
  useInstrumentDwell("shield", liveLineShowing && !acted, acted);

  useShieldIntent({
    address,
    isDemo,
    isLoading,
    portfolio,
    isPreviewing: balance.isPreviewing,
    hasPlan,
    shape,
    allocations,
    heldPctByToken,
    comparing,
    dispatch,
  });

  // Spoken verbs → the same mode machine the gestures drive. Voice
  // previews and inspects; it never commits (design-language §5).
  const voiceRegistry = useVoiceVerbRegistry();
  useEffect(() => {
    if (!voiceRegistry) return;
    return voiceRegistry.register("protect", async (verb) => {
      const q = verb.kind === "slice" ? verb.query.toLowerCase().trim() : "";
      switch (verb.kind) {
        case "shield": {
          const action = verb.action;
          if (action.type === "toggleCompare" && comparing) {
            return "Guardian is already comparing plans.";
          }
          dispatch(action);
          switch (action.type) {
            case "toggleCompare":
              return "Guardian is comparing your philosophies — tap a coin to preview, Use this plan to keep it.";
            case "exitCompare":
              return "Guardian is back on your plan.";
            case "focusPhilosophy": {
              const name = STRATEGIES.find((s) => s.id === action.id)?.name ?? action.id;
              const resolved = resolvePlan({
                customPlan: config.customPlan,
                strategy: action.id,
                riskTolerance: config.riskTolerance,
                anchorCurrency,
              });
              const pct = floorPercent(resolved.legs, resolved.floor);
              return `Guardian is previewing ${name} — ${pct}% dollar reserve. Tap Use this plan to keep it.`;
            }
            case "previewFloor":
              return `Guardian set the reserve preview to ${action.risk}. Tap Apply to save it.`;
            case "selectSlice":
              return action.token === SLEEVE_ID
                ? "Guardian opened the tokenized-assets sleeve."
                : action.token
                  ? `Guardian opened the ${displayToken(action.token)} slice.`
                  : "Guardian closed the slice.";
            case "reset":
              return "Guardian cleared the preview.";
            default:
              return null;
          }
        }
        case "slice": {
          // Resolve the spoken asset against the live legs — symbol,
          // display ticker, label, region, then exposure aliases.
          const token =
            (["dollar", "dollars", "usd", "usdc", "usdm"].includes(q)
              ? allocations.find((l) => l.exposure === "USD")?.token
              : undefined) ??
            (q === "gold" ? allocations.find((l) => l.token.toUpperCase() === "PAXG")?.token : undefined) ??
            allocations.find((l) =>
              [
                l.token,
                displayToken(l.token),
                l.label ?? "",
                l.region ?? "",
              ].some((n) => {
                const name = n.toLowerCase();
                return name && (name === q || name.includes(q) || (q.length > 2 && q.includes(name)));
              }),
            )?.token ?? null;
          if (!token) return null;
          dispatch({ type: "selectSlice", token });
          const leg = allocations.find((l) => l.token === token);
          return `Guardian opened the ${leg?.label ?? displayToken(token)} slice.`;
        }
        case "biggest_gap": {
          if (!biggestGap) return null;
          dispatch({ type: "selectSlice", token: biggestGap.token });
          return `Guardian opened the ${displayToken(biggestGap.token)} slice — the biggest gap.`;
        }
        default:
          return null;
      }
    });
  }, [voiceRegistry, comparing, allocations, biggestGap, config.customPlan, config.riskTolerance, anchorCurrency, dispatch]);

  const learnMix = useMemo(() => {
    const legs = resolvePlan({ customPlan: config.customPlan, strategy: focusedPhilosophy, riskTolerance: config.riskTolerance, anchorCurrency }).legs;
    if (legs.length > 0) return mixFromLegs(legs);
    return mixForPhilosophy(focusedPhilosophy);
  }, [focusedPhilosophy, config.riskTolerance, anchorCurrency, config.customPlan]);
  const learnMixLabel = mixLabelFor(
    focusedPhilosophy,
    learnMix,
    STRATEGIES.find((s) => s.id === focusedPhilosophy)?.name,
  );
  const learnRates: InflationRates = useMemo(() => {
    const byRegion: Record<string, number> = {};
    for (const [region, entry] of Object.entries(FALLBACK_INFLATION_DATA)) {
      byRegion[region] = entry.avgRate;
    }
    const local = localInflationRate(userRegion, byRegion);
    return {
      local,
      usd: byRegion.USA ?? 4.1,
      eur: byRegion.Europe ?? 6.8,
      africa: byRegion.Africa ?? local,
      latam: byRegion.LatAm ?? local,
      asia: byRegion.Asia ?? local,
      europe: byRegion.Europe ?? 6.8,
    };
  }, [userRegion]);
  const currencyCode = riskData?.code ?? "USD";
  const learnAmount =
    learnAmountOverride ??
    (totalValue > 0 ? Math.max(1, Math.round(totalValue)) : exampleSavingsFor(currencyCode));
  const learnSeries = useMemo(
    () => seriesFor(learnAmount, learnMix, learnRates, 5),
    [learnAmount, learnMix, learnRates],
  );

  // Keep the plan Guardian follows in step with the plan the user just
  // chose — silently, only when a cached wallet proof exists (a plan
  // commit must never surprise the user with a signature prompt). When
  // there's no proof, Limits & controls shows the mismatch with a
  // one-tap "Follow" instead.
  const followOnGuardian = useCallback(
    (plan: FinancialStrategy) => {
      if (
        address &&
        !isDemo &&
        vault.vault?.strategy &&
        getCachedWalletAuth(address)
      ) {
        void vault.updateStrategy(address, plan, allocationPlanFromResolved(resolvePlan({
          strategy: plan, riskTolerance: config.riskTolerance, anchorCurrency,
        }))).then((saved) => {
          if (!saved) showToast('Plan saved on this device. Guardian targets could not be synced; use Follow in Guardian.', 'warning');
        }).catch(() => showToast('Guardian targets could not be synced.', 'warning'));
      }
    },
    [address, isDemo, vault, config.riskTolerance, anchorCurrency, showToast],
  );

  const commitFocusedPlan = useCallback(() => {
    if (!focusedPhilosophy) return;
    // A shared plan card settles when the committed plan is the card's —
    // coarse attribution only (source card), never the plan's numbers.
    if (shareLandingFor("plan_card") === focusedPhilosophy) {
      trackFunnelEvent("share_settled", { source: "plan_card" });
    }
    if (isDemo) {
      setDemoStrategy(focusedPhilosophy);
    } else {
      setFinancialStrategy(focusedPhilosophy);
    }
    dispatch({ type: "reset" });
    setSeatNonce(Date.now());
    if (!isDemo) setMultipleConfig({ planCommittedAt: new Date().toISOString() });
    haptics.confirm();
    if (!isDemo) followOnGuardian(focusedPhilosophy);
    if (!isDemo && address && chainId) {
      void Promise.resolve(
        recordActivity({
          action: "protection",
          chainId,
          networkType: NETWORKS.CELO_MAINNET.chainId === chainId ? "mainnet" : "testnet",
        }),
      ).catch(() => {});
    }
  }, [address, chainId, focusedPhilosophy, recordActivity, setFinancialStrategy, followOnGuardian, isDemo, setDemoStrategy, dispatch, setMultipleConfig]);

  // "Adjust this plan": the plan the ring actually shows (risk-adjusted,
  // anchored legs) becomes a Custom draft; null seeds a standalone Global
  // baseline with no named values.
  const startTweak = useCallback(
    (from: string | null, resume: string | null = null) => {
      const base = resolvePlan(
        from
          ? {
              strategy: from,
              customPlan: config.customPlan,
              riskTolerance: config.riskTolerance,
              anchorCurrency,
            }
          : { strategy: "global", anchorCurrency },
      );
      if (base.legs.length === 0) return;
      const holdingsDraft = !from ? customFromHoldings(walletHoldings) : null;
      const draft =
        holdingsDraft ??
        customFromLegs(
          base.legs,
          from ? base.rules : {},
          from ? (from === "custom" ? config.customPlan?.from ?? null : from) : null,
        );
      dispatch({
        type: "startCustom",
        draft,
        seed: draft,
        seedLabel:
          draft.from && STRATEGIES.some((s) => s.id === draft.from)
            ? `Starting from ${STRATEGIES.find((s) => s.id === draft.from)?.name} · you set targets`
            : `Starting from ${holdingsDraft ? "your wallet" : from === "custom" ? "your saved mix" : "a global mix"} · you set targets`,
        seededFromWallet: Boolean(holdingsDraft),
        resume,
      });
      haptics.tap();
    },
    [config.customPlan, config.riskTolerance, anchorCurrency, walletHoldings, dispatch],
  );
  const draftPlan = useMemo(
    () => (customDraft ? resolvePlan({ strategy: "custom", customPlan: customDraft, anchorCurrency }) : null),
    [customDraft, anchorCurrency],
  );
  const addable = useMemo(
    () => (customDraft ? addableExposures(customDraft, walletHoldings) : []),
    [customDraft, walletHoldings],
  );
  const cancelCustom = useCallback(() => {
    dispatch({ type: "cancelCustom" });
    haptics.tap();
  }, [dispatch]);
  const saveCustom = useCallback(() => {
    if (!customDraft) return;
    if (isDemo) {
      showToast("Sample only. Exit sample mode to save a custom plan.", "info");
      return;
    }
    const valuesPhilosophy = isNamedPhilosophy(customDraft.from) ? customDraft.from : null;
    setMultipleConfig({
      customPlan: customDraft,
      philosophy: "custom",
      valuesPhilosophy,
      riskTolerance: "Balanced",
      planCommittedAt: new Date().toISOString(),
    });
    dispatch({ type: "reset" });
    haptics.confirm();
    showToast("Custom plan saved. Your holdings have not moved.", "success");
    if (address && getCachedWalletAuth(address)) {
      const target = guardianPlanForShield({
        planId: "custom",
        valuesPhilosophy,
        customPlan: customDraft,
        riskTolerance: "Balanced",
        anchorCurrency,
      });
      if (target) {
        void vault.updateStrategy(address, target.strategy, target.allocationPlan).then((saved) => {
          if (!saved) showToast('Plan saved on this device. Guardian targets could not be synced; use Limits & controls in Guardian.', 'warning');
        }).catch(() => showToast('Guardian targets could not be synced.', 'warning'));
      }
    }
  }, [customDraft, setMultipleConfig, showToast, isDemo, address, vault, anchorCurrency, dispatch]);

  const guardianTarget = useMemo(
    () =>
      guardianPlanForShield({
        planId: strategyKey,
        valuesPhilosophy: config.valuesPhilosophy ?? null,
        customPlan: config.customPlan,
        riskTolerance: config.riskTolerance,
        anchorCurrency,
      }),
    [strategyKey, config.valuesPhilosophy, config.customPlan, config.riskTolerance, anchorCurrency],
  );
  const guardianSynced = sameGuardianPlan(vault.vault, guardianTarget);
  const [planSyncing, setPlanSyncing] = useState(false);
  const syncPlanToGuardian = useCallback(() => {
    if (!address || !guardianTarget || planSyncing) return;
    setPlanSyncing(true);
    void vault.updateStrategy(address, guardianTarget.strategy, guardianTarget.allocationPlan)
      .then((saved) => {
        if (!saved) showToast("Guardian targets could not be synced.", "warning");
      })
      .catch(() => showToast("Guardian targets could not be synced.", "warning"))
      .finally(() => setPlanSyncing(false));
  }, [address, guardianTarget, planSyncing, vault, showToast]);

  // Privacy switch — every dollar figure (gap CTA, slice inspector) renders
  // through formatMoney so the eye toggle masks it.
  const { formatMoney: fmt } = useBalanceVisibility();

  if (address && !isDemo && isLoading && portfolio?.lastUpdated == null) {
    return <ProtectionSkeleton />;
  }

  // In compare the rail's checked coin falls back to the current plan, so
  // the hole names that plan even before the user picks another.
  const effectiveFocus = comparing
    ? focusedPhilosophy ?? strategyKey
    : focusedPhilosophy;
  // Hole copy for compare/picker — the previewed mix's reserve target, the
  // same face the resting hole uses. The plan's name lives in the
  // FocusedPlanLine beneath the rail (§3: one job per block).
  const compareHole = (() => {
    if (!effectiveFocus) {
      return { label: "Choose a philosophy", hint: "" };
    }
    const reserve = {
      number: `${floorPercent(previewAllocations, previewFloor)}%`,
      label: `${reserveLabel(previewFloor).toLowerCase()} reserve`,
    };
    if (hasPlan && effectiveFocus === strategyKey) {
      return { ...reserve, hint: "Your plan" };
    }
    return {
      ...reserve,
      hint: hasPlan ? compactPlanDelta(allocations, previewAllocations) : "",
    };
  })();

  const draftLeg = draftPlan?.legs.find((l) => l.token === focusedToken) ?? null;
  const draftIndex = customDraft && draftLeg ? sliceIndexForLeg(customDraft, draftLeg) : -1;
  const draftSlice = customDraft && draftIndex >= 0 ? customDraft.slices[draftIndex] : null;
  const stepDraft = (direction: 1 | -1) => {
    if (!customDraft || draftIndex < 0) return;
    const next = stepSlice(customDraft, draftIndex, direction);
    dispatch({ type: "updateDraft", draft: next });
    if (next.slices.length < customDraft.slices.length) {
      dispatch({ type: "selectSlice", token: null });
    }
    haptics.tap();
  };
  const customName = customDraft
    ? customDraft.from
      ? `Custom · from ${STRATEGIES.find((s) => s.id === customDraft.from)?.name ?? "a plan"}`
      : customSeededFromWallet
        ? "Custom · from your wallet"
        : "Custom · your mix"
    : "";
  // "Tweak this plan" is subordinate to the commit CTA it sits beside, so it
  // wears the quiet link register rather than a third CTA hue (it was violet,
  // against teal commit buttons on this tab and blue everywhere else).
  const tweakButton = (from: string | null, testId: string) =>
    from && !isDemo ? (
      <button
        type="button"
        data-testid={testId}
        onClick={() => startTweak(from)}
        className="link-quiet shrink-0"
      >
        {from === "custom" ? "Edit custom plan" : "Adjust this plan"}
      </button>
    ) : null;

  const customEditor = customDraft && draftPlan && (
    <div data-testid="shield-custom-editor">
      <ProtectionPlanRing
        strategyKey="custom"
        identityStrategyKey={isNamedPhilosophy(customDraft.from) ? customDraft.from : null}
        customPlan={customDraft}
        legs={draftPlan.legs}
        forcePlanLegs
        balancePreview
        savedLegs={allocations}
        ghostLegs={hasPlan ? allocations : undefined}
        ghostLabel="saved plan"
        portfolio={activePortfolio as MultichainPortfolio}
        selectedToken={draftLeg ? focusedToken : null}
        onSelectToken={(token) => dispatch({ type: "selectSlice", token })}
        alignmentScore={null}
        holeOverride={draftLeg ? undefined : { label: customName, hint: "Tap a slice to adjust · not saved" }}
        floor={draftPlan.floor}
        controls={
          <div className="mt-3 space-y-2" data-testid="custom-plan-controls">
            {customSeedLabel ? (
              <p
                data-testid="custom-provenance"
                className="text-center text-2xs font-semibold text-gray-500 dark:text-gray-400"
              >
                {customSeedLabel}
              </p>
            ) : null}
            {draftLeg && draftSlice ? (
              <div className="flex flex-wrap items-center justify-center gap-3" data-testid="custom-slice-stepper">
                <button
                  type="button"
                  data-testid="custom-step-down"
                  aria-label={`Decrease ${draftLeg.label ?? draftLeg.token} by ${CUSTOM_STEP}%`}
                  onClick={() => stepDraft(-1)}
                  disabled={customDraft.slices.length <= 2 && draftSlice.target <= CUSTOM_STEP}
                  className="min-h-tap min-w-tap rounded-full bg-gray-100 dark:bg-white/10 text-sm font-bold text-gray-900 dark:text-white disabled:opacity-40"
                >
                  −{CUSTOM_STEP}
                </button>
                <span className="text-sm font-bold text-gray-900 dark:text-white tabular-nums" aria-live="polite">
                  {draftLeg.label ?? draftLeg.token} {draftSlice.target}%
                </span>
                <button
                  type="button"
                  data-testid="custom-step-up"
                  aria-label={`Increase ${draftLeg.label ?? draftLeg.token} by ${CUSTOM_STEP}%`}
                  onClick={() => stepDraft(1)}
                  disabled={draftSlice.target >= 100 - CUSTOM_STEP * (customDraft.slices.length - 1)}
                  className="min-h-tap min-w-tap rounded-full bg-gray-100 dark:bg-white/10 text-sm font-bold text-gray-900 dark:text-white disabled:opacity-40"
                >
                  +{CUSTOM_STEP}
                </button>
                {(() => {
                  const seedSlice = customSeed?.slices.find(
                    (s) => s.exposure === draftSlice.exposure && (s.prefer ?? null) === (draftSlice.prefer ?? null),
                  );
                  const delta = !seedSlice
                    ? "new slice"
                    : seedSlice.target !== draftSlice.target
                      ? `${seedSlice.target}% → ${draftSlice.target}%`
                      : null;
                  return delta ? (
                    <span
                      data-testid="custom-slice-delta"
                      className="text-2xs font-semibold text-gray-500 dark:text-gray-400 tabular-nums"
                    >
                      {delta}
                    </span>
                  ) : null;
                })()}
                {draftLeg.why ? (
                  <p
                    data-testid="custom-slice-why"
                    className="basis-full text-center text-2xs text-gray-500 dark:text-gray-400"
                  >
                    {draftLeg.why}
                  </p>
                ) : null}
              </div>
            ) : addingSlice ? (
              <div className="flex flex-wrap justify-center gap-1.5" data-testid="custom-add-options">
                {addable.map((a) => (
                  <button
                    key={a.exposure}
                    type="button"
                    data-testid={`custom-add-${a.exposure}`}
                    onClick={() => {
                      dispatch({ type: "updateDraft", draft: addSlice(customDraft, a.exposure) });
                      dispatch({ type: "setAddingSlice", adding: false });
                      haptics.tap();
                    }}
                    className="min-h-tap px-3 rounded-full bg-gray-100 dark:bg-white/10 text-xs font-semibold text-gray-900 dark:text-white"
                  >
                    {a.label}
                    {a.chain && <span className="font-medium text-gray-500 dark:text-gray-400"> · {a.chain}</span>}
                  </button>
                ))}
              </div>
            ) : customDraft.slices.length < CUSTOM_MAX_SLICES && addable.length > 0 ? (
              <button
                type="button"
                data-testid="custom-add"
                onClick={() => { dispatch({ type: "setAddingSlice", adding: true }); haptics.tap(); }}
                className="mx-auto flex min-h-tap items-center rounded-full px-3 text-xs font-semibold text-action dark:text-action hover:bg-action/8 dark:hover:bg-action/15 transition-colors"
              >
                + Add
              </button>
            ) : null}
            <p
              data-testid="custom-exact-note"
              className="text-center text-2xs text-gray-500 dark:text-gray-400"
            >
              Saves these exact percentages. The reserve setting goes back to Balanced.
            </p>
            <div className="flex justify-center gap-2">
              <button
                type="button"
                data-testid="custom-save"
                onClick={saveCustom}
                disabled={isDemo}
                className="min-h-tap px-5 rounded-full text-sm font-semibold bg-action-fill text-white hover:bg-action-fill-hover active:bg-action-fill-hover transition-colors disabled:opacity-50"
              >
                Save plan
              </button>
              <button
                type="button"
                data-testid="custom-cancel"
                onClick={cancelCustom}
                className="min-h-tap px-4 rounded-full text-sm font-semibold text-gray-600 dark:text-gray-300"
              >
                Cancel
              </button>
            </div>
          </div>
        }
      />
    </div>
  );

  const guardianActivityContext =
    guardianState === "monitoring" && address && focusedToken && !isSleeveSelection(focusedToken)
      ? {
          summary: `${focusedToken} — ${selectedHeld.toFixed(0)}% held${
            selectedAlloc ? ` vs ${selectedAlloc.percent}% target` : ""
          }`,
          prompt: `Guardian, what's the status on my ${focusedToken} holding (${selectedHeld.toFixed(
            0,
          )}% held${selectedAlloc ? ` vs ${selectedAlloc.percent}% target` : ""}) for my ${planName} plan?`,
        }
      : undefined;


  const bandReading =
    activeBand === "verify" ? (
      <ShieldVerifyBand view={ledgerView} compact={shape === "picker"} />
    ) : activeBand === "guardian" ? (
      <ShieldGuardianBand
        monitoring={guardianState === "monitoring"}
        planName={planName}
        activityContext={guardianActivityContext}
        onOpenActivity={() => navigateToGuardian(guardianActivityContext)}
        onSetUp={setUpGuardian}
        sync={
          address && guardianTarget && !isDemo
            ? {
                synced: guardianSynced,
                syncing: planSyncing,
                onSync: syncPlanToGuardian,
              }
            : null
        }
      />
    ) : (
      <div data-testid="shield-live-band" className="mt-2 space-y-1.5 text-center">
        {liveLineShowing && !sleeveCueShowing && (
          <LiveLine
            testId="shield-live-line"
            beats={liveBeats.map((b) => ({ key: b.key, content: b.text }))}
            alive={!acted && !cycleOpen && !tiltShowing}
            onBeatChange={reportBeat}
            className="block text-2xs font-semibold text-gray-500 dark:text-gray-400"
          />
        )}
        {restingText && (
          <p
            data-testid={shape === "quiet" ? "shield-quiet" : undefined}
            className="text-xs text-gray-600 dark:text-gray-300"
          >
            {restingText}
          </p>
        )}
        {!comparing && alignmentSinceHint && (
          <p
            data-testid="shield-since-last-visit"
            className="text-3xs font-medium text-gray-400 dark:text-gray-500 tabular-nums"
          >
            {alignmentSinceHint}
          </p>
        )}
        {businessMorph && !focusedToken && !cycleOpen && (
          <button
            type="button"
            data-testid="cycle-entry"
            onClick={() => openCycle("next")}
            className="min-h-tap text-2xs font-semibold text-blue-600 dark:text-blue-400"
          >
            What FX timing costs your next payment →
          </button>
        )}
      </div>
    );

  const presenter = (
    <StageBands
      testIdBase="shield"
      groupLabel="What the plan shows"
      options={bandOptions}
      active={activeBand}
      onSelect={(id) => {
        haptics.tap();
        // The active pill is the exit, and Live is the floor it returns to.
        setBand(id === activeBand ? "live" : id);
      }}
    />
  );

  // The ring's reading slot, mounted wherever the resting object sits —
  // ring shapes and the plan picker both present, so no shape loses trust.
  // Only the reading is floored: the pill row is a constant, so opening a
  // band moves the words, never the ring or the page.
  const presenterSlot = presenterShowing ? (
    <>
      <div ref={bandSlotRef} style={bandSlotFloor}>
        {bandReading}
      </div>
      {presenter}
    </>
  ) : null;

  const ringStatus = (
    <span data-testid="shield-ring-status" className="shrink-0">
      {shape === "fund" ? (
        <StatusBadge label="Wallet needs funds" tone="warning" compact />
      ) : shape === "gap" ? (
        <StatusBadge label="Plan needs review" tone="info" compact />
      ) : shape === "picker" ? (
        <StatusBadge label="Choose a plan" tone="neutral" compact />
      ) : (
        <StatusBadge label="Plan aligned" tone="ready" compact />
      )}
    </span>
  );

  // Verify is a band of the object, not a panel under it: the ring re-slices
  // into the ledger, so the badge it wears becomes the chain's own verdict
  // and the plan's own controls step aside for the reading.
  const verifyBandShowing = activeBand === "verify";
  const ringBadge = verifyBandShowing ? <VerifierSealChip /> : ringStatus;

  const object = (
    <div
      onPointerDownCapture={() => setActed(true)}
      onFocusCapture={() => setActed(true)}
    >
      {customEditor || (
      <>
      {shape === "picker" && (
        <div data-testid="shield-picker">
          {/* The picker IS the compact ring + coin rail: a coin previews
              the philosophy's legs in the empty track, a second tap opens
              details, "Use this plan" commits. Nothing appends below. */}
          <ProtectionPlanRing
            strategyKey={previewKey ?? archetypeToStrategy(ARCHETYPE_ORDER[0])}
            identityStrategyKey={identityKeyFor(previewKey ?? archetypeToStrategy(ARCHETYPE_ORDER[0]))}
            customPlan={config.customPlan}
            legs={previewAllocations}
            savedLegs={[]}
            portfolio={activePortfolio as MultichainPortfolio}
            selectedToken={null}
            onSelectToken={() => {}}
            alignmentScore={null}
            empty
            compact
            holeOverride={compareHole}
            floor={previewFloor}
            statusBadge={ringStatus}
          />
          <PhilosophyCoinRail
            selected={focusedPhilosophy}
            onSelect={handlePhilosophySelect}
            onTapPoint={(x, y) => ambient?.reportTapOrigin(x, y)}
          />
          <FocusedPlanLine
            strategyId={focusedPhilosophy}
            legs={focusedPhilosophy ? previewAllocations : undefined}
            detailsCue={Boolean(focusedPhilosophy) && !philosophyDetailsOpen}
          />
          {focusedPhilosophy && !philosophyDetailsOpen && (
            <div className="mt-1 flex justify-center gap-2">
              <button
                type="button"
                data-testid="picker-commit"
                onClick={commitFocusedPlan}
                className="min-h-tap px-6 rounded-full text-sm font-semibold bg-action-fill text-white hover:bg-action-fill-hover active:bg-action-fill-hover transition-colors"
              >
                Use this plan
              </button>
              {tweakButton(focusedPhilosophy, "picker-tweak")}
            </div>
          )}
          {!isDemo && (
            <div className="mt-1 flex justify-center">
              <button
                type="button"
                data-testid="build-my-mix"
                onClick={() => startTweak(null)}
                className="link-quiet shrink-0"
              >
                Build my own plan
              </button>
            </div>
          )}
          {presenterSlot}
        </div>
      )}
      {planRingVisible && shape !== "picker" && (
        <div data-testid="shield-ring" data-comparing={comparing || undefined}>
          <motion.div
            data-testid="beat-impulse"
            data-impulse={ringBeat.impulse ?? "none"}
            animate={ringBeat.controls}
          >
          <ProtectionPlanRing
            strategyKey={previewKey}
            identityStrategyKey={identityKeyFor(previewKey)}
            customPlan={config.customPlan}
            legs={
              comparing
                ? previewAllocations
                : tiltShowing && guardianTilt
                  ? guardianTilt.legs
                  : balance.isPreviewing
                    ? balanceAllocations
                    : allocations
            }
            forcePlanLegs={comparing || tiltShowing}
            compact={comparing}
            ghostLegs={
              comparing || tiltShowing
                ? allocations
                : guardianTilt && !balance.isPreviewing
                  ? guardianTilt.legs
                  : undefined
            }
            ghostLabel={!comparing && !tiltShowing && guardianTilt ? "Guardian suggestion" : undefined}
            holeOverride={
              comparing
                ? compareHole
                : tiltShowing && guardianTilt
                  ? { label: tiltLabel(guardianTilt.tilt), hint: "Guardian suggestion · not saved" }
                  : undefined
            }
            holeActionLabel={comparing ? "Exit compare" : undefined}
            balancePreview={balance.isPreviewing}
            savedLegs={allocations}
            portfolio={activePortfolio as MultichainPortfolio}
            selectedToken={focusedToken}
            sample={isDemo}
            onSelectToken={comparing ? handleCompareSliceSelect : handleMarqueeSelect}
            alignmentScore={comparing ? previewAlignment.score : alignment.score}
            empty={shape === "fund"}
            onHoleTap={balance.isPreviewing ? undefined : toggleCompare}
            holeHintOverride={
              comparing && focusedPhilosophy ? "under this plan" : undefined
            }
            sleeveOpen={sleeveOpen}
            monitoring={guardianState === "monitoring"}
            sleeveTeaser={sleeveTeaserShowing}
            suggestionTeaser={
              guardianTilt && !tiltShowing && (resting || mode.kind === "slice")
                ? `Guardian suggests ${tiltLabel(guardianTilt.tilt)}`
                : undefined
            }
            stilled={acted}
            seatNonce={seatNonce}
            planCommittedAt={config.planCommittedAt}
            ledgerStrikes={ledgerStrikes}
            floor={comparing ? previewFloor : planFloor}
            ledgerView={
              verifyBandShowing && !balance.isPreviewing
                ? ledgerView
                : null
            }
            statusBadge={balance.isPreviewing ? undefined : ringBadge}
            controls={verifyBandShowing ? undefined : tiltShowing && guardianTilt ? (
              <div className="mt-3 space-y-2" data-testid="guardian-tilt-preview">
                <p className="text-center text-xs text-gray-600 dark:text-gray-300">
                  {guardianTilt.tilt.reason}
                </p>
                <div className="flex justify-center gap-2">
                  <button
                    type="button"
                    data-testid="guardian-tilt-review"
                    onClick={reviewGuardianTilt}
                    className="min-h-tap px-5 rounded-full text-sm font-semibold bg-action-fill text-white hover:bg-action-fill-hover active:bg-action-fill-hover transition-colors"
                  >
                    Review in Exchange
                  </button>
                  <button
                    type="button"
                    onClick={() => { dispatch({ type: "hideTilt" }); haptics.tap(); }}
                    className="min-h-tap px-4 rounded-full text-sm font-semibold text-gray-600 dark:text-gray-300"
                  >
                    Not now
                  </button>
                </div>
              </div>
            ) : !comparing ? (
              <div className="mt-3">
                {mode.kind === "floor" ? (
                  <>
                    <PlanFloorControl
                      value={balance.risk}
                      legs={balance.isPreviewing ? balanceAllocations : allocations}
                      savedLegs={allocations}
                      isPreviewing={balance.isPreviewing}
                      onInteraction={() => setActed(true)}
                      floor={planFloor}
                      accent={identityAccent(identityKeyFor(strategyKey))}
                      onChange={(risk) => {
                        balance.select(risk);
                        trackFunnelEvent('marquee_select', { source: 'shield_balance', selection: risk });
                      }}
                      onApply={isDemo ? undefined : () => {
                        if (balance.commit()) {
                          setSeatNonce(Date.now());
                          haptics.confirm();
                          showToast('Balance saved. Your holdings have not moved.', 'success');
                          if (address && strategyKey && strategyKey !== 'custom' && vault.vault && getCachedWalletAuth(address)) {
                            const committed = allocationPlanFromResolved(resolvePlan({
                              strategy: strategyKey, riskTolerance: balance.risk, anchorCurrency,
                            }));
                            void vault.updateStrategy(address, strategyKey, committed).then((saved) => {
                              if (!saved) showToast('Balance saved on this device. Guardian targets could not be synced; use Follow in Guardian.', 'warning');
                            }).catch(() => showToast('Guardian targets could not be synced.', 'warning'));
                          }
                        }
                      }}
                      onCancel={() => { balance.cancel(); haptics.tap(); }}
                      floorOffer={showFloorPrompt ? floorOffer : null}
                      onFloorOffer={() => {
                        if (!floorOffer) return;
                        balance.select(floorOffer.next);
                        haptics.tap();
                        if (!isDemo) trackFunnelEvent("lens_open", { tab: "protect", lens: "floor" });
                      }}
                    />
                    {!balance.isPreviewing && (
                      <button
                        type="button"
                        data-testid="floor-done"
                        onClick={() => { dispatch({ type: "closeFloor" }); haptics.tap(); }}
                        className="mt-1 w-full text-2xs font-semibold text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 transition-colors"
                      >
                        Done
                      </button>
                    )}
                  </>
                ) : mode.kind === "rest" || mode.kind === "tilt" ? (
                  // The resting door — the floor is engraved beneath the
                  // object like provenance, not mounted as a control. The
                  // offer and the tweak ride the same quiet line. The row
                  // etches itself in once on mount — one graver's cut.
                  <motion.div
                    data-testid="floor-affordance-row"
                    className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1"
                    initial={etchedRef.current || reducedMotion ? false : { clipPath: "inset(-2px 100% -2px 0)" }}
                    animate={{ clipPath: "inset(-2px 0% -2px 0)" }}
                    transition={{ duration: 0.65, ease: [0.3, 0.8, 0.3, 1] }}
                    onAnimationComplete={() => { etchedRef.current = true; }}
                  >
                    <button
                      type="button"
                      data-testid="floor-affordance"
                      onClick={() => { dispatch({ type: "openFloor" }); haptics.tap(); }}
                      className="min-h-tap px-1 text-2xs font-semibold text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 transition-colors"
                    >
                      {reserveLabel(planFloor)} reserve · {floorPercent(allocations, planFloor)}%
                    </button>
                    {showFloorPrompt && floorOffer && (
                      <button
                        type="button"
                        data-testid="shield-floor-prompt"
                        onClick={() => {
                          balance.select(floorOffer.next);
                          haptics.tap();
                          if (!isDemo) trackFunnelEvent("lens_open", { tab: "protect", lens: "floor" });
                        }}
                        className="min-h-tap px-1 text-2xs font-semibold text-blue-600 dark:text-blue-400"
                      >
                        Wallet holds {floorOffer.heldFloor}% — try a larger reserve →
                      </button>
                    )}
                    {tweakButton(strategyKey, "custom-tweak")}
                  </motion.div>
                ) : null}
                {!businessMorph && !sleeveOpen && mode.kind === "floor" &&
                  balance.isPreviewing &&
                  (previewRwaSymbols.length > 0 || planRwaSymbols.length > 0 || walletOnlyRwaSymbols.length > 0) && (
                    <p data-testid="rwa-preview-context" className="mt-2 text-2xs text-ink-muted">
                      Preview plan · {previewRwaSymbols.length > 0
                        ? `tokenized ${previewRwaSymbols.join(" · ")}`
                        : `no tokenized assets${walletOnlyRwaSymbols.length > 0 ? ` · wallet holds ${walletOnlyRwaSymbols.join(" · ")}` : ""}`}
                    </p>
                  )}
                {/* The sleeve entry lives ON the object — the hatched
                    teaser wedge is the door, not a link beneath it. */}
              </div>
            ) : undefined}
          />
          </motion.div>
          {sleeveCueShowing && (
            <p
              data-testid="sleeve-teaser-cue"
              className="mt-2 text-center text-2xs font-semibold text-gray-500 dark:text-gray-400"
            >
              Hatched wedge: tokenized assets · tap it to look inside
            </p>
          )}
          {presenterSlot}
          {/* Compare transformation: the coin rail slides in under the
              compact ring — a tap previews, a second tap opens details,
              "Use this plan" commits. */}
          <AnimatePresence>
            {comparing && (
              <div data-testid="shield-compare" className="mt-3 space-y-2">
                <PhilosophyCoinRail
                  selected={focusedPhilosophy ?? strategyKey}
                  onSelect={handlePhilosophySelect}
                  onTapPoint={(x, y) => ambient?.reportTapOrigin(x, y)}
                />
                <FocusedPlanLine
                  strategyId={focusedPhilosophy ?? strategyKey}
                  legs={previewAllocations}
                  detailsCue={Boolean(focusedPhilosophy) && !philosophyDetailsOpen}
                />
                <div className="flex justify-center gap-2">
                  {focusedPhilosophy && focusedPhilosophy !== strategyKey && !philosophyDetailsOpen && !focusedToken && (
                    <button
                      type="button"
                      data-testid="compare-commit"
                      onClick={commitFocusedPlan}
                      className="min-h-tap px-6 rounded-full text-sm font-semibold bg-action-fill text-white hover:bg-action-fill-hover active:bg-action-fill-hover transition-colors"
                    >
                      Use this plan
                    </button>
                  )}
                  {tweakButton(focusedPhilosophy ?? strategyKey, "compare-tweak")}
                </div>
              </div>
            )}
          </AnimatePresence>
          {gapCtaShowing && (
            <div data-testid="shield-gap-cta" className="mt-3">
              <button
                type="button"
                data-testid="shield-biggest-gap-cta"
                onClick={() => handleMarqueeSelect(biggestGap.token)}
                className="min-h-tap w-full rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold px-4 transition-colors"
              >
                Close the biggest gap: {biggestGap.token} ~
                {fmt((biggestGap.gap / 100) * totalValue)}
              </button>
            </div>
          )}
          {shape === "fund" && resting && (
            <div data-testid="shield-fund" className="mt-3 space-y-2">
              {isMiniPay ? (
                <p className="text-sm text-gray-600 dark:text-gray-300">
                  Add cash with + in MiniPay.
                </p>
              ) : (
                <button
                  type="button"
                  onClick={async () => {
                    if (!address) return;
                    try {
                      await navigator.clipboard.writeText(address);
                      showToast("Address copied", "success");
                    } catch {
                      showToast("Could not copy address", "error");
                    }
                  }}
                  className="min-h-tap w-full rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold px-4 transition-colors"
                >
                  Copy address
                </button>
              )}
            </div>
          )}
        </div>
      )}
      </>
      )}
    </div>
  );

  // The sleeve is shape-independent: a deep-link (?sleeve=rwa) or a vault
  // tap opens it even on the picker shape — the doorway must work
  // walletless and planless.
  // A coin tap only previews — the philosophy inspector opens on the
  // second tap (philosophyDetailsOpen). Slice taps still route normally.
  const inspectorSel =
    mode.kind === "compare"
      ? (mode.token ?? (mode.focus.details ? mode.focus.id : null))
      : mode.kind === "slice"
        ? isSleeveSelection(mode.token) || shape !== "picker"
          ? mode.token
          : null
        : mode.kind === "rest"
          ? shape === "picker" && mode.focus.details
            ? mode.focus.id
            : null
          : null;

  const inspector = (
    <ShieldSliceInspector
      inspectorSel={inspectorSel}
      isPreviewing={balance.isPreviewing}
      comparing={comparing}
      focusedPhilosophy={focusedPhilosophy}
      focusedToken={focusedToken}
      focusedHeldAs={heldAsLine(
        walletView.holdings.find((h) => h.symbol === focusedToken),
        walletView.totalUsd,
      )}
      shape={shape}
      strategyKey={strategyKey}
      setFocusedToken={setFocusedToken}
      setFocusedPhilosophy={setFocusedPhilosophy}
      sleeveOpen={sleeveOpen}
      rwa={rwa}
      rwaServOn={rwaServOn}
      setRwaServOn={setRwaServOn}
      rwaMarket={rwaMarket.market}
      planPctBySymbol={planPctBySymbol}
      heldPctBySymbol={heldPctBySymbol}
      sleevePhilosophy={sleevePhilosophy}
      allocations={allocations}
      previewAllocations={previewAllocations}
      alignmentLegs={alignment.legs}
      chainId={chainId}
      address={address}
      learnAmount={learnAmount}
      setLearnAmountOverride={setLearnAmountOverride}
      learnSeries={learnSeries}
      learnYear={learnYear}
      setLearnYear={setLearnYear}
      learnMixLabel={learnMixLabel}
      currencyCode={currencyCode}
      commitFocusedPlan={commitFocusedPlan}
      askAdvisor={askAdvisor}
      totalValue={totalValue}
      fmt={fmt}
      selectedHeld={selectedHeld}
      selectedAlloc={selectedAlloc}
      gapPct={gapPct}
      riskData={riskData}
      visibility={visibility}
      sessionInfo={sessionInfo}
      navigateToGuardian={navigateToGuardian}
      reducedMotion={reducedMotion}
      walletFreshness={walletView.freshness}
      refreshBalances={refreshBalances}
      openProtectionFlow={openProtectionFlow}
      planName={planName}
      userRegion={userRegion}
      isPaymentCycle={isPaymentCycle}
      guardianState={guardianState}
      onSetUpGuardian={setUpGuardian}
      showToast={showToast}
      cycleOpen={cycleOpen}
      cycleMode={cycleMode}
      sample={isDemo}
      onCloseCycle={() => dispatch({ type: "closeCycle" })}
      onOpenCycle={() => openCycle("next")}
    />
  );

  // Stellar mode owns the network surface — strategies run on wallet chains,
  // so Shield shows the honest account panel instead of the EVM object.
  if (stellarMode) {
    return <StellarModePanel surface="shield" />;
  }

  // A payment intent transforms the primary stage, with or without a wallet
  // or plan. The ring returns only when the user leaves the cycle — except
  // in the business morph, where the cycle IS the object (plan.md §5): a
  // payment-purpose user has no savings-allocation ring waiting underneath,
  // so their resting stage renders the report directly rather than as a
  // sheet whose close would lead back to a ring that never exists for them.
  const businessCycleResting = businessMorph && mode.kind === "rest";
  if (mode.kind === "cycle" || businessCycleResting) {
    return (
      <InstrumentShell
        object={
          mode.kind === "cycle" ? inspector : (
            <PaymentCycleReport
              key={`rest-${isDemo ? "sample" : "live"}`}
              defaultLocalCurrency={riskData?.code}
              onAskGuardian={(prompt) => askAdvisor(prompt)}
              initialMode="next"
              sample={isDemo}
            />
          )
        }
        status={isDemo ? <p className="text-xs text-ink-muted">Sample mode · no monitoring or execution</p> : undefined}
      />
    );
  }

  if (mode.kind === "custom" && draftPlan) {
    return <InstrumentShell object={customEditor} />;
  }

  if (!address && !isDemo) {
    // The deep-linked sleeve (?sleeve=rwa) still opens its inspector on
    // this morph — the doorway works walletless. Everything else about
    // the unconnected object is unchanged.
    return (
      <ProtectionNotConnected
        experienceMode={experienceMode}
        inspector={sleeveOpen || cycleOpen ? inspector : undefined}
        inspectorOpen={sleeveOpen || cycleOpen}
        sleeveOpen={sleeveOpen}
        onOpenSleeve={() => setFocusedToken(SLEEVE_ID)}
        onCloseSleeve={() => setFocusedToken(null)}
        onOpenCycle={businessMorph ? () => openCycle("next") : undefined}
        onShapePlan={(from) => startTweak(from, from)}
        resumeFocus={mode.kind === "rest" ? mode.focus.id : null}
      />
    );
  }

  return (
    <div className="relative">
      <InstrumentShell
        inspectorOpen={Boolean(inspectorSel)}
        pattern={pattern}
        object={object}
        inspector={inspector}
        portfolio={{
          ...activePortfolio,
          isLoading: activePortfolio.isLoading || Boolean(isLoading),
          isDemo: isDemo || Boolean((activePortfolio as { isDemo?: boolean }).isDemo),
        }}
        onRefresh={refreshBalances}
      />

    </div>
  );
}
