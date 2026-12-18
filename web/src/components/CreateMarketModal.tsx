"use client";

import { useEffect, useRef, useState } from "react";
import { Plus, TrendingDown, TrendingUp, X, Zap } from "lucide-react";
import {
  GUARD_PARAMS,
  SUPPORTED_ASSETS,
  type SupportedAsset,
} from "@/lib/contracts";
import { formatPrice8, parsePriceTo8 } from "@/lib/format";

interface CreateMarketModalProps {
  open: boolean;
  onClose: () => void;
  defaultAsset: SupportedAsset;
  referencePrices: Partial<Record<SupportedAsset, bigint>>;
  nowSecs: number;
  submitting: boolean;
  walletConnected: boolean;
  onCreate: (params: {
    asset: SupportedAsset;
    strikePrice8: bigint;
    lockTime: number;
    expiryTime: number;
    isAbove: boolean;
  }) => Promise<void>;
}

const DURATION_PRESETS = [
  {
    id: "express-60s",
    label: "60s Express",
    note: "Locks in 35s, expires in 60s — fastest full demo",
    lockSecs: 35,
    expirySecs: 60,
    express: true,
  },
  {
    id: "demo-3m",
    label: "3m Demo",
    note: "Locks in 90s, expires in 3m",
    lockSecs: 90,
    expirySecs: 180,
    express: false,
  },
  {
    id: "15m",
    label: "15m",
    note: "Locks in 10m, expires in 15m",
    lockSecs: 600,
    expirySecs: 900,
    express: false,
  },
  {
    id: "1h",
    label: "1 Hour",
    note: "Locks in 45m, expires in 1h",
    lockSecs: 2700,
    expirySecs: 3600,
    express: false,
  },
  {
    id: "24h",
    label: "24 Hours",
    note: "Locks in 20h, expires in 24h",
    lockSecs: 72000,
    expirySecs: 86400,
    express: false,
  },
] as const;

export function CreateMarketModal({
  open,
  onClose,
  defaultAsset,
  referencePrices,
  nowSecs,
  submitting,
  walletConnected,
  onCreate,
}: CreateMarketModalProps) {
  const [asset, setAsset] = useState<SupportedAsset>(defaultAsset);
  const [isAbove, setIsAbove] = useState(true);
  const [strikeInput, setStrikeInput] = useState("");
  const [presetId, setPresetId] = useState<string>("express-60s");
  const [formError, setFormError] = useState<string | null>(null);
  const wasOpenRef = useRef(false);

  // Initialize form ONLY on false -> true modal open transition (never clobber user input on 15s polls)
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setAsset(defaultAsset);
      const ref = referencePrices[defaultAsset];
      if (ref && ref > 0n) {
        const decimals = defaultAsset === "XLM" ? 4 : 2;
        setStrikeInput((Number(ref) / 1e8).toFixed(decimals));
      } else {
        setStrikeInput("");
      }
      setFormError(null);
    }
    wasOpenRef.current = open;
  }, [open, defaultAsset, referencePrices]);

  function handleAssetChange(next: SupportedAsset) {
    setAsset(next);
    const ref = referencePrices[next];
    if (ref && ref > 0n) {
      const decimals = next === "XLM" ? 4 : 2;
      setStrikeInput((Number(ref) / 1e8).toFixed(decimals));
    }
  }

  if (!open) return null;

  const preset =
    DURATION_PRESETS.find((p) => p.id === presetId) ?? DURATION_PRESETS[0];
  const refPrice = referencePrices[asset];
  const graceMins = Math.round(GUARD_PARAMS.defaultGracePeriodSecs / 60);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    const strikePrice8 = parsePriceTo8(strikeInput);
    if (strikePrice8 <= 0n) {
      setFormError("Enter a valid positive USD strike price.");
      return;
    }
    // Use chain-synced timestamp (with safe floor against local clock)
    const baseNow = Math.max(nowSecs, Math.floor(Date.now() / 1000));
    await onCreate({
      asset,
      strikePrice8,
      lockTime: baseNow + preset.lockSecs,
      expiryTime: baseNow + preset.expirySecs,
      isAbove,
    });
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-market-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div
        className="modal-backdrop fixed inset-0"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="modal-surface relative z-10 max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-border-subtle bg-bg-surface p-6 shadow-[var(--shadow-raised)]">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2
              id="create-market-title"
              className="text-xl font-semibold leading-[1.2] tracking-[-0.015em] text-text-primary"
            >
              Create binary option market
            </h2>
            <p className="mt-1 text-sm leading-[1.5] text-text-secondary">
              Deploys a live pari-mutuel escrow on Protocol 30 settled strictly
              via{" "}
              <code className="font-mono text-xs text-text-primary">
                oracle-guard
              </code>
              .
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="pressable rounded-lg p-1.5 text-text-muted hover:bg-bg-sunken hover:text-text-primary"
          >
            <X size={18} strokeWidth={2} absoluteStrokeWidth />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-5">
          {/* Asset */}
          <div>
            <label className="block text-xs font-semibold uppercase tracking-[0.05em] text-text-secondary">
              Underlying asset
            </label>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {SUPPORTED_ASSETS.map((sym) => {
                const active = asset === sym;
                return (
                  <button
                    key={sym}
                    type="button"
                    onClick={() => handleAssetChange(sym)}
                    className={`pressable rounded-lg border px-3 py-2 font-mono text-sm font-semibold ${
                      active
                        ? "border-accent-solid bg-accent-subtle text-accent-text"
                        : "border-border-default bg-bg-surface text-text-secondary hover:border-border-strong hover:text-text-primary"
                    }`}
                  >
                    {sym}/USD
                  </button>
                );
              })}
            </div>
          </div>

          {/* Direction */}
          <div>
            <label className="block text-xs font-semibold uppercase tracking-[0.05em] text-text-secondary">
              YES winning condition at expiry
            </label>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setIsAbove(true)}
                className={`pressable flex items-center justify-center gap-2 rounded-lg border px-3 py-2.5 text-sm font-semibold ${
                  isAbove
                    ? "border-success-solid bg-success-subtle text-success-text"
                    : "border-border-default bg-bg-surface text-text-secondary hover:text-text-primary"
                }`}
              >
                <TrendingUp size={16} strokeWidth={2} absoluteStrokeWidth />
                <span>Price ≥ Strike</span>
              </button>
              <button
                type="button"
                onClick={() => setIsAbove(false)}
                className={`pressable flex items-center justify-center gap-2 rounded-lg border px-3 py-2.5 text-sm font-semibold ${
                  !isAbove
                    ? "border-danger-solid bg-danger-subtle text-danger-text"
                    : "border-border-default bg-bg-surface text-text-secondary hover:text-text-primary"
                }`}
              >
                <TrendingDown size={16} strokeWidth={2} absoluteStrokeWidth />
                <span>Price &lt; Strike</span>
              </button>
            </div>
          </div>

          {/* Strike price */}
          <div>
            <div className="flex items-baseline justify-between gap-2">
              <label
                htmlFor="strike-price-input"
                className="text-xs font-semibold uppercase tracking-[0.05em] text-text-secondary"
              >
                Strike price (USD)
              </label>
              {refPrice && refPrice > 0n ? (
                <button
                  type="button"
                  onClick={() => {
                    const decimals = asset === "XLM" ? 4 : 2;
                    setStrikeInput((Number(refPrice) / 1e8).toFixed(decimals));
                  }}
                  className="font-mono text-xs text-accent-text hover:underline tabular"
                >
                  Use live spot: {formatPrice8(refPrice, asset)}
                </button>
              ) : null}
            </div>
            <div className="relative mt-2">
              <span className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 font-mono text-sm text-text-muted">
                $
              </span>
              <input
                id="strike-price-input"
                type="text"
                inputMode="decimal"
                value={strikeInput}
                onChange={(e) => setStrikeInput(e.target.value)}
                placeholder={asset === "XLM" ? "0.1200" : "2500.00"}
                className="w-full rounded-lg border border-border-default bg-bg-surface py-2.5 pr-3.5 pl-7 font-mono text-base text-text-primary tabular placeholder:text-text-muted sm:text-sm"
              />
            </div>
          </div>

          {/* Expiry preset */}
          <div>
            <label className="block text-xs font-semibold uppercase tracking-[0.05em] text-text-secondary">
              Settlement schedule
            </label>
            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
              {DURATION_PRESETS.map((p) => {
                const active = p.id === presetId;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setPresetId(p.id)}
                    className={`pressable inline-flex items-center justify-center gap-1 rounded-lg border px-2.5 py-2 text-xs font-semibold ${
                      active
                        ? "border-accent-solid bg-accent-subtle text-accent-text"
                        : "border-border-default bg-bg-surface text-text-secondary hover:text-text-primary"
                    }`}
                  >
                    {p.express ? (
                      <Zap size={12} strokeWidth={2} absoluteStrokeWidth />
                    ) : null}
                    <span>{p.label}</span>
                  </button>
                );
              })}
            </div>
            <p className="mt-1.5 text-xs text-text-muted">
              {preset.note} · Emergency refund unlocks {graceMins}m after expiry
              only if oracle remains tripped.
            </p>
          </div>

          {formError ? (
            <p className="rounded-lg border border-danger-border bg-danger-subtle px-3 py-2 text-xs font-medium text-danger-text">
              {formError}
            </p>
          ) : null}

          <div className="flex items-center justify-end gap-2.5 border-t border-separator pt-4">
            <button
              type="button"
              onClick={onClose}
              className="pressable rounded-lg border border-border-default bg-bg-surface px-4 py-2 text-sm font-medium text-text-secondary hover:text-text-primary"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="pressable inline-flex items-center gap-2 rounded-lg bg-accent-solid ps-3.5 pe-4 py-2 text-sm font-semibold text-text-on-accent hover:bg-accent-solid-hover disabled:opacity-50"
            >
              <Plus size={16} strokeWidth={2} absoluteStrokeWidth />
              <span>
                {submitting
                  ? "Deploying on Testnet…"
                  : walletConnected
                    ? "Deploy Market"
                    : "Connect Judge Wallet & Deploy"}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
