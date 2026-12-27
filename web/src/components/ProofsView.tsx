"use client";

import { useState } from "react";
import {
  Check,
  Copy,
  ExternalLink,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import {
  CONTRACT_REGISTRY,
  GUARD_PARAMS,
  STELLAR_CONFIG,
  VERIFIED_PROOF_TXS,
  explorerContractUrl,
  explorerTxUrl,
} from "@/lib/contracts";
import { truncateAddress } from "@/lib/format";
import replayReport from "@/data/replay-report.json";
import fuzzReport from "@/data/fuzz-math-10k.json";
import rustFuzzReport from "@/data/fuzz-report.json";
import stressReplay from "@/data/stress-replay-report.json";

const FEATURED_STRESS_SCENARIOS = new Set([
  "crash-50pct-over-2h",
  "crash-90pct-over-1h",
  "flash-crash-20pct-1tick-recover-60min",
  "depeg-one-venue-minus10pct-persistent",
  "spread-blowout-plusminus3pct",
  "crash-30pct-2h-plus-depeg-secondary-minus10pct",
]);

export interface SessionTxEntry {
  id: string;
  timestamp: number;
  label: string;
  status: "confirmed" | "rejected";
  txHash?: string;
  detail: string;
}

interface ProofsViewProps {
  sessionTxs: SessionTxEntry[];
}

export function ProofsView({ sessionTxs }: ProofsViewProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  function copyValue(value: string) {
    navigator.clipboard.writeText(value);
    setCopiedId(value);
    setTimeout(() => {
      setCopiedId((prev) => (prev === value ? null : prev));
    }, 1600);
  }

  return (
    <div className="space-y-8">
      {/* Live Session Transaction Log (when judge runs actions) */}
      {sessionTxs.length > 0 ? (
        <section className="surface-card rounded-2xl p-5 sm:p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 className="text-lg font-semibold leading-[1.25] tracking-[-0.01em] text-text-primary">
                Live session executions
              </h2>
              <p className="mt-1 text-sm leading-[1.5] text-text-secondary">
                Transactions and contract rejections captured during this
                browser session on Stellar Protocol 30 Testnet.
              </p>
            </div>
            <span className="rounded-full border border-accent-border bg-accent-subtle px-2.5 py-0.5 font-mono text-xs font-medium text-accent-text tabular">
              {sessionTxs.length} recorded
            </span>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-separator text-xs font-medium uppercase tracking-[0.05em] text-text-muted">
                  <th className="py-2.5 pr-4">Action</th>
                  <th className="py-2.5 pr-4">Outcome</th>
                  <th className="py-2.5 text-right">Proof</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-separator">
                {sessionTxs.map((tx) => (
                  <tr key={tx.id}>
                    <td className="py-3 pr-4 font-medium text-text-primary">
                      {tx.label}
                    </td>
                    <td className="py-3 pr-4 text-[0.8125rem] leading-[1.4] text-text-secondary">
                      <span
                        className={`mr-2 inline-flex items-center rounded-md px-1.5 py-0.5 font-mono text-xs font-medium ${
                          tx.status === "confirmed"
                            ? "bg-success-subtle text-success-text"
                            : "bg-danger-subtle text-danger-text"
                        }`}
                      >
                        {tx.status === "confirmed" ? "CONFIRMED" : "BLOCKED"}
                      </span>
                      <span className="break-words">{tx.detail}</span>
                    </td>
                    <td className="py-3 text-right font-mono text-xs">
                      {tx.txHash ? (
                        <a
                          href={explorerTxUrl(tx.txHash)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-accent-text underline underline-offset-2 hover:text-accent-solid"
                        >
                          <span>{truncateAddress(tx.txHash, 7, 6)}</span>
                          <ExternalLink
                            size={12}
                            strokeWidth={2}
                            absoluteStrokeWidth
                          />
                        </a>
                      ) : (
                        <span className="text-text-muted">On-chain revert</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {/* Contract Registry */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold leading-[1.2] tracking-[-0.015em] text-text-primary">
              Protocol 30 deployed contracts (V3.1)
            </h2>
            <p className="mt-1 max-w-[60ch] text-sm leading-[1.5] text-text-secondary">
              Four Bellmark V3.1 Soroban contracts deployed on Stellar Protocol{" "}
              {STELLAR_CONFIG.protocolVersion} ({STELLAR_CONFIG.protocolCodename}
              ) Testnet, integrated with Reflector SEP-40, RedStone MultiFeed,
              Native XLM SAC, and Testnet USDC SAC.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-text-secondary tabular">
            <span className="rounded-lg border border-border-subtle bg-bg-surface px-2.5 py-1">
              Quorum ≥ {GUARD_PARAMS.minQuorum}
            </span>
            <span className="rounded-lg border border-border-subtle bg-bg-surface px-2.5 py-1">
              Spread ≤ {GUARD_PARAMS.maxDeviationBps} bps
            </span>
            <span className="rounded-lg border border-border-subtle bg-bg-surface px-2.5 py-1">
              Staleness ≤ {GUARD_PARAMS.maxStalenessSecs}s
            </span>
            <span className="rounded-lg border border-border-subtle bg-bg-surface px-2.5 py-1">
              Jump ≤ {GUARD_PARAMS.maxJumpBps} bps
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {CONTRACT_REGISTRY.map((entry) => (
            <div
              key={entry.key}
              className="surface-card rounded-2xl p-5"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-mono text-base font-semibold text-text-primary">
                      {entry.name}
                    </h3>
                    <span
                      className={`rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap ${
                        entry.kind === "bellmark"
                          ? "bg-accent-subtle text-accent-text"
                          : "bg-bg-sunken text-text-secondary"
                      }`}
                    >
                      {entry.kind === "bellmark"
                        ? "Bellmark V3.1 WASM"
                        : "External Testnet"}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[0.8125rem] font-medium text-text-secondary">
                    {entry.role}
                  </p>
                </div>

                {entry.wasmBytes ? (
                  <span className="font-mono text-xs text-text-muted tabular whitespace-nowrap">
                    {(entry.wasmBytes / 1024).toFixed(1)} KB
                  </span>
                ) : null}
              </div>

              <p className="mt-3 text-sm leading-[1.5] text-text-secondary">
                {entry.summary}
              </p>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-subtle bg-bg-sunken px-3 py-2">
                <code className="min-w-0 break-all font-mono text-xs text-text-primary">
                  {entry.id}
                </code>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => copyValue(entry.id)}
                    className="pressable inline-flex items-center gap-1 rounded-md border border-border-default bg-bg-surface px-2 py-1 text-xs font-medium text-text-secondary hover:text-text-primary"
                  >
                    {copiedId === entry.id ? (
                      <Check
                        size={13}
                        strokeWidth={2}
                        absoluteStrokeWidth
                        className="text-success-solid"
                      />
                    ) : (
                      <Copy size={13} strokeWidth={1.75} absoluteStrokeWidth />
                    )}
                    <span>{copiedId === entry.id ? "Copied" : "Copy"}</span>
                  </button>
                  <a
                    href={explorerContractUrl(entry.id)}
                    target="_blank"
                    rel="noreferrer"
                    className="pressable inline-flex items-center gap-1 rounded-md border border-border-default bg-bg-surface px-2 py-1 text-xs font-medium text-accent-text hover:border-accent-border hover:bg-accent-subtle"
                  >
                    <span>Explorer</span>
                    <ExternalLink
                      size={12}
                      strokeWidth={2}
                      absoluteStrokeWidth
                    />
                  </a>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Stellar Registry Testnet Published Artifact */}
      <section className="surface-card rounded-2xl p-5 sm:p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-xl font-semibold leading-[1.2] tracking-[-0.015em] text-text-primary">
              Stellar Registry Testnet (reproducible build)
            </h2>
            <p className="mt-1 max-w-[68ch] text-sm leading-[1.5] text-text-secondary">
              <code className="font-mono text-xs text-text-primary">
                {GUARD_PARAMS.registryPackage}
              </code>{" "}
              published on-chain using{" "}
              <strong className="text-text-primary">
                rustc 1.100.1 + stellar-cli 30.1.0
              </strong>
              . WASM hash matches deployed <code className="font-mono text-xs">oracle-guard</code> byte-for-byte.
            </p>
          </div>
          <span className="rounded-md bg-success-subtle px-2.5 py-1 font-mono text-xs font-semibold text-success-text">
            BYTE-IDENTICAL ON-CHAIN
          </span>
        </div>
        <div className="mt-4 grid grid-cols-1 gap-3 font-mono text-xs sm:grid-cols-3">
          <div className="rounded-xl border border-border-subtle bg-bg-sunken px-3.5 py-2.5">
            <div className="font-sans text-[11px] text-text-muted">Package</div>
            <div className="mt-0.5 break-all font-semibold text-text-primary">
              {GUARD_PARAMS.registryPackage}
            </div>
          </div>
          <div className="rounded-xl border border-border-subtle bg-bg-sunken px-3.5 py-2.5">
            <div className="font-sans text-[11px] text-text-muted">WASM SHA-256 (17,868 B)</div>
            <div className="mt-0.5 font-semibold text-text-primary">
              {truncateAddress(GUARD_PARAMS.registryWasmHash, 10, 8)}
            </div>
          </div>
          <div className="rounded-xl border border-border-subtle bg-bg-sunken px-3.5 py-2.5">
            <div className="font-sans text-[11px] text-text-muted">Publish TX</div>
            <a
              href={explorerTxUrl(GUARD_PARAMS.registryPublishTx)}
              target="_blank"
              rel="noreferrer"
              className="mt-0.5 inline-flex items-center gap-1 font-semibold text-accent-text underline underline-offset-2 hover:text-accent-solid"
            >
              <span>{truncateAddress(GUARD_PARAMS.registryPublishTx, 8, 6)}</span>
              <ExternalLink size={12} />
            </a>
          </div>
        </div>
      </section>

      {/* Verified End-to-End Proof Transactions */}
      <section className="surface-card rounded-2xl p-5 sm:p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-xl font-semibold leading-[1.2] tracking-[-0.015em] text-text-primary">
              Verified on-chain proof ledger
            </h2>
            <p className="mt-1 max-w-[65ch] text-sm leading-[1.5] text-text-secondary">
              Recorded from{" "}
              <code className="font-mono text-xs text-text-primary">
                deployments/testnet.json
              </code>{" "}
              (V3) — RedStone per-feed staleness, CAP-87 ML-DSA-44 PQ submission,
              +15% outlier pruning, historical{" "}
              <code className="font-mono text-xs text-text-primary">
                expiry_time
              </code>{" "}
              settlement, claim, and funded open Markets #2–#4.
            </p>
          </div>
          <div className="text-right font-mono text-[11px] text-text-muted tabular">
            <div>Ed25519: {truncateAddress(GUARD_PARAMS.signerPubkeyHex, 6, 6)}</div>
            <div>ML-DSA-44 SHA256: {truncateAddress(GUARD_PARAMS.pqSignerPubkeySha256, 6, 6)}</div>
          </div>
        </div>

        <div className="mt-5 overflow-x-auto">
          <table className="w-full min-w-[700px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-separator text-xs font-medium uppercase tracking-[0.05em] text-text-muted">
                <th className="py-2.5 pr-4">Milestone</th>
                <th className="py-2.5 pr-4">Contract Call</th>
                <th className="py-2.5 pr-4">Verified Outcome</th>
                <th className="py-2.5 text-right">Transaction</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-separator">
              {VERIFIED_PROOF_TXS.map((row) => (
                <tr key={row.id} className="align-top">
                  <td className="py-3.5 pr-4 font-medium text-text-primary whitespace-nowrap">
                    <span className="inline-flex items-center gap-2">
                      {row.category === "attack" ? (
                        <ShieldAlert
                          size={15}
                          strokeWidth={2}
                          absoluteStrokeWidth
                          className="shrink-0 text-danger-solid"
                        />
                      ) : (
                        <ShieldCheck
                          size={15}
                          strokeWidth={2}
                          absoluteStrokeWidth
                          className="shrink-0 text-success-solid"
                        />
                      )}
                      <span>{row.step}</span>
                    </span>
                  </td>
                  <td className="py-3.5 pr-4 font-mono text-xs text-text-secondary">
                    {row.action}
                  </td>
                  <td className="py-3.5 pr-4 text-[0.8125rem] leading-[1.45] text-text-secondary">
                    {row.outcome}
                    {row.contractError ? (
                      <div className="mt-1.5 rounded-md border border-danger-border bg-danger-subtle px-2.5 py-1.5 font-mono text-xs text-danger-text">
                        {row.contractError}
                      </div>
                    ) : null}
                  </td>
                  <td className="py-3.5 text-right font-mono text-xs whitespace-nowrap">
                    {row.txHash ? (
                      <a
                        href={explorerTxUrl(row.txHash)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-accent-text underline underline-offset-2 hover:text-accent-solid"
                      >
                        <span>{truncateAddress(row.txHash, 7, 6)}</span>
                        <ExternalLink
                          size={12}
                          strokeWidth={2}
                          absoluteStrokeWidth
                        />
                      </a>
                    ) : (
                      <span className="rounded-md bg-danger-subtle px-2 py-0.5 text-danger-text">
                        Reverted #15
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Live Protocol 30 Interactive Checks Summary */}
      <section className="rounded-2xl border border-accent-border bg-accent-subtle px-5 py-4 text-xs text-accent-text">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-semibold text-text-primary">
            Live Zero-Gas Protocol 30 RPC Verifiers (in Chaos Lab)
          </div>
          <span className="font-mono text-[11px] font-semibold text-accent-text">
            No wallet required
          </span>
        </div>
        <p className="mt-1 leading-[1.5] text-text-secondary">
          Verify Bellmark V3&apos;s anchored{" "}
          <code className="font-mono text-text-primary">pq_signer()</code>{" "}
          (<strong className="text-text-primary">1,312-byte CAP-87 ML-DSA-44</strong>{" "}
          key SHA-256 checked in-browser), query{" "}
          <code className="font-mono text-text-primary">inspect_feeds_at</code>{" "}
          historical expiry snapshots, and trigger{" "}
          <code className="font-mono text-text-primary">GuardError #7</code>{" "}
          (FIX-2 future/zero timestamp rejection) directly from Stellar RPC.
        </p>
      </section>

      {/* 30-Day Empirical Replay Evidence Table */}
      <section className="surface-card rounded-2xl p-5 sm:p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-xl font-semibold leading-[1.2] tracking-[-0.015em] text-text-primary">
              30-day empirical multi-venue replay
            </h2>
            <p className="mt-1 max-w-[65ch] text-sm leading-[1.5] text-text-secondary">
              Reproducible replay of{" "}
              <strong>{replayReport.totals.alignedTicks.toLocaleString("en-US")}</strong>{" "}
              aligned hourly spot candles across Kraken, Coinbase, and Bitstamp (
              <code className="font-mono text-xs text-text-primary">
                {replayReport.reproduceCommand}
              </code>
              ).
            </p>
          </div>
          <span className="rounded-md bg-success-subtle px-2.5 py-1 font-mono text-xs font-semibold text-success-text">
            {replayReport.totals.naturalCircuitHalts} false halts / {replayReport.totals.adversarialSpoof3FeedPrunedHealthy} spoofed pruned
          </span>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[680px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-separator font-semibold uppercase tracking-[0.05em] text-text-muted">
                <th className="py-2.5 pr-4">Asset</th>
                <th className="py-2.5 pr-4">Aligned Ticks</th>
                <th className="py-2.5 pr-4">Spread (med / p95 / p99 / max)</th>
                <th className="py-2.5 pr-4">Max 1h Jump</th>
                <th className="py-2.5 pr-4">Natural Halts</th>
                <th className="py-2.5">+15% Spoof (3-feed / 2-feed)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-separator font-mono text-text-primary">
              {replayReport.assets.map((row) => (
                <tr key={row.asset}>
                  <td className="py-3 pr-4 font-semibold">{row.asset}/USD</td>
                  <td className="py-3 pr-4 tabular">
                    {row.alignedTicks} ({row.threeVenueTicks} 3-venue)
                  </td>
                  <td className="py-3 pr-4 tabular">
                    {row.spreadDistributionBps.median} / {row.spreadDistributionBps.p95} /{" "}
                    {row.spreadDistributionBps.p99} / {row.spreadDistributionBps.max} bps
                  </td>
                  <td className="py-3 pr-4 tabular">{row.maxJumpBps} bps</td>
                  <td className="py-3 pr-4 text-success-text tabular">
                    {row.naturalCircuitHalts}
                  </td>
                  <td className="py-3 tabular">
                    {row.adversarialSpoofPlus15Pct.threeFeedPrunedAndHealthy}/
                    {row.adversarialSpoofPlus15Pct.ticksTested} pruned ·{" "}
                    {row.adversarialSpoofPlus15Pct.twoFeedError5Halted}/
                    {row.adversarialSpoofPlus15Pct.ticksTested} halted #5
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 18-Scenario Extreme Stress Replay */}
      <section className="surface-card rounded-2xl p-5 sm:p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-xl font-semibold leading-[1.2] tracking-[-0.015em] text-text-primary">
              Extreme stress replay (18 adversarial scenarios)
            </h2>
            <p className="mt-1 max-w-[68ch] text-sm leading-[1.5] text-text-secondary">
              Crash, flash-crash, single-venue depeg, stale-feed, collusion, and
              spread-blowout simulations (
              <code className="font-mono text-xs text-text-primary">
                {stressReplay.reproduce}
              </code>
              ; 6 representative scenarios below).
            </p>
          </div>
          <span className="rounded-md bg-accent-subtle px-2.5 py-1 font-mono text-xs font-semibold text-accent-text">
            {stressReplay.scenarios.length} scenarios · 3 assets
          </span>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[660px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-separator font-semibold uppercase tracking-[0.05em] text-text-muted">
                <th className="py-2.5 pr-4">Scenario</th>
                <th className="py-2.5 pr-4">Condition</th>
                <th className="py-2.5 pr-4">Healthy / Halted</th>
                <th className="py-2.5 text-right">Pruned Ticks</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-separator font-mono text-text-primary">
              {stressReplay.scenarios
                .filter((s) => FEATURED_STRESS_SCENARIOS.has(s.name))
                .map((s) => (
                  <tr key={s.name}>
                    <td className="py-3 pr-4 text-accent-text whitespace-nowrap">
                      {s.name}
                    </td>
                    <td className="py-3 pr-4 font-sans text-[0.8125rem] text-text-secondary">
                      {s.description}
                    </td>
                    <td className="py-3 pr-4 tabular whitespace-nowrap">
                      {s.result.healthy} / {s.result.halted} (of {s.result.ticks})
                    </td>
                    <td className="py-3 text-right tabular whitespace-nowrap">
                      {s.result.ticksWithPruning}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Native Rust Proptest Fuzzing */}
      <section className="surface-card rounded-2xl p-5 sm:p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-xl font-semibold leading-[1.2] tracking-[-0.015em] text-text-primary">
              {rustFuzzReport.totals.cases.toLocaleString("en-US")}-case native Rust proptest fuzzing (Soroban host)
            </h2>
            <p className="mt-1 max-w-[68ch] text-sm leading-[1.5] text-text-secondary">
              Executed across all 4 V3.1 contracts with{" "}
              <code className="font-mono text-xs text-text-primary">
                proptest {rustFuzzReport.toolchain.proptest}
              </code>{" "}
              against the live Soroban test host (
              <code className="font-mono text-xs text-text-primary">
                evidence/fuzz-report.json
              </code>
              ).
            </p>
          </div>
          <span className="rounded-md bg-success-subtle px-2.5 py-1 font-mono text-xs font-semibold text-success-text tabular">
            {rustFuzzReport.totals.passed.toLocaleString("en-US")}/
            {rustFuzzReport.totals.cases.toLocaleString("en-US")} PASS
          </span>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[620px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-separator font-semibold uppercase tracking-[0.05em] text-text-muted">
                <th className="py-2.5 pr-4">Contract</th>
                <th className="py-2.5 pr-4">Property Suite</th>
                <th className="py-2.5 text-right">Result</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-separator font-mono text-text-primary">
              {rustFuzzReport.suites.map((suite) => (
                <tr key={suite.name}>
                  <td className="py-3 pr-4 text-accent-text whitespace-nowrap">
                    {suite.contract}
                  </td>
                  <td className="py-3 pr-4 font-sans text-[0.8125rem] text-text-secondary">
                    {suite.name}
                  </td>
                  <td className="py-3 text-right text-success-text tabular whitespace-nowrap">
                    {suite.passed.toLocaleString("en-US")}/
                    {suite.cases.toLocaleString("en-US")} PASS
                  </td>
                </tr>
              ))}
              <tr>
                <td className="py-3 pr-4 text-text-muted whitespace-nowrap">
                  CI mirror (Node)
                </td>
                <td className="py-3 pr-4 font-sans text-[0.8125rem] text-text-muted">
                  Deterministic BigInt mirror (<code className="font-mono text-xs">evidence/fuzz-math-10k.json</code>)
                </td>
                <td className="py-3 text-right text-success-text tabular whitespace-nowrap">
                  {fuzzReport.totals.passed.toLocaleString("en-US")}/
                  {fuzzReport.totals.cases.toLocaleString("en-US")} PASS
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs leading-[1.5] text-text-muted">
          <strong className="text-text-secondary">Audit status:</strong> External{" "}
          <code className="font-mono">gpt-6.3-astra</code> review (
          <code className="font-mono">BM-2612-005 @ 1df0e26</code>, 5 core Rust
          files) verified all 7 functional criteria{" "}
          <strong className="text-text-secondary">CLOSED</strong> (M1, M2,
          LOW-1/2/3, 50 bps fee-split, collateral_token) with{" "}
          <strong className="text-text-secondary">
            0 CRITICAL · 0 HIGH · 0 MEDIUM · 0 LOW
          </strong>{" "}
          (static functional scope; runtime adversarial scope noted in review).{" "}
          <strong className="text-text-secondary">52/52 workspace tests</strong>{" "}
          passing (<code className="font-mono">rustc 1.100.1</code>).
        </p>
      </section>
    </div>
  );
}
