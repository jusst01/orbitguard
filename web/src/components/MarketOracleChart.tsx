"use client";

import { useEffect, useId, useMemo, useState } from "react";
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
import { useLiveMarketTicker } from "@/lib/liveTicker";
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

interface Coord {
  x: number;
  y: number;
}

interface ChartPoint {
  timestamp: number;
  price8: bigint;
  price: number;
  isLiveTick?: boolean;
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

/**
 * Fritsch-Carlson monotone Hermite spline converted to SVG cubic Bezier commands.
 * Never overshoots data extrema and falls back cleanly for <= 2 points.
 */
function buildSmoothPath(coords: Coord[]): string {
  const n = coords.length;
  if (n === 0) return "";
  if (n === 1) return `M${coords[0].x.toFixed(1)},${coords[0].y.toFixed(1)}`;
  if (n === 2) {
    return `M${coords[0].x.toFixed(1)},${coords[0].y.toFixed(1)} L${coords[1].x.toFixed(1)},${coords[1].y.toFixed(1)}`;
  }

  const dx: number[] = new Array(n - 1);
  const dy: number[] = new Array(n - 1);
  const m: number[] = new Array(n - 1);
  for (let i = 0; i < n - 1; i++) {
    dx[i] = coords[i + 1].x - coords[i].x;
    dy[i] = coords[i + 1].y - coords[i].y;
    m[i] = dx[i] !== 0 ? dy[i] / dx[i] : 0;
  }

  const tangents: number[] = new Array(n);
  tangents[0] = m[0];
  tangents[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (m[i - 1] * m[i] <= 0) {
      tangents[i] = 0;
    } else {
      tangents[i] = (m[i - 1] + m[i]) / 2;
    }
  }

  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
    } else {
      const a = tangents[i] / m[i];
      const b = tangents[i + 1] / m[i];
      const s = a * a + b * b;
      if (s > 9) {
        const tau = 3 / Math.sqrt(s);
        tangents[i] = tau * a * m[i];
        tangents[i + 1] = tau * b * m[i];
      }
    }
  }

  let d = `M${coords[0].x.toFixed(1)},${coords[0].y.toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    const cp1x = coords[i].x + h;
    const cp1y = coords[i].y + tangents[i] * h;
    const cp2x = coords[i + 1].x - h;
    const cp2y = coords[i + 1].y - tangents[i + 1] * h;
    d += ` C${cp1x.toFixed(1)},${cp1y.toFixed(1)} ${cp2x.toFixed(1)},${cp2y.toFixed(1)} ${coords[i + 1].x.toFixed(1)},${coords[i + 1].y.toFixed(1)}`;
  }
  return d;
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
  const reactId = useId();
  const areaGradId = `bellmark-area-${reactId.replace(/:/g, "")}`;
  const live = useLiveMarketTicker(asset);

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

  // On-chain Reflector SEP-40 history (100% settlement corridor baseline)
  const onChainPoints = useMemo<ChartPoint[]>(() => {
    const out: ChartPoint[] = history.map((p) => ({
      timestamp: p.timestamp,
      price8: p.price8,
      price: price8ToFloat(p.price8),
    }));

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

  const latestOnChainPoint = onChainPoints[onChainPoints.length - 1] ?? null;
  const latestReflectorVal =
    latestOnChainPoint?.price ??
    (reflectorReading ? price8ToFloat(reflectorReading.normalizedPrice) : 0);

  // Safe live WebSocket spot (guard against >25% feed anomalies vs Reflector)
  const safeLiveTick = useMemo(() => {
    if (!live.tick || live.tick.price <= 0) return null;
    if (
      latestReflectorVal > 0 &&
      Math.abs(live.tick.price - latestReflectorVal) / latestReflectorVal >= 0.25
    ) {
      return null;
    }
    return live.tick;
  }, [live.tick, latestReflectorVal]);

  const isLiveActive = live.status === "live" && safeLiveTick !== null;

  // Displayed price curve: on-chain Reflector series + live WS trailing tip when newer
  const points = useMemo<ChartPoint[]>(() => {
    if (!safeLiveTick) return onChainPoints;
    const liveTsSecs = Math.floor(safeLiveTick.timestampMs / 1000);
    const lastOnChain = onChainPoints[onChainPoints.length - 1];
    if (!lastOnChain || liveTsSecs > lastOnChain.timestamp) {
      return [
        ...onChainPoints,
        {
          timestamp: liveTsSecs,
          price8: safeLiveTick.price8,
          price: safeLiveTick.price,
          isLiveTick: true,
        },
      ];
    }
    return onChainPoints;
  }, [onChainPoints, safeLiveTick]);

  const latestPoint = points[points.length - 1] ?? null;
  const strikeVal = market ? price8ToFloat(market.strikePrice) : 0;
  const displayedSpotVal = safeLiveTick
    ? safeLiveTick.price
    : latestReflectorVal;

  // Determine live RedStone + Bellmark PQ oracle prices (or 2-tier attack preview)
  const liveRedstoneVal =
    redstoneReading && redstoneReading.normalizedPrice > 0n
      ? price8ToFloat(redstoneReading.normalizedPrice)
      : latestReflectorVal;
  const liveSecondaryVal =
    secondaryReading && secondaryReading.normalizedPrice > 0n
      ? price8ToFloat(secondaryReading.normalizedPrice)
      : latestReflectorVal;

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
    !isLiveDeviationFault &&
    (previewMode === "prune1" || (previewMode === "none" && isLivePruned));
  const isHaltState = isLiveDeviationFault || previewMode === "halt2";
  const effectiveSpoofActive = isPruneState || isHaltState;

  const displayedRedstoneVal =
    !isLiveDeviationFault && previewMode === "halt2"
      ? latestReflectorVal * 0.88
      : liveRedstoneVal;

  const displayedSecondaryVal = isLiveDeviationFault
    ? liveSecondaryVal
    : previewMode === "prune1" || previewMode === "halt2"
      ? latestReflectorVal * 1.15
      : liveSecondaryVal;

  const displayedSpreadBps = useMemo(() => {
    if (latestReflectorVal <= 0 || displayedSecondaryVal <= 0) return 0;
    const diff = Math.abs(displayedSecondaryVal - latestReflectorVal);
    const mid = (displayedSecondaryVal + latestReflectorVal) / 2;
    return Math.round((diff / mid) * 10000);
  }, [latestReflectorVal, displayedSecondaryVal]);

  const deltaFromStrikePct =
    market && strikeVal > 0 && displayedSpotVal > 0
      ? ((displayedSpotVal - strikeVal) / strikeVal) * 100
      : 0;

  const yesLeading = market
    ? market.isAbove
      ? displayedSpotVal >= strikeVal
      : displayedSpotVal < strikeVal
    : true;

  // SVG coordinate layout with dedicated right-hand live 3-feed lane
  const W = 680;
  const H = compact ? 235 : 260;
  const PAD = { top: 18, right: 86, bottom: 28, left: 14 };
  const LIVE_ZONE_W = 54;
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const historyRightX = PAD.left + plotW - LIVE_ZONE_W;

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

    if (market && strikeVal > 0 && displayedSpotVal > 0) {
      const strikeRatio = Math.abs(strikeVal - displayedSpotVal) / displayedSpotVal;
      if (strikeRatio <= 0.25) {
        minV = Math.min(minV, strikeVal);
        maxV = Math.max(maxV, strikeVal);
        inRange = true;
      } else {
        const pctDiff = ((strikeVal - displayedSpotVal) / displayedSpotVal) * 100;
        note =
          pctDiff > 0
            ? `Strike ${formatPrice8(market.strikePrice, asset)} (+${pctDiff.toFixed(1)}% above range)`
            : `Strike ${formatPrice8(market.strikePrice, asset)} (${pctDiff.toFixed(1)}% below range)`;
      }
    }

    if (market && market.settlementPrice > 0n && displayedSpotVal > 0) {
      const sp = price8ToFloat(market.settlementPrice);
      if (Math.abs(sp - displayedSpotVal) / displayedSpotVal <= 0.25) {
        minV = Math.min(minV, sp);
        maxV = Math.max(maxV, sp);
      }
    }

    const span = Math.max(maxV - minV, displayedSpotVal * 0.015, 0.0001);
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
  }, [
    points,
    displayedRedstoneVal,
    displayedSecondaryVal,
    strikeVal,
    displayedSpotVal,
    market,
    asset,
  ]);

  const toX = (idx: number) => {
    if (points.length <= 1) return PAD.left + (historyRightX - PAD.left) * 0.5;
    return PAD.left + (idx / (points.length - 1)) * (historyRightX - PAD.left);
  };
  const toY = (val: number) => {
    const denom = yMax - yMin || 1;
    return PAD.top + plotH - ((val - yMin) / denom) * plotH;
  };

  // Corridor stays anchored strictly to on-chain Reflector history
  const {
    linePath,
    areaPath,
    upperCorridorLine,
    lowerCorridorLine,
    corridorAreaPath,
  } = useMemo(() => {
    if (points.length === 0) {
      return {
        linePath: "",
        areaPath: "",
        upperCorridorLine: "",
        lowerCorridorLine: "",
        corridorAreaPath: "",
      };
    }
    const lineCoords: Coord[] = points.map((p, i) => ({
      x: toX(i),
      y: toY(p.price),
    }));
    const corridorSource = onChainPoints.length > 0 ? onChainPoints : points;
    const upperCoords: Coord[] = corridorSource.map((p, i) => ({
      x: toX(i),
      y: toY(p.price * (1 + corridorFactor)),
    }));
    const lowerCoords: Coord[] = corridorSource.map((p, i) => ({
      x: toX(i),
      y: toY(p.price * (1 - corridorFactor)),
    }));
    const lowerReversed = [...lowerCoords].reverse();

    const lp = buildSmoothPath(lineCoords);
    const bottomY = (PAD.top + plotH).toFixed(1);
    const firstX = lineCoords[0].x.toFixed(1);
    const endX = lineCoords[lineCoords.length - 1].x.toFixed(1);
    const ap = `${lp} L${endX},${bottomY} L${firstX},${bottomY} Z`;

    const uPath = buildSmoothPath(upperCoords);
    const lPath = buildSmoothPath(lowerCoords);
    const lRevPath = buildSmoothPath(lowerReversed).replace(/^M/, "L");
    const cArea = `${uPath} ${lRevPath} Z`;

    return {
      linePath: lp,
      areaPath: ap,
      upperCorridorLine: uPath,
      lowerCorridorLine: lPath,
      corridorAreaPath: cArea,
    };
  }, [points, onChainPoints, yMin, yMax, corridorFactor, historyRightX, plotH]);

  const activePoint =
    hoverIdx !== null && points[hoverIdx] ? points[hoverIdx] : latestPoint;

  const lastX = points.length > 0 ? toX(points.length - 1) : PAD.left;
  const lastReflectorX =
    onChainPoints.length > 0 ? toX(onChainPoints.length - 1) : lastX;
  const lastTipY =
    displayedSpotVal > 0 ? toY(displayedSpotVal) : PAD.top + plotH / 2;
  const lastReflectorY =
    latestReflectorVal > 0 ? toY(latestReflectorVal) : lastTipY;
  const redstoneX = Math.min(PAD.left + plotW - 22, lastX + 20);
  const redstoneY =
    displayedRedstoneVal > 0 ? toY(displayedRedstoneVal) : lastReflectorY;
  const redstoneOutlier =
    isHaltState || Boolean(redstoneReading?.isOutlier && previewMode === "none");
  const secondaryX = Math.min(PAD.left + plotW - 6, lastX + 40);
  const secondaryY =
    displayedSecondaryVal > 0 ? toY(displayedSecondaryVal) : lastReflectorY;
  const strikeY = strikeInRange ? toY(strikeVal) : null;

  const isBreach =
    isHaltState ||
    (!isPruneState && displayedSpreadBps > GUARD_PARAMS.maxDeviationBps);
  const breachSign = displayedSecondaryVal >= latestReflectorVal ? "+" : "−";
  const badgeLabel = isHaltState
    ? `${previewMode === "halt2" && !isLiveDeviationFault ? "PREVIEW · " : ""}TIER 2: CIRCUIT HALT (#5 / #15)`
    : isPruneState
      ? `${previewMode === "prune1" && !isLivePruned ? "PREVIEW · " : ""}TIER 1: OUTLIER PRUNED (2/3 HEALTHY)`
      : `BREACH ${breachSign}${displayedSpreadBps}bps (#15)`;
  const showOverlayBadge = isHaltState || isPruneState || isBreach;
  const badgeColor =
    isHaltState || (isBreach && !isPruneState)
      ? "var(--color-danger-solid)"
      : "var(--color-warning-solid)";
  const badgeTextColor =
    isHaltState || (isBreach && !isPruneState)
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

  // Strike badge positioning
  const strikeLabel = market
    ? `STRIKE ${formatAxisPrice(strikeVal, asset)} (${market.isAbove ? "≥" : "<"})`
    : "";
  const strikeBadgeW = Math.max(134, Math.round(strikeLabel.length * 6.1) + 26);

  // Hover tooltip pill positioning
  const hoverLabel =
    hoverIdx !== null && activePoint
      ? `${activePoint.isLiveTick ? "LIVE" : `${formatShortTimeUtc(activePoint.timestamp)} UTC`} · ${formatPrice8(activePoint.price8, asset)}`
      : "";
  const hoverW = Math.max(128, Math.round(hoverLabel.length * 6.2) + 16);
  const hoverX =
    hoverIdx !== null
      ? Math.max(
          PAD.left + 4,
          Math.min(historyRightX - hoverW - 2, toX(hoverIdx) - hoverW / 2)
        )
      : 0;

  // Right-axis current spot pill dimensions
  const spotAxisLabel =
    displayedSpotVal > 0 ? formatAxisPrice(displayedSpotVal, asset) : "";
  const spotPillW = Math.min(
    PAD.right - 8,
    Math.max(54, spotAxisLabel.length * 6.5 + 12)
  );
  const spotPillY = Math.max(
    PAD.top + 1,
    Math.min(PAD.top + plotH - 18, lastTipY - 9)
  );

  function handlePointerMove(e: React.PointerEvent<SVGSVGElement>) {
    if (points.length === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * W;
    const norm = Math.max(
      0,
      Math.min(1, (relX - PAD.left) / Math.max(1, historyRightX - PAD.left))
    );
    const idx = Math.round(norm * (points.length - 1));
    setHoverIdx(idx);
  }

  const inlineReflector =
    latestReflectorVal > 0 ? formatAxisPrice(latestReflectorVal, asset) : "—";
  const inlineRedstone =
    displayedRedstoneVal > 0 ? formatAxisPrice(displayedRedstoneVal, asset) : "—";
  const inlineSecondary =
    displayedSecondaryVal > 0 ? formatAxisPrice(displayedSecondaryVal, asset) : "—";

  const heroPrice8 =
    hoverIdx !== null && activePoint
      ? activePoint.price8
      : safeLiveTick
        ? safeLiveTick.price8
        : latestPoint?.price8 ?? null;

  const corridorBase =
    hoverIdx !== null && activePoint
      ? activePoint.price
      : latestReflectorVal > 0
        ? latestReflectorVal
        : displayedSpotVal;

  return (
    <section
      aria-label={
        market
          ? `Live on-chain oracle corridor chart for Market #${market.id}`
          : `Live on-chain ${asset}/USD oracle corridor chart`
      }
      className="surface-card rounded-2xl p-4 sm:p-5"
    >
      {/* Clean Header + Hero Price Row */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold text-text-secondary">
              {asset}/USD{market ? ` · Market #${market.id}` : ""}
            </h2>
            {isLiveActive ? (
              <span className="inline-flex items-center gap-1.5 rounded-md border border-success-border bg-success-subtle px-2 py-0.5 font-mono text-[11px] font-semibold text-success-text">
                <span className="h-1.5 w-1.5 rounded-full bg-success-solid motion-safe:animate-pulse" />
                <span>LIVE · {live.venue}</span>
              </span>
            ) : (
              <span className="rounded-md bg-bg-sunken px-2 py-0.5 font-mono text-[11px] font-medium text-text-muted">
                On-Chain SEP-40
              </span>
            )}
            <span className="rounded-md bg-bg-sunken px-2 py-0.5 font-mono text-[11px] font-medium text-text-muted">
              Guard: SEP-40 ({onChainPoints.length}×5m)
            </span>
          </div>

          <div className="mt-1.5 flex flex-wrap items-center gap-2.5">
            <span
              className={`font-mono text-2xl font-semibold leading-none tabular ${
                hoverIdx === null && isLiveActive && safeLiveTick.direction === "up"
                  ? "text-success-text"
                  : hoverIdx === null && isLiveActive && safeLiveTick.direction === "down"
                    ? "text-danger-text"
                    : "text-text-primary"
              }`}
            >
              {heroPrice8 !== null ? formatPrice8(heroPrice8, asset) : "—"}
            </span>

            {market && displayedSpotVal > 0 && strikeVal > 0 ? (
              <span
                className={`inline-flex items-center gap-0.5 rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold tabular ${
                  yesLeading
                    ? "border-success-border bg-success-subtle text-success-text"
                    : "border-danger-border bg-danger-subtle text-danger-text"
                }`}
              >
                {deltaFromStrikePct >= 0 ? (
                  <ArrowUpRight size={12} strokeWidth={2} absoluteStrokeWidth />
                ) : (
                  <ArrowDownRight size={12} strokeWidth={2} absoluteStrokeWidth />
                )}
                <span>
                  {deltaFromStrikePct >= 0 ? "+" : ""}
                  {deltaFromStrikePct.toFixed(2)}% ({yesLeading ? "YES" : "NO"} ITM)
                </span>
              </span>
            ) : null}

            <span
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold tabular ${
                isHaltState || isLiveJumpFault
                  ? "border-danger-border bg-danger-subtle text-danger-text"
                  : isPruneState
                    ? "border-warning-border bg-warning-subtle text-warning-text"
                    : !snapshot
                      ? "border-border-subtle bg-bg-sunken text-text-muted"
                      : snapshot.healthy
                        ? "border-success-border bg-success-subtle text-success-text"
                        : "border-warning-border bg-warning-subtle text-warning-text"
              }`}
            >
              {isHaltState ? (
                <>
                  <ShieldAlert size={12} strokeWidth={2} absoluteStrokeWidth />
                  <span>HALTED (#5/#15)</span>
                </>
              ) : isPruneState ? (
                <>
                  <ShieldCheck size={12} strokeWidth={2} absoluteStrokeWidth />
                  <span>OUTLIER PRUNED (2/3)</span>
                </>
              ) : isLiveJumpFault ? (
                <>
                  <ShieldAlert size={12} strokeWidth={2} absoluteStrokeWidth />
                  <span>Jump Guard (#16)</span>
                </>
              ) : !snapshot ? (
                <>
                  <Activity size={12} strokeWidth={2} absoluteStrokeWidth />
                  <span>Syncing…</span>
                </>
              ) : snapshot.healthy ? (
                <>
                  <ShieldCheck size={12} strokeWidth={2} absoluteStrokeWidth />
                  <span>
                    {snapshot.freshCount}/{snapshot.totalFeeds} · {snapshot.spreadBps} bps
                  </span>
                </>
              ) : (
                <>
                  <Activity size={12} strokeWidth={2} absoluteStrokeWidth />
                  <span>Stale (&gt;900s)</span>
                </>
              )}
            </span>
          </div>
        </div>

        {/* Compact Segmented 2-Tier Defense Preview Toggle */}
        <div className="flex flex-wrap items-center gap-1">
          {!isLiveDeviationFault ? (
            <div className="inline-flex rounded-lg border border-border-subtle bg-bg-sunken p-0.5">
              <button
                type="button"
                onClick={() =>
                  setPreviewMode((m) => (m === "prune1" ? "none" : "prune1"))
                }
                aria-pressed={previewMode === "prune1"}
                className={`pressable inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-[11px] font-semibold ${
                  previewMode === "prune1"
                    ? "bg-warning-subtle text-warning-text shadow-[var(--shadow-border)]"
                    : "text-text-secondary hover:text-text-primary"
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
                className={`pressable inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-[11px] font-semibold ${
                  previewMode === "halt2"
                    ? "bg-danger-subtle text-danger-text shadow-[var(--shadow-border)]"
                    : "text-text-secondary hover:text-text-primary"
                }`}
              >
                <Flame size={12} strokeWidth={2} absoluteStrokeWidth />
                <span>Tier 2: Halt #15</span>
              </button>
            </div>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-danger-border bg-danger-subtle px-2.5 py-1.5 text-xs font-semibold text-danger-text">
              <ShieldAlert size={13} strokeWidth={2} absoluteStrokeWidth />
              <span>Live On-Chain Divergence Detected</span>
            </span>
          )}
        </div>
      </div>

      {/* Sleek Single-Line Hairline Metadata Bar */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-y border-separator py-2 font-mono text-[11px] text-text-secondary tabular">
        <span>
          ±200 bps guard corridor:{" "}
          <strong className="font-semibold text-text-primary">
            {corridorBase > 0
              ? `${formatAxisPrice(corridorBase * 0.98, asset)} – ${formatAxisPrice(corridorBase * 1.02, asset)}`
              : "—"}
          </strong>
        </span>
        <span className="truncate">
          On-chain: Reflector <strong className="text-text-primary">{inlineReflector}</strong>
          {" · "}
          RedStone <strong className="text-text-primary">{inlineRedstone}</strong>
          {" · "}
          PQ <strong className="text-text-primary">{inlineSecondary}</strong>
        </span>
      </div>

      {/* Clean Interactive SVG Plot */}
      <div className="relative mt-3 overflow-hidden rounded-xl border border-border-subtle bg-bg-surface">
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
            aria-label={`${asset} USD price chart with live spot ticker and plus/minus 200 basis points circuit-breaker corridor`}
            onPointerMove={handlePointerMove}
            onPointerLeave={() => setHoverIdx(null)}
          >
            <defs>
              <linearGradient id={areaGradId} x1="0" y1="0" x2="0" y2="1">
                <stop
                  offset="0%"
                  stopColor="var(--chart-line)"
                  stopOpacity={0.15}
                />
                <stop
                  offset="100%"
                  stopColor="var(--chart-line)"
                  stopOpacity={0}
                />
              </linearGradient>
            </defs>

            {/* Minimal Horizontal Grid Lines + Right Y-Axis Labels */}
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
                    strokeWidth={0.8}
                    strokeDasharray={i === 0 ? undefined : "3 4"}
                  />
                  <text
                    x={PAD.left + plotW + 8}
                    y={y + 3.5}
                    fill="var(--color-text-muted)"
                    fontSize={10}
                    fontFamily="var(--font-mono)"
                  >
                    {formatAxisPrice(tick, asset)}
                  </text>
                </g>
              );
            })}

            {/* Smooth ±200 bps Circuit-Breaker Safety Corridor (On-Chain Reflector baseline) */}
            <path d={corridorAreaPath} fill="var(--chart-corridor-fill)" />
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

            {/* Subtle Area Gradient Fill Under Primary Price Curve */}
            <path d={areaPath} fill={`url(#${areaGradId})`} />

            {/* Crisp Market Strike Threshold Line */}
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
                  strokeWidth={1.25}
                  strokeDasharray="5 4"
                />
                <rect
                  x={PAD.left + 4}
                  y={Math.max(PAD.top + 2, strikeY - 19)}
                  width={strikeBadgeW}
                  height={17}
                  rx={4}
                  fill="var(--color-bg-surface)"
                  stroke="var(--color-border-default)"
                  strokeWidth={0.75}
                />
                <circle
                  cx={PAD.left + 12}
                  cy={Math.max(PAD.top + 2, strikeY - 19) + 8.5}
                  r={2.8}
                  fill={
                    yesLeading
                      ? "var(--color-success-solid)"
                      : "var(--color-danger-solid)"
                  }
                />
                <text
                  x={PAD.left + 19}
                  y={Math.max(PAD.top + 13.5, strikeY - 7.5)}
                  fill="var(--color-text-primary)"
                  fontSize={9.75}
                  fontWeight={600}
                  fontFamily="var(--font-mono)"
                >
                  {strikeLabel}
                </text>
              </g>
            ) : null}

            {/* Primary Smooth Price Curve */}
            <path
              d={linePath}
              fill="none"
              stroke="var(--chart-line)"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {/* Vertical Dashed Divider Separating History From Live 3-Feed Lane */}
            <line
              x1={lastX}
              y1={PAD.top}
              x2={lastX}
              y2={PAD.top + plotH}
              stroke="var(--chart-grid)"
              strokeWidth={1}
              strokeDasharray="2 3"
            />

            {/* Hover Vertical Crosshair, Single Active Marker & Floating Tooltip Pill */}
            {hoverIdx !== null && points[hoverIdx] ? (
              <g>
                <line
                  x1={toX(hoverIdx)}
                  y1={PAD.top}
                  x2={toX(hoverIdx)}
                  y2={PAD.top + plotH}
                  stroke="var(--color-border-strong)"
                  strokeWidth={1}
                  strokeDasharray="2 3"
                />
                <circle
                  cx={toX(hoverIdx)}
                  cy={toY(points[hoverIdx].price)}
                  r={4.25}
                  fill="var(--color-accent-solid)"
                  stroke="var(--color-bg-surface)"
                  strokeWidth={2}
                />
                <rect
                  x={hoverX}
                  y={PAD.top + 2}
                  width={hoverW}
                  height={19}
                  rx={5}
                  fill="var(--color-neutral-900)"
                />
                <text
                  x={hoverX + hoverW / 2}
                  y={PAD.top + 14.5}
                  textAnchor="middle"
                  fill="var(--color-text-on-accent)"
                  fontSize={9.75}
                  fontWeight={600}
                  fontFamily="var(--font-mono)"
                >
                  {hoverLabel}
                </text>
              </g>
            ) : null}

            {/* Live Spot Tip Dot (pulsing halo when WS is live) */}
            {displayedSpotVal > 0 ? (
              <g>
                <circle
                  cx={lastX}
                  cy={lastTipY}
                  r={isLiveActive ? 8.5 : 7.5}
                  fill={isLiveActive ? "var(--color-success-solid)" : "var(--chart-line)"}
                  fillOpacity={0.2}
                  className={isLiveActive ? "motion-safe:animate-pulse" : undefined}
                />
                <circle
                  cx={lastX}
                  cy={lastTipY}
                  r={4}
                  fill={isLiveActive ? "var(--color-success-solid)" : "var(--chart-line)"}
                  stroke="var(--color-bg-surface)"
                  strokeWidth={2}
                />
              </g>
            ) : null}

            {/* Right-Axis Current Spot Pill */}
            {displayedSpotVal > 0 ? (
              <g>
                <rect
                  x={PAD.left + plotW + 4}
                  y={spotPillY}
                  width={spotPillW}
                  height={18}
                  rx={4}
                  fill={isLiveActive ? "var(--color-success-solid)" : "var(--chart-line)"}
                />
                <text
                  x={PAD.left + plotW + 4 + spotPillW / 2}
                  y={spotPillY + 12.5}
                  textAnchor="middle"
                  fill="var(--color-text-on-accent)"
                  fontSize={9.75}
                  fontWeight={600}
                  fontFamily="var(--font-mono)"
                >
                  {spotAxisLabel}
                </text>
              </g>
            ) : null}

            {/* RedStone MultiFeed Adapter Live / Divergence Diamond (Anchored to on-chain Reflector) */}
            {latestReflectorVal > 0 && displayedRedstoneVal > 0 ? (
              <g>
                <line
                  x1={lastReflectorX}
                  y1={lastReflectorY}
                  x2={redstoneX}
                  y2={redstoneY}
                  stroke={
                    redstoneOutlier
                      ? "var(--color-danger-solid)"
                      : "var(--color-accent-solid)"
                  }
                  strokeWidth={redstoneOutlier ? 1.75 : 1.25}
                  strokeDasharray={redstoneOutlier ? "3 2" : undefined}
                />
                <polygon
                  points={`${redstoneX},${redstoneY - 5.25} ${redstoneX + 5.25},${redstoneY} ${redstoneX},${redstoneY + 5.25} ${redstoneX - 5.25},${redstoneY}`}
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

            {/* Bellmark CAP-87 PQ Oracle Live / 2-Tier Attack Vector (Anchored to on-chain Reflector) */}
            {latestReflectorVal > 0 && displayedSecondaryVal > 0 ? (
              <g>
                <line
                  x1={lastReflectorX}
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
                  strokeWidth={showOverlayBadge ? 1.75 : 1.25}
                  strokeDasharray={showOverlayBadge ? "3 2" : undefined}
                />
                <circle
                  cx={secondaryX}
                  cy={secondaryY}
                  r={showOverlayBadge ? 5.25 : 4.25}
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
                  y={H - 8}
                  textAnchor={
                    idx === 0
                      ? "start"
                      : idx === points.length - 1
                        ? "end"
                        : "middle"
                  }
                  fill="var(--color-text-muted)"
                  fontSize={10}
                  fontFamily="var(--font-mono)"
                >
                  {points[idx].isLiveTick
                    ? "LIVE"
                    : `${formatShortTimeUtc(points[idx].timestamp)} UTC`}
                </text>
              ))}
          </svg>
        )}
      </div>

      {/* Chart Footer Legend + Off-Scale Strike Note / Live Attack CTA */}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-text-muted">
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
