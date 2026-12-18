"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  SUPPORTED_ASSETS,
  type SupportedAsset,
  decodeContractError,
} from "@/lib/contracts";
import { formatPrice8, formatXlm } from "@/lib/format";
import {
  type GuardSnapshot,
  type HistoricalPricePoint,
  type MarketRecord,
  type SecondaryOracleMeta,
  type UserPosition,
  claimPayoutOnChain,
  clearLabOverrideOnChain,
  createMarketOnChain,
  fundWithFriendbot,
  getLatestLedgerInfo,
  getReflectorPriceHistory,
  getSecondaryOracleMeta,
  getUserPosition,
  getXlmBalanceStroops,
  inspectFeeds,
  listRecentMarkets,
  placeBetOnChain,
  setLabOverrideOnChain,
  settleMarketOnChain,
  simulateGuardedPrice,
  triggerEmergencyRefundOnChain,
} from "@/lib/soroban";
import {
  type ConnectedWallet,
  clearSavedJudgeWallet,
  connectFreighterWallet,
  connectTestnetJudgeWallet,
  restoreSavedJudgeWallet,
} from "@/lib/wallet";
import { ChaosLabView, type SimulationProofResult } from "./ChaosLabView";
import { CreateMarketModal } from "./CreateMarketModal";
import { DocsView } from "./DocsView";
import { Header, type WorkspaceTab } from "./Header";
import { MarketsView } from "./MarketsView";
import { OracleTelemetryBar } from "./OracleTelemetryBar";
import { OverviewView } from "./OverviewView";
import { ProofsView, type SessionTxEntry } from "./ProofsView";
import { ToastStack, type ToastMessage } from "./ToastStack";

export function OrbitGuardApp() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("overview");
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [selectedAsset, setSelectedAsset] = useState<SupportedAsset>("XLM");
  const [ledgerSequence, setLedgerSequence] = useState<number | null>(null);
  const [snapshotsByAsset, setSnapshotsByAsset] = useState<
    Partial<Record<SupportedAsset, GuardSnapshot>>
  >({});
  const [secondaryMetaByAsset, setSecondaryMetaByAsset] = useState<
    Partial<Record<SupportedAsset, SecondaryOracleMeta>>
  >({});
  const [historyByAsset, setHistoryByAsset] = useState<
    Partial<Record<SupportedAsset, HistoricalPricePoint[]>>
  >({});
  const [markets, setMarkets] = useState<MarketRecord[]>([]);
  const [selectedMarketId, setSelectedMarketId] = useState<number | null>(null);
  const [position, setPosition] = useState<UserPosition | null>(null);

  const [wallet, setWallet] = useState<ConnectedWallet | null>(null);
  const [xlmBalance, setXlmBalance] = useState<bigint | null>(null);
  const [walletBusy, setWalletBusy] = useState(false);

  const [loadingChain, setLoadingChain] = useState(true);
  const [rpcError, setRpcError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [simProof, setSimProof] = useState<SimulationProofResult | null>(null);
  const [sessionTxs, setSessionTxs] = useState<SessionTxEntry[]>([]);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [nowSecs, setNowSecs] = useState(() => Math.floor(Date.now() / 1000));

  // Sync React theme state with the pre-hydration <head> class on mount
  useEffect(() => {
    const isDark = document.documentElement.classList.contains("dark");
    setTheme(isDark ? "dark" : "light");
  }, []);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === "dark" ? "light" : "dark";
      document.documentElement.classList.toggle("dark", next === "dark");
      try {
        window.localStorage.setItem("orbitguard-theme", next);
      } catch {
        // Ignore storage restrictions
      }
      return next;
    });
  }, []);

  // Deduplicate rapid identical toasts so UI never stacks duplicate cards
  const pushToast = useCallback((toast: Omit<ToastMessage, "id">) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [
      { ...toast, id },
      ...prev.filter((t) => t.title !== toast.title),
    ].slice(0, 3));
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 8000);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const recordSessionTx = useCallback(
    (entry: Omit<SessionTxEntry, "id" | "timestamp">) => {
      setSessionTxs((prev) => [
        {
          ...entry,
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: Math.floor(Date.now() / 1000),
        },
        ...prev,
      ]);
    },
    []
  );

  const refreshWalletBalance = useCallback(async (addr: string) => {
    try {
      const bal = await getXlmBalanceStroops(addr);
      setXlmBalance(bal);
    } catch {
      // Keep last known balance on transient Horizon hiccup
    }
  }, []);

  const refreshChainData = useCallback(async () => {
    setLoadingChain(true);
    try {
      const [ledger, recentMarkets, ...assetResults] = await Promise.all([
        getLatestLedgerInfo(),
        listRecentMarkets(20),
        ...SUPPORTED_ASSETS.map(async (sym) => {
          const [snap, meta, history] = await Promise.all([
            inspectFeeds(sym),
            getSecondaryOracleMeta(sym),
            getReflectorPriceHistory(sym, 20),
          ]);
          return { sym, snap, meta, history };
        }),
      ]);

      setLedgerSequence(ledger.sequence);
      setMarkets(recentMarkets);
      setSelectedMarketId((prev) => {
        if (prev && recentMarkets.some((m) => m.id === prev)) return prev;
        return recentMarkets[0]?.id ?? null;
      });

      const nextSnaps: Partial<Record<SupportedAsset, GuardSnapshot>> = {};
      const nextMeta: Partial<Record<SupportedAsset, SecondaryOracleMeta>> = {};
      const nextHist: Partial<Record<SupportedAsset, HistoricalPricePoint[]>> =
        {};
      for (const item of assetResults) {
        nextSnaps[item.sym] = item.snap;
        nextMeta[item.sym] = item.meta;
        if (item.history.length > 0) {
          nextHist[item.sym] = item.history;
        }
      }
      setSnapshotsByAsset(nextSnaps);
      setSecondaryMetaByAsset(nextMeta);
      setHistoryByAsset((prev) => ({ ...prev, ...nextHist }));
      setRpcError(null);
    } catch (err) {
      setRpcError(
        err instanceof Error
          ? err.message
          : "Failed to reach Soroban Testnet RPC"
      );
    } finally {
      setLoadingChain(false);
    }
  }, []);

  // Restore ephemeral judge wallet from sessionStorage on mount
  useEffect(() => {
    const saved = restoreSavedJudgeWallet();
    if (saved) {
      setWallet(saved);
      void refreshWalletBalance(saved.publicKey);
    }
  }, [refreshWalletBalance]);

  // Initial + 15s polling of live Soroban Testnet state
  useEffect(() => {
    void refreshChainData();
    const interval = setInterval(() => {
      void refreshChainData();
    }, 15_000);
    return () => clearInterval(interval);
  }, [refreshChainData]);

  // Live 1s clock for countdown timers
  useEffect(() => {
    const timer = setInterval(() => {
      setNowSecs(Math.floor(Date.now() / 1000));
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Load connected user's on-chain position for selected market
  useEffect(() => {
    if (!wallet || !selectedMarketId) {
      setPosition(null);
      return;
    }
    let cancelled = false;
    void getUserPosition(selectedMarketId, wallet.publicKey)
      .then((pos) => {
        if (!cancelled) setPosition(pos);
      })
      .catch(() => {
        if (!cancelled) setPosition(null);
      });
    return () => {
      cancelled = true;
    };
  }, [wallet, selectedMarketId, markets]);

  const activeSnapshot = snapshotsByAsset[selectedAsset] ?? null;
  const activeSecondaryMeta = secondaryMetaByAsset[selectedAsset] ?? null;

  const referencePrices = useMemo(() => {
    const out: Partial<Record<SupportedAsset, bigint>> = {};
    for (const sym of SUPPORTED_ASSETS) {
      const snap = snapshotsByAsset[sym];
      if (!snap) continue;
      out[sym] =
        snap.medianPrice > 0n
          ? snap.medianPrice
          : snap.readings[0]?.normalizedPrice ?? 0n;
    }
    return out;
  }, [snapshotsByAsset]);

  const handleConnectFreighter = useCallback(async () => {
    setWalletBusy(true);
    try {
      const w = await connectFreighterWallet();
      setWallet(w);
      await refreshWalletBalance(w.publicKey);
      pushToast({
        tone: "success",
        title: "Freighter connected on Testnet",
        detail: w.publicKey,
      });
    } catch (err) {
      pushToast({
        tone: "danger",
        title: "Could not connect Freighter",
        detail: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setWalletBusy(false);
    }
  }, [pushToast, refreshWalletBalance]);

  const handleConnectJudgeWallet = useCallback(async () => {
    setWalletBusy(true);
    try {
      const w = await connectTestnetJudgeWallet(false);
      setWallet(w);
      await refreshWalletBalance(w.publicKey);
      pushToast({
        tone: "success",
        title: "Testnet Judge Wallet ready",
        detail:
          "Funded via Stellar Friendbot — ready for live Soroban Protocol 30 transactions.",
      });
      return w;
    } catch (err) {
      pushToast({
        tone: "danger",
        title: "Judge Wallet setup failed",
        detail: err instanceof Error ? err.message : String(err),
      });
      return null;
    } finally {
      setWalletBusy(false);
    }
  }, [pushToast, refreshWalletBalance]);

  const handleRefillFriendbot = useCallback(async () => {
    if (!wallet) return;
    setWalletBusy(true);
    try {
      await fundWithFriendbot(wallet.publicKey);
      await refreshWalletBalance(wallet.publicKey);
      pushToast({
        tone: "success",
        title: "Friendbot balance verified",
        detail: "Testnet XLM balance refreshed from Horizon.",
      });
    } catch (err) {
      pushToast({
        tone: "warning",
        title: "Friendbot notice",
        detail: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setWalletBusy(false);
    }
  }, [wallet, pushToast, refreshWalletBalance]);

  const handleDisconnect = useCallback(() => {
    clearSavedJudgeWallet();
    setWallet(null);
    setXlmBalance(null);
    setPosition(null);
  }, []);

  const ensureWallet = useCallback(async (): Promise<ConnectedWallet | null> => {
    if (wallet) return wallet;
    return handleConnectJudgeWallet();
  }, [wallet, handleConnectJudgeWallet]);

  const handleSyncMatchReflector = useCallback(
    async (assetOverride?: SupportedAsset) => {
      const targetAsset = assetOverride ?? selectedAsset;
      const activeW = await ensureWallet();
      if (!activeW) return;
      const targetSnap = snapshotsByAsset[targetAsset];
      const reflector = targetSnap?.readings[0];
      if (!reflector || reflector.normalizedPrice <= 0n) {
        pushToast({
          tone: "warning",
          title: "Reflector price unavailable",
          detail:
            "Refresh telemetry first so we can match live Reflector price.",
        });
        return;
      }
      setBusyAction("sync");
      try {
        const now = Math.floor(Date.now() / 1000);
        const res = await setLabOverrideOnChain(
          activeW,
          targetAsset,
          reflector.normalizedPrice,
          now
        );
        recordSessionTx({
          label: `Sync ${targetAsset} Secondary Feed`,
          status: "confirmed",
          txHash: res.hash,
          detail: `Matched Reflector spot ${formatPrice8(reflector.normalizedPrice, targetAsset)} (spread 0 bps, quorum 2/2).`,
        });
        pushToast({
          tone: "success",
          title: `${targetAsset} quorum restored (2/2)`,
          detail: `Secondary Oracle synced to ${formatPrice8(reflector.normalizedPrice, targetAsset)}.`,
          txHash: res.hash,
        });
        await Promise.all([
          refreshChainData(),
          refreshWalletBalance(activeW.publicKey),
        ]);
      } catch (err) {
        const decoded = decodeContractError(err, "oracle");
        pushToast({
          tone: "danger",
          title: "Feed sync failed",
          detail: decoded.friendly,
        });
      } finally {
        setBusyAction(null);
      }
    },
    [
      ensureWallet,
      snapshotsByAsset,
      selectedAsset,
      pushToast,
      recordSessionTx,
      refreshChainData,
      refreshWalletBalance,
    ]
  );

  const handleInjectPreset = useCallback(
    async (kind: "pump15" | "crash12" | "stale30m") => {
      const activeW = await ensureWallet();
      if (!activeW) return;
      const reflector = activeSnapshot?.readings[0];
      if (!reflector || reflector.normalizedPrice <= 0n) {
        pushToast({
          tone: "warning",
          title: "Reflector reference missing",
          detail: "Wait for live Reflector feed before injecting a preset.",
        });
        return;
      }

      const now = Math.floor(Date.now() / 1000);
      let price8 = reflector.normalizedPrice;
      let ts = now;
      let label = "";

      if (kind === "pump15") {
        price8 = (reflector.normalizedPrice * 115n) / 100n;
        label = `Inject +15% ${selectedAsset} Spoof`;
      } else if (kind === "crash12") {
        price8 = (reflector.normalizedPrice * 88n) / 100n;
        label = `Inject −12% ${selectedAsset} Flash Crash`;
      } else {
        ts = now - 1800;
        label = `Inject Stale +30m ${selectedAsset} Feed`;
      }

      setBusyAction(kind);
      try {
        const res = await setLabOverrideOnChain(
          activeW,
          selectedAsset,
          price8,
          ts
        );
        recordSessionTx({
          label,
          status: "confirmed",
          txHash: res.hash,
          detail: `Secondary feed set to ${formatPrice8(price8, selectedAsset)} (ts ${ts}).`,
        });
        pushToast({
          tone: "warning",
          title: `${label} submitted on-chain`,
          detail:
            "Circuit breaker should now reject get_guarded_price(), bets, and settlement.",
          txHash: res.hash,
        });
        await Promise.all([
          refreshChainData(),
          refreshWalletBalance(activeW.publicKey),
        ]);
      } catch (err) {
        const decoded = decodeContractError(err, "oracle");
        pushToast({
          tone: "danger",
          title: "Attack injection failed",
          detail: decoded.friendly,
        });
      } finally {
        setBusyAction(null);
      }
    },
    [
      ensureWallet,
      activeSnapshot,
      selectedAsset,
      pushToast,
      recordSessionTx,
      refreshChainData,
      refreshWalletBalance,
    ]
  );

  const handleInjectCustom = useCallback(
    async (price8: bigint, ageOffsetSecs: number) => {
      const activeW = await ensureWallet();
      if (!activeW) return;
      setBusyAction("custom");
      try {
        const ts = Math.floor(Date.now() / 1000) - ageOffsetSecs;
        const res = await setLabOverrideOnChain(
          activeW,
          selectedAsset,
          price8,
          ts
        );
        recordSessionTx({
          label: `Custom ${selectedAsset} Lab Override`,
          status: "confirmed",
          txHash: res.hash,
          detail: `Price ${formatPrice8(price8, selectedAsset)}, offset −${Math.round(ageOffsetSecs / 60)}m.`,
        });
        pushToast({
          tone: "info",
          title: `Custom ${selectedAsset} override applied`,
          detail: `Secondary oracle now reports ${formatPrice8(price8, selectedAsset)}.`,
          txHash: res.hash,
        });
        await Promise.all([
          refreshChainData(),
          refreshWalletBalance(activeW.publicKey),
        ]);
      } catch (err) {
        const decoded = decodeContractError(err, "oracle");
        pushToast({
          tone: "danger",
          title: "Custom override failed",
          detail: decoded.friendly,
        });
      } finally {
        setBusyAction(null);
      }
    },
    [
      ensureWallet,
      selectedAsset,
      recordSessionTx,
      pushToast,
      refreshChainData,
      refreshWalletBalance,
    ]
  );

  const handleClearOverride = useCallback(async () => {
    const activeW = await ensureWallet();
    if (!activeW) return;
    setBusyAction("clear");
    try {
      const res = await clearLabOverrideOnChain(activeW, selectedAsset);
      recordSessionTx({
        label: `Clear ${selectedAsset} Lab Override`,
        status: "confirmed",
        txHash: res.hash,
        detail: "Reverted secondary-oracle back to Ed25519 signed price.",
      });
      pushToast({
        tone: "success",
        title: `${selectedAsset} Lab Override cleared`,
        detail: "Secondary Oracle restored to persistent Ed25519 storage.",
        txHash: res.hash,
      });
      await Promise.all([
        refreshChainData(),
        refreshWalletBalance(activeW.publicKey),
      ]);
    } catch (err) {
      const decoded = decodeContractError(err, "oracle");
      pushToast({
        tone: "danger",
        title: "Clear override failed",
        detail: decoded.friendly,
      });
    } finally {
      setBusyAction(null);
    }
  }, [
    ensureWallet,
    selectedAsset,
    recordSessionTx,
    pushToast,
    refreshChainData,
    refreshWalletBalance,
  ]);

  const handleSimulateGuardedPrice = useCallback(async () => {
    setBusyAction("simulate");
    try {
      const res = await simulateGuardedPrice(selectedAsset);
      const proof: SimulationProofResult = {
        asset: selectedAsset,
        ranAt: Math.floor(Date.now() / 1000),
        ...res,
      };
      setSimProof(proof);
      if (res.ok) {
        pushToast({
          tone: "success",
          title: `get_guarded_price("${selectedAsset}") PASSED`,
          detail: `Guarded median ${formatPrice8(res.price, selectedAsset)} · spread ${res.spreadBps} bps · ${res.freshCount} fresh feeds.`,
        });
      } else {
        recordSessionTx({
          label: `Circuit Proof: get_guarded_price("${selectedAsset}")`,
          status: "rejected",
          detail: res.friendly,
        });
        pushToast({
          tone: "danger",
          title: `Circuit Breaker Blocked (${res.name ?? "GuardError"})`,
          detail: res.friendly,
        });
      }
    } finally {
      setBusyAction(null);
    }
  }, [selectedAsset, pushToast, recordSessionTx]);

  const handlePlaceBet = useCallback(
    async (marketId: number, side: "Yes" | "No", amountStroops: bigint) => {
      const activeW = await ensureWallet();
      if (!activeW) return;
      const targetMarket = markets.find((m) => m.id === marketId);
      const marketAsset = (targetMarket?.asset === "BTC" ||
      targetMarket?.asset === "ETH"
        ? targetMarket.asset
        : "XLM") as SupportedAsset;

      setBusyAction("bet");
      try {
        const res = await placeBetOnChain(
          activeW,
          marketId,
          side,
          amountStroops
        );
        recordSessionTx({
          label: `Bet ${formatXlm(amountStroops, 1)} XLM ${side.toUpperCase()} on Market #${marketId}`,
          status: "confirmed",
          txHash: res.hash,
          detail: "Oracle quorum passed; XLM transferred into SAC escrow.",
        });
        pushToast({
          tone: "success",
          title: `Bet confirmed on Market #${marketId}`,
          detail: `${formatXlm(amountStroops, 2)} XLM staked on ${side.toUpperCase()}.`,
          txHash: res.hash,
        });
        await Promise.all([
          refreshChainData(),
          refreshWalletBalance(activeW.publicKey),
        ]);
      } catch (err) {
        const decoded = decodeContractError(err);
        recordSessionTx({
          label: `place_bet on Market #${marketId} (${side.toUpperCase()})`,
          status: "rejected",
          detail: decoded.friendly,
        });
        pushToast({
          tone: "danger",
          title: decoded.code
            ? `Blocked by Contract (Error #${decoded.code})`
            : "Bet submission failed",
          detail: decoded.friendly,
          actionLabel:
            decoded.code === 14 ? `Sync ${marketAsset} Feed Now` : undefined,
          onAction:
            decoded.code === 14
              ? () => void handleSyncMatchReflector(marketAsset)
              : undefined,
        });
      } finally {
        setBusyAction(null);
      }
    },
    [
      ensureWallet,
      markets,
      recordSessionTx,
      pushToast,
      refreshChainData,
      refreshWalletBalance,
      handleSyncMatchReflector,
    ]
  );

  const handleCreateMarket = useCallback(
    async (params: {
      asset: SupportedAsset;
      strikePrice8: bigint;
      lockTime: number;
      expiryTime: number;
      isAbove: boolean;
    }) => {
      const activeW = await ensureWallet();
      if (!activeW) return;
      setBusyAction("create");
      try {
        const res = await createMarketOnChain(activeW, params);
        const newId = res.returnValue ? Number(res.returnValue) : undefined;
        recordSessionTx({
          label: `Create Market${newId ? ` #${newId}` : ""} (${params.asset})`,
          status: "confirmed",
          txHash: res.hash,
          detail: `${params.asset} ${params.isAbove ? "≥" : "<"} ${formatPrice8(params.strikePrice8, params.asset)}.`,
        });
        pushToast({
          tone: "success",
          title: `Market${newId ? ` #${newId}` : ""} deployed on Protocol 30`,
          detail: `${params.asset}/USD ${params.isAbove ? "≥" : "<"} ${formatPrice8(params.strikePrice8, params.asset)}.`,
          txHash: res.hash,
        });
        setCreateModalOpen(false);
        await Promise.all([
          refreshChainData(),
          refreshWalletBalance(activeW.publicKey),
        ]);
        if (newId) setSelectedMarketId(newId);
      } catch (err) {
        const decoded = decodeContractError(err);
        pushToast({
          tone: "danger",
          title: "Market creation failed",
          detail: decoded.friendly,
        });
      } finally {
        setBusyAction(null);
      }
    },
    [
      ensureWallet,
      recordSessionTx,
      pushToast,
      refreshChainData,
      refreshWalletBalance,
    ]
  );

  const handleSettle = useCallback(
    async (marketId: number) => {
      const activeW = await ensureWallet();
      if (!activeW) return;
      setBusyAction("settle");
      try {
        const res = await settleMarketOnChain(activeW, marketId);
        recordSessionTx({
          label: `Settle Market #${marketId}`,
          status: "confirmed",
          txHash: res.hash,
          detail: "Finalized via oracle-guard::get_guarded_price.",
        });
        pushToast({
          tone: "success",
          title: `Market #${marketId} settled on-chain`,
          detail: "Winning positions can now claim XLM from escrow.",
          txHash: res.hash,
        });
        await Promise.all([
          refreshChainData(),
          refreshWalletBalance(activeW.publicKey),
        ]);
      } catch (err) {
        const decoded = decodeContractError(err);
        recordSessionTx({
          label: `settle Market #${marketId}`,
          status: "rejected",
          detail: decoded.friendly,
        });
        pushToast({
          tone: "danger",
          title: decoded.code
            ? `Settlement blocked (Error #${decoded.code})`
            : "Settlement failed",
          detail: decoded.friendly,
        });
      } finally {
        setBusyAction(null);
      }
    },
    [
      ensureWallet,
      recordSessionTx,
      pushToast,
      refreshChainData,
      refreshWalletBalance,
    ]
  );

  const handleEmergencyRefund = useCallback(
    async (marketId: number) => {
      const activeW = await ensureWallet();
      if (!activeW) return;
      setBusyAction("refund");
      try {
        const res = await triggerEmergencyRefundOnChain(activeW, marketId);
        recordSessionTx({
          label: `Emergency Refund Market #${marketId}`,
          status: "confirmed",
          txHash: res.hash,
          detail: "Grace period elapsed — market transitioned to 100% Refunded.",
        });
        pushToast({
          tone: "warning",
          title: `Emergency refund activated for Market #${marketId}`,
          detail: "All participants can now claim 100% principal back.",
          txHash: res.hash,
        });
        await Promise.all([
          refreshChainData(),
          refreshWalletBalance(activeW.publicKey),
        ]);
      } catch (err) {
        const decoded = decodeContractError(err);
        pushToast({
          tone: "danger",
          title: "Emergency refund rejected",
          detail: decoded.friendly,
        });
      } finally {
        setBusyAction(null);
      }
    },
    [
      ensureWallet,
      recordSessionTx,
      pushToast,
      refreshChainData,
      refreshWalletBalance,
    ]
  );

  const handleClaim = useCallback(
    async (marketId: number) => {
      const activeW = await ensureWallet();
      if (!activeW) return;
      setBusyAction("claim");
      try {
        const res = await claimPayoutOnChain(activeW, marketId);
        recordSessionTx({
          label: `Claim Payout Market #${marketId}`,
          status: "confirmed",
          txHash: res.hash,
          detail: "XLM transferred from contract escrow to bettor wallet.",
        });
        pushToast({
          tone: "success",
          title: `Payout claimed from Market #${marketId}`,
          detail: "XLM credited to your wallet via Native XLM SAC.",
          txHash: res.hash,
        });
        await Promise.all([
          refreshChainData(),
          refreshWalletBalance(activeW.publicKey),
        ]);
      } catch (err) {
        const decoded = decodeContractError(err);
        pushToast({
          tone: "danger",
          title: "Claim failed",
          detail: decoded.friendly,
        });
      } finally {
        setBusyAction(null);
      }
    },
    [
      ensureWallet,
      recordSessionTx,
      pushToast,
      refreshChainData,
      refreshWalletBalance,
    ]
  );

  const showTelemetryBar = activeTab === "markets" || activeTab === "chaos";

  return (
    <div className="flex min-h-screen flex-col">
      <Header
        activeTab={activeTab}
        onChangeTab={setActiveTab}
        ledgerSequence={ledgerSequence}
        wallet={wallet}
        xlmBalance={xlmBalance}
        walletBusy={walletBusy}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        onConnectFreighter={handleConnectFreighter}
        onConnectJudgeWallet={async () => {
          await handleConnectJudgeWallet();
        }}
        onRefillFriendbot={handleRefillFriendbot}
        onDisconnectWallet={handleDisconnect}
        circuitHealthy={activeSnapshot ? activeSnapshot.healthy : null}
      />

      <main className="mx-auto w-full max-w-7xl flex-1 space-y-6 px-4 py-6 sm:px-6">
        {rpcError ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-danger-border bg-danger-subtle px-4 py-3 text-xs text-danger-text">
            <span>
              <strong>Soroban RPC notice:</strong> {rpcError}
            </span>
            <button
              type="button"
              onClick={() => void refreshChainData()}
              className="font-semibold underline underline-offset-2"
            >
              Retry
            </button>
          </div>
        ) : null}

        {/* Operational Signature Telemetry Bar on Markets & Chaos Lab */}
        {showTelemetryBar ? (
          <OracleTelemetryBar
            asset={selectedAsset}
            onSelectAsset={setSelectedAsset}
            snapshot={activeSnapshot}
            secondaryMeta={activeSecondaryMeta}
            loading={loadingChain}
            onRefresh={() => void refreshChainData()}
            onOpenChaosLab={() => setActiveTab("chaos")}
            onQuickSyncFeed={() => void handleSyncMatchReflector(selectedAsset)}
            syncingFeed={busyAction === "sync"}
            walletConnected={wallet !== null}
          />
        ) : null}

        {/* Workspace Views */}
        {activeTab === "overview" ? (
          <OverviewView
            ledgerSequence={ledgerSequence}
            markets={markets}
            snapshotsByAsset={snapshotsByAsset}
            walletConnected={wallet !== null}
            onNavigate={setActiveTab}
            onConnectJudgeWallet={async () => {
              await handleConnectJudgeWallet();
            }}
            onQuickSyncXlm={async () => {
              await handleSyncMatchReflector("XLM");
            }}
            busyAction={busyAction}
          />
        ) : null}

        {activeTab === "markets" ? (
          <MarketsView
            markets={markets}
            selectedMarketId={selectedMarketId}
            onSelectMarket={(m) => {
              setSelectedMarketId(m.id);
              if (
                m.asset === "XLM" ||
                m.asset === "BTC" ||
                m.asset === "ETH"
              ) {
                setSelectedAsset(m.asset);
              }
            }}
            snapshotsByAsset={snapshotsByAsset}
            secondaryMetaByAsset={secondaryMetaByAsset}
            historyByAsset={historyByAsset}
            loadingChain={loadingChain}
            position={position}
            walletConnected={wallet !== null}
            busyAction={busyAction}
            nowSecs={nowSecs}
            onOpenCreateModal={() => setCreateModalOpen(true)}
            onPlaceBet={handlePlaceBet}
            onSettle={handleSettle}
            onEmergencyRefund={handleEmergencyRefund}
            onClaim={handleClaim}
            onConnectJudgeWallet={async () => {
              await handleConnectJudgeWallet();
            }}
            onSyncFeedForAsset={handleSyncMatchReflector}
            onOpenChaosLabForAsset={(sym) => {
              setSelectedAsset(sym);
              setActiveTab("chaos");
            }}
          />
        ) : null}

        {activeTab === "chaos" ? (
          <ChaosLabView
            asset={selectedAsset}
            onSelectAsset={setSelectedAsset}
            snapshot={activeSnapshot}
            secondaryMeta={activeSecondaryMeta}
            walletConnected={wallet !== null}
            busyAction={busyAction}
            simProof={simProof}
            onSyncMatchReflector={() => handleSyncMatchReflector(selectedAsset)}
            onInjectPreset={handleInjectPreset}
            onInjectCustom={handleInjectCustom}
            onClearOverride={handleClearOverride}
            onSimulateGuardedPrice={handleSimulateGuardedPrice}
            onConnectJudgeWallet={async () => {
              await handleConnectJudgeWallet();
            }}
          />
        ) : null}

        {activeTab === "proofs" ? <ProofsView sessionTxs={sessionTxs} /> : null}

        {activeTab === "docs" ? <DocsView onNavigate={setActiveTab} /> : null}
      </main>

      <footer className="mt-10 border-t border-separator bg-bg-surface">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4 py-4 text-xs text-text-muted sm:px-6">
          <span>
            OrbitGuard · Multi-Oracle Circuit-Breaker Prediction Market ·
            Stellar Hacks: Full Orbit
          </span>
          <div className="flex flex-wrap items-center gap-4 font-mono tabular">
            <button
              type="button"
              onClick={() => setActiveTab("docs")}
              className="text-accent-text hover:underline"
            >
              Whitepaper &amp; Roadmap
            </button>
            <span>
              Stellar Protocol 30 (Bell) · SEP-40 + SEP-41 · 0% Fee Testnet
            </span>
          </div>
        </div>
      </footer>

      <CreateMarketModal
        open={createModalOpen}
        onClose={() => setCreateModalOpen(false)}
        defaultAsset={selectedAsset}
        referencePrices={referencePrices}
        submitting={busyAction === "create"}
        walletConnected={wallet !== null}
        onCreate={handleCreateMarket}
      />

      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
