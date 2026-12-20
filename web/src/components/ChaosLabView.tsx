"use client";

import { useState } from "react";
import {
  AlertOctagon,
  CheckCircle2,
  Clock,
  ExternalLink,
  Flame,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Zap,
} from "lucide-react";
import {
  GUARD_ERROR_MAP,
  GUARD_PARAMS,
  SUPPORTED_ASSETS,
  type SupportedAsset,
  explorerTxUrl,
} from "@/lib/contracts";
import {
  formatAge,
  formatBps,
  formatPrice8,
  parsePriceTo8,
  truncateAddress,
} from "@/lib/format";
import {
  type GuardSnapshot,
  type HistoricalPricePoint,
  type SecondaryOracleMeta,
  getReflectorReading,
  getSecondaryReading,
} from "@/lib/soroban";
import { MarketOracleChart } from "./MarketOracleChart";

export interface SimulationProofResult {
  asset: SupportedAsset;
  ranAt: number;
  ok: boolean;
  price?: bigint;
  spreadBps?: number;
  freshCount?: number;
  code?: number;
  name?: string;
  friendly?: string;
  raw?: string;
  marketCheck?: {
    marketId: number;
    ok: boolean;
    code?: number;
    name?: string;
    friendly?: string;
    raw?: string;
  } | null;
}

export interface GuidedProofState {
  asset: SupportedAsset;
  stage: "idle" | "injecting" | "verifying" | "restoring" | "done" | "error";
  injectTx?: string;
  clearTx?: string;
  guardCode?: number;
  marketCode?: number;
  spreadBps?: number;
  errorMessage?: string;
}

interface ChaosLabViewProps {
  asset: SupportedAsset;
  onSelectAsset: (asset: SupportedAsset) => void;
  snapshot: GuardSnapshot | null;
  secondaryMeta: SecondaryOracleMeta | null;
  history: HistoricalPricePoint[];
  loadingChain: boolean;
  walletConnected: boolean;
  busyAction: string | null;
  simProof: SimulationProofResult | null;
  guidedProof: GuidedProofState | null;
  onSyncMatchReflector: () => Promise<void>;
  onInjectPreset: (kind: "pump15" | "crash12" | "stale30m") => Promise<void>;
  onInjectCustom: (price8: bigint, ageOffsetSecs: number) => Promise<void>;
  onClearOverride: () => Promise<void>;
  onSimulateGuardedPrice: () => Promise<void>;
  onRunGuidedAttackProof: () => Promise<void>;
  onConnectJudgeWallet: () => Promise<void>;
}

export function ChaosLabView({
  asset,
  onSelectAsset,
  snapshot,
  secondaryMeta,
  history,
  loadingChain,
  walletConnected,
  busyAction,
  simProof,
  guidedProof,
  onSyncMatchReflector,
  onInjectPreset,
  onInjectCustom,
  onClearOverride,
  onSimulateGuardedPrice,
  onRunGuidedAttackProof,
  onConnectJudgeWallet,
}: ChaosLabViewProps) {
  const [customPrice, setCustomPrice] = useState("");
  const [customAgeMins, setCustomAgeMins] = useState("0");
  const [customError, setCustomError] = useState<string | null>(null);

  const reflector = getReflectorReading(snapshot);
  const secondary = getSecondaryReading(snapshot);
  const errorInfo = snapshot
    ? GUARD_ERROR_MAP[snapshot.errorCode] ?? GUARD_ERROR_MAP[4]
    : null;

  const activeSimProof =
    simProof && simProof.asset === asset ? simProof : null;
  const activeGuided =
    guidedProof && guidedProof.asset === asset ? guidedProof : null;

  async function handleCustomSubmit(e: React.FormEvent) {
    e.preventDefault();
    setCustomError(null);
    const p8 = parsePriceTo8(customPrice);
    if (p8 <= 0n) {
      setCustomError("Enter a valid positive USD price.");
      return;
    }
    const mins = Math.max(0, Number(customAgeMins) || 0);
    await onInjectCustom(p8, mins * 60);
  }

  return (
    <div className="space-y-6">
      {/* Intro & 1-Click Guided Attack Proof Banner */}
      <section className="surface-card rounded-2xl p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-[65ch]">
            <h2 className="text-xl font-semibold leading-[1.2] tracking-[-0.015em] text-text-primary">
              Testnet Oracle Chaos Lab
            </h2>
            <p className="mt-1.5 text-sm leading-[1.55] text-text-secondary">
              Prove OrbitGuard’s circuit breaker live on Stellar Protocol 30
              Testnet. Inject a real on-chain price spoof or staleness fault
              into{" "}
              <code className="font-mono text-xs text-text-primary">
                secondary-oracle
              </code>
              , watch the secondary dot breach the ±200 bps corridor below, and
              verify both{" "}
              <code className="font-mono text-xs text-text-primary">
                oracle-guard (#5)
              </code>{" "}
              and{" "}
              <code className="font-mono text-xs text-text-primary">
                prediction-market (#15)
              </code>{" "}
              revert deterministically.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {SUPPORTED_ASSETS.map((sym) => {
              const active = sym === asset;
              return (
                <button
                  key={sym}
                  type="button"
                  onClick={() => onSelectAsset(sym)}
                  className={`pressable rounded-lg border px-3 py-1.5 font-mono text-xs font-semibold ${
                    active
                      ? "border-accent-solid bg-accent-subtle text-accent-text"
                      : "border-border-default bg-bg-surface text-text-secondary hover:text-text-primary"
                  }`}
                >
                  {sym}
                </button>
              );
            })}
          </div>
        </div>

        {/* 1-Click Guided Attack Proof Bar */}
        <div className="mt-5 rounded-xl border border-danger-border bg-danger-subtle p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-1.5 text-sm font-semibold text-danger-text">
                <Zap size={15} strokeWidth={2} absoluteStrokeWidth />
                <span>1-Click Guided Attack Proof ({asset}/USD)</span>
              </div>
              <p className="mt-0.5 text-xs leading-[1.45] text-danger-text">
                Runs 3 live Protocol 30 steps with automatic cleanup on error:
                (1) inject +15% spoof on-chain → (2) simulation-verify Guard{" "}
                <code className="font-mono">#5</code> &amp; Market{" "}
                <code className="font-mono">#15</code> reverts against live
                state → (3) clear back to our live independent Ed25519 feed.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void onRunGuidedAttackProof()}
              disabled={busyAction !== null || !reflector?.normalizedPrice}
              className="pressable inline-flex items-center gap-1.5 rounded-lg bg-danger-solid ps-3.5 pe-4 py-2 text-xs font-semibold text-text-on-accent hover:opacity-95 disabled:opacity-50"
            >
              <Flame size={14} strokeWidth={2} absoluteStrokeWidth />
              <span>
                {busyAction === "guided"
                  ? "Running Guided Proof…"
                  : walletConnected
                    ? `Run 1-Click +15% ${asset} Proof`
                    : `Connect Judge Wallet & Run Proof`}
              </span>
            </button>
          </div>

          {activeGuided && activeGuided.stage !== "idle" ? (
            <div className="mt-3 grid grid-cols-1 gap-2 border-t border-danger-border/40 pt-3 sm:grid-cols-3">
              {[
                {
                  step: "1. Inject +15% Spoof",
                  done: Boolean(activeGuided.injectTx),
                  active: activeGuided.stage === "injecting",
                  tx: activeGuided.injectTx,
                  note: activeGuided.spreadBps
                    ? `Spread ${activeGuided.spreadBps} bps`
                    : "Submitting TX…",
                },
                {
                  step: "2. Verify #5 & #15 Reverts",
                  done:
                    activeGuided.stage === "restoring" ||
                    activeGuided.stage === "done",
                  active: activeGuided.stage === "verifying",
                  note:
                    activeGuided.guardCode !== undefined
                      ? `Guard #${activeGuided.guardCode} · Market #${activeGuided.marketCode ?? "15"}`
                      : "Simulating contracts…",
                },
                {
                  step: "3. Clear → Ed25519 Healthy",
                  done: activeGuided.stage === "done",
                  active: activeGuided.stage === "restoring",
                  tx: activeGuided.clearTx,
                  note:
                    activeGuided.stage === "done"
                      ? "Quorum 2/2 restored"
                      : "Clearing override…",
                },
              ].map((s) => (
                <div
                  key={s.step}
                  className="rounded-lg border border-border-subtle bg-bg-surface px-3 py-2 text-xs"
                >
                  <div className="flex items-center justify-between gap-2 font-semibold text-text-primary">
                    <span>{s.step}</span>
                    {s.done ? (
                      <CheckCircle2
                        size={14}
                        strokeWidth={2}
                        absoluteStrokeWidth
                        className="text-success-solid"
                      />
                    ) : s.active ? (
                      <RefreshCw
                        size={13}
                        strokeWidth={2}
                        absoluteStrokeWidth
                        className="animate-spin text-accent-solid"
                      />
                    ) : null}
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-2 font-mono text-[11px] text-text-secondary">
                    <span>{s.note}</span>
                    {s.tx ? (
                      <a
                        href={explorerTxUrl(s.tx)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-0.5 text-accent-text underline"
                      >
                        <span>{truncateAddress(s.tx, 5, 4)}</span>
                        <ExternalLink size={10} strokeWidth={2} />
                      </a>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          ) : null}
        </div>

        {!walletConnected ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-accent-border bg-accent-subtle px-4 py-3">
            <p className="text-sm text-accent-text">
              Or spin up a <strong>1-Click Testnet Judge Wallet</strong>{" "}
              (auto-funded 10,000 XLM via Friendbot) to trigger individual Chaos
              Lab attacks manually below.
            </p>
            <button
              type="button"
              onClick={onConnectJudgeWallet}
              disabled={busyAction !== null}
              className="pressable rounded-lg bg-accent-solid px-3.5 py-2 text-xs font-semibold text-text-on-accent hover:bg-accent-solid-hover disabled:opacity-50"
            >
              Launch Testnet Judge Wallet
            </button>
          </div>
        ) : null}
      </section>

      {/* Live Visual ±200 bps Corridor Telemetry synced to Chaos Lab attacks */}
      <MarketOracleChart
        asset={asset}
        history={history}
        snapshot={snapshot}
        secondaryMeta={secondaryMeta}
        loading={loadingChain}
        compact
      />

      {/* Main 2-column Lab Workbench */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Attack & Recovery Controls */}
        <section className="surface-card rounded-2xl p-5 sm:p-6 lg:col-span-7">
          <h3 className="text-base font-semibold leading-[1.3] text-text-primary">
            Manual on-chain fault injection &amp; recovery ({asset}/USD)
          </h3>
          <p className="mt-1 text-sm text-text-secondary">
            Each control submits a real signed{" "}
            <code className="font-mono text-xs text-text-primary">
              set_lab_override
            </code>{" "}
            or{" "}
            <code className="font-mono text-xs text-text-primary">
              clear_lab_override
            </code>{" "}
            transaction to Protocol 30 Testnet.
          </p>

          {/* Step A: Clear Override (returns to live Ed25519) OR Quick Sync */}
          <div className="mt-5 rounded-xl border border-success-border bg-success-subtle p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-1.5 text-sm font-semibold text-success-text">
                  <ShieldCheck size={16} strokeWidth={2} absoluteStrokeWidth />
                  <span>
                    {secondaryMeta?.isLabOverridden
                      ? "Clear override → restore live Ed25519 feed"
                      : "Restore / sync healthy 2/2 quorum"}
                  </span>
                </div>
                <p className="mt-0.5 text-xs leading-[1.45] text-success-text">
                  {secondaryMeta?.isLabOverridden
                    ? "Clears temporary Lab Override so oracle-guard reads our live independent Kraken/Coinbase/Bitstamp Ed25519 feed underneath."
                    : `Syncs Secondary Oracle to Reflector’s spot (${
                        reflector && reflector.normalizedPrice > 0n
                          ? formatPrice8(reflector.normalizedPrice, asset)
                          : "loading…"
                      }) with current ledger timestamp if background relayer is paused.`}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {secondaryMeta?.isLabOverridden ? (
                  <button
                    type="button"
                    onClick={onClearOverride}
                    disabled={busyAction !== null}
                    className="pressable inline-flex items-center gap-1.5 rounded-lg bg-success-solid ps-3 pe-3.5 py-2 text-xs font-semibold text-text-on-accent hover:opacity-95 disabled:opacity-50"
                  >
                    <RotateCcw size={14} strokeWidth={2} absoluteStrokeWidth />
                    <span>
                      {busyAction === "clear"
                        ? "Clearing…"
                        : "Clear Lab Override"}
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onSyncMatchReflector}
                    disabled={
                      busyAction !== null || !reflector?.normalizedPrice
                    }
                    className="pressable inline-flex items-center gap-1.5 rounded-lg bg-success-solid ps-3 pe-3.5 py-2 text-xs font-semibold text-text-on-accent hover:opacity-95 disabled:opacity-50"
                  >
                    <RefreshCw
                      size={14}
                      strokeWidth={2}
                      absoluteStrokeWidth
                      className={busyAction === "sync" ? "animate-spin" : ""}
                    />
                    <span>
                      {busyAction === "sync"
                        ? "Submitting…"
                        : `Sync ${asset} to Reflector`}
                    </span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Step B: Attack Scenario Presets */}
          <div className="mt-5">
            <div className="text-xs font-semibold uppercase tracking-[0.05em] text-text-secondary">
              Inject attack scenarios
            </div>
            <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              <button
                type="button"
                onClick={() => onInjectPreset("pump15")}
                disabled={busyAction !== null}
                className="pressable flex flex-col items-start rounded-xl border border-danger-border bg-bg-surface p-3.5 text-left hover:bg-danger-subtle disabled:opacity-50"
              >
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-danger-text">
                  <Flame size={15} strokeWidth={2} absoluteStrokeWidth />
                  <span>+15% Spoof</span>
                </span>
                <span className="mt-1 text-xs leading-[1.4] text-text-secondary">
                  Drives spread ~1,395 bps (&gt;200 bps). Trips{" "}
                  <code className="font-mono">Error #5 / #15</code>.
                </span>
              </button>

              <button
                type="button"
                onClick={() => onInjectPreset("crash12")}
                disabled={busyAction !== null}
                className="pressable flex flex-col items-start rounded-xl border border-danger-border bg-bg-surface p-3.5 text-left hover:bg-danger-subtle disabled:opacity-50"
              >
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-danger-text">
                  <ShieldAlert size={15} strokeWidth={2} absoluteStrokeWidth />
                  <span>−12% Crash</span>
                </span>
                <span className="mt-1 text-xs leading-[1.4] text-text-secondary">
                  Downside flash-crash spoof (~1,277 bps). Trips deviation
                  guard.
                </span>
              </button>

              <button
                type="button"
                onClick={() => onInjectPreset("stale30m")}
                disabled={busyAction !== null}
                className="pressable flex flex-col items-start rounded-xl border border-warning-border bg-bg-surface p-3.5 text-left hover:bg-warning-subtle disabled:opacity-50"
              >
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-warning-text">
                  <Clock size={15} strokeWidth={2} absoluteStrokeWidth />
                  <span>Stale +30m</span>
                </span>
                <span className="mt-1 text-xs leading-[1.4] text-text-secondary">
                  Backdates feed 1,800s (&gt;900s). Trips{" "}
                  <code className="font-mono">Error #4 / #14</code>.
                </span>
              </button>
            </div>
          </div>

          {/* Custom override form */}
          <form
            onSubmit={handleCustomSubmit}
            className="mt-5 rounded-xl border border-border-subtle bg-bg-sunken p-4"
          >
            <div className="text-xs font-semibold uppercase tracking-[0.05em] text-text-secondary">
              Custom override parameters
            </div>
            <div className="mt-2.5 grid grid-cols-1 gap-3 sm:grid-cols-12">
              <div className="sm:col-span-5">
                <label
                  htmlFor="lab-price"
                  className="block text-xs text-text-muted"
                >
                  Override price (USD)
                </label>
                <input
                  id="lab-price"
                  type="text"
                  inputMode="decimal"
                  value={customPrice}
                  onChange={(e) => setCustomPrice(e.target.value)}
                  placeholder={
                    reflector && reflector.normalizedPrice > 0n
                      ? ((Number(reflector.normalizedPrice) / 1e8) * 1.2).toFixed(
                          asset === "XLM" ? 4 : 2
                        )
                      : "0.1450"
                  }
                  className="mt-1 w-full rounded-lg border border-border-default bg-bg-surface px-3 py-2 font-mono text-base text-text-primary tabular sm:text-sm"
                />
              </div>
              <div className="sm:col-span-4">
                <label
                  htmlFor="lab-age"
                  className="block text-xs text-text-muted"
                >
                  Staleness offset (mins)
                </label>
                <input
                  id="lab-age"
                  type="number"
                  min={0}
                  max={1440}
                  value={customAgeMins}
                  onChange={(e) => setCustomAgeMins(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-border-default bg-bg-surface px-3 py-2 font-mono text-base text-text-primary tabular sm:text-sm"
                />
              </div>
              <div className="flex items-end sm:col-span-3">
                <button
                  type="submit"
                  disabled={busyAction !== null}
                  className="pressable w-full rounded-lg border border-border-strong bg-bg-surface px-3 py-2 text-sm font-semibold text-text-primary hover:bg-bg-page disabled:opacity-50"
                >
                  Apply
                </button>
              </div>
            </div>
            {customError ? (
              <p className="mt-2 text-xs text-danger-text">{customError}</p>
            ) : null}
          </form>

          {/* Override status footer */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-separator pt-4">
            <div className="text-xs text-text-secondary">
              Secondary feed source:{" "}
              <strong className="font-mono text-text-primary">
                {secondaryMeta?.isLabOverridden
                  ? "LAB OVERRIDE (temporary storage)"
                  : `LIVE Ed25519 SIGNED (nonce #${secondaryMeta?.nonce ?? "—"})`}
              </strong>
            </div>
            <button
              type="button"
              onClick={onClearOverride}
              disabled={busyAction !== null || !secondaryMeta?.isLabOverridden}
              className="pressable inline-flex items-center gap-1.5 rounded-lg border border-border-default bg-bg-surface ps-3 pe-3.5 py-1.5 text-xs font-semibold text-text-primary hover:border-border-strong hover:bg-bg-sunken disabled:opacity-45"
            >
              <RotateCcw size={13} strokeWidth={2} absoluteStrokeWidth />
              <span>
                {busyAction === "clear" ? "Clearing…" : "Clear Lab Override"}
              </span>
            </button>
          </div>
        </section>

        {/* Right: Dual Live Contract Simulation Verifier (#5 + #15) */}
        <section className="surface-card flex flex-col justify-between rounded-2xl p-5 sm:p-6 lg:col-span-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-semibold leading-[1.3] text-text-primary">
                Dual contract proof verifier
              </h3>
              <span className="rounded-md bg-bg-sunken px-2 py-0.5 font-mono text-xs text-text-muted">
                Read-only RPC
              </span>
            </div>
            <p className="mt-1 text-sm leading-[1.5] text-text-secondary">
              Simulates{" "}
              <code className="font-mono text-xs text-text-primary">
                oracle-guard::get_guarded_price(&quot;{asset}&quot;)
              </code>{" "}
              AND{" "}
              <code className="font-mono text-xs text-text-primary">
                prediction-market::place_bet
              </code>{" "}
              directly against the live Stellar Protocol 30 node.
            </p>

            {/* Current live invariants table */}
            <dl className="mt-4 divide-y divide-separator rounded-xl border border-border-subtle bg-bg-sunken px-3.5 text-xs">
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-text-secondary">Reflector Feed #1</dt>
                <dd className="font-mono font-semibold text-text-primary tabular">
                  {reflector
                    ? `${formatPrice8(reflector.normalizedPrice, asset)} (${reflector.timestamp > 0 ? formatAge(reflector.ageSecs) : "missing"})`
                    : "—"}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-text-secondary">Secondary Feed #2</dt>
                <dd className="font-mono font-semibold text-text-primary tabular">
                  {secondary
                    ? `${formatPrice8(secondary.normalizedPrice, asset)} (${secondary.timestamp > 0 ? formatAge(secondary.ageSecs) : "missing"})`
                    : "—"}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-text-secondary">Circuit Guard Status</dt>
                <dd
                  className={`font-mono font-semibold ${
                    snapshot?.healthy ? "text-success-text" : "text-danger-text"
                  }`}
                >
                  {snapshot?.healthy
                    ? `PASS · ${formatBps(snapshot.spreadBps)}`
                    : `TRIPPED · #${snapshot?.errorCode ?? "?"} ${errorInfo?.name ?? ""}`}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-text-secondary">Policy Ceilings</dt>
                <dd className="font-mono text-text-secondary tabular">
                  Q≥{GUARD_PARAMS.minQuorum} · ≤{GUARD_PARAMS.maxDeviationBps}
                  bps · ≤{GUARD_PARAMS.maxStalenessSecs}s
                </dd>
              </div>
            </dl>

            <button
              type="button"
              onClick={onSimulateGuardedPrice}
              disabled={busyAction !== null}
              className="pressable mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-accent-solid ps-4 pe-3.5 py-2.5 text-sm font-semibold text-text-on-accent hover:bg-accent-solid-hover disabled:opacity-50"
            >
              <Play
                size={15}
                strokeWidth={2}
                absoluteStrokeWidth
                className="translate-x-px"
              />
              <span>
                {busyAction === "simulate"
                  ? "Simulating both contracts…"
                  : `Verify Guard (#5) & Market (#15) on ${asset}`}
              </span>
            </button>

            {/* Live Raw Soroban Output Console */}
            {activeSimProof ? (
              <div className="mt-4 space-y-2.5">
                {/* 1. oracle-guard result */}
                <div
                  className={`rounded-xl border p-3.5 ${
                    activeSimProof.ok
                      ? "border-success-border bg-success-subtle"
                      : "border-danger-border bg-danger-subtle"
                  }`}
                >
                  <div className="flex items-center gap-2 text-xs font-semibold">
                    {activeSimProof.ok ? (
                      <CheckCircle2
                        size={15}
                        strokeWidth={2}
                        absoluteStrokeWidth
                        className="text-success-solid"
                      />
                    ) : (
                      <AlertOctagon
                        size={15}
                        strokeWidth={2}
                        absoluteStrokeWidth
                        className="text-danger-solid"
                      />
                    )}
                    <span
                      className={
                        activeSimProof.ok
                          ? "text-success-text"
                          : "text-danger-text"
                      }
                    >
                      {activeSimProof.ok
                        ? `oracle-guard ACCEPTED: ${formatPrice8(activeSimProof.price ?? 0n, activeSimProof.asset)}`
                        : `oracle-guard REVERTED: Error #${activeSimProof.code ?? "?"} (${activeSimProof.name ?? "GuardError"})`}
                    </span>
                  </div>
                  <div className="mt-2 rounded-lg bg-bg-rail p-2.5 font-mono text-[11px] leading-[1.5] text-text-inverse break-all">
                    <div className="mb-1 flex items-center gap-1.5 text-text-inverse-muted">
                      <Terminal size={12} strokeWidth={2} absoluteStrokeWidth />
                      <span>oracle-guard::get_guarded_price(&quot;{activeSimProof.asset}&quot;)</span>
                    </div>
                    {activeSimProof.ok
                      ? `GuardedPrice { asset: "${activeSimProof.asset}", price: ${activeSimProof.price?.toString()}, spread_bps: ${activeSimProof.spreadBps}, fresh_count: ${activeSimProof.freshCount} }`
                      : activeSimProof.raw}
                  </div>
                </div>

                {/* 2. prediction-market result */}
                {activeSimProof.marketCheck ? (
                  <div
                    className={`rounded-xl border p-3.5 ${
                      activeSimProof.marketCheck.ok
                        ? "border-success-border bg-success-subtle"
                        : "border-danger-border bg-danger-subtle"
                    }`}
                  >
                    <div className="flex items-center gap-2 text-xs font-semibold">
                      {activeSimProof.marketCheck.ok ? (
                        <CheckCircle2
                          size={15}
                          strokeWidth={2}
                          absoluteStrokeWidth
                          className="text-success-solid"
                        />
                      ) : (
                        <AlertOctagon
                          size={15}
                          strokeWidth={2}
                          absoluteStrokeWidth
                          className="text-danger-solid"
                        />
                      )}
                      <span
                        className={
                          activeSimProof.marketCheck.ok
                            ? "text-success-text"
                            : "text-danger-text"
                        }
                      >
                        {activeSimProof.marketCheck.ok
                          ? `prediction-market #${activeSimProof.marketCheck.marketId} ACCEPTED bet`
                          : `prediction-market #${activeSimProof.marketCheck.marketId} REVERTED: Error #${activeSimProof.marketCheck.code ?? "?"} (${activeSimProof.marketCheck.name ?? "MarketError"})`}
                      </span>
                    </div>
                    {!activeSimProof.marketCheck.ok &&
                    activeSimProof.marketCheck.raw ? (
                      <div className="mt-2 rounded-lg bg-bg-rail p-2.5 font-mono text-[11px] leading-[1.5] text-text-inverse break-all">
                        <div className="mb-1 flex items-center gap-1.5 text-text-inverse-muted">
                          <Terminal
                            size={12}
                            strokeWidth={2}
                            absoluteStrokeWidth
                          />
                          <span>
                            prediction-market::place_bet(market_id=
                            {activeSimProof.marketCheck.marketId})
                          </span>
                        </div>
                        {activeSimProof.marketCheck.raw}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>

          <p className="mt-4 text-xs leading-[1.45] text-text-muted">
            In mainnet deployment,{" "}
            <code className="font-mono">disable_lab_mode()</code> permanently
            seals overrides while keeping Ed25519 cryptographic attestation and
            monotonic replay protection active.
          </p>
        </section>
      </div>
    </div>
  );
}
