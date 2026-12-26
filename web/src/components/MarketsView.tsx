"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Award,
  CheckCircle2,
  Clock,
  ExternalLink,
  History,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Scale,
  ShieldAlert,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import {
  GUARD_PARAMS,
  SUPPORTED_ASSETS,
  type SupportedAsset,
  collateralSymbolForToken,
  explorerTxUrl,
} from "@/lib/contracts";
import {
  calcEstimatedPayout,
  formatDuration,
  formatPrice8,
  formatUtcTimestamp,
  formatXlm,
  parseXlmToStroops,
  truncateAddress,
} from "@/lib/format";
import {
  type GuardSnapshot,
  type HistoricalPricePoint,
  type MarketRecord,
  type SecondaryOracleMeta,
  type UserPosition,
  getReflectorReading,
  inspectFeedsAt,
} from "@/lib/soroban";
import { MarketOracleChart } from "./MarketOracleChart";
import { BorderBeam, NumberTicker, SpotlightCard } from "./ui/TelemetryPrimitives";

type FilterState = "all" | "open" | "locked" | "settled";

const MIN_BET_STROOPS = 1_000_000n; // 0.1 XLM (matches V3 contract MIN_BET_STROOPS)

interface MarketsViewProps {
  markets: MarketRecord[];
  selectedMarketId: number | null;
  onSelectMarket: (market: MarketRecord) => void;
  snapshotsByAsset: Partial<Record<SupportedAsset, GuardSnapshot>>;
  secondaryMetaByAsset: Partial<Record<SupportedAsset, SecondaryOracleMeta>>;
  historyByAsset: Partial<Record<SupportedAsset, HistoricalPricePoint[]>>;
  loadingChain: boolean;
  position: UserPosition | null;
  positionsByMarket: Record<number, UserPosition>;
  walletConnected: boolean;
  busyAction: string | null;
  nowSecs: number;
  onOpenCreateModal: () => void;
  onPlaceBet: (
    marketId: number,
    side: "Yes" | "No",
    amountStroops: bigint
  ) => Promise<void>;
  onSettle: (marketId: number) => Promise<void>;
  onEmergencyRefund: (marketId: number) => Promise<void>;
  onClaim: (marketId: number) => Promise<void>;
  onConnectJudgeWallet: () => Promise<void>;
  onSyncFeedForAsset: (asset: SupportedAsset) => Promise<void>;
  onOpenChaosLabForAsset: (asset: SupportedAsset) => void;
}

const QUICK_STAKES = ["5", "10", "25", "50"];

function poolMultiplier(total: bigint, side: bigint) {
  if (!side) return "—";
  const hundredths = (total * 100n + side / 2n) / side;
  return `${hundredths / 100n}.${String(hundredths % 100n).padStart(2, "0")}×`;
}

function LiquiditySplit({ yesPool, noPool }: Pick<MarketRecord, "yesPool" | "noPool">) {
  const total = yesPool + noPool;
  if (total === 0n) {
    return (
      <div className="mt-4 text-xs text-text-secondary">
        No liquidity · Implied odds unavailable
        <div className="mt-2 h-2 rounded-full bg-bg-sunken" />
      </div>
    );
  }

  // Round once in tenths of a percent; only convert the bounded result.
  const yes = Number((yesPool * 1000n + total / 2n) / total);
  const no = 1000 - yes;
  return (
    <div className="mt-4 font-mono tabular">
      <div className="flex items-center justify-between gap-1 text-sm font-semibold">
        <span className="text-success-text">YES <NumberTicker value={`${yes / 10}%`} /></span>
        <span className="text-center font-sans text-xs font-medium text-text-secondary">Implied odds</span>
        <span className="text-danger-text">NO <NumberTicker value={`${no / 10}%`} /></span>
      </div>
      <div aria-hidden="true" className="my-2 flex h-2 overflow-hidden rounded-full bg-danger-solid">
        <div className="bg-success-solid motion-safe:transition-[width]" style={{ width: `${yes / 10}%` }} />
      </div>
      <div className="grid grid-cols-2 gap-2 text-xs text-text-secondary [overflow-wrap:anywhere]">
        <span>{formatXlm(yesPool, 1)} XLM · {poolMultiplier(total, yesPool)}</span>
        <span className="text-right">{formatXlm(noPool, 1)} XLM · {poolMultiplier(total, noPool)}</span>
      </div>
    </div>
  );
}

function isSupportedAsset(sym: string): sym is SupportedAsset {
  return (SUPPORTED_ASSETS as readonly string[]).includes(sym);
}

export function deriveMarketPhase(
  m: MarketRecord,
  nowSecs: number
):
  | "open"
  | "locked"
  | "expired"
  | "emergency"
  | "settled-yes"
  | "settled-no"
  | "refunded" {
  if (m.status === "SettledYes") return "settled-yes";
  if (m.status === "SettledNo") return "settled-no";
  if (m.status === "Refunded") return "refunded";
  if (nowSecs >= m.expiryTime + m.gracePeriod) return "emergency";
  if (nowSecs >= m.expiryTime) return "expired";
  if (nowSecs >= m.lockTime) return "locked";
  return "open";
}

function phaseSortWeight(
  m: MarketRecord,
  phase: ReturnType<typeof deriveMarketPhase>
): number {
  const hasLiquidity = m.yesPool + m.noPool > 0n;
  if (phase === "open" && hasLiquidity) return 0;
  if (phase === "open") return 1;
  if (phase === "expired" || phase === "emergency") return 2;
  if (phase === "locked") return 3;
  return 4;
}

function calcClaimable(m: MarketRecord, pos: UserPosition | undefined): bigint {
  if (!pos || pos.claimed) return 0n;
  const total = m.yesPool + m.noPool;
  const payoutPool = m.distributablePool > 0n ? m.distributablePool : total;
  if (m.status === "Refunded") {
    return pos.yesStake + pos.noStake;
  }
  if (m.status === "SettledYes" && pos.yesStake > 0n && m.yesPool > 0n) {
    return (pos.yesStake * payoutPool) / m.yesPool;
  }
  if (m.status === "SettledNo" && pos.noStake > 0n && m.noPool > 0n) {
    return (pos.noStake * payoutPool) / m.noPool;
  }
  return 0n;
}

function PhaseBadge({
  phase,
}: {
  phase: ReturnType<typeof deriveMarketPhase>;
}) {
  if (phase === "open") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-success-border bg-success-subtle px-2.5 py-0.5 text-xs font-semibold text-success-text whitespace-nowrap">
        <span className="h-1.5 w-1.5 rounded-full bg-success-solid" />
        Open
      </span>
    );
  }
  if (phase === "locked") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-warning-border bg-warning-subtle px-2.5 py-0.5 text-xs font-semibold text-warning-text whitespace-nowrap">
        <Lock size={11} strokeWidth={2} absoluteStrokeWidth />
        Locked
      </span>
    );
  }
  if (phase === "expired" || phase === "emergency") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-accent-border bg-accent-subtle px-2.5 py-0.5 text-xs font-semibold text-accent-text whitespace-nowrap">
        <Scale size={11} strokeWidth={2} absoluteStrokeWidth />
        {phase === "emergency" ? "Settle / Refund Ready" : "Ready to Settle"}
      </span>
    );
  }
  if (phase === "settled-yes") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-success-border bg-success-subtle px-2.5 py-0.5 text-xs font-semibold text-success-text whitespace-nowrap">
        <CheckCircle2 size={11} strokeWidth={2} absoluteStrokeWidth />
        Settled YES
      </span>
    );
  }
  if (phase === "settled-no") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-danger-border bg-danger-subtle px-2.5 py-0.5 text-xs font-semibold text-danger-text whitespace-nowrap">
        <CheckCircle2 size={11} strokeWidth={2} absoluteStrokeWidth />
        Settled NO
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-border-default bg-bg-sunken px-2.5 py-0.5 text-xs font-semibold text-text-secondary whitespace-nowrap">
      <RotateCcw size={11} strokeWidth={2} absoluteStrokeWidth />
      Refunded
    </span>
  );
}

export function MarketsView({
  markets,
  selectedMarketId,
  onSelectMarket,
  snapshotsByAsset,
  secondaryMetaByAsset,
  historyByAsset,
  loadingChain,
  position,
  positionsByMarket,
  walletConnected,
  busyAction,
  nowSecs,
  onOpenCreateModal,
  onPlaceBet,
  onSettle,
  onEmergencyRefund,
  onClaim,
  onConnectJudgeWallet,
  onSyncFeedForAsset,
  onOpenChaosLabForAsset,
}: MarketsViewProps) {
  const [filter, setFilter] = useState<FilterState>("all");
  const [side, setSide] = useState<"Yes" | "No">("Yes");
  const [stakeInput, setStakeInput] = useState("10");
  const [expiryProof, setExpiryProof] = useState<
    | { marketId: number; status: "loading" }
    | { marketId: number; status: "healthy"; snap: GuardSnapshot }
    | { marketId: number; status: "rotated"; code: number; snap: GuardSnapshot }
    | { marketId: number; status: "error"; message: string }
    | null
  >(null);

  async function handleVerifyExpirySnapshot(
    market: MarketRecord,
    asset: SupportedAsset
  ) {
    setExpiryProof({ marketId: market.id, status: "loading" });
    try {
      const snap = await inspectFeedsAt(asset, market.expiryTime);
      if (snap.healthy) {
        setExpiryProof({ marketId: market.id, status: "healthy", snap });
      } else {
        setExpiryProof({
          marketId: market.id,
          status: "rotated",
          code: snap.errorCode,
          snap,
        });
      }
    } catch (err) {
      setExpiryProof({
        marketId: market.id,
        status: "error",
        message:
          err instanceof Error
            ? err.message
            : "Failed to query historical expiry snapshot",
      });
    }
  }

  // Smart sort: Open with liquidity -> Open -> Ready/Emergency -> Locked -> Settled/Refunded
  const sortedMarkets = useMemo(() => {
    return [...markets].sort((a, b) => {
      const wa = phaseSortWeight(a, deriveMarketPhase(a, nowSecs));
      const wb = phaseSortWeight(b, deriveMarketPhase(b, nowSecs));
      if (wa !== wb) return wa - wb;
      return b.id - a.id;
    });
  }, [markets, nowSecs]);

  const filteredMarkets = useMemo(() => {
    return sortedMarkets.filter((m) => {
      const phase = deriveMarketPhase(m, nowSecs);
      if (filter === "all") return true;
      if (filter === "open") return phase === "open";
      if (filter === "locked")
        return (
          phase === "locked" || phase === "expired" || phase === "emergency"
        );
      return (
        phase === "settled-yes" ||
        phase === "settled-no" ||
        phase === "refunded"
      );
    });
  }, [sortedMarkets, filter, nowSecs]);

  const selectedMarket =
    markets.find((m) => m.id === selectedMarketId) ??
    filteredMarkets[0] ??
    null;

  const selectedAsset: SupportedAsset | null =
    selectedMarket && isSupportedAsset(selectedMarket.asset)
      ? selectedMarket.asset
      : null;

  const assetSnap = selectedAsset ? (snapshotsByAsset[selectedAsset] ?? null) : null;
  const assetMeta = selectedAsset
    ? (secondaryMetaByAsset[selectedAsset] ?? null)
    : null;
  const assetHistory = selectedAsset ? (historyByAsset[selectedAsset] ?? []) : [];

  const reflectorRef = getReflectorReading(assetSnap);
  const spotPrice =
    assetSnap && assetSnap.medianPrice > 0n
      ? assetSnap.medianPrice
      : reflectorRef?.normalizedPrice ?? 0n;

  const selectedPhase = selectedMarket
    ? deriveMarketPhase(selectedMarket, nowSecs)
    : null;

  const stakeStroops = parseXlmToStroops(stakeInput);
  const stakeBelowMin = stakeStroops > 0n && stakeStroops < MIN_BET_STROOPS;
  const est = selectedMarket
    ? calcEstimatedPayout(
        stakeStroops,
        side,
        selectedMarket.yesPool,
        selectedMarket.noPool
      )
    : { payoutStroops: 0n, multiplier: 1 };

  const claimableStroops = useMemo(() => {
    if (!selectedMarket || !position) return 0n;
    return calcClaimable(selectedMarket, position);
  }, [selectedMarket, position]);

  const isStaleFault = Boolean(
    assetSnap && !assetSnap.healthy && assetSnap.errorCode === 4
  );
  const isSpreadFault = Boolean(
    assetSnap && !assetSnap.healthy && assetSnap.errorCode === 5
  );
  const expectedMarketErrCode = isStaleFault
    ? "14"
    : isSpreadFault
      ? "15"
      : "16";

  const showOracleFaultBanner = Boolean(
    assetSnap &&
      !assetSnap.healthy &&
      selectedAsset &&
      (selectedPhase === "open" ||
        selectedPhase === "expired" ||
        selectedPhase === "emergency")
  );

  const graceMins = Math.round(GUARD_PARAMS.defaultGracePeriodSecs / 60);

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
      {/* Left 7 cols: Per-Market Live Oracle Corridor Chart + Markets Ledger */}
      <section className="space-y-5 lg:col-span-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold leading-[1.15] tracking-[-0.02em] text-text-primary">
              Binary options markets
            </h1>
            <p className="mt-1 text-sm text-text-secondary">
              Zero-LP-risk pari-mutuel pools in real Testnet XLM with live ±200
              bps oracle corridor visualization.
            </p>
          </div>

          <button
            type="button"
            onClick={onOpenCreateModal}
            className="pressable inline-flex items-center gap-1.5 rounded-xl bg-accent-solid ps-3.5 pe-4 py-2 text-xs font-semibold text-text-on-accent hover:bg-accent-solid-hover"
          >
            <Plus size={15} strokeWidth={2} absoluteStrokeWidth />
            <span>Create Market</span>
          </button>
        </div>

        {/* Unique Bellmark Signature Chart for Selected Market */}
        {selectedMarket && selectedAsset ? (
          <MarketOracleChart
            asset={selectedAsset}
            market={selectedMarket}
            history={assetHistory}
            snapshot={assetSnap}
            secondaryMeta={assetMeta}
            loading={loadingChain}
            onOpenChaosLab={onOpenChaosLabForAsset}
          />
        ) : null}

        {/* Status filters */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: "all", label: `All (${markets.length})` },
                { id: "open", label: "Open" },
                { id: "locked", label: "Locked / Ready" },
                { id: "settled", label: "Settled" },
              ] as const
            ).map((item) => {
              const active = filter === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setFilter(item.id)}
                  className={`pressable rounded-lg border px-3 py-1.5 text-xs font-medium ${
                    active
                      ? "border-accent-solid bg-accent-subtle text-accent-text"
                      : "border-border-subtle bg-bg-surface text-text-secondary hover:border-border-default hover:text-text-primary"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
          <span className="font-mono text-xs text-text-muted tabular">
            0% fee · Min 0.1 XLM · XLM SAC
          </span>
        </div>

        {/* Market rows */}
        {filteredMarkets.length === 0 ? (
          <div className="surface-card rounded-2xl p-8 text-center">
            <p className="text-sm font-medium text-text-primary">
              No markets match this filter.
            </p>
            <p className="mt-1 text-xs text-text-secondary">
              Switch back to All or deploy a fresh 60s Express Testnet market.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredMarkets.map((market) => {
              const phase = deriveMarketPhase(market, nowSecs);
              const total = market.yesPool + market.noPool;
              const countdown = phase === "open" || phase === "locked";
              const remaining = (phase === "open" ? market.lockTime : market.expiryTime) - nowSecs;
              const isSelected = selectedMarket?.id === market.id;

              const mAsset = isSupportedAsset(market.asset) ? market.asset : null;
              const mSnap = mAsset ? snapshotsByAsset[mAsset] : undefined;
              const mRefl = getReflectorReading(mSnap);
              const mSpot =
                mSnap && mSnap.medianPrice > 0n
                  ? mSnap.medianPrice
                  : mRefl?.normalizedPrice ?? 0n;
              const mDeltaPct =
                mSpot > 0n && market.strikePrice > 0n
                  ? ((Number(mSpot) - Number(market.strikePrice)) /
                      Number(market.strikePrice)) *
                    100
                  : null;
              const mYesItm =
                mSpot > 0n && market.strikePrice > 0n
                  ? market.isAbove
                    ? mSpot >= market.strikePrice
                    : mSpot < market.strikePrice
                  : null;

              const mPos = positionsByMarket[market.id];
              const mUserTotalStake = mPos ? mPos.yesStake + mPos.noStake : 0n;
              const mClaimable = calcClaimable(market, mPos);

              const timeLabel =
                phase === "open"
                  ? `Locks in ${formatDuration(remaining)}`
                  : phase === "locked"
                    ? `Expires in ${formatDuration(remaining)}`
                    : phase === "expired"
                      ? "Awaiting settlement"
                      : phase === "emergency"
                        ? "Grace elapsed · Settle or refund"
                        : phase === "refunded"
                          ? market.settlementPrice > 0n
                            ? `1-sided auto-refund (${formatPrice8(market.settlementPrice, market.asset)})`
                            : "Refunded (100% principal returned)"
                          : `Settled at ${formatPrice8(market.settlementPrice, market.asset)}`;

              const mCollat = collateralSymbolForToken(market.collateralToken);
              return (
                <SpotlightCard
                  key={market.id}
                  className={`surface-card surface-card-interactive relative rounded-2xl ${
                    isSelected ? "ring-2 ring-accent-solid" : ""
                  }`}
                >
                  {isSelected && <BorderBeam />}
                  <button
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => onSelectMarket(market)}
                    className="pressable block w-full rounded-2xl p-4 text-left focus-visible:outline-offset-[-3px]"
                  >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-bg-sunken font-mono text-xs font-semibold text-text-primary tabular">
                        #{market.id}
                      </span>
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-text-primary">
                          <span className="font-mono">{market.asset}/USD</span>
                          <span
                            className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                              mCollat === "USDC"
                                ? "bg-accent-subtle text-accent-text"
                                : "bg-bg-sunken text-text-secondary"
                            }`}
                          >
                            {mCollat}
                          </span>
                          <span className="inline-flex items-center gap-1 text-text-secondary">
                            {market.isAbove ? (
                              <TrendingUp
                                size={14}
                                strokeWidth={2}
                                absoluteStrokeWidth
                                className="text-success-solid"
                              />
                            ) : (
                              <TrendingDown
                                size={14}
                                strokeWidth={2}
                                absoluteStrokeWidth
                                className="text-danger-solid"
                              />
                            )}
                            <span>{market.isAbove ? "≥" : "<"}</span>
                          </span>
                          <span className="font-mono tabular">
                            {formatPrice8(market.strikePrice, market.asset)}
                          </span>
                          {mDeltaPct !== null && mYesItm !== null ? (
                            <span
                              className={`rounded-md px-1.5 py-0.5 font-mono text-[10.5px] font-semibold tabular ${
                                mYesItm
                                  ? "bg-success-subtle text-success-text"
                                  : "bg-danger-subtle text-danger-text"
                              }`}
                            >
                              {mDeltaPct >= 0 ? "+" : ""}
                              {mDeltaPct.toFixed(1)}% ·{" "}
                              {mYesItm ? "YES" : "NO"}
                            </span>
                          ) : null}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-xs text-text-muted tabular">
                          <span className={`inline-flex items-center gap-1 ${countdown
                            ? `whitespace-nowrap rounded-md border px-2 py-1 font-semibold ${remaining <= 60
                              ? "border-warning-border bg-warning-subtle text-warning-text"
                              : "border-accent-border bg-accent-subtle text-accent-text"}`
                            : "text-text-secondary"}`}>
                            <Clock
                              size={12}
                              strokeWidth={1.75}
                              absoluteStrokeWidth
                            />
                            <span>{timeLabel}</span>
                          </span>
                          {mClaimable > 0n ? (
                            <span className="rounded-md bg-success-subtle px-1.5 py-0.5 text-[10.5px] font-semibold text-success-text">
                              Claimable {formatXlm(mClaimable, 1)} XLM
                            </span>
                          ) : mUserTotalStake > 0n ? (
                            <span className="rounded-md bg-accent-subtle px-1.5 py-0.5 text-[10.5px] font-semibold text-accent-text">
                              Your stake {formatXlm(mUserTotalStake, 1)} XLM
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-text-primary tabular">
                        {formatXlm(total, 1)} {mCollat}
                      </span>
                      <PhaseBadge phase={phase} />
                    </div>
                  </div>

                    <LiquiditySplit yesPool={market.yesPool} noPool={market.noPool} />
                  </button>
                </SpotlightCard>
              );
            })}
          </div>
        )}
      </section>

      {/* Right 5 cols: Sticky Operational Trade & Lifecycle Ticket */}
      <aside className="lg:sticky lg:top-20 lg:col-span-5">
        {selectedMarket ? (
          <div className="surface-card rounded-2xl p-5">
            {/* Ticket Header */}
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-semibold text-text-muted tabular">
                    MARKET #{selectedMarket.id}
                  </span>
                  <span
                    className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                      collateralSymbolForToken(selectedMarket.collateralToken) === "USDC"
                        ? "bg-accent-subtle text-accent-text"
                        : "bg-bg-sunken text-text-secondary"
                    }`}
                  >
                    {collateralSymbolForToken(selectedMarket.collateralToken)} SAC
                  </span>
                  {selectedPhase ? <PhaseBadge phase={selectedPhase} /> : null}
                </div>
                <h2 className="mt-1.5 text-lg font-semibold leading-[1.25] tracking-[-0.01em] text-text-primary">
                  Will {selectedMarket.asset}/USD settle{" "}
                  {selectedMarket.isAbove ? "at or above" : "below"}{" "}
                  <span className="font-mono tabular">
                    {formatPrice8(
                      selectedMarket.strikePrice,
                      selectedMarket.asset
                    )}
                  </span>
                  ?
                </h2>
              </div>
            </div>

            {/* Spot vs Strike telemetry strip */}
            <div className="mt-4 grid grid-cols-2 gap-2.5 rounded-xl border border-border-subtle bg-bg-sunken p-3">
              <div>
                <div className="text-[11px] font-medium uppercase tracking-[0.05em] text-text-muted">
                  Strike price
                </div>
                <div className="mt-0.5 font-mono text-sm font-semibold text-text-primary tabular">
                  {formatPrice8(
                    selectedMarket.strikePrice,
                    selectedMarket.asset
                  )}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-medium uppercase tracking-[0.05em] text-text-muted">
                  Live {selectedMarket.asset} spot
                </div>
                <div className="mt-0.5 font-mono text-sm font-semibold text-text-primary tabular">
                  {spotPrice > 0n
                    ? formatPrice8(spotPrice, selectedMarket.asset)
                    : "—"}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-medium uppercase tracking-[0.05em] text-text-muted">
                  Betting locks
                </div>
                <div className="mt-0.5 font-mono text-xs text-text-secondary tabular">
                  {formatUtcTimestamp(selectedMarket.lockTime)}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-medium uppercase tracking-[0.05em] text-text-muted">
                  Expiry / Settlement
                </div>
                <div className="mt-0.5 font-mono text-xs text-text-secondary tabular">
                  {formatUtcTimestamp(selectedMarket.expiryTime)}
                </div>
              </div>
            </div>

            {/* Fail-Closed Oracle Circuit Notice with 1-Click Recovery (Open, Expired, Emergency) */}
            {showOracleFaultBanner && selectedAsset ? (
              <div className="mt-4 rounded-xl border border-danger-border bg-danger-subtle p-3.5">
                <div className="flex items-start gap-2.5">
                  <ShieldAlert
                    size={16}
                    strokeWidth={2}
                    absoluteStrokeWidth
                    className="mt-0.5 shrink-0 text-danger-solid"
                  />
                  <div className="min-w-0 flex-1 text-xs leading-[1.45] text-danger-text">
                    <p className="font-semibold">
                      {isStaleFault
                        ? `Fail-closed guard active (Error #14 · ${selectedAsset} feed >900s old)`
                        : isSpreadFault
                          ? `Manipulation blocked (Error #15 · Spread >200 bps)`
                          : `Jump guard tripped (Error #16 · Move >10%)`}
                    </p>
                    <p className="mt-1">
                      {isStaleFault
                        ? "By design, Bellmark refuses single-oracle execution. Sync the Secondary Oracle below to restore quorum instantly."
                        : "Cross-feed deviation exceeded policy limits. Clear the attack override in Chaos Lab before betting or settling."}
                    </p>
                    <div className="mt-2.5 flex flex-wrap items-center gap-3">
                      {isStaleFault ? (
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => void onSyncFeedForAsset(selectedAsset)}
                          className="pressable inline-flex items-center gap-1.5 rounded-lg bg-accent-solid px-3 py-1.5 text-xs font-semibold text-text-on-accent hover:bg-accent-solid-hover disabled:opacity-50"
                        >
                          <RefreshCw
                            size={12}
                            strokeWidth={2}
                            absoluteStrokeWidth
                            className={busyAction === "sync" ? "animate-spin" : ""}
                          />
                          <span>
                            {busyAction === "sync"
                              ? "Syncing on-chain…"
                              : `Sync ${selectedAsset} Feed Now (Restore Quorum)`}
                          </span>
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => onOpenChaosLabForAsset(selectedAsset)}
                        className="inline-flex items-center gap-1 font-semibold underline underline-offset-2"
                      >
                        <span>Open {selectedAsset} Chaos Lab</span>
                        <ArrowRight
                          size={12}
                          strokeWidth={2}
                          absoluteStrokeWidth
                        />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ) : null}

            {/* Action Area by Phase */}
            {selectedPhase === "open" ? (
              <div className="mt-4 space-y-4">
                {/* Clip-path YES / NO selector */}
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-[0.05em] text-text-secondary">
                    Choose outcome side
                  </label>
                  <div className="relative mt-2 grid grid-cols-2 rounded-xl border border-border-subtle bg-bg-sunken p-1">
                    <button
                      type="button"
                      onClick={() => setSide("Yes")}
                      className="pressable relative z-10 rounded-lg py-2 text-sm font-semibold text-text-secondary hover:text-text-primary"
                    >
                      YES ({selectedMarket.isAbove ? "≥" : "<"} Strike)
                    </button>
                    <button
                      type="button"
                      onClick={() => setSide("No")}
                      className="pressable relative z-10 rounded-lg py-2 text-sm font-semibold text-text-secondary hover:text-text-primary"
                    >
                      NO ({selectedMarket.isAbove ? "<" : "≥"} Strike)
                    </button>

                    <div
                      aria-hidden="true"
                      className={`clip-tabs-active-layer pointer-events-none absolute inset-1 z-20 grid grid-cols-2 rounded-lg text-text-on-accent ${
                        side === "Yes" ? "bg-success-solid" : "bg-danger-solid"
                      }`}
                      style={{
                        clipPath:
                          side === "Yes"
                            ? "inset(0 50% 0 0 round 8px)"
                            : "inset(0 0 0 50% round 8px)",
                      }}
                    >
                      <div className="flex items-center justify-center py-2 text-sm font-semibold">
                        YES ({selectedMarket.isAbove ? "≥" : "<"} Strike)
                      </div>
                      <div className="flex items-center justify-center py-2 text-sm font-semibold">
                        NO ({selectedMarket.isAbove ? "<" : "≥"} Strike)
                      </div>
                    </div>
                  </div>
                </div>

                {/* Stake Input */}
                <div>
                  <div className="flex items-baseline justify-between">
                    <label
                      htmlFor="bet-stake-input"
                      className="text-xs font-semibold uppercase tracking-[0.05em] text-text-secondary"
                    >
                      Stake amount (Testnet XLM)
                    </label>
                    <div className="flex items-center gap-1">
                      {QUICK_STAKES.map((amt) => (
                        <button
                          key={amt}
                          type="button"
                          onClick={() => setStakeInput(amt)}
                          className={`pressable rounded-md border px-2 py-0.5 font-mono text-xs tabular ${
                            stakeInput === amt
                              ? "border-accent-solid bg-accent-subtle text-accent-text"
                              : "border-border-subtle bg-bg-sunken text-text-secondary hover:text-text-primary"
                          }`}
                        >
                          {amt}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="relative mt-2">
                    <input
                      id="bet-stake-input"
                      type="text"
                      inputMode="decimal"
                      value={stakeInput}
                      onChange={(e) => setStakeInput(e.target.value)}
                      className="w-full rounded-xl border border-border-default bg-bg-surface py-2.5 pr-14 pl-3.5 font-mono text-base font-semibold text-text-primary tabular sm:text-sm"
                    />
                    <span className="pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2 font-mono text-xs font-semibold text-text-muted">
                      XLM
                    </span>
                  </div>
                  {stakeBelowMin ? (
                    <p className="mt-1.5 text-xs text-danger-text">
                      Minimum stake enforced on-chain is 0.1 XLM (prevents dust
                      pool sabotage).
                    </p>
                  ) : null}
                </div>

                {/* Estimated Payout Readout */}
                <div className="rounded-xl border border-border-subtle bg-bg-sunken px-3.5 py-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-text-secondary">
                      Projected pari-mutuel payout
                    </span>
                    <span className="font-mono text-sm font-semibold text-text-primary tabular">
                      {formatXlm(est.payoutStroops, 2)} XLM (
                      {est.multiplier.toFixed(2)}×)
                    </span>
                  </div>
                  <div className="mt-1 flex items-center justify-between text-text-muted">
                    <span>Settlement fee (0% on 1-sided refund)</span>
                    <span className="font-mono tabular">
                      {(selectedMarket.settlementFeeBps / 100 || 0.5).toFixed(2)}% ({(selectedMarket.keeperBountyBps / 100 || 0.25).toFixed(2)}% keeper)
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-center justify-between text-text-muted">
                    <span>One-sided pool protection</span>
                    <span>100% auto-refund if opposing side = 0</span>
                  </div>
                </div>

                {!walletConnected ? (
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={onConnectJudgeWallet}
                    className="pressable inline-flex w-full items-center justify-center gap-2 rounded-xl bg-accent-solid px-4 py-3 text-sm font-semibold text-text-on-accent hover:bg-accent-solid-hover disabled:opacity-50"
                  >
                    <span>Connect 1-Click Testnet Judge Wallet to Bet</span>
                  </button>
                ) : assetSnap && !assetSnap.healthy && selectedAsset ? (
                  <div className="space-y-2">
                    {isStaleFault ? (
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => void onSyncFeedForAsset(selectedAsset)}
                        className="pressable inline-flex w-full items-center justify-center gap-2 rounded-xl bg-accent-solid px-4 py-3 text-sm font-semibold text-text-on-accent hover:bg-accent-solid-hover disabled:opacity-50"
                      >
                        <RefreshCw
                          size={15}
                          strokeWidth={2}
                          absoluteStrokeWidth
                          className={busyAction === "sync" ? "animate-spin" : ""}
                        />
                        <span>
                          {busyAction === "sync"
                            ? `Syncing ${selectedAsset} Feed…`
                            : `Sync ${selectedAsset} Feed to Unlock Betting`}
                        </span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onOpenChaosLabForAsset(selectedAsset)}
                        className="pressable inline-flex w-full items-center justify-center gap-2 rounded-xl bg-accent-solid px-4 py-3 text-sm font-semibold text-text-on-accent hover:bg-accent-solid-hover"
                      >
                        <span>Resolve {selectedAsset} Fault in Chaos Lab</span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={
                        busyAction !== null ||
                        stakeStroops < MIN_BET_STROOPS
                      }
                      onClick={() =>
                        onPlaceBet(selectedMarket.id, side, stakeStroops)
                      }
                      className="pressable inline-flex w-full items-center justify-center gap-2 rounded-xl border border-danger-border bg-bg-surface px-4 py-2 text-xs font-semibold text-danger-text hover:bg-danger-subtle disabled:opacity-50"
                    >
                      <span>
                        {busyAction === "bet"
                          ? "Simulating Guard Revert…"
                          : `Verify On-Chain Revert (Expect Error #${expectedMarketErrCode})`}
                      </span>
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={
                      busyAction !== null || stakeStroops < MIN_BET_STROOPS
                    }
                    onClick={() =>
                      onPlaceBet(selectedMarket.id, side, stakeStroops)
                    }
                    className={`pressable inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold text-text-on-accent disabled:opacity-50 ${
                      side === "Yes"
                        ? "bg-success-solid hover:opacity-95"
                        : "bg-danger-solid hover:opacity-95"
                    }`}
                  >
                    <span>
                      {busyAction === "bet"
                        ? "Submitting to Protocol 30…"
                        : `Place ${stakeInput || "0"} XLM on ${side.toUpperCase()}`}
                    </span>
                  </button>
                )}
              </div>
            ) : null}

            {/* Locked state */}
            {selectedPhase === "locked" ? (
              <div className="mt-4 rounded-xl border border-warning-border bg-warning-subtle p-4 text-xs leading-[1.5] text-warning-text">
                <div className="flex items-center gap-2 font-semibold">
                  <Lock size={15} strokeWidth={2} absoluteStrokeWidth />
                  <span>Betting window locked (CAP-0088 anti-front-run)</span>
                </div>
                <p className="mt-1">
                  Permissionless settlement unlocks in{" "}
                  <strong className="font-mono tabular">
                    {formatDuration(selectedMarket.expiryTime - nowSecs)}
                  </strong>
                  .
                </p>
              </div>
            ) : null}

            {/* Expired / Emergency Settlement & Refund controls */}
            {selectedPhase === "expired" || selectedPhase === "emergency" ? (
              <div className="mt-4 space-y-2.5">
                {!walletConnected ? (
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={onConnectJudgeWallet}
                    className="pressable inline-flex w-full items-center justify-center gap-2 rounded-xl bg-accent-solid px-4 py-3 text-sm font-semibold text-text-on-accent hover:bg-accent-solid-hover disabled:opacity-50"
                  >
                    <span>Connect 1-Click Judge Wallet to Settle</span>
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => onSettle(selectedMarket.id)}
                      className="pressable inline-flex w-full items-center justify-center gap-2 rounded-xl bg-accent-solid px-4 py-3 text-sm font-semibold text-text-on-accent hover:bg-accent-solid-hover disabled:opacity-50"
                    >
                      <Scale size={16} strokeWidth={2} absoluteStrokeWidth />
                      <span>
                        {busyAction === "settle"
                          ? "Settling via Oracle Guard…"
                          : assetSnap && !assetSnap.healthy
                            ? `Test Settlement Revert (Expect Error #${expectedMarketErrCode})`
                            : "Settle Market (+0.25% Keeper Bounty)"}
                      </span>
                    </button>
                    <p className="text-[11px] leading-[1.4] text-text-muted">
                      Bellmark V3 settles against historical{" "}
                      <code className="font-mono">
                        get_guarded_price_at(asset, expiry_time)
                      </code>{" "}
                      consensus at the market&apos;s exact expiry timestamp.
                    </p>

                    {selectedPhase === "emergency" ? (
                      <div className="space-y-1.5">
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => onEmergencyRefund(selectedMarket.id)}
                          className="pressable inline-flex w-full items-center justify-center gap-2 rounded-xl border border-warning-border bg-warning-subtle px-4 py-2.5 text-xs font-semibold text-warning-text hover:opacity-95 disabled:opacity-50"
                        >
                          <AlertTriangle
                            size={15}
                            strokeWidth={2}
                            absoluteStrokeWidth
                          />
                          <span>
                            {busyAction === "refund"
                              ? "Triggering Emergency Refund…"
                              : "Trigger Emergency Refund (Oracle-Fault Only)"}
                          </span>
                        </button>
                        <p className="text-[11px] leading-[1.4] text-text-muted">
                          V3 anti-griefing rule: after {graceMins}m grace,
                          emergency refund executes only if historical expiry
                          feeds fail quorum or exceed safety bounds (healthy
                          expiry feeds revert with Error #17).
                        </p>
                      </div>
                    ) : null}
                  </>
                )}
              </div>
            ) : null}

            {/* Finalized outcome summary */}
            {selectedPhase === "settled-yes" ||
            selectedPhase === "settled-no" ||
            selectedPhase === "refunded" ? (
              <div className="mt-4 space-y-3 rounded-xl border border-border-subtle bg-bg-sunken p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-text-primary">
                    Finalized outcome
                  </span>
                  <span className="font-mono text-[11px] text-text-secondary tabular">
                    {selectedPhase === "refunded"
                      ? selectedMarket.settlementPrice > 0n
                        ? `1-Sided Auto-Refund`
                        : "100% Principal Refund"
                      : "Settled at historical expiry_time"}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 font-mono text-xs">
                  <div className="rounded-lg border border-border-subtle bg-bg-surface px-2.5 py-2">
                    <div className="font-sans text-[10px] font-medium text-text-muted">
                      Expiry Price
                    </div>
                    <div className="mt-0.5 font-semibold text-text-primary tabular">
                      {selectedMarket.settlementPrice > 0n
                        ? formatPrice8(
                            selectedMarket.settlementPrice,
                            selectedMarket.asset
                          )
                        : "Refunded"}
                    </div>
                  </div>
                  <div className="rounded-lg border border-border-subtle bg-bg-surface px-2.5 py-2">
                    <div className="font-sans text-[10px] font-medium text-text-muted">
                      Strike
                    </div>
                    <div className="mt-0.5 font-semibold text-text-primary tabular">
                      {formatPrice8(
                        selectedMarket.strikePrice,
                        selectedMarket.asset
                      )}
                    </div>
                  </div>
                  <div className="rounded-lg border border-border-subtle bg-bg-surface px-2.5 py-2">
                    <div className="font-sans text-[10px] font-medium text-text-muted">
                      Live Spot
                    </div>
                    <div className="mt-0.5 font-semibold text-text-primary tabular">
                      {spotPrice > 0n
                        ? formatPrice8(spotPrice, selectedMarket.asset)
                        : "—"}
                    </div>
                  </div>
                </div>

                <div className="font-mono text-[11px] text-text-muted tabular">
                  Settled: {formatUtcTimestamp(selectedMarket.settledAt)} ·
                  Total Pool:{" "}
                  {formatXlm(
                    selectedMarket.yesPool + selectedMarket.noPool,
                    2
                  )}{" "}
                  {collateralSymbolForToken(selectedMarket.collateralToken)}
                </div>
                {selectedMarket.keeperBountyPaid > 0n ||
                selectedMarket.treasuryFeePaid > 0n ? (
                  <div className="rounded-lg border border-border-subtle bg-bg-surface px-2.5 py-1.5 font-mono text-[10.5px] text-text-secondary tabular">
                    Fee split ({selectedMarket.settlementFeeBps} bps): Keeper
                    bounty{" "}
                    <strong className="text-text-primary">
                      {formatXlm(selectedMarket.keeperBountyPaid, 4)}{" "}
                      {collateralSymbolForToken(selectedMarket.collateralToken)}
                    </strong>{" "}
                    · Treasury{" "}
                    <strong className="text-text-primary">
                      {formatXlm(selectedMarket.treasuryFeePaid, 4)}{" "}
                      {collateralSymbolForToken(selectedMarket.collateralToken)}
                    </strong>
                  </div>
                ) : null}

                {selectedAsset ? (
                  <div className="space-y-2">
                    <button
                      type="button"
                      disabled={
                        expiryProof?.marketId === selectedMarket.id &&
                        expiryProof.status === "loading"
                      }
                      onClick={() =>
                        void handleVerifyExpirySnapshot(
                          selectedMarket,
                          selectedAsset
                        )
                      }
                      className="pressable inline-flex items-center gap-1.5 rounded-lg border border-border-default bg-bg-surface px-3 py-1.5 text-xs font-semibold text-text-primary hover:border-border-strong hover:bg-bg-page disabled:opacity-50"
                    >
                      {expiryProof?.marketId === selectedMarket.id &&
                      expiryProof.status === "loading" ? (
                        <RefreshCw size={12} className="motion-safe:animate-spin" />
                      ) : (
                        <History size={12} strokeWidth={2} absoluteStrokeWidth />
                      )}
                      <span>Re-verify expiry_time via RPC</span>
                    </button>

                    {expiryProof?.marketId === selectedMarket.id &&
                    expiryProof.status === "healthy" ? (
                      <div className="flex items-start gap-1.5 rounded-lg border border-success-border bg-success-subtle px-2.5 py-2 font-mono text-[11px] text-success-text">
                        <ShieldCheck
                          size={13}
                          strokeWidth={2}
                          absoluteStrokeWidth
                          className="mt-0.5 shrink-0"
                        />
                        <span>
                          LIVE RPC CONFIRMED · {expiryProof.snap.freshCount}/
                          {expiryProof.snap.totalFeeds} fresh ·{" "}
                          {expiryProof.snap.spreadBps} bps ·{" "}
                          {formatPrice8(
                            expiryProof.snap.medianPrice,
                            selectedAsset
                          )}
                        </span>
                      </div>
                    ) : null}

                    {expiryProof?.marketId === selectedMarket.id &&
                    expiryProof.status === "rotated" ? (
                      <div className="rounded-lg border border-warning-border bg-warning-subtle px-2.5 py-2 text-[11px] leading-[1.45] text-warning-text">
                        Outside Testnet ~22h oracle history window (DOC-5,{" "}
                        <code className="font-mono">
                          GuardError #{expiryProof.code}
                        </code>
                        ) — settlement price was immutably locked on-chain at{" "}
                        <span className="font-mono">
                          {formatUtcTimestamp(selectedMarket.settledAt)}
                        </span>
                        .
                      </div>
                    ) : null}

                    {expiryProof?.marketId === selectedMarket.id &&
                    expiryProof.status === "error" ? (
                      <div className="rounded-lg border border-danger-border bg-danger-subtle px-2.5 py-2 font-mono text-[11px] text-danger-text">
                        {expiryProof.message}
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {selectedMarket.id === 1 ? (
                  <div className="flex flex-wrap items-center gap-3 border-t border-separator pt-2.5 font-mono text-[11px]">
                    <a
                      href={explorerTxUrl(
                        "d1b9808e0745e4475dba0a5147826753235b2d9570b3c791f49e9333abe58a68"
                      )}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-accent-text underline underline-offset-2 hover:text-accent-solid"
                    >
                      <span>Settle TX (d1b980…8a68)</span>
                      <ExternalLink size={11} />
                    </a>
                    <a
                      href={explorerTxUrl(
                        "465a2cd09da7430496a4e484ef1a4b71d48e88925b8609cccbd9121211e4041d"
                      )}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-accent-text underline underline-offset-2 hover:text-accent-solid"
                    >
                      <span>Claim TX (465a2c…041d)</span>
                      <ExternalLink size={11} />
                    </a>
                  </div>
                ) : selectedMarket.id === 5 ? (
                  <div className="flex flex-wrap items-center gap-3 border-t border-separator pt-2.5 font-mono text-[11px]">
                    <a
                      href={explorerTxUrl(
                        "0c67236f515d4788fce0d6d25874d01b76dee179e26ece6769cf6d657ea39264"
                      )}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-accent-text underline underline-offset-2 hover:text-accent-solid"
                    >
                      <span>USDC Settle TX (0c6723…9264)</span>
                      <ExternalLink size={11} />
                    </a>
                    <a
                      href={explorerTxUrl(
                        "7b85c5765e35e7ddb8a1e2f732717982c8f8450529c89bb76a9f097f1316fec7"
                      )}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-accent-text underline underline-offset-2 hover:text-accent-solid"
                    >
                      <span>USDC Claim TX (7b85c5…fec7)</span>
                      <ExternalLink size={11} />
                    </a>
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* Connected Wallet Position & Claim */}
            <div className="mt-4 border-t border-separator pt-4">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold uppercase tracking-[0.05em] text-text-secondary">
                  Your on-chain position
                </span>
                <span className="font-mono text-text-muted">
                  Creator {truncateAddress(selectedMarket.creator, 4, 4)}
                </span>
              </div>

              {walletConnected && position ? (
                <div className="mt-2.5 space-y-2.5">
                  <div className="grid grid-cols-2 gap-2 font-mono text-xs tabular">
                    <div className="rounded-lg border border-border-subtle bg-bg-sunken px-3 py-2">
                      <div className="text-[11px] text-text-muted">
                        YES stake
                      </div>
                      <div className="mt-0.5 font-semibold text-success-text">
                        {formatXlm(position.yesStake, 2)} XLM
                      </div>
                    </div>
                    <div className="rounded-lg border border-border-subtle bg-bg-sunken px-3 py-2">
                      <div className="text-[11px] text-text-muted">
                        NO stake
                      </div>
                      <div className="mt-0.5 font-semibold text-danger-text">
                        {formatXlm(position.noStake, 2)} XLM
                      </div>
                    </div>
                  </div>

                  {claimableStroops > 0n ? (
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => onClaim(selectedMarket.id)}
                      className="pressable inline-flex w-full items-center justify-center gap-2 rounded-xl bg-success-solid px-4 py-2.5 text-sm font-semibold text-text-on-accent hover:opacity-95 disabled:opacity-50"
                    >
                      <Award size={16} strokeWidth={2} absoluteStrokeWidth />
                      <span>
                        {busyAction === "claim"
                          ? "Claiming XLM…"
                          : `Claim ${formatXlm(claimableStroops, 2)} XLM Payout`}
                      </span>
                    </button>
                  ) : position.claimed ? (
                    <p className="text-xs font-medium text-success-text">
                      Payout already claimed for this market.
                    </p>
                  ) : null}
                </div>
              ) : (
                <p className="mt-2 text-xs text-text-muted">
                  Connect a wallet to view your YES/NO stakes and claim XLM
                  payouts.
                </p>
              )}
            </div>
          </div>
        ) : (
          <div className="surface-card rounded-2xl p-6 text-sm text-text-secondary">
            Loading live markets from Stellar Protocol 30 Testnet…
          </div>
        )}
      </aside>
    </div>
  );
}
