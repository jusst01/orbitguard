"use client";

import { useState } from "react";
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  FlaskConical,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import {
  GUARD_PARAMS,
  STELLAR_CONFIG,
  SUPPORTED_ASSETS,
  type SupportedAsset,
} from "@/lib/contracts";
import { formatPrice8, formatXlm } from "@/lib/format";
import {
  type GuardSnapshot,
  type HistoricalPricePoint,
  type MarketRecord,
  type SecondaryOracleMeta,
  getRedstoneReading,
  getReflectorReading,
  getSecondaryReading,
} from "@/lib/soroban";
import { formatAge } from "@/lib/format";
import replayReport from "@/data/replay-report.json";
import type { WorkspaceTab } from "./Header";
import { type AttackPreviewMode, MarketOracleChart } from "./MarketOracleChart";
import { MainnetGuardStrip } from "./MainnetGuardStrip";
import {
  AnimatedBeamFlow, ArchitecturalGrid, BorderBeam, NumberTicker, SpotlightCard,
} from "./ui/TelemetryPrimitives";

interface OverviewViewProps {
  ledgerSequence: number | null;
  nowSecs: number;
  markets: MarketRecord[];
  snapshotsByAsset: Partial<Record<SupportedAsset, GuardSnapshot>>;
  secondaryMetaByAsset: Partial<Record<SupportedAsset, SecondaryOracleMeta>>;
  historyByAsset: Partial<Record<SupportedAsset, HistoricalPricePoint[]>>;
  loadingChain: boolean;
  walletConnected: boolean;
  onNavigate: (tab: WorkspaceTab) => void;
  onOpenChaosLabForAsset: (asset: SupportedAsset) => void;
  onConnectJudgeWallet: () => Promise<void>;
  onQuickSyncXlm: () => Promise<void>;
  onLaunchExpressDemo: () => void;
  busyAction: string | null;
}

const COMPARISON_ROWS = [
  {
    dimension: "Dispute & scam-wick risk",
    standard: "Single-oracle wicks or UMA whale votes (Polymarket) can settle pools wrong",
    bellmark:
      "Zero-dispute 3-feed quorum (Reflector + RedStone M1 + CAP-87 ML-DSA-44): single-feed spoofs are pruned (2/3 healthy); >200 bps divergence halts fail-closed",
  },
  {
    dimension: "vs. 0DTE & AMM options",
    standard: "Wide spreads, IV/theta crush, complex Greeks & toxic-flow LP losses (Lyra/Hegic)",
    bellmark:
      "Zero-LP, zero-Greeks pari-mutuel micro-options (XLM + USDC SAC) ideal for Stellar FX & RWA spreads, with 100% auto-refund on 1-sided pools",
  },
  {
    dimension: "Settlement timing fairness",
    standard: "Spot-at-settle lets callers wait for price to cross strike after expiry",
    bellmark:
      "Historical expiry settlement via get_guarded_price_at(asset, expiry_time) backed by 512-entry RedStone checkpoint ring (Astra M1 CLOSED) & FIX-1/FIX-2",
  },
  {
    dimension: "Economics & outage safety",
    standard: "0% sustainability, no keeper incentives, or grief-refunds when healthy",
    bellmark:
      "Live 50 bps fee (25 bps keeper bounty + 25 bps treasury) + Error #17 anti-griefing refund after 1,800s grace; future Phase 4 Bonded PQ Relayer Network",
  },
  {
    dimension: "Protocol 30 & empirical rigor",
    standard: "No post-quantum crypto, minimal unit tests, zero replay data",
    bellmark:
      "Native CAP-87 ML-DSA-44, Stellar Registry @3.1.0, 52/52 Rust tests, 29,000 native proptest, 30d + 18-scenario stress replay & 0C/0H/0M/0L Astra functional closure",
  },
];

export function OverviewView({
  ledgerSequence,
  nowSecs,
  markets,
  snapshotsByAsset,
  secondaryMetaByAsset,
  historyByAsset,
  loadingChain,
  walletConnected,
  onNavigate,
  onOpenChaosLabForAsset,
  onConnectJudgeWallet,
  onQuickSyncXlm,
  onLaunchExpressDemo,
  busyAction,
}: OverviewViewProps) {
  const [heroAsset, setHeroAsset] = useState<SupportedAsset>("XLM");

  const xlmSnap = snapshotsByAsset.XLM ?? null;
  const [previewMode, setPreviewMode] = useState<AttackPreviewMode>("none");
  const tone: "healthy" | "pruned" | "breach" =
    previewMode === "halt2" || xlmSnap?.healthy === false
      ? "breach"
      : previewMode === "prune1" || (xlmSnap?.prunedCount ?? 0) > 0
        ? "pruned"
        : "healthy";
  const spread = xlmSnap?.spreadBps;
  const ceiling = GUARD_PARAMS.maxDeviationBps;
  const heroSnap = snapshotsByAsset[heroAsset] ?? null;
  const heroMeta = secondaryMetaByAsset[heroAsset] ?? null;
  const heroHistory = historyByAsset[heroAsset] ?? [];

  const totalPooledStroops = markets.reduce(
    (acc, m) => acc + m.yesPool + m.noPool,
    0n
  );
  const openCount = markets.filter(
    (m) => m.status === "Open" && nowSecs < m.lockTime
  ).length;
  const settledCount = markets.filter((m) => m.status !== "Open").length;

  const xlmReflector = getReflectorReading(xlmSnap);
  const xlmTripped = Boolean(xlmSnap && !xlmSnap.healthy);
  const xlmSpot =
    xlmSnap && !xlmTripped && xlmSnap.medianPrice > 0n
      ? formatPrice8(xlmSnap.medianPrice, "XLM")
      : xlmReflector && xlmReflector.normalizedPrice > 0n
        ? formatPrice8(xlmReflector.normalizedPrice, "XLM")
        : "Loading…";
  const heroReflector = getReflectorReading(heroSnap);
  const heroRedstone = getRedstoneReading(heroSnap);
  const heroSecondary = getSecondaryReading(heroSnap);
  const xlmReplay = replayReport.assets.find((a) => a.asset === "XLM");

  return (
    <div className="space-y-8">
      <MainnetGuardStrip />
      {/* Asymmetric Hero + Live Interactive ±200 bps Oracle Corridor Above the Fold */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-stretch">
        <SpotlightCard className="relative isolate flex min-w-0 flex-col justify-between overflow-hidden rounded-2xl p-4 sm:p-6 lg:col-span-5">
          <ArchitecturalGrid className="pointer-events-none absolute inset-0" />
          <div className="relative">
            <div className="inline-flex flex-wrap items-center gap-2 rounded-full border border-border-subtle bg-bg-sunken px-3 py-1 font-mono text-xs text-text-secondary">
              <span
                className={`h-2 w-2 rounded-full ${
                  xlmSnap?.healthy ? "bg-success-solid" : "bg-warning-solid"
                }`}
              />
              <span>
                Live on Stellar Protocol {STELLAR_CONFIG.protocolVersion} (
                {STELLAR_CONFIG.protocolCodename})
                {ledgerSequence
                  ? ` · Ledger #${ledgerSequence.toLocaleString("en-US")}`
                  : ""}
              </span>
            </div>

            <h1 className="mt-4 text-3xl font-semibold leading-[1.12] tracking-[-0.025em] text-text-primary sm:text-4xl">
              Binary options that can&apos;t be rugged by a bad oracle tick or late settlement.
            </h1>

            <p className="mt-4 max-w-[60ch] text-base leading-[1.6] text-text-secondary">
              <strong className="font-semibold text-text-primary">
                Bellmark
              </strong>{" "}
              guards Native XLM prediction markets on Stellar Protocol 30 with a
              reusable 6-line Soroban SDK (
              <code className="font-mono text-sm text-text-primary">
                oracle-guard
              </code>
              ): Reflector SEP-40, a live RedStone MultiFeed adapter, and our
              native{" "}
              <strong className="font-semibold text-text-primary">
                CAP-87 ML-DSA-44
              </strong>{" "}
              post-quantum feed — pruning single-feed spoofs and settling
              strictly at historical{" "}
              <code className="font-mono text-sm text-text-primary">
                expiry_time
              </code>
              .
            </p>

            {/* Primary + Secondary CTAs (strictly 1 filled primary CTA per view) */}
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate("markets")}
                className="pressable inline-flex items-center gap-2 rounded-xl bg-accent-solid ps-5 pe-4 py-3 text-sm font-semibold text-text-on-accent hover:bg-accent-solid-hover"
              >
                <TrendingUp size={16} strokeWidth={2} absoluteStrokeWidth />
                <span>Launch Live Markets</span>
                <ArrowRight size={15} strokeWidth={2} absoluteStrokeWidth />
              </button>

              <button
                type="button"
                onClick={() => onNavigate("chaos")}
                className="pressable inline-flex items-center gap-2 rounded-xl border border-border-default bg-bg-surface px-4 py-3 text-sm font-semibold text-text-primary hover:border-border-strong hover:bg-bg-sunken"
              >
                <FlaskConical
                  size={15}
                  strokeWidth={2}
                  absoluteStrokeWidth
                  className="text-danger-solid"
                />
                <span>Try Live Attack Lab</span>
              </button>

              <button
                type="button"
                onClick={() => onNavigate("docs")}
                className="pressable inline-flex items-center gap-1.5 rounded-xl px-3 py-3 text-sm font-semibold text-accent-text hover:bg-accent-subtle"
              >
                <BookOpen size={15} strokeWidth={2} absoluteStrokeWidth />
                <span>Whitepaper &amp; SDK</span>
              </button>
            </div>
          </div>

          {/* Real-time Protocol Metrics Strip */}
          <div className="relative mt-6 space-y-3">
            <div className="relative overflow-hidden rounded-xl border border-border-subtle bg-bg-surface p-4">
              {(previewMode !== "none" || xlmSnap) && <BorderBeam tone={tone} />}
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm font-semibold">
                <h2>Oracle Guard</h2>
                <span
                  aria-live="polite"
                  className={
                    tone === "breach"
                      ? "text-danger-text"
                      : tone === "pruned"
                        ? "text-warning-text"
                        : xlmSnap
                          ? "text-success-text"
                          : "text-text-muted"
                  }
                >
                  {previewMode === "halt2"
                    ? `${heroAsset} · Tier 2 Halted (#5/#15)`
                    : previewMode === "prune1"
                      ? `${heroAsset} · Tier 1 Outlier Pruned (2/3)`
                      : !xlmSnap
                        ? "Checking…"
                        : xlmSnap.healthy
                          ? xlmSnap.prunedCount > 0
                            ? "XLM · Tier 1 Pruned (2/3)"
                            : "XLM · 3/3 Healthy"
                          : "XLM · Tier 2 Halted (#5/#15)"}
                </span>
              </div>
              {(previewMode !== "none" || xlmSnap) && (
                <AnimatedBeamFlow tone={tone} className="my-3 w-full" />
              )}
              <div className="mt-2 flex flex-wrap justify-between gap-1 font-mono text-xs text-text-secondary">
                <span>Live XLM spread</span>
                <span>{spread == null ? "—" : <NumberTicker value={spread} />} / {ceiling} bps</span>
              </div>
              <div aria-hidden="true" className="mt-2 h-1.5 overflow-hidden rounded-full bg-bg-sunken">
                {spread != null && <div
                  className={`h-full rounded-full motion-safe:transition-[width] ${spread > ceiling ? "bg-danger-solid" : "bg-success-solid"}`}
                  style={{ width: `${Math.min(100, Math.max(0, spread / ceiling * 100))}%` }}
                />}
              </div>
            </div>
            <dl className="grid grid-cols-2 gap-4 rounded-xl border border-border-subtle bg-bg-sunken p-4 [overflow-wrap:anywhere]">
              <div>
                <dt className="text-xs text-text-muted">
                  {xlmTripped ? "Reflector Ref (Tripped)" : "Live XLM Spot"}
                </dt>
                <dd className="mt-1 font-mono text-base font-semibold text-text-primary tabular">
                  <NumberTicker value={xlmSpot} />
                </dd>
              </div>
              <div>
                <dt className="text-xs text-text-muted">Active Markets</dt>
                <dd className="mt-1 font-mono text-base font-semibold text-text-primary tabular">
                  {loadingChain && markets.length === 0
                    ? "Syncing…"
                    : <><NumberTicker value={openCount} /> open · <NumberTicker value={settledCount} /> final</>}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-text-muted">Escrowed Volume</dt>
                <dd className="mt-1 font-mono text-base font-semibold text-text-primary tabular">
                  {loadingChain && markets.length === 0
                    ? "Syncing…"
                    : <><NumberTicker value={formatXlm(totalPooledStroops, 1)} /> XLM</>}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-text-muted">Guard Ceiling</dt>
                <dd className="mt-1 font-mono text-base font-semibold text-text-primary tabular">
                  ≤ {GUARD_PARAMS.maxDeviationBps} bps · Q≥{GUARD_PARAMS.minQuorum}
                </dd>
              </div>
            </dl>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-mono text-text-secondary">
                XLM Quorum:{" "}
                <strong
                  className={
                    !xlmSnap
                      ? "text-text-muted"
                      : xlmSnap.healthy
                        ? "text-success-text"
                        : "text-danger-text"
                  }
                >
                  {xlmSnap
                    ? xlmSnap.healthy
                      ? `${xlmSnap.freshCount}/${xlmSnap.totalFeeds} Healthy${xlmSnap.prunedCount > 0 ? ` (${xlmSnap.prunedCount} pruned)` : ""} (${xlmSnap.spreadBps} bps)`
                      : `Tripped (#${xlmSnap.errorCode})`
                    : "Checking…"}
                </strong>
              </span>
              {xlmSnap && !xlmSnap.healthy && xlmSnap.errorCode === 4 ? (
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void onQuickSyncXlm()}
                  className="font-semibold text-accent-text underline underline-offset-2 hover:text-accent-solid disabled:opacity-50"
                >
                  {busyAction === "sync" ? "Syncing…" : "1-Click Sync Feed →"}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onNavigate("proofs")}
                  className="font-semibold text-accent-text underline underline-offset-2 hover:text-accent-solid"
                >
                  Audit V3.1 Contracts, 29k Proptest &amp; Registry →
                </button>
              )}
            </div>
          </div>
        </SpotlightCard>

        <SpotlightCard className="flex min-w-0 flex-col gap-3 rounded-2xl p-2 sm:p-4 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <span className="font-mono text-xs font-semibold uppercase tracking-[0.05em] text-text-muted">
              Live 3-Feed On-Chain Instrument · Test Tier 1 Prune vs Tier 2 Halt
            </span>
            <div className="inline-flex rounded-lg border border-border-subtle bg-bg-sunken p-0.5">
              {SUPPORTED_ASSETS.map((sym) => {
                const active = sym === heroAsset;
                return (
                  <button
                    key={sym}
                    type="button"
                    onClick={() => setHeroAsset(sym)}
                    className={`pressable rounded-md px-2.5 py-1 font-mono text-xs font-semibold ${
                      active
                        ? "bg-bg-surface text-text-primary shadow-[var(--shadow-border)]"
                        : "text-text-secondary hover:text-text-primary"
                    }`}
                  >
                    {sym}
                  </button>
                );
              })}
            </div>
          </div>

          <MarketOracleChart
            asset={heroAsset}
            history={heroHistory}
            snapshot={heroSnap}
            secondaryMeta={heroMeta}
            loading={loadingChain}
            compact
            onOpenChaosLab={onOpenChaosLabForAsset}
            onPreviewChange={setPreviewMode}
          />

          {/* Live 3-Feed Quorum & 4-Invariant Matrix */}
          <div className="rounded-xl border border-border-subtle bg-bg-sunken p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.05em] text-text-secondary">
                Live 3-Feed Quorum Matrix · {heroAsset}/USD
              </span>
              <span
                className={`rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold ${
                  heroSnap?.healthy
                    ? "bg-success-subtle text-success-text"
                    : "bg-warning-subtle text-warning-text"
                }`}
              >
                {heroSnap
                  ? heroSnap.healthy
                    ? `${heroSnap.freshCount}/${heroSnap.totalFeeds} Healthy${heroSnap.prunedCount > 0 ? ` · ${heroSnap.prunedCount} Pruned` : ""}`
                    : `Tripped (#${heroSnap.errorCode})`
                  : "Syncing…"}
              </span>
            </div>

            <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-3">
              {[
                { label: "Feed #1 · Reflector", tag: "SEP-40 · 14d", r: heroReflector },
                { label: "Feed #2 · RedStone", tag: "SEP-40 Adapter", r: heroRedstone },
                {
                  label: "Feed #3 · Bellmark PQ",
                  tag: heroMeta?.isLabOverridden ? "Lab Override" : "CAP-87 ML-DSA-44",
                  r: heroSecondary,
                },
              ].map((f) => {
                const outlier = f.r?.isOutlier ?? false;
                const fresh = f.r?.isFresh ?? false;
                return (
                  <div
                    key={f.label}
                    className={`rounded-lg border px-2.5 py-2 ${
                      outlier
                        ? "border-warning-border bg-warning-subtle"
                        : "border-border-subtle bg-bg-surface"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 text-[11px] font-semibold text-text-primary">
                      <span className="truncate">{f.label}</span>
                      <span
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                          outlier
                            ? "bg-warning-solid"
                            : fresh
                              ? "bg-success-solid"
                              : "bg-danger-solid"
                        }`}
                      />
                    </div>
                    <div className="mt-1 font-mono text-xs font-semibold text-text-primary tabular">
                      {f.r && f.r.normalizedPrice > 0n
                        ? formatPrice8(f.r.normalizedPrice, heroAsset)
                        : "—"}
                    </div>
                    <div className="mt-0.5 flex items-center justify-between gap-1 font-mono text-[10px] text-text-muted tabular">
                      <span>{f.r && f.r.timestamp > 0 ? formatAge(f.r.ageSecs) : "missing"}</span>
                      <span className="truncate">{outlier ? "Outlier Pruned" : f.tag}</span>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="mt-2.5 flex flex-wrap gap-1.5 font-mono text-[10px]">
              {[
                { label: "Price > 0", ok: heroSnap ? heroSnap.readings.some((r) => r.isValid) : true },
                { label: `Quorum ≥ ${GUARD_PARAMS.minQuorum}`, ok: heroSnap ? heroSnap.freshCount >= GUARD_PARAMS.minQuorum : true },
                { label: `Spread ≤ ${GUARD_PARAMS.maxDeviationBps}bps`, ok: heroSnap ? heroSnap.spreadBps <= GUARD_PARAMS.maxDeviationBps : true },
                { label: `Jump ≤ ${GUARD_PARAMS.maxJumpBps}bps`, ok: heroSnap ? heroSnap.errorCode !== 6 : true },
              ].map((pill) => (
                <span
                  key={pill.label}
                  className={`rounded-md border px-2 py-0.5 font-semibold ${
                    pill.ok
                      ? "border-success-border bg-success-subtle text-success-text"
                      : "border-danger-border bg-danger-subtle text-danger-text"
                  }`}
                >
                  {pill.ok ? "✓" : "✕"} {pill.label}
                </span>
              ))}
            </div>
          </div>

          {/* 30-Day Empirical Replay Evidence Card */}
          <div className="rounded-xl border border-border-subtle bg-bg-sunken p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.05em] text-text-secondary">
                30-Day Empirical Multi-Venue Replay (Kraken · Coinbase · Bitstamp)
              </span>
              <span className="font-mono text-[11px] font-semibold text-success-text">
                {replayReport.totals.adversarialSpoof3FeedPrunedHealthy}/
                {replayReport.totals.adversarialSpoofTicksTested} spoofed ticks pruned
              </span>
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2.5 font-mono text-xs sm:grid-cols-4">
              <div>
                <div className="text-[10px] text-text-muted">Aligned Ticks</div>
                <div className="font-semibold text-text-primary tabular">
                  {replayReport.totals.alignedTicks.toLocaleString("en-US")}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-text-muted">XLM p95 / Max</div>
                <div className="font-semibold text-text-primary tabular">
                  {xlmReplay ? `${xlmReplay.spreadDistributionBps.p95} / ${xlmReplay.spreadDistributionBps.max} bps` : "—"}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-text-muted">Natural Halts</div>
                <div className="font-semibold text-success-text tabular">
                  {replayReport.totals.naturalCircuitHalts} (0% FP)
                </div>
              </div>
              <div>
                <div className="text-[10px] text-text-muted">2-Feed #5 Halt</div>
                <div className="font-semibold text-text-primary tabular">
                  {replayReport.totals.adversarialSpoof2FeedHaltedError5}/
                  {replayReport.totals.adversarialSpoofTicksTested}
                </div>
              </div>
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-separator pt-2 font-mono text-[10px] text-text-muted">
              <span>Replay CLI: <code className="text-text-primary">{replayReport.reproduceCommand}</code></span>
              <button
                type="button"
                onClick={() => onNavigate("proofs")}
                className="font-semibold text-accent-text hover:underline"
              >
                Full table →
              </button>
            </div>
          </div>
        </SpotlightCard>
      </section>

      {/* Interactive 60-Second Judge Path */}
      <section className="surface-card rounded-2xl p-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold leading-[1.2] tracking-[-0.015em] text-text-primary">
              Test Bellmark V3 live in 60 seconds
            </h2>
            <p className="mt-1 max-w-[65ch] text-sm text-text-secondary">
              Every action below executes real transactions on Stellar Protocol
              30 Testnet — zero Freighter setup required when using the
              ephemeral Judge Wallet.
            </p>
          </div>
          {!walletConnected ? (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void onConnectJudgeWallet()}
              className="pressable inline-flex items-center gap-2 rounded-xl border border-accent-border bg-accent-subtle px-3.5 py-2 text-xs font-semibold text-accent-text hover:bg-accent-subtle-hover disabled:opacity-50"
            >
              <Sparkles size={14} strokeWidth={2} absoluteStrokeWidth />
              <span>Launch 1-Click Testnet Judge Wallet</span>
            </button>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-success-border bg-success-subtle px-3 py-1 text-xs font-semibold text-success-text">
              <CheckCircle2 size={13} strokeWidth={2} absoluteStrokeWidth />
              <span>Wallet connected &amp; ready</span>
            </span>
          )}
        </div>

        <ol className="mt-5 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4">
          {[
            {
              step: "Step 1",
              title: "Inspect live 3-feed PQ quorum",
              body: "View Reflector SEP-40, RedStone MultiFeed adapter, and our CAP-87 ML-DSA-44 feed inside the ±200 bps corridor.",
              action: "Open Markets",
              tab: "markets" as WorkspaceTab,
            },
            {
              step: "Step 2",
              title: "Trade or deploy 60s Express",
              body: "Bet directly on funded XLM/ETH/BTC pools or launch a 60s Express binary option for an instant end-to-end lifecycle.",
              action: "Launch 60s Express",
              onClick: onLaunchExpressDemo,
            },
            {
              step: "Step 3",
              title: "Run 1-click guided attack proof",
              body: "Inject a real +15% spoof on-chain: watch 3-feed outlier pruning isolate the spoof (2/3 healthy), then verify recovery back to 3/3.",
              action: "Open Chaos Lab",
              tab: "chaos" as WorkspaceTab,
            },
            {
              step: "Step 4",
              title: "Verify proofs & Rust SDK",
              body: "Audit every confirmed Testnet transaction on stellar.expert and copy the 6-line oracle-guard Rust integration snippet.",
              action: "Audit Proofs",
              tab: "proofs" as WorkspaceTab,
            },
          ].map((item) => (
            <li
              key={item.step}
              className="flex flex-col justify-between rounded-xl border border-border-subtle bg-bg-sunken p-4"
            >
              <div>
                <span className="font-mono text-xs font-semibold text-accent-text">
                  {item.step}
                </span>
                <h3 className="mt-1 text-sm font-semibold text-text-primary">
                  {item.title}
                </h3>
                <p className="mt-1.5 text-xs leading-[1.5] text-text-secondary">
                  {item.body}
                </p>
              </div>
              <button
                type="button"
                onClick={() => ("onClick" in item && item.onClick ? item.onClick() : onNavigate(item.tab!))}
                className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-accent-text hover:underline"
              >
                <span>{item.action}</span>
                <ArrowRight size={12} strokeWidth={2} absoluteStrokeWidth />
              </button>
            </li>
          ))}
        </ol>
      </section>

      {/* Architecture Differentiator Comparison Table */}
      <section className="surface-card rounded-2xl p-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold leading-[1.2] tracking-[-0.015em] text-text-primary">
              Why Bellmark V3 vs. standard on-chain prediction markets
            </h2>
            <p className="mt-1 max-w-[65ch] text-sm text-text-secondary">
              Every invariant below is enforced directly in Soroban Protocol 30
              Rust contracts (verified by unit &amp; security regression tests +
              30-day empirical multi-venue replay) — never off-chain frontend checks.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate("docs")}
            className="text-xs font-semibold text-accent-text underline underline-offset-2 hover:text-accent-solid"
          >
            Read full Whitepaper, SDK &amp; roadmap →
          </button>
        </div>

        <div className="mt-5 overflow-x-auto">
          <table className="w-full min-w-[640px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-separator text-xs font-semibold uppercase tracking-[0.05em] text-text-muted">
                <th className="py-2.5 pr-4">Risk Dimension</th>
                <th className="py-2.5 pr-4">Typical Single-Oracle Market</th>
                <th className="py-2.5">Bellmark V3 (Stellar Protocol 30)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-separator">
              {COMPARISON_ROWS.map((row) => (
                <tr key={row.dimension} className="align-top">
                  <td className="py-3.5 pr-4 font-medium text-text-primary whitespace-nowrap">
                    {row.dimension}
                  </td>
                  <td className="py-3.5 pr-4 text-[0.8125rem] leading-[1.5] text-text-secondary">
                    <span className="inline-flex items-start gap-1.5">
                      <ShieldAlert
                        size={14}
                        strokeWidth={2}
                        absoluteStrokeWidth
                        className="mt-0.5 shrink-0 text-danger-solid"
                      />
                      <span>{row.standard}</span>
                    </span>
                  </td>
                  <td className="py-3.5 text-[0.8125rem] leading-[1.5] text-text-primary">
                    <span className="inline-flex items-start gap-1.5">
                      <ShieldCheck
                        size={14}
                        strokeWidth={2}
                        absoluteStrokeWidth
                        className="mt-0.5 shrink-0 text-success-solid"
                      />
                      <span>{row.bellmark}</span>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
