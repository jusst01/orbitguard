"use client";

import { useState } from "react";
import {
  AlertOctagon,
  CheckCircle2,
  Clock,
  Flame,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import {
  GUARD_ERROR_MAP,
  GUARD_PARAMS,
  SUPPORTED_ASSETS,
  type SupportedAsset,
} from "@/lib/contracts";
import { formatAge, formatBps, formatPrice8, parsePriceTo8 } from "@/lib/format";
import type { GuardSnapshot, SecondaryOracleMeta } from "@/lib/soroban";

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
}

interface ChaosLabViewProps {
  asset: SupportedAsset;
  onSelectAsset: (asset: SupportedAsset) => void;
  snapshot: GuardSnapshot | null;
  secondaryMeta: SecondaryOracleMeta | null;
  walletConnected: boolean;
  busyAction: string | null;
  simProof: SimulationProofResult | null;
  onSyncMatchReflector: () => Promise<void>;
  onInjectPreset: (kind: "pump15" | "crash12" | "stale30m") => Promise<void>;
  onInjectCustom: (price8: bigint, ageOffsetSecs: number) => Promise<void>;
  onClearOverride: () => Promise<void>;
  onSimulateGuardedPrice: () => Promise<void>;
  onConnectJudgeWallet: () => Promise<void>;
}

export function ChaosLabView({
  asset,
  onSelectAsset,
  snapshot,
  secondaryMeta,
  walletConnected,
  busyAction,
  simProof,
  onSyncMatchReflector,
  onInjectPreset,
  onInjectCustom,
  onClearOverride,
  onSimulateGuardedPrice,
  onConnectJudgeWallet,
}: ChaosLabViewProps) {
  const [customPrice, setCustomPrice] = useState("");
  const [customAgeMins, setCustomAgeMins] = useState("0");
  const [customError, setCustomError] = useState<string | null>(null);

  const reflector = snapshot?.readings[0] ?? null;
  const secondary = snapshot?.readings[1] ?? null;
  const errorInfo = snapshot
    ? GUARD_ERROR_MAP[snapshot.errorCode] ?? GUARD_ERROR_MAP[4]
    : null;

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
      {/* Intro & Live Mode Banner */}
      <section className="surface-card rounded-2xl p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-[65ch]">
            <h2 className="text-xl font-semibold leading-[1.2] tracking-[-0.015em] text-text-primary">
              Testnet Oracle Chaos Lab
            </h2>
            <p className="mt-1.5 text-sm leading-[1.55] text-text-secondary">
              Prove OrbitGuard’s circuit breaker directly on Stellar Protocol 30
              Testnet. Inject a real on-chain price manipulation or staleness
              fault into{" "}
              <code className="font-mono text-xs text-text-primary">
                secondary-oracle
              </code>
              , then execute{" "}
              <code className="font-mono text-xs text-text-primary">
                oracle-guard::get_guarded_price
              </code>{" "}
              to inspect the live typed Soroban rejection before restoring
              quorum.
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

        {!walletConnected ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-accent-border bg-accent-subtle px-4 py-3">
            <p className="text-sm text-accent-text">
              Connect Freighter or spin up a{" "}
              <strong>1-Click Testnet Judge Wallet</strong> (auto-funded via
              Friendbot) to sign live Chaos Lab transactions on-chain.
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

      {/* Main 2-column Lab Workbench */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Attack & Recovery Controls */}
        <section className="surface-card rounded-2xl p-5 sm:p-6 lg:col-span-7">
          <h3 className="text-base font-semibold leading-[1.3] text-text-primary">
            On-chain fault injection &amp; recovery ({asset}/USD)
          </h3>
          <p className="mt-1 text-sm text-text-secondary">
            Each button submits a real signed{" "}
            <code className="font-mono text-xs text-text-primary">
              set_lab_override
            </code>{" "}
            or{" "}
            <code className="font-mono text-xs text-text-primary">
              clear_lab_override
            </code>{" "}
            transaction to Protocol 30 Testnet.
          </p>

          {/* Step A: Restore / Sync Healthy Quorum */}
          <div className="mt-5 rounded-xl border border-success-border bg-success-subtle p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-1.5 text-sm font-semibold text-success-text">
                  <ShieldCheck size={16} strokeWidth={2} absoluteStrokeWidth />
                  <span>Restore healthy 2/2 quorum</span>
                </div>
                <p className="mt-0.5 text-xs leading-[1.45] text-success-text">
                  Syncs Secondary Oracle to Reflector’s live spot price (
                  {reflector && reflector.normalizedPrice > 0n
                    ? formatPrice8(reflector.normalizedPrice, asset)
                    : "loading…"}
                  ) with current ledger timestamp so spread = 0 bps.
                </p>
              </div>
              <button
                type="button"
                onClick={onSyncMatchReflector}
                disabled={
                  !walletConnected ||
                  busyAction !== null ||
                  !reflector?.normalizedPrice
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
                disabled={!walletConnected || busyAction !== null}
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
                disabled={!walletConnected || busyAction !== null}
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
                disabled={!walletConnected || busyAction !== null}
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
                  disabled={!walletConnected || busyAction !== null}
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

          {/* Clear override button */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-separator pt-4">
            <div className="text-xs text-text-secondary">
              Lab override status:{" "}
              <strong className="font-mono text-text-primary">
                {secondaryMeta?.isLabOverridden
                  ? "ACTIVE (temporary storage)"
                  : "NONE (using Ed25519 signed feed)"}
              </strong>
            </div>
            <button
              type="button"
              onClick={onClearOverride}
              disabled={
                !walletConnected ||
                busyAction !== null ||
                !secondaryMeta?.isLabOverridden
              }
              className="pressable inline-flex items-center gap-1.5 rounded-lg border border-border-default bg-bg-surface ps-3 pe-3.5 py-1.5 text-xs font-semibold text-text-primary hover:border-border-strong hover:bg-bg-sunken disabled:opacity-45"
            >
              <RotateCcw size={13} strokeWidth={2} absoluteStrokeWidth />
              <span>
                {busyAction === "clear" ? "Clearing…" : "Clear Lab Override"}
              </span>
            </button>
          </div>
        </section>

        {/* Right: Live Contract Simulation Verifier */}
        <section className="surface-card flex flex-col justify-between rounded-2xl p-5 sm:p-6 lg:col-span-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-semibold leading-[1.3] text-text-primary">
                Live contract proof verifier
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
              directly against the Stellar Protocol 30 node (same guard invoked
              by{" "}
              <code className="font-mono text-xs text-text-primary">
                prediction-market::settle
              </code>
              ).
            </p>

            {/* Current live invariants table */}
            <dl className="mt-4 divide-y divide-separator rounded-xl border border-border-subtle bg-bg-sunken px-3.5 text-xs">
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-text-secondary">Reflector Feed #1</dt>
                <dd className="font-mono font-semibold text-text-primary tabular">
                  {reflector
                    ? `${formatPrice8(reflector.normalizedPrice, asset)} (${formatAge(reflector.ageSecs)})`
                    : "—"}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-text-secondary">Secondary Feed #2</dt>
                <dd className="font-mono font-semibold text-text-primary tabular">
                  {secondary
                    ? `${formatPrice8(secondary.normalizedPrice, asset)} (${formatAge(secondary.ageSecs)})`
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
                  ? "Simulating on Protocol 30…"
                  : `Verify get_guarded_price("${asset}")`}
              </span>
            </button>

            {/* Live Raw Soroban Output Console */}
            {simProof ? (
              <div
                className={`mt-4 rounded-xl border p-3.5 ${
                  simProof.ok
                    ? "border-success-border bg-success-subtle"
                    : "border-danger-border bg-danger-subtle"
                }`}
              >
                <div className="flex items-center gap-2 text-xs font-semibold">
                  {simProof.ok ? (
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
                      simProof.ok ? "text-success-text" : "text-danger-text"
                    }
                  >
                    {simProof.ok
                      ? `Guarded price accepted: ${formatPrice8(simProof.price ?? 0n, simProof.asset)}`
                      : `Contract reverted: Error #${simProof.code ?? "?"} (${simProof.name ?? "GuardError"})`}
                  </span>
                </div>
                <div className="mt-2 rounded-lg bg-bg-rail p-2.5 font-mono text-[11px] leading-[1.5] text-text-inverse break-all">
                  <div className="mb-1 flex items-center gap-1.5 text-text-inverse-muted">
                    <Terminal size={12} strokeWidth={2} absoluteStrokeWidth />
                    <span>Soroban Protocol 30 RPC Response</span>
                  </div>
                  {simProof.ok
                    ? `GuardedPrice { asset: "${simProof.asset}", price: ${simProof.price?.toString()}, spread_bps: ${simProof.spreadBps}, fresh_count: ${simProof.freshCount} }`
                    : simProof.raw}
                </div>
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
