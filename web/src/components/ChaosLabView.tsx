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
  getRedstoneReading,
  getReflectorReading,
  getSecondaryReading,
} from "@/lib/soroban";
import { BorderBeam, NumberTicker, SpotlightCard } from "./ui/TelemetryPrimitives";
import { MarketOracleChart } from "./MarketOracleChart";
import { Protocol30LiveVerifier } from "./Protocol30LiveVerifier";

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
  restoredSpreadBps?: number;
  prunedCount?: number;
  outcome?: "pruned" | "halted";
  errorMessage?: string;
}

interface ChaosLabViewProps {
  asset: SupportedAsset;
  onSelectAsset: (asset: SupportedAsset) => void;
  snapshot: GuardSnapshot | null;
  secondaryMeta: SecondaryOracleMeta | null;
  history: HistoricalPricePoint[];
  nowSecs: number;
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
  nowSecs,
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
  const redstone = getRedstoneReading(snapshot);
  const secondary = getSecondaryReading(snapshot);
  const errorInfo = snapshot
    ? GUARD_ERROR_MAP[snapshot.errorCode] ?? GUARD_ERROR_MAP[4]
    : null;

  const activeSimProof =
    simProof && simProof.asset === asset ? simProof : null;
  const activeGuided =
    guidedProof && guidedProof.asset === asset ? guidedProof : null;

  const stage = activeGuided?.stage ?? "idle";
  const running = stage === "injecting" || stage === "verifying" || stage === "restoring";
  const isDone = stage === "done";
  const isPrunedOutcome = activeGuided?.outcome === "pruned";
  const restoredSpread = activeGuided?.restoredSpreadBps ?? snapshot?.spreadBps;
  const captured = activeGuided?.spreadBps;
  const spread = isDone ? restoredSpread : (captured ?? snapshot?.spreadBps);
  const ceiling = GUARD_PARAMS.maxDeviationBps;
  const range = 1366;
  const limitPosition = `${(ceiling / range) * 100}%`;
  const breach = !isDone && !isPrunedOutcome && spread != null && spread > ceiling;
  const steps = [
    { label: "Inject +15%", phase: "injecting", tx: activeGuided?.injectTx,
      complete: Boolean(activeGuided?.injectTx), detail: "Injected" },
    { label: isPrunedOutcome ? "Outlier pruned" : "Simulate reverts", phase: "verifying",
      complete:
        (isPrunedOutcome && (activeGuided?.prunedCount ?? 0) >= 1) ||
        (activeGuided?.guardCode === 5 && activeGuided.marketCode === 15),
      detail: isPrunedOutcome
        ? `Pruned ${activeGuided?.prunedCount ?? 1} · 2/3 Healthy`
        : "Guard #5 · Market #15" },
    { label: "Clear override", phase: "restoring", tx: activeGuided?.clearTx,
      complete: Boolean(activeGuided?.clearTx) || stage === "done", detail: "Cleared" },
  ];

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
              Prove Bellmark V3’s 3-feed resilience live on Stellar Protocol 30
              Testnet. Inject a real +15% spoof into{" "}
              <code className="font-mono text-xs text-text-primary">
                secondary-oracle
              </code>
              : on a healthy 3/3 quorum,{" "}
              <code className="font-mono text-xs text-text-primary">
                oracle-guard
              </code>{" "}
              <strong>prunes the outlier (2/3 healthy)</strong>; if quorum
              breaks or spreads diverge beyond ±200 bps, both{" "}
              <code className="font-mono text-xs text-text-primary">
                oracle-guard (#5)
              </code>{" "}
              and{" "}
              <code className="font-mono text-xs text-text-primary">
                prediction-market (#15)
              </code>{" "}
              halt deterministically.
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

        <SpotlightCard className="relative mt-5 overflow-hidden rounded-xl border border-border-default bg-bg-sunken p-4 sm:p-5">
          {running && <BorderBeam />}
          <div className="relative flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 font-mono text-xs text-danger-text">
                <Zap size={14} /> Guided Attack Proof · {asset}/USD
              </div>
              <h3 className="mt-1 text-lg font-semibold text-text-primary">Live Threat Telemetry Console</h3>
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
          <p className="relative mt-2 text-xs leading-relaxed text-text-secondary">
            Protocol 30 Testnet · Injects +15% on-chain: on a 3/3 quorum, Tier 1
            prunes the outlier (2/3 healthy, zero downtime); on 2-feed
            divergence, Tier 2 halts Guard #5 &amp; Market #15. Automatically
            clears back to the CAP-87 ML-DSA-44 / Ed25519 feed.
          </p>
          <div className="relative mt-4 grid gap-3 lg:grid-cols-2">
            <div className="rounded-lg border border-border-subtle bg-bg-surface p-4">
              <div className="flex flex-wrap justify-between gap-2 font-mono text-xs text-text-secondary">
                <span>
                  {isDone
                    ? "Recovery verified"
                    : captured != null
                      ? isPrunedOutcome
                        ? "Inlier spread (post-prune)"
                        : "Proof spread"
                      : "Live spread"}
                </span>
                <span
                  className={
                    isDone
                      ? "font-semibold text-success-text"
                      : breach
                        ? "text-danger-text"
                        : isPrunedOutcome
                          ? "font-semibold text-success-text"
                          : "text-text-secondary"
                  }
                >
                  {isDone
                    ? "VERIFIED & RESTORED"
                    : isPrunedOutcome
                      ? `OUTLIER PRUNED (${activeGuided?.prunedCount ?? 1})`
                      : spread == null
                        ? "NO DATA"
                        : breach
                          ? "BREACH"
                          : "WITHIN LIMIT"}
                </span>
              </div>
              <div className="mt-2 flex items-baseline gap-2 font-mono text-text-primary">
                <span
                  className={`text-4xl font-semibold tabular ${
                    isDone
                      ? "text-success-text"
                      : breach
                        ? "text-danger-text"
                        : ""
                  }`}
                >
                  {spread == null ? "—" : <NumberTicker value={spread} />}
                </span>
                <span className="text-xs text-text-secondary">
                  bps{isDone ? " · HEALTHY" : ""}
                </span>
              </div>
              {isDone && captured != null ? (
                <div className="mt-1 font-mono text-[11px] text-success-text">
                  {isPrunedOutcome
                    ? `Peak spoof pruned (${activeGuided?.prunedCount ?? 1} outlier isolated, ${captured} bps inlier) → Restored: ${restoredSpread ?? 0} bps`
                    : `Peak breach: ${captured} bps → Restored: ${restoredSpread ?? 0} bps`}
                </div>
              ) : null}
              <div aria-hidden="true" className="relative mt-5 h-3 rounded-sm bg-danger-subtle">
                <div className="h-full rounded-s-sm bg-success-subtle" style={{ width: limitPosition }} />
                <div className={`absolute inset-y-0 start-0 rounded-sm motion-safe:transition-[width] motion-safe:duration-700 ${breach ? "bg-danger-solid" : "bg-success-solid"}`}
                  style={{ width: `${Math.min(100, ((spread ?? 0) / range) * 100)}%` }} />
                <div className="absolute -inset-y-1 w-0.5 bg-text-primary" style={{ left: limitPosition }} />
              </div>
              <div className="relative mt-2 flex justify-between font-mono text-[11px] text-text-secondary">
                <span>0</span>
                <span className="absolute text-text-primary" style={{ left: limitPosition }}>{ceiling} ceiling</span>
                <span className="text-danger-text">1366+ breach</span>
              </div>
            </div>
            <div role="status" className="rounded-lg bg-bg-rail p-4 font-mono text-xs text-text-inverse">
              <div className="flex items-center gap-2 text-text-inverse-muted">
                <Terminal size={14} /> PROOF LOG
                <span className={`ms-auto size-2 rounded-full ${running ? "bg-success-solid motion-safe:animate-pulse" : "bg-current"}`} />
                {running ? `LIVE · ${stage}` : stage.toUpperCase()}
              </div>
              <ol className="mt-2 divide-y divide-current/10">
                {steps.map(({ label, phase, tx, complete, detail }, index) => (
                  <li key={phase} aria-current={stage === phase ? "step" : undefined}
                    className="flex flex-wrap items-center gap-2 py-2">
                    <span className="text-text-inverse-muted">0{index + 1}</span>
                    {complete ? <CheckCircle2 size={14} /> : stage === phase ? (
                      <RefreshCw size={14} className="motion-safe:animate-spin" />
                    ) : <Clock size={14} />}
                    <span>{label}</span>
                    <span className="ms-auto text-text-inverse-muted">
                      {tx ? (
                        <a href={explorerTxUrl(tx)} target="_blank" rel="noreferrer"
                          className="inline-flex items-center gap-1 underline">
                          {truncateAddress(tx, 5, 4)} <ExternalLink size={11} />
                        </a>
                      ) : complete ? detail : stage === phase ? "Running…" : stage === "error" ? "Unconfirmed" : "Queued"}
                    </span>
                  </li>
                ))}
              </ol>
              {stage === "error" && <p className="mt-2 break-words">{activeGuided?.errorMessage || "Proof interrupted. Check override status."}</p>}
            </div>
          </div>
        </SpotlightCard>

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

      {/* Interactive Zero-Gas Protocol 30 Verifiers (Historical Expiry + CAP-87 PQ Key) */}
      <Protocol30LiveVerifier
        asset={asset}
        snapshot={snapshot}
        nowSecs={nowSecs}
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
                      : "Restore / sync healthy 3-feed quorum"}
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
                    ? `${formatPrice8(reflector.normalizedPrice, asset)} (${reflector.timestamp > 0 ? formatAge(reflector.ageSecs) : "missing"})${reflector.isOutlier ? " · PRUNED" : ""}`
                    : "—"}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-text-secondary">RedStone Adapter #2</dt>
                <dd className="font-mono font-semibold text-text-primary tabular">
                  {redstone
                    ? `${formatPrice8(redstone.normalizedPrice, asset)} (${redstone.timestamp > 0 ? formatAge(redstone.ageSecs) : "missing"})${redstone.isOutlier ? " · PRUNED" : ""}`
                    : "—"}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-text-secondary">Bellmark PQ Feed #3</dt>
                <dd className="font-mono font-semibold text-text-primary tabular">
                  {secondary
                    ? `${formatPrice8(secondary.normalizedPrice, asset)} (${secondary.timestamp > 0 ? formatAge(secondary.ageSecs) : "missing"})${secondary.isOutlier ? " · PRUNED" : ""}`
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
