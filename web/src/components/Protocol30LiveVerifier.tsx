"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Clock,
  ExternalLink,
  History,
  KeyRound,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import {
  type SupportedAsset,
  explorerTxUrl,
} from "@/lib/contracts";
import { formatAge, formatPrice8, truncateAddress } from "@/lib/format";
import {
  type GuardSnapshot,
  type PqSignerInfo,
  getRedstoneReading,
  getReflectorReading,
  getSecondaryPqSigner,
  getSecondaryReading,
  inspectFeedsAt,
  simulateGuardedPriceAt,
} from "@/lib/soroban";

interface Protocol30LiveVerifierProps {
  asset: SupportedAsset;
  snapshot: GuardSnapshot | null;
  nowSecs: number;
}

const PQ_SIGNER_TX =
  "16dcf966ad3f47c66ee0e81da1b6181dd7ea117824bec5fae14e4e9662ef5903";
const PQ_SUBMIT_TX =
  "02d3e26c52a15f92a5a43d0eec9e7ddd3c10563d91579b46b9661867d3aeee4a";

type HistoryCheckState =
  | { kind: "idle" }
  | { kind: "loading"; label: string }
  | { kind: "snapshot"; targetTs: number; snap: GuardSnapshot }
  | {
      kind: "blocked";
      label: string;
      targetTs: number;
      code?: number;
      name?: string;
      friendly: string;
      raw: string;
    }
  | { kind: "error"; message: string };

export function Protocol30LiveVerifier({
  asset,
  snapshot,
  nowSecs,
}: Protocol30LiveVerifierProps) {
  const [historyCheck, setHistoryCheck] = useState<HistoryCheckState>({
    kind: "idle",
  });
  const [pqInfo, setPqInfo] = useState<PqSignerInfo | null>(null);
  const [pqLoading, setPqLoading] = useState(false);
  const [pqError, setPqError] = useState<string | null>(null);

  const loadPqSigner = useCallback(async () => {
    setPqLoading(true);
    setPqError(null);
    try {
      const info = await getSecondaryPqSigner();
      setPqInfo(info);
    } catch (err) {
      setPqError(
        err instanceof Error ? err.message : "Failed to query pq_signer()"
      );
    } finally {
      setPqLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPqSigner();
  }, [loadPqSigner]);

  useEffect(() => {
    setHistoryCheck({ kind: "idle" });
  }, [asset]);

  const refTs = snapshot?.ledgerTimestamp || nowSecs;

  async function runHistoricalSnapshot() {
    const targetTs = Math.max(1, refTs - 900);
    setHistoryCheck({
      kind: "loading",
      label: `Querying inspect_feeds_at(${asset}, -15m)…`,
    });
    try {
      const snap = await inspectFeedsAt(asset, targetTs);
      setHistoryCheck({ kind: "snapshot", targetTs, snap });
    } catch (err) {
      setHistoryCheck({
        kind: "error",
        message:
          err instanceof Error
            ? err.message
            : "Historical snapshot RPC check failed",
      });
    }
  }

  async function runTimeTravelAttack(mode: "future" | "zero") {
    const targetTs = mode === "future" ? refTs + 3600 : 0;
    const label =
      mode === "future" ? "Future Timestamp (+1h)" : "Zero Timestamp (ts = 0)";
    setHistoryCheck({
      kind: "loading",
      label: `Simulating get_guarded_price_at(${asset}, ${targetTs})…`,
    });
    const res = await simulateGuardedPriceAt(asset, targetTs);
    if (res.ok) {
      setHistoryCheck({
        kind: "error",
        message: `Unexpectedly succeeded (${formatPrice8(res.price, asset)}).`,
      });
      return;
    }
    setHistoryCheck({
      kind: "blocked",
      label,
      targetTs,
      code: res.code,
      name: res.name,
      friendly: res.friendly,
      raw: res.raw,
    });
  }

  const liveReflector = getReflectorReading(snapshot);

  return (
    <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      {/* Panel A: Historical Settlement & Anti-Time-Travel Live RPC Lab */}
      <div className="surface-card flex flex-col justify-between rounded-2xl p-5">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <History
                size={17}
                strokeWidth={2}
                absoluteStrokeWidth
                className="text-accent-solid"
              />
              <h3 className="text-base font-semibold leading-[1.25] text-text-primary">
                Historical Settlement &amp; Anti-Time-Travel Lab
              </h3>
            </div>
            <span className="rounded-md bg-bg-sunken px-2 py-0.5 font-mono text-[11px] font-medium text-text-muted">
              0 gas · No wallet
            </span>
          </div>
          <p className="mt-1.5 text-xs leading-[1.55] text-text-secondary">
            Query <code className="font-mono text-text-primary">oracle-guard</code>{" "}
            directly on Protocol 30 Testnet RPC to verify historical expiry
            quorum (<code className="font-mono">inspect_feeds_at</code>) and{" "}
            <code className="font-mono">FIX-2</code> time-travel rejection (
            <code className="font-mono">GuardError #7</code>).
          </p>

          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={historyCheck.kind === "loading"}
              onClick={() => void runHistoricalSnapshot()}
              className="pressable inline-flex items-center gap-1.5 rounded-lg bg-accent-solid px-3 py-2 text-xs font-semibold text-text-on-accent hover:bg-accent-solid-hover disabled:opacity-50"
            >
              <Clock size={13} strokeWidth={2} absoluteStrokeWidth />
              <span>Verify 15m-Ago Historical Quorum</span>
            </button>
            <button
              type="button"
              disabled={historyCheck.kind === "loading"}
              onClick={() => void runTimeTravelAttack("future")}
              className="pressable inline-flex items-center gap-1.5 rounded-lg border border-danger-border bg-danger-subtle px-3 py-2 text-xs font-semibold text-danger-text hover:opacity-90 disabled:opacity-50"
            >
              <ShieldAlert size={13} strokeWidth={2} absoluteStrokeWidth />
              <span>Attack: Future Timestamp (+1h)</span>
            </button>
            <button
              type="button"
              disabled={historyCheck.kind === "loading"}
              onClick={() => void runTimeTravelAttack("zero")}
              className="pressable inline-flex items-center gap-1.5 rounded-lg border border-border-default bg-bg-surface px-3 py-2 text-xs font-semibold text-text-secondary hover:text-text-primary disabled:opacity-50"
            >
              <span>Attack: Zero Timestamp (ts = 0)</span>
            </button>
          </div>
        </div>

        <div className="mt-4 rounded-xl border border-border-subtle bg-bg-sunken p-3.5 text-xs">
          {historyCheck.kind === "idle" ? (
            <p className="font-mono text-[11px] text-text-muted">
              Click any live RPC probe above for {asset}/USD (ledger ts{" "}
              {refTs.toLocaleString("en-US")}).
            </p>
          ) : historyCheck.kind === "loading" ? (
            <div className="flex items-center gap-2 font-mono text-[11px] text-text-secondary">
              <RefreshCw size={13} className="motion-safe:animate-spin" />
              <span>{historyCheck.label}</span>
            </div>
          ) : historyCheck.kind === "snapshot" ? (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold text-success-text">
                  <ShieldCheck size={14} strokeWidth={2} absoluteStrokeWidth />
                  <span>
                    {historyCheck.snap.healthy ? "HEALTHY" : `ERROR #${historyCheck.snap.errorCode}`}{" "}
                    · {historyCheck.snap.freshCount}/{historyCheck.snap.totalFeeds} fresh ·{" "}
                    {historyCheck.snap.spreadBps} bps
                  </span>
                </span>
                <span className="font-mono text-[10px] text-text-muted tabular">
                  ts {historyCheck.targetTs} (−15m)
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 font-mono text-[11px]">
                <div className="rounded-lg border border-border-subtle bg-bg-surface px-2.5 py-1.5">
                  <div className="text-[10px] text-text-muted">Historical Median</div>
                  <div className="font-semibold text-text-primary tabular">
                    {historyCheck.snap.medianPrice > 0n
                      ? formatPrice8(historyCheck.snap.medianPrice, asset)
                      : "—"}
                  </div>
                </div>
                <div className="rounded-lg border border-border-subtle bg-bg-surface px-2.5 py-1.5">
                  <div className="text-[10px] text-text-muted">Current Spot Ref</div>
                  <div className="font-semibold text-text-primary tabular">
                    {snapshot && snapshot.medianPrice > 0n
                      ? formatPrice8(snapshot.medianPrice, asset)
                      : liveReflector && liveReflector.normalizedPrice > 0n
                        ? formatPrice8(liveReflector.normalizedPrice, asset)
                        : "—"}
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                {[
                  { label: "Reflector", r: getReflectorReading(historyCheck.snap) },
                  { label: "RedStone", r: getRedstoneReading(historyCheck.snap) },
                  { label: "Bellmark PQ", r: getSecondaryReading(historyCheck.snap) },
                ].map((f) => (
                  <div
                    key={f.label}
                    className="rounded-md border border-border-subtle bg-bg-surface px-2 py-1 font-mono text-[10px]"
                  >
                    <div className="flex items-center justify-between text-text-muted">
                      <span>{f.label}</span>
                      <span className={f.r?.isFresh ? "text-success-text" : "text-warning-text"}>
                        {f.r?.isFresh ? "FRESH" : "STALE"}
                      </span>
                    </div>
                    <div className="mt-0.5 font-semibold text-text-primary tabular">
                      {f.r && f.r.normalizedPrice > 0n
                        ? formatPrice8(f.r.normalizedPrice, asset)
                        : "—"}
                    </div>
                    <div className="text-[9.5px] text-text-muted tabular">
                      {f.r && f.r.timestamp > 0 ? `Δ${formatAge(f.r.ageSecs)}` : "none"}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : historyCheck.kind === "blocked" ? (
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] font-semibold text-danger-text">
                <ShieldAlert size={14} strokeWidth={2} absoluteStrokeWidth />
                <span>
                  BLOCKED · GuardError #{historyCheck.code ?? 7} (
                  {historyCheck.name ?? "InvalidTargetTimestamp"})
                </span>
              </div>
              <p className="text-[11px] leading-[1.45] text-text-secondary">
                {historyCheck.label} (target_ts={historyCheck.targetTs}) was
                rejected directly by the Protocol 30 Soroban host ({historyCheck.friendly}).
              </p>
              <div className="break-all rounded-md border border-danger-border bg-danger-subtle px-2.5 py-1.5 font-mono text-[10px] text-danger-text">
                {historyCheck.raw}
              </div>
            </div>
          ) : (
            <p className="font-mono text-[11px] text-danger-text">
              {historyCheck.message}
            </p>
          )}
        </div>
      </div>

      {/* Panel B: Live CAP-87 Post-Quantum Attestation Inspector */}
      <div className="surface-card flex flex-col justify-between rounded-2xl p-5">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <KeyRound
                size={17}
                strokeWidth={2}
                absoluteStrokeWidth
                className="text-accent-solid"
              />
              <h3 className="text-base font-semibold leading-[1.25] text-text-primary">
                CAP-87 Post-Quantum Key Inspector
              </h3>
            </div>
            <button
              type="button"
              onClick={() => void loadPqSigner()}
              disabled={pqLoading}
              aria-label="Refresh on-chain ML-DSA-44 signer key"
              className="pressable inline-flex items-center gap-1 rounded-lg border border-border-default bg-bg-surface px-2 py-1 font-mono text-[11px] font-medium text-text-secondary hover:text-text-primary disabled:opacity-50"
            >
              <RefreshCw
                size={12}
                className={pqLoading ? "motion-safe:animate-spin" : ""}
              />
              <span>Re-verify RPC</span>
            </button>
          </div>
          <p className="mt-1.5 text-xs leading-[1.55] text-text-secondary">
            Reads <code className="font-mono text-text-primary">secondary-oracle::pq_signer()</code>{" "}
            live from Testnet and computes its SHA-256 digest in your browser
            using Web Crypto to confirm the anchored FIPS 204 key.
          </p>

          <dl className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div className="rounded-xl border border-border-subtle bg-bg-sunken px-3 py-2.5">
              <dt className="text-[10px] font-semibold uppercase tracking-[0.05em] text-text-muted">
                Signature Standard
              </dt>
              <dd className="mt-0.5 font-mono text-xs font-semibold text-text-primary">
                CAP-87 ML-DSA-44
              </dd>
              <dd className="font-mono text-[10px] text-text-muted">
                NIST FIPS 204 Level 2
              </dd>
            </div>
            <div className="rounded-xl border border-border-subtle bg-bg-sunken px-3 py-2.5">
              <dt className="text-[10px] font-semibold uppercase tracking-[0.05em] text-text-muted">
                On-Chain Verifying Key
              </dt>
              <dd className="mt-0.5 font-mono text-xs font-semibold text-text-primary tabular">
                {pqInfo
                  ? pqInfo.configured
                    ? `${pqInfo.byteLength.toLocaleString("en-US")} bytes`
                    : "Not configured"
                  : pqLoading
                    ? "Reading RPC…"
                    : "—"}
              </dd>
              <dd className="font-mono text-[10px] text-text-muted">
                41× Ed25519 (32 bytes)
              </dd>
            </div>
            <div className="rounded-xl border border-border-subtle bg-bg-sunken px-3 py-2.5 sm:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <dt className="text-[10px] font-semibold uppercase tracking-[0.05em] text-text-muted">
                  Browser SHA-256 Digest vs Manifest
                </dt>
                {pqInfo?.matchesManifest ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-success-subtle px-2 py-0.5 font-mono text-[10px] font-semibold text-success-text">
                    <ShieldCheck size={11} strokeWidth={2} absoluteStrokeWidth />
                    <span>MATCHES MANIFEST</span>
                  </span>
                ) : pqInfo?.configured ? (
                  <span className="rounded-full bg-warning-subtle px-2 py-0.5 font-mono text-[10px] font-semibold text-warning-text">
                    CUSTOM / ROTATED
                  </span>
                ) : null}
              </div>
              <dd className="mt-1 break-all font-mono text-[11px] font-semibold text-text-primary">
                {pqInfo?.sha256Hex
                  ? truncateAddress(pqInfo.sha256Hex, 14, 12)
                  : pqError
                    ? pqError
                    : "Checking…"}
              </dd>
              {pqInfo?.hexPreview ? (
                <dd className="mt-0.5 font-mono text-[10px] text-text-muted">
                  Key bytes: {pqInfo.hexPreview} · Context: <code className="text-text-secondary">bellmark-v3-oracle</code> · Sig: 2,420 bytes
                </dd>
              ) : null}
            </div>
          </dl>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-separator pt-3 font-mono text-[11px]">
          <a
            href={explorerTxUrl(PQ_SIGNER_TX)}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 font-semibold text-accent-text underline underline-offset-2 hover:text-accent-solid"
          >
            <span>set_pq_signer TX ({truncateAddress(PQ_SIGNER_TX, 6, 4)})</span>
            <ExternalLink size={11} />
          </a>
          <a
            href={explorerTxUrl(PQ_SUBMIT_TX)}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 font-semibold text-accent-text underline underline-offset-2 hover:text-accent-solid"
          >
            <span>ML-DSA-44 submit TX ({truncateAddress(PQ_SUBMIT_TX, 6, 4)})</span>
            <ExternalLink size={11} />
          </a>
        </div>
      </div>
    </section>
  );
}
