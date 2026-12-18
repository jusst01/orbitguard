"use client";

import {
  ArrowDown,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  FlaskConical,
  Layers,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import {
  CONTRACTS,
  GUARD_PARAMS,
  STELLAR_CONFIG,
  type SupportedAsset,
} from "@/lib/contracts";
import { formatPrice8, formatXlm, truncateAddress } from "@/lib/format";
import type { GuardSnapshot, MarketRecord } from "@/lib/soroban";
import type { WorkspaceTab } from "./Header";

interface OverviewViewProps {
  ledgerSequence: number | null;
  markets: MarketRecord[];
  snapshotsByAsset: Partial<Record<SupportedAsset, GuardSnapshot>>;
  walletConnected: boolean;
  onNavigate: (tab: WorkspaceTab) => void;
  onConnectJudgeWallet: () => Promise<void>;
  onQuickSyncXlm: () => Promise<void>;
  busyAction: string | null;
}

const COMPARISON_ROWS = [
  {
    dimension: "Oracle feed integrity",
    standard: "Relies on 1 unverified price feed",
    orbitguard:
      "Enforces ≥ 2 independent SEP-40 feeds (Reflector + Ed25519 signed) normalized to 10⁸ decimals",
  },
  {
    dimension: "Price manipulation at expiry",
    standard: "Single bad tick settles entire pool to the wrong side permanently",
    orbitguard:
      "Circuit breaker trips above 200 bps (2.00%) spread or 10% jump — blocks settlement on-chain (Error #15)",
  },
  {
    dimension: "Liquidity & solvency risk",
    standard: "AMM LPs absorb toxic flow and directional impermanent loss",
    orbitguard:
      "Zero-LP-risk pari-mutuel XLM SAC escrow (0% Testnet fee) with 100% auto-refund on 1-sided pools",
  },
  {
    dimension: "Prolonged oracle outage",
    standard: "Markets stay frozen and user collateral can be trapped indefinitely",
    orbitguard:
      "Permissionless emergency refund unlocks at expiry + 900s grace period — 100% principal always recoverable",
  },
  {
    dimension: "Protocol 30 readiness",
    standard: "Strict monotonic timestamp checks fail on duplicate ledger timestamps",
    orbitguard:
      "CAP-0088 hardened using saturating age arithmetic and explicit lock-to-expiry settlement windows",
  },
];

export function OverviewView({
  ledgerSequence,
  markets,
  snapshotsByAsset,
  walletConnected,
  onNavigate,
  onConnectJudgeWallet,
  onQuickSyncXlm,
  busyAction,
}: OverviewViewProps) {
  const xlmSnap = snapshotsByAsset.XLM ?? null;
  const totalPooledStroops = markets.reduce(
    (acc, m) => acc + m.yesPool + m.noPool,
    0n
  );
  const openCount = markets.filter((m) => m.status === "Open").length;
  const settledCount = markets.filter((m) => m.status !== "Open").length;
  const xlmSpot =
    xlmSnap && xlmSnap.medianPrice > 0n
      ? formatPrice8(xlmSnap.medianPrice, "XLM")
      : xlmSnap?.readings[0]?.normalizedPrice
        ? formatPrice8(xlmSnap.readings[0].normalizedPrice, "XLM")
        : "Loading…";

  return (
    <div className="space-y-8">
      {/* Asymmetric Hero + Stellar Stack Positioning Diagram */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-stretch">
        <div className="surface-card flex flex-col justify-between rounded-2xl p-6 sm:p-8 lg:col-span-7">
          <div>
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

            <p className="mt-4 max-w-[62ch] text-base leading-[1.6] text-text-secondary">
              Single-oracle prediction markets carry a silent wipeout risk: one
              glitched or spoofed price at expiry settles the entire pool to the
              wrong side permanently.{" "}
              <strong className="font-semibold text-text-primary">
                OrbitGuard
              </strong>{" "}
              places an on-chain multi-oracle median &amp; circuit-breaker
              contract (
              <code className="font-mono text-sm text-text-primary">
                oracle-guard
              </code>
              ) directly between live SEP-40 price feeds and zero-LP-risk
              pari-mutuel pools settled in real Native XLM.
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
                <span>Whitepaper &amp; Roadmap</span>
              </button>
            </div>
          </div>

          {/* Real-time Protocol Metrics Strip (inset well, never nested card) */}
          <dl className="mt-8 grid grid-cols-2 gap-4 rounded-xl border border-border-subtle bg-bg-sunken p-4 sm:grid-cols-4">
            <div>
              <dt className="text-xs text-text-muted">Live XLM Spot</dt>
              <dd className="mt-1 font-mono text-base font-semibold text-text-primary tabular">
                {xlmSpot}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-text-muted">On-Chain Markets</dt>
              <dd className="mt-1 font-mono text-base font-semibold text-text-primary tabular">
                {markets.length} ({openCount} open · {settledCount} final)
              </dd>
            </div>
            <div>
              <dt className="text-xs text-text-muted">Escrowed Volume</dt>
              <dd className="mt-1 font-mono text-base font-semibold text-text-primary tabular">
                {formatXlm(totalPooledStroops, 1)} XLM
              </dd>
            </div>
            <div>
              <dt className="text-xs text-text-muted">Guard Ceiling</dt>
              <dd className="mt-1 font-mono text-base font-semibold text-text-primary tabular">
                ≤ {GUARD_PARAMS.maxDeviationBps} bps · Q≥{GUARD_PARAMS.minQuorum}
              </dd>
            </div>
          </dl>
        </div>

        {/* Right 5 Cols: Where OrbitGuard Sits in the Stellar Stack */}
        <aside className="surface-card flex flex-col justify-between rounded-2xl p-6 lg:col-span-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-semibold leading-[1.25] tracking-[-0.01em] text-text-primary">
                Where OrbitGuard sits on Stellar
              </h2>
              <Layers
                size={18}
                strokeWidth={1.75}
                absoluteStrokeWidth
                className="text-accent-solid"
              />
            </div>
            <p className="mt-1 text-xs leading-[1.5] text-text-secondary">
              A composable risk-guarded settlement layer sitting between SEP-40
              oracles and SEP-41 liquidity.
            </p>

            {/* 3-Layer Vertical Stack Flow */}
            <div className="mt-5 space-y-2.5">
              {/* Layer 1: Feeds */}
              <div className="rounded-xl border border-border-subtle bg-bg-sunken p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-text-primary">
                    1. Dual SEP-40 Price Feeds
                  </span>
                  <span className="font-mono text-[11px] text-text-muted">
                    Input Layer
                  </span>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2 font-mono text-[11px]">
                  <div className="rounded-lg border border-border-subtle bg-bg-surface px-2.5 py-1.5">
                    <div className="font-semibold text-text-primary">
                      Reflector External
                    </div>
                    <div className="text-text-muted">
                      {truncateAddress(CONTRACTS.reflectorOracle, 5, 4)} · 14 dec
                    </div>
                  </div>
                  <div className="rounded-lg border border-border-subtle bg-bg-surface px-2.5 py-1.5">
                    <div className="font-semibold text-text-primary">
                      Secondary Ed25519
                    </div>
                    <div className="text-text-muted">
                      {truncateAddress(CONTRACTS.secondaryOracle, 5, 4)} · 8 dec
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex justify-center text-text-muted">
                <ArrowDown size={15} strokeWidth={2} absoluteStrokeWidth />
              </div>

              {/* Layer 2: Oracle Guard */}
              <div className="rounded-xl border border-accent-border bg-accent-subtle p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent-text">
                    <ShieldCheck size={14} strokeWidth={2} absoluteStrokeWidth />
                    <span>2. oracle-guard Circuit Breaker</span>
                  </span>
                  <span className="font-mono text-[11px] text-accent-text">
                    {truncateAddress(CONTRACTS.oracleGuard, 5, 4)}
                  </span>
                </div>
                <p className="mt-1.5 text-xs leading-[1.45] text-text-secondary">
                  Normalizes all feeds to <code className="font-mono">10⁸</code>{" "}
                  and enforces 4 invariants: positive price, quorum ≥ 2 fresh
                  (≤900s), cross-feed spread ≤ 200 bps, jump ≤ 10%.
                </p>
              </div>

              <div className="flex justify-center text-text-muted">
                <ArrowDown size={15} strokeWidth={2} absoluteStrokeWidth />
              </div>

              {/* Layer 3: Prediction Market */}
              <div className="rounded-xl border border-success-border bg-success-subtle p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-success-text">
                    <Lock size={14} strokeWidth={2} absoluteStrokeWidth />
                    <span>3. prediction-market (XLM SAC)</span>
                  </span>
                  <span className="font-mono text-[11px] text-success-text">
                    {truncateAddress(CONTRACTS.predictionMarket, 5, 4)}
                  </span>
                </div>
                <p className="mt-1.5 text-xs leading-[1.45] text-text-secondary">
                  Pre-bet oracle gate, zero-LP-risk pari-mutuel pools, 1-sided
                  100% auto-refund, permissionless settlement, and 900s
                  emergency escape hatch.
                </p>
              </div>
            </div>
          </div>

          {/* Live Guard Quick Action inside Stack Card */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-separator pt-3.5 text-xs">
            <span className="font-mono text-text-secondary">
              XLM Quorum:{" "}
              <strong
                className={
                  xlmSnap?.healthy ? "text-success-text" : "text-danger-text"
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
                Inspect 5 Contract IDs →
              </button>
            )}
          </div>
        </aside>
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
              30 Testnet — no Freighter setup required when using the ephemeral
              Judge Wallet.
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
              title: "Inspect live corridor chart",
              body: "View 21 on-chain Reflector SEP-40 price records wrapped in our ±200 bps safety corridor and toggle What-If +15% Attack.",
              action: "Open Markets",
              tab: "markets" as WorkspaceTab,
            },
            {
              step: "Step 2",
              title: "Deploy & stake in Native XLM",
              body: "Restore 2/2 quorum if stale, deploy a 3-minute Demo Market, and stake real Testnet XLM on YES and NO.",
              action: "Trade or Create",
              tab: "markets" as WorkspaceTab,
            },
            {
              step: "Step 3",
              title: "Trigger a real +15% spoof",
              body: "Inject a +15% manipulation into secondary-oracle and watch Soroban revert get_guarded_price (#5) and settle (#15).",
              action: "Open Chaos Lab",
              tab: "chaos" as WorkspaceTab,
            },
            {
              step: "Step 4",
              title: "Clear, settle & verify proofs",
              body: "Clear the override, settle cleanly at the guarded median, claim XLM payout, and audit every TX on stellar.expert.",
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
              smart contracts — not in off-chain frontend checks.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate("docs")}
            className="text-xs font-semibold text-accent-text underline underline-offset-2 hover:text-accent-solid"
          >
            Read full Whitepaper &amp; continuity plan →
          </button>
        </div>

        <div className="mt-5 overflow-x-auto">
          <table className="w-full min-w-[640px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-separator text-xs font-semibold uppercase tracking-[0.05em] text-text-muted">
                <th className="py-2.5 pr-4">Risk Dimension</th>
                <th className="py-2.5 pr-4">Typical Single-Oracle Market</th>
                <th className="py-2.5">OrbitGuard (Stellar Protocol 30)</th>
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
