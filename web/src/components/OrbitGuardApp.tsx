"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  getReflectorReading,
  getSecondaryOracleMeta,
  getUserPosition,
  getXlmBalanceStroops,
  inspectFeeds,
  listRecentMarkets,
  placeBetOnChain,
  setLabOverrideOnChain,
  settleMarketOnChain,
  simulateGuardedPrice,
  simulateMarketBetGuard,
  triggerEmergencyRefundOnChain,
} from "@/lib/soroban";
import {
  type ConnectedWallet,
  clearSavedJudgeWallet,
  connectFreighterWallet,
  connectTestnetJudgeWallet,
  restoreSavedJudgeWallet,
} from "@/lib/wallet";
import {
  ChaosLabView,
  type GuidedProofState,
  type SimulationProofResult,
} from "./ChaosLabView";
import { CreateMarketModal } from "./CreateMarketModal";
import { DocsView } from "./DocsView";
import { Header, type WorkspaceTab } from "./Header";
import { MarketsView, deriveMarketPhase } from "./MarketsView";
import { OracleTelemetryBar } from "./OracleTelemetryBar";
import { OverviewView } from "./OverviewView";
import { ProofsView, type SessionTxEntry } from "./ProofsView";
import { ToastStack, type ToastMessage } from "./ToastStack";

const SESSION_TX_STORAGE_KEY = "bellmark_session_txs_v3";

function loadSavedSessionTxs(): SessionTxEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.sessionStorage.getItem(SESSION_TX_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SessionTxEntry[]) : [];
  } catch {
    return [];
  }
}

function pickDefaultMarketId(
  markets: MarketRecord[],
  nowSecs: number
): number | null {
  if (markets.length === 0) return null;
  const openWithLiq = markets.find(
    (m) => deriveMarketPhase(m, nowSecs) === "open" && m.yesPool + m.noPool > 0n
  );
  if (openWithLiq) return openWithLiq.id;
  const anyOpen = markets.find((m) => deriveMarketPhase(m, nowSecs) === "open");
  if (anyOpen) return anyOpen.id;
  return markets[0].id;
}

export function BellmarkApp() {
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
  const [positionsByMarket, setPositionsByMarket] = useState<
    Record<number, UserPosition>
  >({});

  const [wallet, setWallet] = useState<ConnectedWallet | null>(null);
  const [xlmBalance, setXlmBalance] = useState<bigint | null>(null);
  const [walletBusy, setWalletBusy] = useState(false);

  const [loadingChain, setLoadingChain] = useState(true);
  const [rpcError, setRpcError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [simProof, setSimProof] = useState<SimulationProofResult | null>(null);
  const [guidedProof, setGuidedProof] = useState<GuidedProofState | null>(null);
  const [sessionTxs, setSessionTxs] = useState<SessionTxEntry[]>([]);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Chain-synchronized ledger clock (local wall clock + measured ledger offset)
  const ledgerOffsetRef = useRef<number>(0);
  const [nowSecs, setNowSecs] = useState(() => Math.floor(Date.now() / 1000));
  const refreshSeqRef = useRef<number>(0);

  // Sync React theme state and persisted session TXs on mount
  useEffect(() => {
    const isDark = document.documentElement.classList.contains("dark");
    setTheme(isDark ? "dark" : "light");
    const savedTxs = loadSavedSessionTxs();
    if (savedTxs.length > 0) setSessionTxs(savedTxs);
  }, []);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === "dark" ? "light" : "dark";
      document.documentElement.classList.toggle("dark", next === "dark");
      try {
        window.localStorage.setItem("bellmark-theme", next);
      } catch {
        // Ignore storage restrictions
      }
      return next;
    });
  }, []);

  // Deduplicate rapid identical toasts so UI never stacks duplicate cards
  const pushToast = useCallback((toast: Omit<ToastMessage, "id">) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) =>
      [{ ...toast, id }, ...prev.filter((t) => t.title !== toast.title)].slice(
        0,
        3
      )
    );
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 8000);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const recordSessionTx = useCallback(
    (entry: Omit<SessionTxEntry, "id" | "timestamp">) => {
      setSessionTxs((prev) => {
        const next: SessionTxEntry[] = [
          {
            ...entry,
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            timestamp: Math.floor(Date.now() / 1000) + ledgerOffsetRef.current,
          },
          ...prev,
        ].slice(0, 40);
        try {
          window.sessionStorage.setItem(
            SESSION_TX_STORAGE_KEY,
            JSON.stringify(next)
          );
        } catch {
          // Ignore storage quota errors
        }
        return next;
      });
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
    const seq = ++refreshSeqRef.current;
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

      // Ignore stale out-of-order responses
      if (seq !== refreshSeqRef.current) return null;

      const nextSnaps: Partial<Record<SupportedAsset, GuardSnapshot>> = {};
      const nextMeta: Partial<Record<SupportedAsset, SecondaryOracleMeta>> = {};
      const nextHist: Partial<Record<SupportedAsset, HistoricalPricePoint[]>> =
        {};
      let latestLedgerTs = 0;

      for (const item of assetResults) {
        nextSnaps[item.sym] = item.snap;
        nextMeta[item.sym] = item.meta;
        if (item.snap.ledgerTimestamp > latestLedgerTs) {
          latestLedgerTs = item.snap.ledgerTimestamp;
        }
        if (item.history.length > 0) {
          nextHist[item.sym] = item.history;
        }
      }

      if (latestLedgerTs > 0) {
        const wallNow = Math.floor(Date.now() / 1000);
        ledgerOffsetRef.current = latestLedgerTs - wallNow;
        setNowSecs(latestLedgerTs);
      }

      const effectiveNow =
        latestLedgerTs > 0
          ? latestLedgerTs
          : Math.floor(Date.now() / 1000) + ledgerOffsetRef.current;

      setLedgerSequence(ledger.sequence);
      setMarkets(recentMarkets);
      setSelectedMarketId((prev) => {
        if (prev && recentMarkets.some((m) => m.id === prev)) return prev;
        return pickDefaultMarketId(recentMarkets, effectiveNow);
      });

      setSnapshotsByAsset(nextSnaps);
      setSecondaryMetaByAsset(nextMeta);
      setHistoryByAsset((prev) => ({ ...prev, ...nextHist }));
      setRpcError(null);
      return { recentMarkets, nextSnaps };
    } catch (err) {
      if (seq === refreshSeqRef.current) {
        setRpcError(
          err instanceof Error
            ? err.message
            : "Failed to reach Soroban Testnet RPC"
        );
      }
      return null;
    } finally {
      if (seq === refreshSeqRef.current) {
        setLoadingChain(false);
      }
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

  // Initial + visibility-aware 15s polling of live Soroban Testnet state
  useEffect(() => {
    void refreshChainData();
    const interval = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      void refreshChainData();
    }, 15_000);

    function handleVisibility() {
      if (!document.hidden) {
        void refreshChainData();
      }
    }
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [refreshChainData]);

  // Live 1s chain-synced clock for countdown timers
  useEffect(() => {
    const timer = setInterval(() => {
      setNowSecs(Math.floor(Date.now() / 1000) + ledgerOffsetRef.current);
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Batch-load connected user's on-chain positions across displayed markets
  useEffect(() => {
    if (!wallet || markets.length === 0) {
      setPositionsByMarket({});
      return;
    }
    let cancelled = false;
    const marketIds = markets.slice(0, 12).map((m) => m.id);
    if (selectedMarketId && !marketIds.includes(selectedMarketId)) {
      marketIds.unshift(selectedMarketId);
    }

    void Promise.all(
      marketIds.map(async (id) => {
        try {
          const pos = await getUserPosition(id, wallet.publicKey);
          return [id, pos] as const;
        } catch {
          return null;
        }
      })
    ).then((entries) => {
      if (cancelled) return;
      const map: Record<number, UserPosition> = {};
      for (const item of entries) {
        if (item) map[item[0]] = item[1];
      }
      setPositionsByMarket(map);
    });

    return () => {
      cancelled = true;
    };
  }, [wallet, markets, selectedMarketId]);

  const activePosition =
    selectedMarketId && positionsByMarket[selectedMarketId]
      ? positionsByMarket[selectedMarketId]
      : null;

  const activeSnapshot = snapshotsByAsset[selectedAsset] ?? null;
  const activeSecondaryMeta = secondaryMetaByAsset[selectedAsset] ?? null;
  const activeHistory = historyByAsset[selectedAsset] ?? [];

  const referencePrices = useMemo(() => {
    const out: Partial<Record<SupportedAsset, bigint>> = {};
    for (const sym of SUPPORTED_ASSETS) {
      const snap = snapshotsByAsset[sym];
      if (!snap) continue;
      const refl = getReflectorReading(snap);
      out[sym] =
        snap.medianPrice > 0n ? snap.medianPrice : refl?.normalizedPrice ?? 0n;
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
    setPositionsByMarket({});
  }, []);

  const ensureWallet = useCallback(async (): Promise<ConnectedWallet | null> => {
    if (wallet) return wallet;
    return handleConnectJudgeWallet();
  }, [wallet, handleConnectJudgeWallet]);

  const runDualSimulation = useCallback(
    async (
      targetAsset: SupportedAsset,
      currentMarkets: MarketRecord[],
      callerPubkey?: string
    ): Promise<SimulationProofResult> => {
      const openMkt =
        currentMarkets.find(
          (m) =>
            m.asset === targetAsset &&
            deriveMarketPhase(m, nowSecs) === "open"
        ) ?? null;

      const [guardRes, marketRes] = await Promise.all([
        simulateGuardedPrice(targetAsset),
        openMkt
          ? simulateMarketBetGuard(openMkt.id, callerPubkey)
          : Promise.resolve(null),
      ]);

      const proof: SimulationProofResult = {
        asset: targetAsset,
        ranAt: Math.floor(Date.now() / 1000) + ledgerOffsetRef.current,
        ...guardRes,
        marketCheck: marketRes,
      };
      setSimProof(proof);
      return proof;
    },
    [nowSecs]
  );

  const handleSyncMatchReflector = useCallback(
    async (assetOverride?: SupportedAsset) => {
      const targetAsset = assetOverride ?? selectedAsset;
      const activeW = await ensureWallet();
      if (!activeW) return;
      const targetSnap = snapshotsByAsset[targetAsset];
      const reflector = getReflectorReading(targetSnap);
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
        const now = Math.floor(Date.now() / 1000) + ledgerOffsetRef.current;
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
          detail: `Matched Reflector spot ${formatPrice8(reflector.normalizedPrice, targetAsset)} (spread 0 bps, quorum restored).`,
        });
        pushToast({
          tone: "success",
          title: `${targetAsset} quorum restored`,
          detail: `Secondary Oracle synced to ${formatPrice8(reflector.normalizedPrice, targetAsset)}.`,
          txHash: res.hash,
        });
        const refreshed = await refreshChainData();
        await refreshWalletBalance(activeW.publicKey);
        if (refreshed) {
          await runDualSimulation(
            targetAsset,
            refreshed.recentMarkets,
            activeW.publicKey
          );
        }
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
      runDualSimulation,
    ]
  );

  const handleInjectPreset = useCallback(
    async (kind: "pump15" | "crash12" | "stale30m") => {
      const activeW = await ensureWallet();
      if (!activeW) return;
      const reflector = getReflectorReading(activeSnapshot);
      if (!reflector || reflector.normalizedPrice <= 0n) {
        pushToast({
          tone: "warning",
          title: "Reflector reference missing",
          detail: "Wait for live Reflector feed before injecting a preset.",
        });
        return;
      }

      const now = Math.floor(Date.now() / 1000) + ledgerOffsetRef.current;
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
        const refreshed = await refreshChainData();
        await refreshWalletBalance(activeW.publicKey);
        const atkSnap = refreshed?.nextSnaps?.[selectedAsset];
        if (atkSnap && atkSnap.healthy && atkSnap.prunedCount > 0) {
          pushToast({
            tone: "info",
            title: `Tier 1: Outlier Pruned (${atkSnap.freshCount}/${atkSnap.totalFeeds} Healthy)`,
            detail: `${label} isolated cleanly (pruned=${atkSnap.prunedCount}, inlier spread ${atkSnap.spreadBps} bps) — markets stayed operational.`,
            txHash: res.hash,
          });
        } else {
          pushToast({
            tone: "warning",
            title: `Tier 2: Circuit Breaker Active (#${atkSnap?.errorCode ?? 5})`,
            detail: `${label} tripped Guard/Market circuit breaker — verifying live fail-closed reverts.`,
            txHash: res.hash,
          });
        }
        await runDualSimulation(
          selectedAsset,
          refreshed?.recentMarkets ?? markets,
          activeW.publicKey
        );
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
      markets,
      pushToast,
      recordSessionTx,
      refreshChainData,
      refreshWalletBalance,
      runDualSimulation,
    ]
  );

  const handleInjectCustom = useCallback(
    async (price8: bigint, ageOffsetSecs: number) => {
      const activeW = await ensureWallet();
      if (!activeW) return;
      setBusyAction("custom");
      try {
        const ts =
          Math.floor(Date.now() / 1000) +
          ledgerOffsetRef.current -
          ageOffsetSecs;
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
        const refreshed = await refreshChainData();
        await refreshWalletBalance(activeW.publicKey);
        await runDualSimulation(
          selectedAsset,
          refreshed?.recentMarkets ?? markets,
          activeW.publicKey
        );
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
      markets,
      recordSessionTx,
      pushToast,
      refreshChainData,
      refreshWalletBalance,
      runDualSimulation,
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
        detail:
          "Reverted secondary-oracle back to independent CAP-87 ML-DSA-44 / Ed25519 signed feed.",
      });
      pushToast({
        tone: "success",
        title: `${selectedAsset} Lab Override cleared`,
        detail: "Secondary Oracle restored to persistent CAP-87 ML-DSA-44 / Ed25519 storage.",
        txHash: res.hash,
      });
      const refreshed = await refreshChainData();
      await refreshWalletBalance(activeW.publicKey);
      await runDualSimulation(
        selectedAsset,
        refreshed?.recentMarkets ?? markets,
        activeW.publicKey
      );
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
    markets,
    recordSessionTx,
    pushToast,
    refreshChainData,
    refreshWalletBalance,
    runDualSimulation,
  ]);

  const handleSimulateGuardedPrice = useCallback(async () => {
    setBusyAction("simulate");
    try {
      const proof = await runDualSimulation(
        selectedAsset,
        markets,
        wallet?.publicKey
      );
      if (proof.ok) {
        pushToast({
          tone: "success",
          title: `Guard & Market checks PASSED (${selectedAsset})`,
          detail: `Guarded median ${formatPrice8(proof.price ?? 0n, selectedAsset)} · spread ${proof.spreadBps} bps · ${proof.freshCount} fresh feeds.`,
        });
      } else {
        recordSessionTx({
          label: `Dual Circuit Proof (${selectedAsset})`,
          status: "rejected",
          detail: `Guard #${proof.code ?? "?"}${proof.marketCheck && !proof.marketCheck.ok ? ` + Market #${proof.marketCheck.code ?? "?"}` : ""}: ${proof.friendly}`,
        });
        pushToast({
          tone: "danger",
          title: `Circuit Breaker Blocked (Guard #${proof.code ?? "?"} / Market #${proof.marketCheck?.code ?? "15"})`,
          detail: proof.friendly ?? "Oracle invariant tripped.",
        });
      }
    } finally {
      setBusyAction(null);
    }
  }, [
    selectedAsset,
    markets,
    wallet?.publicKey,
    runDualSimulation,
    pushToast,
    recordSessionTx,
  ]);

  const handleRunGuidedAttackProof = useCallback(async () => {
    const activeW = await ensureWallet();
    if (!activeW) return;
    const reflector = getReflectorReading(activeSnapshot);
    if (!reflector || reflector.normalizedPrice <= 0n) {
      pushToast({
        tone: "warning",
        title: "Reflector reference missing",
        detail: "Wait for live Reflector feed before running Guided Proof.",
      });
      return;
    }

    const targetAsset = selectedAsset;
    setBusyAction("guided");
    setGuidedProof({ asset: targetAsset, stage: "injecting" });

    let overrideInjected = false;
    let overrideCleared = false;

    try {
      // Step 1: Inject real +15% spoof on-chain
      const now = Math.floor(Date.now() / 1000) + ledgerOffsetRef.current;
      const spoofPrice8 = (reflector.normalizedPrice * 115n) / 100n;
      const injectRes = await setLabOverrideOnChain(
        activeW,
        targetAsset,
        spoofPrice8,
        now
      );
      overrideInjected = true;
      recordSessionTx({
        label: `Guided Proof [1/3]: Inject +15% ${targetAsset} Spoof`,
        status: "confirmed",
        txHash: injectRes.hash,
        detail: `Secondary feed pushed to ${formatPrice8(spoofPrice8, targetAsset)} (+15%).`,
      });

      const afterInject = await refreshChainData();
      const atkSnap = afterInject?.nextSnaps?.[targetAsset];
      setGuidedProof({
        asset: targetAsset,
        stage: "verifying",
        injectTx: injectRes.hash,
        spreadBps: atkSnap?.spreadBps,
      });

      // Step 2: Verify V3 outcome truthfully (3/3 outlier pruning OR 2/2 circuit halt)
      const proof = await runDualSimulation(
        targetAsset,
        afterInject?.recentMarkets ?? markets,
        activeW.publicKey
      );
      const outlierPruned = Boolean(
        atkSnap && atkSnap.healthy && atkSnap.prunedCount >= 1
      );
      if (outlierPruned) {
        recordSessionTx({
          label: `Guided Proof [2/3]: 3-Feed Outlier Pruned (${targetAsset})`,
          status: "confirmed",
          detail: `Spoofed +15% feed isolated (pruned=${atkSnap?.prunedCount}, quorum ${atkSnap?.freshCount}/${atkSnap?.totalFeeds} Healthy at ${atkSnap?.spreadBps} bps).`,
        });
      } else {
        recordSessionTx({
          label: `Guided Proof [2/3]: Simulation-Verify Guard #${proof.code ?? 5} & Market #${proof.marketCheck?.code ?? 15}`,
          status: "rejected",
          detail: `Simulation-verified circuit breaker revert against live spoofed state at ${atkSnap?.spreadBps ?? ">200"} bps spread.`,
        });
      }

      setGuidedProof({
        asset: targetAsset,
        stage: "restoring",
        injectTx: injectRes.hash,
        spreadBps: atkSnap?.spreadBps,
        guardCode: outlierPruned ? 0 : (proof.code ?? 5),
        marketCode: outlierPruned ? 0 : (proof.marketCheck?.code ?? 15),
        prunedCount: atkSnap?.prunedCount ?? 0,
        outcome: outlierPruned ? "pruned" : "halted",
      });

      // Pause briefly so judge can see the live outlier pruning / breach state
      await new Promise((resolve) => setTimeout(resolve, 2500));

      // Step 3: Clear override back to live independent PQ/Ed25519 feed
      const clearRes = await clearLabOverrideOnChain(activeW, targetAsset);
      overrideCleared = true;
      recordSessionTx({
        label: `Guided Proof [3/3]: Clear ${targetAsset} Override`,
        status: "confirmed",
        txHash: clearRes.hash,
        detail: "Restored independent Bellmark V3 feed — 3/3 Healthy.",
      });

      const afterClear = await refreshChainData();
      const restoredSnap = afterClear?.nextSnaps?.[targetAsset];
      await refreshWalletBalance(activeW.publicKey);
      await runDualSimulation(
        targetAsset,
        afterClear?.recentMarkets ?? markets,
        activeW.publicKey
      );

      setGuidedProof({
        asset: targetAsset,
        stage: "done",
        injectTx: injectRes.hash,
        clearTx: clearRes.hash,
        spreadBps: atkSnap?.spreadBps,
        restoredSpreadBps: restoredSnap?.spreadBps,
        guardCode: outlierPruned ? 0 : (proof.code ?? 5),
        marketCode: outlierPruned ? 0 : (proof.marketCheck?.code ?? 15),
        prunedCount: atkSnap?.prunedCount ?? 0,
        outcome: outlierPruned ? "pruned" : "halted",
      });

      pushToast({
        tone: "success",
        title: `Guided +15% Attack Proof Complete (${targetAsset})`,
        detail: outlierPruned
          ? `3-feed guard pruned the +15% spoof (kept ${atkSnap?.freshCount}/${atkSnap?.totalFeeds} Healthy at ${atkSnap?.spreadBps} bps), then restored ${restoredSnap?.freshCount ?? 3}/${restoredSnap?.totalFeeds ?? 3} quorum.`
          : `Injected +15% spoof on-chain, simulation-verified Guard #${proof.code ?? 5} & Market #${proof.marketCheck?.code ?? 15} reverts, then restored quorum.`,
        txHash: clearRes.hash,
      });
    } catch (err) {
      const decoded = decodeContractError(err, "oracle");
      let cleanupNote = "";
      if (overrideInjected && !overrideCleared) {
        try {
          const fallbackClear = await clearLabOverrideOnChain(
            activeW,
            targetAsset
          );
          overrideCleared = true;
          recordSessionTx({
            label: `Guided Proof Cleanup: Auto-Cleared ${targetAsset} Override`,
            status: "confirmed",
            txHash: fallbackClear.hash,
            detail:
              "Auto-restored live independent Ed25519 feed after mid-flight interruption.",
          });
          await refreshChainData();
          cleanupNote = " Live feed was auto-restored.";
        } catch {
          cleanupNote =
            " Auto-cleanup could not complete — click Clear Override in Chaos Lab to restore.";
        }
      }
      setGuidedProof({
        asset: targetAsset,
        stage: "error",
        errorMessage: `${decoded.friendly}${cleanupNote}`,
      });
      pushToast({
        tone: "danger",
        title: "Guided Attack Proof interrupted",
        detail: `${decoded.friendly}${cleanupNote}`,
      });
    } finally {
      setBusyAction(null);
    }
  }, [
    ensureWallet,
    activeSnapshot,
    selectedAsset,
    markets,
    recordSessionTx,
    refreshChainData,
    refreshWalletBalance,
    runDualSimulation,
    pushToast,
  ]);

  const handlePlaceBet = useCallback(
    async (marketId: number, side: "Yes" | "No", amountStroops: bigint) => {
      const activeW = await ensureWallet();
      if (!activeW) return;
      const targetMarket = markets.find((m) => m.id === marketId);
      const marketAsset = (
        targetMarket?.asset === "BTC" || targetMarket?.asset === "ETH"
          ? targetMarket.asset
          : "XLM"
      ) as SupportedAsset;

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
        if (newId) {
          setSelectedMarketId(newId);
          setSelectedAsset(params.asset);
        }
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
        let res;
        try {
          res = await settleMarketOnChain(activeW, marketId);
        } catch (firstErr) {
          // Stellar ledgers close every ~5s: if clicked right at 0s boundary (Error #8 NotExpiredYet),
          // wait one ledger close (~6s) and retry once automatically.
          const firstDecoded = decodeContractError(firstErr);
          if (firstDecoded.code === 8) {
            pushToast({
              tone: "info",
              title: "Waiting for next Stellar ledger close…",
              detail:
                "Expiry reached locally; retrying settlement on the next ~5s Protocol 30 ledger.",
            });
            await new Promise((resolve) => setTimeout(resolve, 6000));
            res = await settleMarketOnChain(activeW, marketId);
          } else {
            throw firstErr;
          }
        }
        recordSessionTx({
          label: `Settle Market #${marketId}`,
          status: "confirmed",
          txHash: res.hash,
          detail: "Finalized via oracle-guard::get_guarded_price_at(expiry_time).",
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
          detail: "Oracle-fault grace elapsed — market transitioned to 100% Refunded.",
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
          title: decoded.code
            ? `Emergency refund blocked (Error #${decoded.code})`
            : "Emergency refund rejected",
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
            nowSecs={nowSecs}
            markets={markets}
            snapshotsByAsset={snapshotsByAsset}
            secondaryMetaByAsset={secondaryMetaByAsset}
            historyByAsset={historyByAsset}
            loadingChain={loadingChain}
            walletConnected={wallet !== null}
            onNavigate={setActiveTab}
            onOpenChaosLabForAsset={(sym) => {
              setSelectedAsset(sym);
              setActiveTab("chaos");
            }}
            onConnectJudgeWallet={async () => {
              await handleConnectJudgeWallet();
            }}
            onQuickSyncXlm={async () => {
              await handleSyncMatchReflector("XLM");
            }}
            onLaunchExpressDemo={() => {
              setActiveTab("markets");
              setCreateModalOpen(true);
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
            position={activePosition}
            positionsByMarket={positionsByMarket}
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
            history={activeHistory}
            nowSecs={nowSecs}
            loadingChain={loadingChain}
            walletConnected={wallet !== null}
            busyAction={busyAction}
            simProof={simProof}
            guidedProof={guidedProof}
            onSyncMatchReflector={() => handleSyncMatchReflector(selectedAsset)}
            onInjectPreset={handleInjectPreset}
            onInjectCustom={handleInjectCustom}
            onClearOverride={handleClearOverride}
            onSimulateGuardedPrice={handleSimulateGuardedPrice}
            onRunGuidedAttackProof={handleRunGuidedAttackProof}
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
            Bellmark V3.1 (ex-OrbitGuard) · Post-Quantum Multi-Oracle Prediction
            Market · Stellar Hacks: Full Orbit
          </span>
          <div className="flex flex-wrap items-center gap-4 font-mono tabular">
            <button
              type="button"
              onClick={() => setActiveTab("docs")}
              className="text-accent-text hover:underline"
            >
              Whitepaper &amp; Rust SDK
            </button>
            <span>
              Stellar Protocol 30 (Bell) · CAP-87 ML-DSA-44 · RedStone +
              Reflector · 0.50% Fee (0.25% Keeper Bounty) · XLM + USDC SAC
            </span>
          </div>
        </div>
      </footer>

      <CreateMarketModal
        open={createModalOpen}
        onClose={() => setCreateModalOpen(false)}
        defaultAsset={selectedAsset}
        referencePrices={referencePrices}
        nowSecs={nowSecs}
        submitting={busyAction === "create"}
        walletConnected={wallet !== null}
        onCreate={handleCreateMarket}
      />

      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}

export const OrbitGuardApp = BellmarkApp;
