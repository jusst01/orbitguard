"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  Flame,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { GUARD_PARAMS, type SupportedAsset } from "@/lib/contracts";
import { formatPrice8 } from "@/lib/format";
import {
  type GuardSnapshot,
  type HistoricalPricePoint,
  type MarketRecord,
  type SecondaryOracleMeta,
  getRedstoneReading,
  getReflectorReading,
  getSecondaryReading,
} from "@/lib/soroban";

export type AttackPreviewMode = "none" | "prune1" | "halt2";

interface MarketOracleChartProps {
  asset: SupportedAsset;
  market?: MarketRecord | null;
  history: HistoricalPricePoint[];
  snapshot: GuardSnapshot | null;
  secondaryMeta: SecondaryOracleMeta | null;
  loading?: boolean;
  compact?: boolean;
  onOpenChaosLab?: (asset: SupportedAsset) => void;
  onPreviewChange?: (mode: AttackPreviewMode) => void;
}

function price8ToFloat(p: bigint): number {
  return Number(p) / 1e8;
}

function formatShortTimeUtc(unixSecs: number): string {
  const d = new Date(unixSecs * 1000);
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

function formatAxisPrice(val: number, asset: string): string {
  if (asset === "XLM") return `$${val.toFixed(4)}`;
  if (val >= 1000)
    return `$${val.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
  return `$${val.toFixed(2)}`;
}

export function MarketOracleChart({
  asset,
  market = null,
  history,
  snapshot,
  secondaryMeta,
  loading,
  compact = false,
  onOpenChaosLab,
  onPreviewChange,
}: MarketOracleChartProps) {
  const [previewMode, setPreviewMode] = useState<AttackPreviewMode>("none");
  useEffect(() => {
    onPreviewChange?.(previewMode);
  }, [previewMode, onPreviewChange]);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  // Reset interactive what-if toggle & hover when switching market or asset
  useEffect(() => {
    setPreviewMode("none");
    setHoverIdx(null);
  }, [asset, market?.id]);

  const reflectorReading = getReflectorReading(snapshot);
  const redstoneReading = getRedstoneReading(snapshot);
  const secondaryReading = getSecondaryReading(snapshot);

  // Build chronological series strictly from live on-chain Reflector SEP-40 history
  const points = useMemo(() => {
    const out = history.map((p) => ({
      timestamp: p.timestamp,
      price8: p.price8,
      price: price8ToFloat(p.price8),
    }));

    // Ensure latest live reading from inspect_feeds is represented if newer
    if (
      reflectorReading &&
      reflectorReading.normalizedPrice > 0n &&
      reflectorReading.timestamp > 0
    ) {
      const last = out[out.length - 1];
      if (!last || reflectorReading.timestamp > last.timestamp) {
        out.push({
          timestamp: reflectorReading.timestamp,
          price8: reflectorReading.normalizedPrice,
          price: price8ToFloat(reflectorReading.normalizedPrice),
        });
      }
    }
    return out;
  }, [history, reflectorReading]);

  const latestPoint = points[points.length - 1] ?? null;
  const strikeVal = market ? price8ToFloat(market.strikePrice) : 0;
  const latestSpotVal =
    latestPoint?.price ??
    (reflectorReading ? price8ToFloat(reflectorReading.normalizedPrice) : 0);

  // Determine live RedStone + Bellmark PQ oracle prices (or 2-tier attack preview)
  const liveRedstoneVal =
    redstoneReading && redstoneReading.normalizedPrice > 0n
      ? price8ToFloat(redstoneReading.normalizedPrice)
      : latestSpotVal;
  const liveSecondaryVal =
    secondaryReading && secondaryReading.normalizedPrice > 0n
      ? price8ToFloat(secondaryReading.normalizedPrice)
      : latestSpotVal;

  const isLiveDeviationFault = Boolean(
    snapshot && !snapshot.healthy && snapshot.errorCode === 5
  );
  const isLiveJumpFault = Boolean(
    snapshot && !snapshot.healthy && snapshot.errorCode === 6
  );
  const isLivePruned = Boolean(
    snapshot && snapshot.healthy && snapshot.prunedCount > 0
  );
  const isPruneState =
    !isLiveDeviationFault && (previewMode === "prune1" || (previewMode === "none" && isLivePruned));
  const isHaltState =
    isLiveDeviationFault || previewMode === "halt2";
  const effectiveSpoofActive = isPruneState || isHaltState;

  const displayedRedstoneVal =
    !isLiveDeviationFault && previewMode === "halt2"
      ? latestSpotVal * 0.88
      : liveRedstoneVal;

  const displayedSecondaryVal = isLiveDeviationFault
    ? liveSecondaryVal
    : previewMode === "prune1" || previewMode === "halt2"
      ? latestSpotVal * 1.15
      : liveSecondaryVal;

  const displayedSpreadBps = useMemo(() => {
    if (latestSpotVal <= 0 || displayedSecondaryVal <= 0) return 0;
    const diff = Math.abs(displayedSecondaryVal - latestSpotVal);
    const mid = (displayedSecondaryVal + latestSpotVal) / 2;
    return Math.round((diff / mid) * 10000);
  }, [latestSpotVal, displayedSecondaryVal]);

  const deltaFromStrikePct =
    market && strikeVal > 0 && latestSpotVal > 0
      ? ((latestSpotVal - strikeVal) / strikeVal) * 100
      : 0;

  const yesLeading = market
    ? market.isAbove
      ? latestSpotVal >= strikeVal
      : latestSpotVal < strikeVal
    : true;

  // SVG coordinate layout
  const W = 680;
  const H = compact ? 235 : 260;
  const PAD = { top: 20, right: 82, bottom: 32, left: 16 };
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;

  const {
    yMin,
    yMax,
    strikeInRange,
    strikePositionNote,
    yTicks,
    corridorFactor,
  } = useMemo(() => {
    const cf = GUARD_PARAMS.maxDeviationBps / 10000; // 0.02 (2.00%)
    if (points.length === 0) {
      return {
        yMin: 0,
        yMax: 1,
        strikeInRange: false,
        strikePositionNote: null as string | null,
        yTicks: [0, 0.5, 1],
        corridorFactor: cf,
      };
    }

    let minV = Infinity;
    let maxV = -Infinity;
    for (const p of points) {
      minV = Math.min(minV, p.price * (1 - cf));
      maxV = Math.max(maxV, p.price * (1 + cf));
    }
    if (displayedRedstoneVal > 0) {
      minV = Math.min(minV, displayedRedstoneVal);
      maxV = Math.max(maxV, displayedRedstoneVal);
    }
    if (displayedSecondaryVal > 0) {
      minV = Math.min(minV, displayedSecondaryVal);
      maxV = Math.max(maxV, displayedSecondaryVal);
    }

    let inRange = false;
    let note: string | null = null;

    if (market && strikeVal > 0 && latestSpotVal > 0) {
      const strikeRatio = Math.abs(strikeVal - latestSpotVal) / latestSpotVal;
      if (strikeRatio <= 0.25) {
        minV = Math.min(minV, strikeVal);
        maxV = Math.max(maxV, strikeVal);
        inRange = true;
      } else {
        const pctDiff = ((strikeVal - latestSpotVal) / latestSpotVal) * 100;
        note =
          pctDiff > 0
            ? `Strike ${formatPrice8(market.strikePrice, asset)} (+${pctDiff.toFixed(1)}% above range)`
            : `Strike ${formatPrice8(market.strikePrice, asset)} (${pctDiff.toFixed(1)}% below range)`;
      }
    }

    if (market && market.settlementPrice > 0n && latestSpotVal > 0) {
      const sp = price8ToFloat(market.settlementPrice);
      if (Math.abs(sp - latestSpotVal) / latestSpotVal <= 0.25) {
        minV = Math.min(minV, sp);
        maxV = Math.max(maxV, sp);
      }
    }

    const span = Math.max(maxV - minV, latestSpotVal * 0.015, 0.0001);
    const padY = span * 0.14;
    const lo = Math.max(0, minV - padY);
    const hi = maxV + padY;
    const step = (hi - lo) / 4;
    const ticks = [0, 1, 2, 3, 4].map((i) => lo + step * i);

    return {
      yMin: lo,
      yMax: hi,
      strikeInRange: inRange,
      strikePositionNote: note,
      yTicks: ticks,
      corridorFactor: cf,
    };
  }, [points, displayedRedstoneVal, displayedSecondaryVal, strikeVal, latestSpotVal, market, asset]);

  const toX = (idx: number) => {
    if (points.length <= 1) return PAD.left + plotW * 0.5;
    return PAD.left + (idx / (points.length - 1)) * (plotW - 18);
  };
  const toY = (val: number) => {
    const denom = yMax - yMin || 1;
    return PAD.top + plotH - ((val - yMin) / denom) * plotH;
  };

  const linePath = useMemo(() => {
    if (points.length === 0) return "";
    return points
      .map(
        (p, i) =>
          `${i === 0 ? "M" : "L"}${toX(i).toFixed(1)},${toY(p.price).toFixed(1)}`
      )
      .join(" ");
  }, [points, yMin, yMax]);

  const corridorPolygon = useMemo(() => {
    if (points.length === 0) return "";
    const upper = points.map(
      (p, i) =>
        `${toX(i).toFixed(1)},${toY(p.price * (1 + corridorFactor)).toFixed(1)}`
    );
    const lower = [...points]
      .reverse()
      .map(
        (p, ri) =>
          `${toX(points.length - 1 - ri).toFixed(1)},${toY(p.price * (1 - corridorFactor)).toFixed(1)}`
      );
    return `${upper.join(" ")} ${lower.join(" ")}`;
  }, [points, yMin, yMax, corridorFactor]);

  const upperCorridorLine = useMemo(() => {
    if (points.length === 0) return "";
    return points
      .map(
        (p, i) =>
          `${i === 0 ? "M" : "L"}${toX(i).toFixed(1)},${toY(p.price * (1 + corridorFactor)).toFixed(1)}`
      )
      .join(" ");
  }, [points, yMin, yMax, corridorFactor]);

  const lowerCorridorLine = useMemo(() => {
    if (points.length === 0) return "";
    return points
      .map(
        (p, i) =>
          `${i === 0 ? "M" : "L"}${toX(i).toFixed(1)},${toY(p.price * (1 - corridorFactor)).toFixed(1)}`
      )
      .join(" ");
  }, [points, yMin, yMax, corridorFactor]);

  const activePoint =
    hoverIdx !== null && points[hoverIdx] ? points[hoverIdx] : latestPoint;
  const activeIdx =
    hoverIdx !== null && points[hoverIdx] ? hoverIdx : points.length - 1;

  const lastX = points.length > 0 ? toX(points.length - 1) : PAD.left;
  const lastReflectorY =
    latestSpotVal > 0 ? toY(latestSpotVal) : PAD.top + plotH / 2;
  const redstoneX = Math.min(PAD.left + plotW - 10, lastX + 6);
  const redstoneY =
    displayedRedstoneVal > 0 ? toY(displayedRedstoneVal) : lastReflectorY;
  const redstoneOutlier =
    isHaltState || Boolean(redstoneReading?.isOutlier && previewMode === "none");
  const secondaryX = Math.min(PAD.left + plotW - 4, lastX + 14);
  const secondaryY =
    displayedSecondaryVal > 0 ? toY(displayedSecondaryVal) : lastReflectorY;
  const strikeY = strikeInRange ? toY(strikeVal) : null;

  const isBreach = isHaltState || (!isPruneState && displayedSpreadBps > GUARD_PARAMS.maxDeviationBps);
  const breachSign = displayedSecondaryVal >= latestSpotVal ? "+" : "−";
  const badgeLabel = isHaltState
    ? `${previewMode === "halt2" && !isLiveDeviationFault ? "PREVIEW · " : ""}TIER 2: CIRCUIT HALT (#5 / #15)`
    : isPruneState
      ? `${previewMode === "prune1" && !isLivePruned ? "PREVIEW · " : ""}TIER 1: OUTLIER PRUNED (2/3 HEALTHY)`
      : `BREACH ${breachSign}${displayedSpreadBps}bps (#15)`;
  const showOverlayBadge = isHaltState || isPruneState || isBreach;
  const badgeColor = isHaltState || (isBreach && !isPruneState)
    ? "var(--color-danger-solid)"
    : "var(--color-warning-solid)";
  const badgeTextColor = isHaltState || (isBreach && !isPruneState)
    ? "var(--color-text-on-accent)"
    : "var(--color-neutral-900)";
  const breachBadgeW = Math.max(198, Math.round(badgeLabel.length * 6.2) + 18);
  const breachBadgeX = Math.max(
    PAD.left + 6,
    Math.min(PAD.left + plotW - breachBadgeW - 6, secondaryX - breachBadgeW - 10)
  );
  const breachBadgeY = Math.max(
    PAD.top + 4,
    Math.min(PAD.top + plotH - 26, secondaryY - 11)
  );

  function handlePointerMove(e: React.PointerEvent<SVGSVGElement>) {
    if (points.length === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * W;
    const norm = Math.max(
      0,
      Math.min(1, (relX - PAD.left) / Math.max(1, plotW - 18))
    );
    const idx = Math.round(norm * (points.length - 1));
    setHoverIdx(idx);
  }

  return (
    <section
      aria-label={
        market
          ? `Live on-chain oracle corridor chart for Market #${market.id}`
          : `Live on-chain ${asset}/USD oracle corridor chart`
      }
      className="surface-card rounded-2xl p-4 sm:p-5"
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold leading-[1.25] tracking-[-0.01em] text-text-primary">
              {asset}/USD Oracle Corridor{market ? " & Strike Telemetry" : ""}
            </h2>
            <span className="rounded-md bg-bg-sunken px-2 py-0.5 font-mono text-[11px] font-medium text-text-muted">
              On-Chain SEP-40 ({points.length}×5m)
            </span>
          </div>
          <p className="mt-0.5 text-xs text-text-secondary">
            Live Reflector history wrapped in Bellmark’s{" "}
            <strong className="font-mono text-text-primary">±200 bps</strong>{" "}
            circuit-breaker envelope
            {market
              ? ` vs Market #${market.id} strike.`
              : " across Reflector, RedStone, and CAP-87 ML-DSA-44."}
          </p>
        </div>

        {/* Interactive 2-Tier Defense Preview Controls */}
        <div className="flex flex-wrap items-center gap-1.5">
          {!isLiveDeviationFault ? (
            <>
              <button
                type="button"
                onClick={() =>
                  setPreviewMode((m) => (m === "prune1" ? "none" : "prune1"))
                }
                aria-pressed={previewMode === "prune1"}
                className={`pressable inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold ${
                  previewMode === "prune1"
                    ? "border-warning-border bg-warning-subtle text-warning-text"
                    : "border-border-default bg-bg-surface text-text-secondary hover:border-border-strong hover:text-text-primary"
                }`}
              >
                <ShieldCheck size={12} strokeWidth={2} absoluteStrokeWidth />
                <span>Tier 1: +15% Pruned</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  setPreviewMode((m) => (m === "halt2" ? "none" : "halt2"))
                }
                aria-pressed={previewMode === "halt2"}
                className={`pressable inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold ${
                  previewMode === "halt2"
                    ? "border-danger-border bg-danger-subtle text-danger-text"
                    : "border-border-default bg-bg-surface text-text-secondary hover:border-border-strong hover:text-text-primary"
                }`}
              >
                <Flame size={12} strokeWidth={2} absoluteStrokeWidth />
                <span>Tier 2: Halt #15</span>
              </button>
            </>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-danger-border bg-danger-subtle px-2.5 py-1.5 text-xs font-semibold text-danger-text">
              <ShieldAlert size={13} strokeWidth={2} absoluteStrokeWidth />
              <span>Live On-Chain Divergence Detected</span>
            </span>
          )}
        </div>
      </div>

      {/* Live Readout Strip */}
      <div
        className={`mt-3.5 grid grid-cols-2 gap-2.5 rounded-xl border border-border-subtle bg-bg-sunken p-3 ${
          market ? "sm:grid-cols-4" : "sm:grid-cols-3"
        }`}
      >
        <div>
          <div className="text-[11px] font-medium text-text-muted">
            {hoverIdx !== null
              ? `Reflector (${formatShortTimeUtc(activePoint?.timestamp ?? 0)} UTC)`
              : "Reflector Spot"}
          </div>
          <div className="mt-0.5 font-mono text-sm font-semibold text-text-primary tabular">
            {activePoint ? formatPrice8(activePoint.price8, asset) : "—"}
          </div>
        </div>
        <div>
          <div className="text-[11px] font-medium text-text-muted">
            ±200 bps Safe Corridor
          </div>
          <div className="mt-0.5 font-mono text-xs font-medium text-text-secondary tabular">
            {activePoint
              ? `${formatAxisPrice(activePoint.price * 0.98, asset)} – ${formatAxisPrice(activePoint.price * 1.02, asset)}`
              : "—"}
          </div>
        </div>
        {market ? (
          <div>
            <div className="text-[11px] font-medium text-text-muted">
              Vs Market #{market.id} Strike
            </div>
            <div
              className={`mt-0.5 inline-flex items-center gap-1 font-mono text-xs font-semibold tabular ${
                yesLeading ? "text-success-text" : "text-danger-text"
              }`}
            >
              {deltaFromStrikePct >= 0 ? (
                <ArrowUpRight size={13} strokeWidth={2} absoluteStrokeWidth />
              ) : (
                <ArrowDownRight size={13} strokeWidth={2} absoluteStrokeWidth />
              )}
              <span>
                {deltaFromStrikePct >= 0 ? "+" : ""}
                {deltaFromStrikePct.toFixed(2)}% ({yesLeading ? "YES" : "NO"} ITM)
              </span>
            </div>
          </div>
        ) : null}
        <div>
          <div className="text-[11px] font-medium text-text-muted">
            {previewMode !== "none" && !isLiveDeviationFault
              ? "2-Tier Guard Preview"
              : "3-Feed Guard Status"}
          </div>
          <div
            className={`mt-0.5 inline-flex items-center gap-1 font-mono text-xs font-semibold tabular ${
              isHaltState || isLiveJumpFault
                ? "text-danger-text"
                : isPruneState
                  ? "text-warning-text"
                  : !snapshot
                    ? "text-text-muted"
                    : snapshot.healthy
                      ? "text-success-text"
                      : "text-warning-text"
            }`}
          >
            {isHaltState ? (
              <>
                <ShieldAlert size={13} strokeWidth={2} absoluteStrokeWidth />
                <span>HALTED (#5/#15)</span>
              </>
            ) : isPruneState ? (
              <>
                <ShieldCheck size={13} strokeWidth={2} absoluteStrokeWidth />
                <span>OUTLIER PRUNED (2/3)</span>
              </>
            ) : isLiveJumpFault ? (
              <>
                <ShieldAlert size={13} strokeWidth={2} absoluteStrokeWidth />
                <span>Jump Guard (#16)</span>
              </>
            ) : !snapshot ? (
              <>
                <Activity size={13} strokeWidth={2} absoluteStrokeWidth />
                <span>Syncing…</span>
              </>
            ) : snapshot.healthy ? (
              <>
                <ShieldCheck size={13} strokeWidth={2} absoluteStrokeWidth />
                <span>{snapshot.freshCount}/{snapshot.totalFeeds} · {snapshot.spreadBps} bps</span>
              </>
            ) : (
              <>
                <Activity size={13} strokeWidth={2} absoluteStrokeWidth />
                <span>Stale (&gt;900s)</span>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Responsive Interactive SVG Plot */}
      <div className="relative mt-3.5 overflow-hidden rounded-xl border border-border-subtle bg-bg-sunken">
        {points.length === 0 ? (
          <div className="flex h-[220px] items-center justify-center text-xs text-text-muted">
            {loading
              ? `Loading live ${asset}/USD SEP-40 history from Stellar Protocol 30…`
              : `No on-chain Reflector history records available for ${asset}.`}
          </div>
        ) : (
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="block h-auto w-full select-none touch-none"
            role="img"
            aria-label={`${asset} USD price chart with plus/minus 200 basis points circuit-breaker corridor`}
            onPointerMove={handlePointerMove}
            onPointerLeave={() => setHoverIdx(null)}
          >
            {/* Win/Loss Zone subtle background tint when Strike is inside Y-axis range */}
            {market && strikeY !== null ? (
              <>
                <rect
                  x={PAD.left}
                  y={PAD.top}
                  width={plotW}
                  height={Math.max(0, strikeY - PAD.top)}
                  fill={
                    market.isAbove
                      ? "var(--chart-yes-fill)"
                      : "var(--chart-no-fill)"
                  }
                />
                <rect
                  x={PAD.left}
                  y={strikeY}
                  width={plotW}
                  height={Math.max(0, PAD.top + plotH - strikeY)}
                  fill={
                    market.isAbove
                      ? "var(--chart-no-fill)"
                      : "var(--chart-yes-fill)"
                  }
                />
              </>
            ) : null}

            {/* Horizontal Grid Lines + Right Y-Axis Labels */}
            {yTicks.map((tick, i) => {
              const y = toY(tick);
              return (
                <g key={i}>
                  <line
                    x1={PAD.left}
                    y1={y}
                    x2={PAD.left + plotW}
                    y2={y}
                    stroke="var(--chart-grid)"
                    strokeWidth={1}
                    strokeDasharray={i === 0 ? undefined : "3 4"}
                  />
                  <text
                    x={PAD.left + plotW + 8}
                    y={y + 4}
                    fill="var(--color-text-muted)"
                    fontSize={10.5}
                    fontFamily="var(--font-mono)"
                  >
                    {formatAxisPrice(tick, asset)}
                  </text>
                </g>
              );
            })}

            {/* ±200 bps Circuit-Breaker Safety Corridor */}
            <polygon
              points={corridorPolygon}
              fill="var(--chart-corridor-fill)"
            />
            <path
              d={upperCorridorLine}
              fill="none"
              stroke="var(--chart-corridor-stroke)"
              strokeWidth={1}
              strokeDasharray="4 3"
            />
            <path
              d={lowerCorridorLine}
              fill="none"
              stroke="var(--chart-corridor-stroke)"
              strokeWidth={1}
              strokeDasharray="4 3"
            />

            {/* Market Strike Threshold Line */}
            {market && strikeY !== null ? (
              <g>
                <line
                  x1={PAD.left}
                  y1={strikeY}
                  x2={PAD.left + plotW}
                  y2={strikeY}
                  stroke={
                    yesLeading
                      ? "var(--color-success-solid)"
                      : "var(--color-danger-solid)"
                  }
                  strokeWidth={1.5}
                  strokeDasharray="6 4"
                />
                <rect
                  x={PAD.left + 6}
                  y={Math.max(PAD.top + 2, strikeY - 19)}
                  width={148}
                  height={16}
                  rx={4}
                  fill="var(--color-bg-surface)"
                  stroke="var(--color-border-default)"
                  strokeWidth={0.75}
                />
                <text
                  x={PAD.left + 12}
                  y={Math.max(PAD.top + 13, strikeY - 8)}
                  fill="var(--color-text-primary)"
                  fontSize={10}
                  fontWeight={600}
                  fontFamily="var(--font-mono)"
                >
                  STRIKE {formatAxisPrice(strikeVal, asset)} (
                  {market.isAbove ? "≥" : "<"})
                </text>
              </g>
            ) : null}

            {/* Primary Reflector On-Chain Price Curve */}
            <path
              d={linePath}
              fill="none"
              stroke="var(--chart-line)"
              strokeWidth={2.25}
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {/* Subtle Data Nodes */}
            {points.map((p, i) => (
              <circle
                key={p.timestamp}
                cx={toX(i)}
                cy={toY(p.price)}
                r={i === activeIdx ? 4.5 : 2}
                fill={
                  i === activeIdx
                    ? "var(--color-accent-solid)"
                    : "var(--chart-line)"
                }
                stroke={i === activeIdx ? "var(--color-bg-surface)" : "none"}
                strokeWidth={i === activeIdx ? 2 : 0}
              />
            ))}

            {/* Hover Vertical Crosshair */}
            {hoverIdx !== null && points[hoverIdx] ? (
              <line
                x1={toX(hoverIdx)}
                y1={PAD.top}
                x2={toX(hoverIdx)}
                y2={PAD.top + plotH}
                stroke="var(--color-border-strong)"
                strokeWidth={1}
                strokeDasharray="2 3"
              />
            ) : null}

            {/* RedStone MultiFeed Adapter Live / Divergence Diamond */}
            {latestSpotVal > 0 && displayedRedstoneVal > 0 ? (
              <g>
                <line
                  x1={lastX}
                  y1={lastReflectorY}
                  x2={redstoneX}
                  y2={redstoneY}
                  stroke={
                    redstoneOutlier
                      ? "var(--color-danger-solid)"
                      : "var(--color-accent-solid)"
                  }
                  strokeWidth={redstoneOutlier ? 2 : 1.5}
                  strokeDasharray={redstoneOutlier ? "3 2" : undefined}
                />
                <polygon
                  points={`${redstoneX},${redstoneY - 5.5} ${redstoneX + 5.5},${redstoneY} ${redstoneX},${redstoneY + 5.5} ${redstoneX - 5.5},${redstoneY}`}
                  fill={
                    redstoneOutlier
                      ? "var(--color-danger-solid)"
                      : "var(--color-accent-solid)"
                  }
                  stroke="var(--color-bg-surface)"
                  strokeWidth={1.75}
                />
              </g>
            ) : null}

            {/* Bellmark CAP-87 PQ Oracle Live / 2-Tier Attack Vector */}
            {latestSpotVal > 0 && displayedSecondaryVal > 0 ? (
              <g>
                <line
                  x1={lastX}
                  y1={lastReflectorY}
                  x2={secondaryX}
                  y2={secondaryY}
                  stroke={
                    isHaltState
                      ? "var(--color-danger-solid)"
                      : isPruneState
                        ? "var(--color-warning-solid)"
                        : "var(--color-success-solid)"
                  }
                  strokeWidth={showOverlayBadge ? 2 : 1.5}
                  strokeDasharray={showOverlayBadge ? "3 2" : undefined}
                />
                <circle
                  cx={secondaryX}
                  cy={secondaryY}
                  r={showOverlayBadge ? 5.5 : 4.5}
                  fill={
                    isHaltState
                      ? "var(--color-danger-solid)"
                      : isPruneState
                        ? "var(--color-warning-solid)"
                        : "var(--color-success-solid)"
                  }
                  stroke="var(--color-bg-surface)"
                  strokeWidth={2}
                />
                {showOverlayBadge ? (
                  <g>
                    <rect
                      x={breachBadgeX}
                      y={breachBadgeY}
                      width={breachBadgeW}
                      height={22}
                      rx={5}
                      fill={badgeColor}
                    />
                    <text
                      x={breachBadgeX + breachBadgeW / 2}
                      y={breachBadgeY + 14.5}
                      textAnchor="middle"
                      fill={badgeTextColor}
                      fontSize={10}
                      fontWeight={700}
                      fontFamily="var(--font-mono)"
                    >
                      {badgeLabel}
                    </text>
                  </g>
                ) : null}
              </g>
            ) : null}

            {/* Bottom X-Axis UTC Timestamps */}
            {[0, Math.floor((points.length - 1) / 2), points.length - 1]
              .filter((v, i, arr) => arr.indexOf(v) === i && points[v])
              .map((idx) => (
                <text
                  key={idx}
                  x={toX(idx)}
                  y={H - 10}
                  textAnchor={
                    idx === 0
                      ? "start"
                      : idx === points.length - 1
                        ? "end"
                        : "middle"
                  }
                  fill="var(--color-text-muted)"
                  fontSize={10.5}
                  fontFamily="var(--font-mono)"
                >
                  {formatShortTimeUtc(points[idx].timestamp)} UTC
                </text>
              ))}
          </svg>
        )}
      </div>

      {/* Chart Footer Legend + Off-Scale Strike Note / Live Attack CTA */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-text-muted">
        <div className="flex flex-wrap items-center gap-3 font-mono">
          <span className="inline-flex items-center gap-1.5">
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: "var(--chart-line)" }}
            />
            <span>Reflector SEP-40</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className={`h-2 w-2 rotate-45 ${
                redstoneOutlier ? "bg-danger-solid" : "bg-accent-solid"
              }`}
            />
            <span>RedStone Adapter (◆)</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="h-2.5 w-3.5 rounded-xs border"
              style={{
                backgroundColor: "var(--chart-corridor-fill)",
                borderColor: "var(--chart-corridor-stroke)",
              }}
            />
            <span>±200 bps Guard Band</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className={`h-2 w-2 rounded-full ${
                isHaltState
                  ? "bg-danger-solid"
                  : isPruneState
                    ? "bg-warning-solid"
                    : "bg-success-solid"
              }`}
            />
            <span>
              Bellmark CAP-87 PQ
              {secondaryMeta?.isLabOverridden ? " (Lab)" : ""}
            </span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {strikePositionNote ? (
            <span className="font-mono text-text-secondary">
              {strikePositionNote}
            </span>
          ) : null}
          {effectiveSpoofActive && onOpenChaosLab ? (
            <button
              type="button"
              onClick={() => onOpenChaosLab(asset)}
              className="font-semibold text-accent-text underline underline-offset-2 hover:text-accent-solid"
            >
              {isLiveDeviationFault
                ? "Clear attack in Chaos Lab →"
                : "Run real attack on-chain →"}
            </button>
          ) : null}
        </div>
      </div>
    </section>
  );
}
