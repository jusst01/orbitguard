"use client";

import {
  Activity,
  AlertOctagon,
  Clock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Wrench,
} from "lucide-react";
import {
  GUARD_ERROR_MAP,
  GUARD_PARAMS,
  SUPPORTED_ASSETS,
  type SupportedAsset,
} from "@/lib/contracts";
import { formatAge, formatBps, formatPrice8 } from "@/lib/format";
import {
  type GuardSnapshot,
  type SecondaryOracleMeta,
  getRedstoneReading,
  getReflectorReading,
  getSecondaryReading,
} from "@/lib/soroban";

interface OracleTelemetryBarProps {
  asset: SupportedAsset;
  onSelectAsset: (asset: SupportedAsset) => void;
  snapshot: GuardSnapshot | null;
  secondaryMeta: SecondaryOracleMeta | null;
  loading: boolean;
  onRefresh: () => void;
  onOpenChaosLab: () => void;
  onQuickSyncFeed?: () => void;
  syncingFeed?: boolean;
  walletConnected: boolean;
}

export function OracleTelemetryBar({
  asset,
  onSelectAsset,
  snapshot,
  secondaryMeta,
  loading,
  onRefresh,
  onOpenChaosLab,
  onQuickSyncFeed,
  syncingFeed,
  walletConnected,
}: OracleTelemetryBarProps) {
  const reflectorReading = getReflectorReading(snapshot);
  const redstoneReading = getRedstoneReading(snapshot);
  const secondaryReading = getSecondaryReading(snapshot);

  // Compute live visual spread even when a feed is stale (for diagnostic visibility)
  let displayedSpreadBps = snapshot?.spreadBps ?? 0;
  if (
    snapshot &&
    !snapshot.healthy &&
    snapshot.errorCode === 4 &&
    reflectorReading?.isValid &&
    secondaryReading?.isValid &&
    reflectorReading.normalizedPrice > 0n
  ) {
    const a = reflectorReading.normalizedPrice;
    const b = secondaryReading.normalizedPrice;
    const diff = a >= b ? a - b : b - a;
    const mid = (a + b) / 2n;
    if (mid > 0n) {
      displayedSpreadBps = Number((diff * 10000n) / mid);
    }
  }

  // Calibrated gauge scale: 0 to 300 bps visual track, with 200 bps trip gate at 66.7%
  const GAUGE_MAX_BPS = 300;
  const TRIP_GATE_PCT = (GUARD_PARAMS.maxDeviationBps / GAUGE_MAX_BPS) * 100;
  const spreadPct = Math.min(100, (displayedSpreadBps / GAUGE_MAX_BPS) * 100);

  const errorInfo = snapshot
    ? GUARD_ERROR_MAP[snapshot.errorCode] ?? GUARD_ERROR_MAP[4]
    : null;

  const isHealthy = snapshot?.healthy ?? false;
  const isStaleFault = snapshot
    ? !snapshot.healthy && snapshot.errorCode === 4
    : false;
  const isSpreadFault = snapshot
    ? !snapshot.healthy && snapshot.errorCode === 5
    : false;

  const displayPrice =
    snapshot && snapshot.medianPrice > 0n
      ? formatPrice8(snapshot.medianPrice, asset)
      : reflectorReading && reflectorReading.normalizedPrice > 0n
        ? formatPrice8(reflectorReading.normalizedPrice, asset)
        : "—";

  // Ignore missing feeds (timestamp === 0) so age_secs never prints "~57 years"
  const validTimestampReadings = snapshot
    ? snapshot.readings.filter((r) => r.timestamp > 0)
    : [];
  const hasMissingFeed = snapshot
    ? snapshot.readings.some((r) => r.timestamp === 0 || !r.isValid)
    : false;
  const oldestValidAge =
    validTimestampReadings.length > 0
      ? Math.max(...validTimestampReadings.map((r) => r.ageSecs), 0)
      : null;

  return (
    <section
      aria-label="Live multi-oracle circuit-breaker telemetry"
      className="surface-card rounded-2xl p-4 sm:p-5"
    >
      {/* Top row: Asset selector + Circuit State + Refresh */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          {/* Asset selector */}
          <div
            role="tablist"
            aria-label="Tracked price feed asset"
            className="inline-flex rounded-lg border border-border-subtle bg-bg-sunken p-0.5"
          >
            {SUPPORTED_ASSETS.map((sym) => {
              const active = sym === asset;
              return (
                <button
                  key={sym}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onSelectAsset(sym)}
                  className={`pressable rounded-md px-3 py-1 font-mono text-xs font-semibold ${
                    active
                      ? "bg-bg-surface text-text-primary shadow-[var(--shadow-border)]"
                      : "text-text-secondary hover:text-text-primary"
                  }`}
                >
                  {sym}/USD
                </button>
              );
            })}
          </div>

          {/* Circuit breaker badge */}
          {snapshot ? (
            <div
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold whitespace-nowrap ${
                isHealthy
                  ? "border-success-border bg-success-subtle text-success-text"
                  : "border-danger-border bg-danger-subtle text-danger-text"
              }`}
            >
              {isHealthy ? (
                <ShieldCheck size={14} strokeWidth={2} absoluteStrokeWidth />
              ) : (
                <AlertOctagon size={14} strokeWidth={2} absoluteStrokeWidth />
              )}
              <span>
                {isHealthy
                  ? "Circuit Armed · Healthy"
                  : `Circuit Tripped · ${errorInfo?.label ?? "Halted"}`}
              </span>
            </div>
          ) : (
            <div className="inline-flex items-center gap-1.5 rounded-full border border-border-subtle bg-bg-sunken px-3 py-1 text-xs font-medium text-text-muted">
              <Activity size={14} strokeWidth={1.75} absoluteStrokeWidth />
              <span>Querying Protocol 30 RPC…</span>
            </div>
          )}

          {secondaryMeta?.isLabOverridden ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-warning-border bg-warning-subtle px-2.5 py-0.5 text-xs font-semibold text-warning-text whitespace-nowrap">
              <Wrench size={12} strokeWidth={2} absoluteStrokeWidth />
              <span>Lab Override Active</span>
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          {isStaleFault && onQuickSyncFeed ? (
            <button
              type="button"
              onClick={onQuickSyncFeed}
              disabled={syncingFeed}
              className="pressable inline-flex items-center gap-1.5 rounded-lg bg-accent-solid ps-3 pe-3.5 py-1.5 text-xs font-semibold text-text-on-accent hover:bg-accent-solid-hover disabled:opacity-50"
            >
              <RefreshCw
                size={13}
                strokeWidth={2}
                absoluteStrokeWidth
                className={syncingFeed ? "animate-spin" : ""}
              />
              <span>
                {syncingFeed
                  ? "Syncing on-chain…"
                  : walletConnected
                    ? `Sync ${asset} Feed (Restore Quorum)`
                    : "Sync Feed via Judge Wallet"}
              </span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={onOpenChaosLab}
            className="pressable inline-flex items-center gap-1.5 rounded-lg border border-border-default bg-bg-surface ps-3 pe-2.5 py-1.5 text-xs font-medium text-text-primary hover:border-border-strong hover:bg-bg-sunken"
          >
            <ShieldAlert
              size={14}
              strokeWidth={1.75}
              absoluteStrokeWidth
              className="text-danger-solid"
            />
            <span>Test Attack Lab</span>
          </button>

          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            aria-label="Refresh live oracle telemetry"
            className="pressable inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border-default bg-bg-surface text-text-secondary hover:border-border-strong hover:text-text-primary disabled:opacity-50"
          >
            <RefreshCw
              size={14}
              strokeWidth={1.75}
              absoluteStrokeWidth
              className={loading ? "animate-spin" : ""}
            />
          </button>
        </div>
      </div>

      {/* Middle row: Guarded Price + Calibrated 0–200 bps Spread-Band Instrument */}
      <div className="mt-4 grid grid-cols-1 gap-4 border-t border-separator pt-4 lg:grid-cols-12 lg:items-center">
        {/* Guarded Median Figure */}
        <div className="lg:col-span-3">
          <div className="text-xs font-medium uppercase tracking-[0.05em] text-text-muted">
            {isHealthy ? "Guarded Median" : "Reflector Reference"}
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-semibold tracking-[-0.02em] text-text-primary tabular">
              {displayPrice}
            </span>
            <span className="font-mono text-xs text-text-muted">8 dec</span>
          </div>
          <div className="mt-1 flex items-center gap-3 font-mono text-xs text-text-secondary tabular">
            <span>
              Quorum:{" "}
              <strong
                className={
                  snapshot && snapshot.freshCount >= GUARD_PARAMS.minQuorum
                    ? "text-success-text"
                    : "text-danger-text"
                }
              >
                {snapshot
                  ? `${snapshot.freshCount}/${snapshot.totalFeeds}${snapshot.prunedCount > 0 ? ` (${snapshot.prunedCount} pruned)` : ""}`
                  : "—"}
              </strong>
            </span>
            <span>·</span>
            <span>
              Spread:{" "}
              <strong
                className={
                  displayedSpreadBps <= GUARD_PARAMS.maxDeviationBps
                    ? "text-text-primary"
                    : "text-danger-text"
                }
              >
                {snapshot ? `${displayedSpreadBps} bps` : "—"}
              </strong>
            </span>
          </div>
        </div>

        {/* Signature Calibrated Spread-Band Instrument */}
        <div className="lg:col-span-5">
          <div className="flex items-baseline justify-between text-xs">
            <span className="font-medium text-text-secondary">
              Cross-Feed Deviation Gauge
            </span>
            <span className="font-mono text-text-muted tabular">
              Trip gate: {GUARD_PARAMS.maxDeviationBps} bps (2.00%)
            </span>
          </div>

          <div className="relative mt-2.5">
            {/* Track */}
            <div className="relative h-3 overflow-hidden rounded-full border border-border-subtle bg-bg-sunken">
              {/* Fault zone beyond 200 bps */}
              <div
                className="absolute top-0 right-0 bottom-0 bg-danger-subtle"
                style={{ left: `${TRIP_GATE_PCT}%` }}
                aria-hidden="true"
              />
              {/* Active spread fill */}
              <div
                className={`gauge-bar absolute top-0 bottom-0 left-0 rounded-l-full ${
                  isSpreadFault ||
                  displayedSpreadBps > GUARD_PARAMS.maxDeviationBps
                    ? "bg-danger-solid"
                    : displayedSpreadBps > 120
                      ? "bg-warning-solid"
                      : "bg-success-solid"
                }`}
                style={{ width: `${Math.max(spreadPct, 2)}%` }}
              />
              {/* 200 bps trip gate hairline */}
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-text-primary"
                style={{ left: `${TRIP_GATE_PCT}%` }}
                aria-hidden="true"
              />
            </div>

            {/* Calibration ticks */}
            <div className="mt-1.5 flex items-center justify-between font-mono text-[11px] text-text-muted tabular">
              <span>0 bps</span>
              <span>100 bps</span>
              <span className="font-semibold text-text-primary">
                200 bps gate
              </span>
              <span>300+ bps</span>
            </div>
          </div>

          {!isHealthy && snapshot ? (
            <p className="mt-2 rounded-lg border border-danger-border bg-danger-subtle px-2.5 py-1.5 text-xs leading-[1.4] text-danger-text">
              <strong>On-chain protection active:</strong>{" "}
              {errorInfo?.detail} New bets and settlements revert until quorum
              is restored.
            </p>
          ) : null}
        </div>

        {/* Live 3-Feed Readout */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 lg:col-span-4">
          {[
            {
              title: "Reflector",
              reading: reflectorReading,
              badge: "14→8 dec",
            },
            {
              title: "RedStone",
              reading: redstoneReading,
              badge: "86.4ks push",
            },
            {
              title: "Bellmark PQ",
              reading: secondaryReading,
              badge: secondaryMeta?.isLabOverridden
                ? "Lab override"
                : `ML-DSA-44 #${secondaryMeta?.nonce ?? "—"}`,
            },
          ].map((item) => {
            const fresh = item.reading?.isFresh ?? false;
            const outlier = item.reading?.isOutlier ?? false;
            const hasTs = Boolean(item.reading && item.reading.timestamp > 0);
            return (
              <div
                key={item.title}
                className={`rounded-xl border px-2.5 py-2.5 ${
                  outlier
                    ? "border-warning-border bg-warning-subtle"
                    : "border-border-subtle bg-bg-sunken"
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span className="truncate text-[11px] font-semibold text-text-primary">
                    {item.title}
                  </span>
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      outlier
                        ? "bg-warning-solid"
                        : fresh
                          ? "bg-success-solid"
                          : "bg-danger-solid"
                    }`}
                    title={
                      outlier
                        ? "Outlier pruned by quorum"
                        : fresh
                          ? "Fresh within configured window"
                          : "Stale or missing"
                    }
                  />
                </div>
                <div className="mt-1 font-mono text-xs font-semibold text-text-primary tabular">
                  {item.reading && item.reading.normalizedPrice > 0n
                    ? formatPrice8(item.reading.normalizedPrice, asset)
                    : "—"}
                </div>
                <div className="mt-1 flex items-center justify-between gap-1 font-mono text-[10px] text-text-muted tabular">
                  <span className="inline-flex items-center gap-0.5">
                    <Clock size={10} strokeWidth={1.75} absoluteStrokeWidth />
                    <span>
                      {hasTs && item.reading
                        ? formatAge(item.reading.ageSecs)
                        : "Missing"}
                    </span>
                  </span>
                  <span className="truncate">
                    {outlier ? "Pruned" : item.badge}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Subtle calibration footer */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-separator pt-2.5 font-mono text-[11px] text-text-muted tabular">
        <span>
          Observed spread: {formatBps(displayedSpreadBps)} · Freshness
          windows (per-feed): fast feeds ≤{GUARD_PARAMS.maxStalenessSecs}s ·
          RedStone push ≤{GUARD_PARAMS.redstoneStalenessSecs.toLocaleString()}
          s (oldest feed age:{" "}
          {hasMissingFeed
            ? "feed missing"
            : oldestValidAge !== null
              ? formatAge(oldestValidAge)
              : "—"}
          {oldestValidAge !== null &&
          oldestValidAge > GUARD_PARAMS.maxStalenessSecs
            ? " — RedStone heartbeat, still in-window"
            : ""}
          )
        </span>
        <span>
          CAP-0088 hardened ·{" "}
          {snapshot ? `Ledger ts ${snapshot.ledgerTimestamp}` : "Connecting…"}
        </span>
      </div>
    </section>
  );
}
