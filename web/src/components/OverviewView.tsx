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
  getReflectorReading,
} from "@/lib/soroban";
import type { WorkspaceTab } from "./Header";
import { MarketOracleChart } from "./MarketOracleChart";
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
  busyAction: string | null;
}

const COMPARISON_ROWS = [
  {
    dimension: "Oracle feed integrity",
    standard: "Relies on 1 unverified price feed",
    orbitguard:
      "Enforces ≥ 2 independent SEP-40 feeds (Reflector + 3-exchange Kraken/Coinbase/Bitstamp Ed25519 signer) normalized to 10⁸ decimals",
  },
  {
    dimension: "Price manipulation at expiry",
    standard: "Single bad tick settles entire pool to the wrong side permanently",
    orbitguard:
      "Circuit breaker trips above 200 bps (2.00%) spread or 10% jump — blocks bets & settlement on-chain (Error #5 / #15)",
  },
  {
    dimension: "Liquidity & solvency risk",
    standard: "AMM LPs absorb toxic flow and directional impermanent loss",
    orbitguard:
      "Zero-LP-risk pari-mutuel XLM SAC escrow (0% Testnet fee, 0.1 XLM min stake) with 100% auto-refund on 1-sided pools",
  },
  {
    dimension: "Prolonged oracle outage",
    standard: "Markets stay frozen or can be grief-refunded when healthy",
    orbitguard:
      "Permissionless emergency refund unlocks after expiry + 1,800s grace ONLY when oracle remains tripped (Error #17 blocks healthy griefing)",
  },
  {
    dimension: "Protocol 30 & TTL readiness",
    standard: "Duplicate timestamps fail checks & state archives after ~7 days",
    orbitguard:
      "CAP-0088 saturating timestamps plus automatic 30-day instance & persistent storage TTL extensions on every write",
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
  busyAction,
}: OverviewViewProps) {
  const [heroAsset, setHeroAsset] = useState<SupportedAsset>("XLM");

  const xlmSnap = snapshotsByAsset.XLM ?? null;
  const [previewSpoof, setPreviewSpoof] = useState(false);
  const tone = previewSpoof || xlmSnap?.healthy === false ? "breach" : "healthy";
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
  const xlmSpot =
    xlmSnap && xlmSnap.medianPrice > 0n
      ? formatPrice8(xlmSnap.medianPrice, "XLM")
      : xlmReflector && xlmReflector.normalizedPrice > 0n
        ? formatPrice8(xlmReflector.normalizedPrice, "XLM")
        : "Loading…";

  return (
    <div className="space-y-8">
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
              Oracle-guarded binary options built for Stellar Protocol 30.
            </h1>

            <p className="mt-4 max-w-[60ch] text-base leading-[1.6] text-text-secondary">
              Single-oracle prediction markets carry a silent wipeout risk: one
              glitched or spoofed price at expiry settles the entire pool to the
              wrong side permanently.{" "}
              <strong className="font-semibold text-text-primary">
                OrbitGuard
              </strong>{" "}
              places a reusable Soroban multi-oracle circuit breaker (
              <code className="font-mono text-sm text-text-primary">
                oracle-guard
              </code>
              ) directly between Reflector SEP-40, our independent Ed25519
              exchange feed, and zero-LP-risk Native XLM pari-mutuel pools.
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
              {(previewSpoof || xlmSnap) && <BorderBeam tone={tone} />}
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm font-semibold">
                <h2>Oracle Guard</h2>
                <span aria-live="polite" className={tone === "breach" ? "text-danger-text" : xlmSnap ? "text-success-text" : "text-text-muted"}>
                  {previewSpoof ? `${heroAsset} +15% · Preview` : !xlmSnap ? "Checking…" : xlmSnap.healthy ? "XLM · Healthy" : "XLM · Tripped"}
                </span>
              </div>
              {(previewSpoof || xlmSnap) && <AnimatedBeamFlow tone={tone} className="my-3 w-full" />}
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
                <dt className="text-xs text-text-muted">Live XLM Spot</dt>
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
                      ? `2/2 Healthy (${xlmSnap.spreadBps} bps)`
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
                  Audit 5 Contract IDs &amp; TX Proofs →
                </button>
              )}
            </div>
          </div>
        </SpotlightCard>

        <SpotlightCard className="flex min-w-0 flex-col gap-3 rounded-2xl p-2 sm:p-4 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <span className="font-mono text-xs font-semibold uppercase tracking-[0.05em] text-text-muted">
              Live On-Chain Instrument · Try &ldquo;Preview +15% Attack&rdquo;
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
            onPreviewChange={setPreviewSpoof}
          />
        </SpotlightCard>
      </section>

      {/* Interactive 60-Second Judge Path */}
      <section className="surface-card rounded-2xl p-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold leading-[1.2] tracking-[-0.015em] text-text-primary">
              Test OrbitGuard live in 60 seconds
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
              title: "Inspect live dual-feed quorum",
              body: "View 20 on-chain Reflector SEP-40 records vs our independent 3-exchange Ed25519 feed inside the ±200 bps corridor.",
              action: "Open Markets",
              tab: "markets" as WorkspaceTab,
            },
            {
              step: "Step 2",
              title: "Trade or deploy 60s Express",
              body: "Bet directly on funded XLM/ETH/BTC pools or launch a 60s Express binary option for an instant end-to-end lifecycle.",
              action: "Trade or Create",
              tab: "markets" as WorkspaceTab,
            },
            {
              step: "Step 3",
              title: "Run 1-click guided attack proof",
              body: "Inject a real +15% spoof on-chain and simulation-verify Soroban rejects BOTH oracle-guard (#5) and prediction-market (#15) against live state.",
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
                onClick={() => onNavigate(item.tab)}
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
              Why OrbitGuard vs. standard on-chain prediction markets
            </h2>
            <p className="mt-1 max-w-[65ch] text-sm text-text-secondary">
              Every failure mode below is enforced directly in Soroban Rust
              smart contracts (verified by 26 unit &amp; security tests) — never
              off-chain frontend checks.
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
                <th className="py-2.5">OrbitGuard V2 (Stellar Protocol 30)</th>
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
                      <span>{row.orbitguard}</span>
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
