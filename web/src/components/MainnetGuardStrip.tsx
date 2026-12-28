"use client";

import { useEffect, useState } from "react";
import { ExternalLink, ShieldCheck } from "lucide-react";
import { MAINNET_GUARD } from "@/lib/contracts";
import { formatAge, formatPrice8 } from "@/lib/format";
import { type GuardSnapshot, inspectMainnetGuard } from "@/lib/soroban";

/**
 * Live Mainnet oracle-guard reading (read-only, 1 feed).
 * Honest label: guard only on mainnet; full 3-feed market is Testnet.
 */
export function MainnetGuardStrip() {
  const [snap, setSnap] = useState<GuardSnapshot | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      inspectMainnetGuard()
        .then((s) => {
          if (!cancelled) {
            setSnap(s);
            setFailed(false);
          }
        })
        .catch(() => {
          if (!cancelled) setFailed(true);
        });
    };
    load();
    const id = setInterval(load, 30_000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, []);

  const reading = snap?.readings[0] ?? null;
  const status = failed
    ? "Mainnet RPC unreachable"
    : !snap
      ? "Checking mainnet…"
      : snap.healthy
        ? `Healthy ${snap.freshCount}/${snap.totalFeeds}`
        : "Guard halted";

  return (
    <section
      aria-label="Mainnet oracle guard status"
      className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border border-border-subtle bg-bg-surface px-4 py-3 sm:px-6"
    >
      <span className="inline-flex items-center gap-2 text-sm font-semibold text-text-primary">
        <ShieldCheck
          size={16}
          strokeWidth={2}
          absoluteStrokeWidth
          className={snap?.healthy ? "text-success-solid" : "text-warning-solid"}
        />
        Mainnet Guard Live
      </span>
      <span className="font-mono text-xs text-text-secondary">
        {MAINNET_GUARD.contractId.slice(0, 8)}…{MAINNET_GUARD.contractId.slice(-4)}
      </span>
      <span
        aria-live="polite"
        className={
          snap?.healthy
            ? "text-sm font-semibold text-success-text"
            : "text-sm font-semibold text-warning-text"
        }
      >
        {status}
      </span>
      {snap && snap.medianPrice > 0n ? (
        <span className="text-sm text-text-secondary">
          XLM {formatPrice8(snap.medianPrice, "XLM")} via {MAINNET_GUARD.feedLabel}
          {reading ? ` · updated ${formatAge(reading.ageSecs)}` : ""}
        </span>
      ) : null}
      <span className="text-xs text-text-muted">
        Read-only guard on mainnet (1 feed) · full 3-feed market on Testnet
      </span>
      <a
        href={MAINNET_GUARD.explorerUrl}
        target="_blank"
        rel="noreferrer"
        className="ms-auto inline-flex items-center gap-1 text-sm font-semibold text-accent-text hover:underline"
      >
        Verify on stellar.expert
        <ExternalLink size={14} strokeWidth={2} absoluteStrokeWidth />
      </a>
    </section>
  );
}
