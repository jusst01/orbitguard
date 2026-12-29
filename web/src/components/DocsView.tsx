"use client";

import { useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  Code2,
  Compass,
  Copy,
  Cpu,
  Lock,
  RefreshCw,
  ShieldCheck,
  Wrench,
} from "lucide-react";
import {
  CONTRACTS,
  GUARD_PARAMS,
  SUPPORTED_ASSETS,
  type SupportedAsset,
} from "@/lib/contracts";
import { formatPrice8, truncateAddress } from "@/lib/format";
import { simulateGuardedPrice } from "@/lib/soroban";
import type { WorkspaceTab } from "./Header";

interface DocsViewProps {
  onNavigate: (tab: WorkspaceTab) => void;
}

const TOC_ITEMS = [
  { id: "positioning", label: "1. Positioning & 3-Feed Stack" },
  { id: "sdk", label: "2. 5-Line Soroban SDK" },
  { id: "architecture", label: "3. Contract Math & V3 Hardening" },
  { id: "error-codes", label: "4. Error Codes (#4–#8, #14–#17)" },
  { id: "continuity", label: "5. Continuity & Sustainability" },
  { id: "limitations", label: "6. Honest Gaps & Trade-offs" },
  { id: "roadmap", label: "7. Post-Hackathon Roadmap" },
];

const RUST_SDK_SNIPPET = `use sep40::OracleGuardClient;
let guard = OracleGuardClient::new(&env, &guard_address);
let snap = guard.inspect_feeds(&Symbol::new(&env, "XLM"))?; // non-reverting telemetry
if !snap.healthy { return Err(Error::OracleUnhealthy); }
let price = guard.get_guarded_price(&Symbol::new(&env, "XLM"))?; // reverts if breaker trips`;

export function DocsView({ onNavigate }: DocsViewProps) {
  const [copiedSdk, setCopiedSdk] = useState(false);
  const [sdkAsset, setSdkAsset] = useState<SupportedAsset>("XLM");
  const [sdkLoading, setSdkLoading] = useState(false);
  const [sdkResult, setSdkResult] = useState<Awaited<
    ReturnType<typeof simulateGuardedPrice>
  > | null>(null);

  function handleCopySdk() {
    navigator.clipboard.writeText(RUST_SDK_SNIPPET);
    setCopiedSdk(true);
    setTimeout(() => setCopiedSdk(false), 1800);
  }

  async function handleSimulateSdk() {
    setSdkLoading(true);
    try {
      const res = await simulateGuardedPrice(sdkAsset);
      setSdkResult(res);
    } finally {
      setSdkLoading(false);
    }
  }

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
      {/* Sticky Left Table of Contents */}
      <aside className="surface-card rounded-2xl p-5 lg:sticky lg:top-20 lg:col-span-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-text-primary">
          <BookOpen
            size={16}
            strokeWidth={2}
            absoluteStrokeWidth
            className="text-accent-solid"
          />
          <span>Bellmark Whitepaper</span>
        </div>
        <p className="mt-1 font-mono text-[11px] text-text-muted">
          v3.0 · Stellar Protocol 30 (&ldquo;Bell&rdquo;)
        </p>

        <nav aria-label="Whitepaper sections" className="mt-4 space-y-1">
          {TOC_ITEMS.map((item) => (
            <a
              key={item.id}
              href={`#${item.id}`}
              className="block rounded-lg px-2.5 py-1.5 text-xs font-medium text-text-secondary hover:bg-bg-sunken hover:text-text-primary"
            >
              {item.label}
            </a>
          ))}
        </nav>

        <div className="mt-5 space-y-2 border-t border-separator pt-4">
          <button
            type="button"
            onClick={() => onNavigate("markets")}
            className="pressable inline-flex w-full items-center justify-between rounded-lg bg-accent-solid px-3 py-2 text-xs font-semibold text-text-on-accent hover:bg-accent-solid-hover"
          >
            <span>Open Live Markets</span>
            <ArrowRight size={13} strokeWidth={2} absoluteStrokeWidth />
          </button>
          <button
            type="button"
            onClick={() => onNavigate("chaos")}
            className="pressable inline-flex w-full items-center justify-between rounded-lg border border-border-default bg-bg-surface px-3 py-2 text-xs font-semibold text-text-primary hover:bg-bg-sunken"
          >
            <span>Test Attack Lab</span>
            <ArrowRight size={13} strokeWidth={2} absoluteStrokeWidth />
          </button>
        </div>
      </aside>

      {/* Main Whitepaper Editorial Column */}
      <article className="surface-card min-w-0 space-y-10 rounded-2xl p-6 sm:p-8 lg:col-span-9">
        <header className="border-b border-separator pb-6">
          <h1 className="text-2xl font-semibold leading-[1.15] tracking-[-0.02em] text-text-primary sm:text-3xl">
            Bellmark V3 Technical Whitepaper, Rust SDK &amp; Roadmap
          </h1>
          <p className="mt-2.5 max-w-[68ch] text-sm leading-[1.6] text-text-secondary">
            Complete architecture for Bellmark (ex-OrbitGuard): reusable 3-feed{" "}
            <code className="font-mono text-xs text-text-primary">
              oracle-guard
            </code>{" "}
            across Reflector, RedStone MultiFeed SEP-40 Adapter, and native{" "}
            <strong>CAP-87 ML-DSA-44</strong> post-quantum attestation, plus
            historical{" "}
            <code className="font-mono text-xs text-text-primary">
              expiry_time
            </code>{" "}
            settlement and empirical 30-day multi-venue replay.
          </p>
        </header>

        {/* Section 1: Positioning + 3-Layer Stack */}
        <section id="positioning" className="scroll-mt-24 space-y-4">
          <div className="flex items-center gap-2 text-text-primary">
            <Compass
              size={18}
              strokeWidth={2}
              absoluteStrokeWidth
              className="text-accent-solid"
            />
            <h2 className="text-xl font-semibold tracking-[-0.015em]">
              1. Positioning &amp; Where Bellmark Sits on Stellar
            </h2>
          </div>
          <p className="max-w-[68ch] text-sm leading-[1.65] text-text-secondary">
            Bellmark occupies two complementary layers in the Stellar DeFi
            stack: a flagship{" "}
            <strong className="text-text-primary">
              zero-dispute, zero-LP binary micro-options venue
            </strong>{" "}
            solving Polymarket/UMA dispute risk, scam-wick liquidations, and
            0DTE/AMM-LP complexity — and a reusable 3-feed multi-oracle
            circuit-breaker primitive any Soroban protocol can call in 5 lines
            of Rust.
          </p>

          {/* 3-Layer Vertical Stack Flow */}
          <div className="space-y-2 rounded-2xl border border-border-subtle bg-bg-sunken p-4">
            <div className="rounded-xl border border-border-subtle bg-bg-surface p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-text-primary">
                  Layer 1 · Three Independent SEP-40 Price Feeds
                </span>
                <span className="font-mono text-[11px] text-text-muted">
                  Multi-provider + CAP-87 PQ
                </span>
              </div>
              <div className="mt-2 grid grid-cols-1 gap-2 font-mono text-[11px] sm:grid-cols-3">
                <div className="rounded-lg border border-border-subtle bg-bg-sunken px-2.5 py-1.5">
                  <div className="font-semibold text-text-primary">
                    Reflector External SEP-40
                  </div>
                  <div className="text-text-muted">
                    {truncateAddress(CONTRACTS.reflectorOracle, 5, 4)} · 14 dec
                  </div>
                </div>
                <div className="rounded-lg border border-border-subtle bg-bg-sunken px-2.5 py-1.5">
                  <div className="font-semibold text-text-primary">
                    RedStone SEP-40 Adapter
                  </div>
                  <div className="text-text-muted">
                    {truncateAddress(CONTRACTS.redstoneAdapter, 5, 4)} · 8 dec · 86.4ks
                  </div>
                </div>
                <div className="rounded-lg border border-border-subtle bg-bg-sunken px-2.5 py-1.5">
                  <div className="font-semibold text-text-primary">
                    Secondary CAP-87 ML-DSA-44
                  </div>
                  <div className="text-text-muted">
                    {truncateAddress(CONTRACTS.secondaryOracle, 5, 4)} · 8 dec · PQ
                  </div>
                </div>
              </div>
            </div>

            <div className="flex justify-center text-text-muted">
              <ArrowDown size={15} strokeWidth={2} absoluteStrokeWidth />
            </div>

            <div className="rounded-xl border border-accent-border bg-accent-subtle p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent-text">
                  <ShieldCheck size={14} strokeWidth={2} absoluteStrokeWidth />
                  <span>Layer 2 · oracle-guard Circuit Breaker (Reusable)</span>
                </span>
                <span className="font-mono text-[11px] text-accent-text">
                  {truncateAddress(CONTRACTS.oracleGuard, 5, 4)}
                </span>
              </div>
              <p className="mt-1.5 text-xs leading-[1.45] text-text-secondary">
                Fault-tolerant SEP-40 reads (<code className="font-mono">try_lastprice</code>),
                overflow-safe median normalized to{" "}
                <code className="font-mono">10⁸</code>, outlier pruning on ≥3
                feeds, quorum ≥ 2 fresh within each feed's own window (Reflector + Secondary ≤900s fast feeds; RedStone push oracle ≤86,400s heartbeat), spread ≤ 200 bps, jump ≤ 10%.
              </p>
            </div>

            <div className="flex justify-center text-text-muted">
              <ArrowDown size={15} strokeWidth={2} absoluteStrokeWidth />
            </div>

            <div className="rounded-xl border border-success-border bg-success-subtle p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-success-text">
                  <Lock size={14} strokeWidth={2} absoluteStrokeWidth />
                  <span>Layer 3 · prediction-market (Native XLM SAC)</span>
                </span>
                <span className="font-mono text-[11px] text-success-text">
                  {truncateAddress(CONTRACTS.predictionMarket, 5, 4)}
                </span>
              </div>
              <p className="mt-1.5 text-xs leading-[1.45] text-text-secondary">
                Pre-bet &amp; settlement oracle gate, CEI token escrow (0.1 XLM
                min stake), 1-sided 100% auto-refund, and oracle-fault-gated
                1,800s emergency escape hatch.
              </p>
            </div>
          </div>
        </section>

        {/* Section 2: Reusable 5-Line Composable Rust SDK */}
        <section
          id="sdk"
          className="scroll-mt-24 space-y-4 border-t border-separator pt-8"
        >
          <div className="flex items-center gap-2 text-text-primary">
            <Code2
              size={18}
              strokeWidth={2}
              absoluteStrokeWidth
              className="text-accent-solid"
            />
            <h2 className="text-xl font-semibold tracking-[-0.015em]">
              2. Plug Into <code className="font-mono text-lg">oracle-guard</code>{" "}
              in 5 Lines of Rust
            </h2>
          </div>
          <p className="max-w-[68ch] text-sm leading-[1.65] text-text-secondary">
            Any Stellar lending protocol, perpetual DEX, vault, or RWA product
            can inherit Bellmark’s multi-oracle circuit breaker immediately by
            importing our{" "}
            <code className="font-mono text-xs text-text-primary">sep40</code>{" "}
            client trait and pointing at{" "}
            <code className="font-mono text-xs text-text-primary">
              {truncateAddress(CONTRACTS.oracleGuard, 6, 6)}
            </code>
            :
          </p>

          <div className="rounded-xl border border-border-subtle bg-bg-rail p-4 text-text-inverse">
            <div className="mb-2.5 flex items-center justify-between gap-2 border-b border-white/10 pb-2">
              <span className="font-mono text-[11px] text-text-inverse-muted">
                contracts/your-protocol/src/lib.rs · Soroban SDK v30
              </span>
              <button
                type="button"
                onClick={handleCopySdk}
                className="pressable inline-flex items-center gap-1 rounded-md bg-white/10 px-2.5 py-1 font-mono text-[11px] font-medium text-text-inverse hover:bg-white/20"
              >
                {copiedSdk ? (
                  <Check size={12} strokeWidth={2} className="text-success-solid" />
                ) : (
                  <Copy size={12} strokeWidth={2} />
                )}
                <span>{copiedSdk ? "Copied" : "Copy Rust"}</span>
              </button>
            </div>
            <pre className="overflow-x-auto font-mono text-xs leading-[1.65] text-text-inverse">
              <code>{RUST_SDK_SNIPPET}</code>
            </pre>
          </div>

          {/* Live Return Simulator */}
          <div className="rounded-xl border border-border-subtle bg-bg-sunken p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-text-primary">
                  Test Live Protocol 30 Return (
                  <code className="font-mono">get_guarded_price</code>)
                </div>
                <p className="mt-0.5 text-[11px] text-text-muted">
                  Zero gas, no wallet required — calls{" "}
                  <code className="font-mono">oracle-guard</code> directly on
                  Stellar Testnet RPC.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-lg border border-border-subtle bg-bg-surface p-0.5">
                  {SUPPORTED_ASSETS.map((sym) => {
                    const active = sym === sdkAsset;
                    return (
                      <button
                        key={sym}
                        type="button"
                        onClick={() => {
                          setSdkAsset(sym);
                          setSdkResult(null);
                        }}
                        className={`pressable rounded-md px-2.5 py-1 font-mono text-[11px] font-semibold ${
                          active
                            ? "bg-accent-subtle text-accent-text"
                            : "text-text-secondary hover:text-text-primary"
                        }`}
                      >
                        {sym}
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  disabled={sdkLoading}
                  onClick={() => void handleSimulateSdk()}
                  className="pressable inline-flex items-center gap-1.5 rounded-lg bg-accent-solid px-3 py-1.5 text-xs font-semibold text-text-on-accent hover:bg-accent-solid-hover disabled:opacity-50"
                >
                  <RefreshCw
                    size={12}
                    strokeWidth={2}
                    className={sdkLoading ? "motion-safe:animate-spin" : ""}
                  />
                  <span>
                    {sdkLoading ? "Calling RPC…" : "Simulate Live Return"}
                  </span>
                </button>
              </div>
            </div>

            {sdkResult ? (
              <div
                className={`mt-3 overflow-x-auto rounded-lg border px-3 py-2.5 font-mono text-[11px] ${
                  sdkResult.ok
                    ? "border-success-border bg-success-subtle text-success-text"
                    : "border-danger-border bg-danger-subtle text-danger-text"
                }`}
              >
                {sdkResult.ok
                  ? `GuardedPrice { price: ${sdkResult.price.toString()} (${formatPrice8(sdkResult.price, sdkAsset)}), spread_bps: ${sdkResult.spreadBps}, fresh_count: ${sdkResult.freshCount}, timestamp: ${sdkResult.timestamp} }`
                  : `Err(GuardError #${sdkResult.code ?? "?"}: ${sdkResult.name ?? "Unknown"}) — ${sdkResult.friendly}`}
              </div>
            ) : (
              <p className="mt-3 font-mono text-[11px] text-text-muted">
                Select an asset and click &ldquo;Simulate Live Return&rdquo; to
                inspect the exact on-chain struct.
              </p>
            )}
          </div>
        </section>

        {/* Section 3: Architecture & Math */}
        <section
          id="architecture"
          className="scroll-mt-24 space-y-4 border-t border-separator pt-8"
        >
          <div className="flex items-center gap-2 text-text-primary">
            <Cpu
              size={18}
              strokeWidth={2}
              absoluteStrokeWidth
              className="text-accent-solid"
            />
            <h2 className="text-xl font-semibold tracking-[-0.015em]">
              3. Contract Math &amp; V3 Security Hardening
            </h2>
          </div>

          <p className="max-w-[68ch] text-sm leading-[1.65] text-text-secondary">
            Bellmark V3.1 is verified by{" "}
            <strong className="text-text-primary">
              52 Rust unit, security regression &amp; property tests
            </strong>{" "}
            plus{" "}
            <strong className="text-text-primary">
              29,000 native Rust proptest cases
            </strong>{" "}
            across all 4 contracts — covering CAP-87 ML-DSA-44, RedStone 512-entry
            checkpoint ring (M1), U256 <code className="font-mono">mul_div</code>{" "}
            claim math (M2), 50 bps keeper/treasury fee split, and anti-griefing refunds:
          </p>

          <div className="overflow-x-auto rounded-xl border border-border-subtle bg-bg-sunken p-4 font-mono text-xs leading-[1.7] text-text-primary">
            <div className="text-text-muted">
              // 4 On-Chain Circuit-Breaker Invariants (oracle-guard V3)
            </div>
            <div>1. Positivity:  price_i &gt; 0 &amp;&amp; timestamp_i &gt; 0</div>
            <div>
              2. Quorum+Age:  count(ledger_ts.saturating_sub(ts_i) &lt;={" "}
              {GUARD_PARAMS.maxStalenessSecs}s) &gt;= {GUARD_PARAMS.minQuorum}
            </div>
            <div>
              3. Spread Gate: checked_mul(max_p - min_p, 10_000) / median_p &lt;={" "}
              {GUARD_PARAMS.maxDeviationBps} bps (2.00%)
            </div>
            <div>
              4. Jump Guard:  |median_p - last_accepted_p| * 10_000 /
              last_accepted_p &lt;= {GUARD_PARAMS.maxJumpBps} bps (10%, updated
              on accepted get_guarded_price)
            </div>
            <div className="mt-2 text-text-muted">
              // Pari-Mutuel Settlement Math (V3.1: 0.50% fee · 0.25% keeper bounty · 0.25% treasury)
            </div>
            <div>
              distributable = total_pool - fee; payout = U256::mul_div(user_stake, distributable, winning_pool)
            </div>
            <div>
              if yes_pool == 0 || no_pool == 0 =&gt; status = Refunded (100%
              principal return, 0% fee)
            </div>
            <div>
              storage TTLs: instance &amp; persistent keys auto-extended to 30
              days (518,400 ledgers) on every write
            </div>
          </div>
        </section>

        {/* Section 4: Error Codes */}
        <section
          id="error-codes"
          className="scroll-mt-24 space-y-3 border-t border-separator pt-8"
        >
          <div className="flex items-center gap-2 text-text-primary">
            <ShieldCheck
              size={18}
              strokeWidth={2}
              absoluteStrokeWidth
              className="text-success-solid"
            />
            <h2 className="text-xl font-semibold tracking-[-0.015em]">
              4. Deterministic Fail-Closed Errors (
              <code className="font-mono text-lg">#14–#17</code>)
            </h2>
          </div>
          <p className="max-w-[68ch] text-sm leading-[1.65] text-text-secondary">
            Bellmark is intentionally{" "}
            <strong className="text-text-primary">fail-closed</strong>. Rather
            than silently degrading to a single oracle when a feed drops out or
            diverges, every invariant violation produces a typed Soroban error:
          </p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[540px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-separator font-semibold uppercase tracking-[0.05em] text-text-muted">
                  <th className="py-2 pr-4">Error Code</th>
                  <th className="py-2 pr-4">Trigger Condition</th>
                  <th className="py-2">Meaning &amp; Recovery</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-separator text-text-secondary">
                <tr>
                  <td className="py-3 pr-4 font-mono font-semibold text-warning-text whitespace-nowrap">
                    Guard #4 / Market #14
                  </td>
                  <td className="py-3 pr-4">
                    Fewer than 2 fresh SEP-40 feeds within their per-feed windows (900s fast feeds / 86,400s RedStone push)
                  </td>
                  <td className="py-3">
                    <strong className="text-text-primary">
                      Fail-closed quorum protection.
                    </strong>{" "}
                    Our 24/7 Kraken/Coinbase/Bitstamp Ed25519 relayer refreshes
                    every 8 minutes to keep all 3 feeds healthy; if paused or
                    tested via Stale +30m, use 1-Click Sync or Clear Override.
                  </td>
                </tr>
                <tr>
                  <td className="py-3 pr-4 font-mono font-semibold text-danger-text whitespace-nowrap">
                    Guard #5 / Market #15
                  </td>
                  <td className="py-3 pr-4">
                    Cross-feed spread &gt; 200 bps (2.00%)
                  </td>
                  <td className="py-3">
                    <strong className="text-text-primary">
                      Active manipulation blocked.
                    </strong>{" "}
                    Proves a spoofed oracle cannot corrupt betting or
                    settlement. Clears immediately once feeds converge within
                    ≤200 bps.
                  </td>
                </tr>
                <tr>
                  <td className="py-3 pr-4 font-mono font-semibold text-danger-text whitespace-nowrap">
                    Guard #6 / Market #16
                  </td>
                  <td className="py-3 pr-4">
                    Median jumped &gt; 1,000 bps (10%) vs last accepted price
                  </td>
                  <td className="py-3">
                    Halts flash-crash or coordinated spike execution within the
                    900s intra-window jump horizon.
                  </td>
                </tr>
                <tr>
                  <td className="py-3 pr-4 font-mono font-semibold text-accent-text whitespace-nowrap">
                    Guard #7 / Oracle #7–#8 (V3)
                  </td>
                  <td className="py-3 pr-4">
                    Invalid historical <code className="font-mono">target_ts</code>{" "}
                    (<code className="font-mono">0</code> or{" "}
                    <code className="font-mono">&gt; ledger_ts</code>) or
                    non-monotonic oracle timestamp
                  </td>
                  <td className="py-3">
                    <strong className="text-text-primary">
                      Time-travel &amp; history-skew protection.
                    </strong>{" "}
                    FIX-2 blocks future/zero historical expiry lookups, while
                    FIX-1 enforces strictly monotonic timestamps in the
                    64-snapshot ring buffer.
                  </td>
                </tr>
                <tr>
                  <td className="py-3 pr-4 font-mono font-semibold text-accent-text whitespace-nowrap">
                    Market #17 (V3)
                  </td>
                  <td className="py-3 pr-4">
                    <code className="font-mono">trigger_emergency_refund</code>{" "}
                    called while Oracle Guard is healthy
                  </td>
                  <td className="py-3">
                    <strong className="text-text-primary">
                      Winner anti-griefing shield.
                    </strong>{" "}
                    Prevents losing bettors from cancelling a valid settled
                    outcome after the 1,800s grace window — callers must run{" "}
                    <code className="font-mono">settle()</code> whenever feeds
                    are healthy.
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        {/* Section 5: Market Continuity & Settlement Sustainability */}
        <section
          id="continuity"
          className="scroll-mt-24 space-y-4 border-t border-separator pt-8"
        >
          <div className="flex items-center gap-2 text-text-primary">
            <RefreshCw
              size={18}
              strokeWidth={2}
              absoluteStrokeWidth
              className="text-accent-solid"
            />
            <h2 className="text-xl font-semibold tracking-[-0.015em]">
              5. Market Settlement, Continuity &amp; Economic Sustainability
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
            <div className="rounded-xl border border-border-subtle bg-bg-sunken p-4">
              <h3 className="text-sm font-semibold text-text-primary">
                Hybrid PQ + Ed25519 Relayer (Live Now)
              </h3>
              <p className="mt-1.5 text-xs leading-[1.55] text-text-secondary">
                Our independent relayer pulls live USD prices from{" "}
                <strong className="text-text-primary">
                  Kraken, Coinbase, and Bitstamp
                </strong>
                , computes their median, and supports native Protocol 30{" "}
                <strong className="text-text-primary">
                  CAP-87 ML-DSA-44
                </strong>{" "}
                post-quantum signatures alongside Ed25519 — sharing one
                monotonic nonce &amp; strictly monotonic timestamp ring buffer.
              </p>
            </div>

            <div className="rounded-xl border border-border-subtle bg-bg-sunken p-4">
              <h3 className="text-sm font-semibold text-text-primary">
                Permissionless Settlement &amp; Live 50 bps Fee Split
              </h3>
              <p className="mt-1.5 text-xs leading-[1.55] text-text-secondary">
                <code className="font-mono">settle(keeper, market_id)</code> has
                zero admin gate and runs live in V3.1 with a configurable{" "}
                <strong className="text-text-primary">50 bps fee</strong> (hard-cap
                200 bps): <strong className="text-text-primary">25 bps</strong>{" "}
                paid immediately to the settlement keeper +{" "}
                <strong className="text-text-primary">25 bps</strong> to protocol
                treasury (0% on 1-sided refunds).
              </p>
            </div>

            <div className="rounded-xl border border-border-subtle bg-bg-sunken p-4">
              <h3 className="text-sm font-semibold text-text-primary">
                Zero-Dispute vs. UMA/Polymarket &amp; Zero-LP Micro-Options
              </h3>
              <p className="mt-1.5 text-xs leading-[1.55] text-text-secondary">
                No whale-vote resolution disputes, no IV/theta crush, and no
                toxic-flow AMM LP losses — ideal for Stellar FX (EUR/JPY), crypto,
                and RWA spreads powered by per-market XLM &amp; USDC SAC
                collateral.
              </p>
            </div>

            <div className="rounded-xl border border-border-subtle bg-bg-sunken p-4">
              <h3 className="text-sm font-semibold text-text-primary">
                Zero-Operator Escape Hatch Guarantee
              </h3>
              <p className="mt-1.5 text-xs leading-[1.55] text-text-secondary">
                If all operators vanish and oracles stay tripped past{" "}
                <code className="font-mono">expiry_time + 1,800s</code> (2×
                staleness window),{" "}
                <code className="font-mono">trigger_emergency_refund</code>{" "}
                unlocks permissionlessly so every bettor recovers 100%
                principal.
              </p>
            </div>
          </div>
        </section>

        {/* Section 6: Honest Limitations & Exact Code Semantics */}
        <section
          id="limitations"
          className="scroll-mt-24 space-y-3 border-t border-separator pt-8"
        >
          <div className="flex items-center gap-2 text-text-primary">
            <Wrench
              size={18}
              strokeWidth={2}
              absoluteStrokeWidth
              className="text-warning-solid"
            />
            <h2 className="text-xl font-semibold tracking-[-0.015em]">
              6. Honest Engineering Audit: Current Trade-Offs &amp; Mainnet Path
            </h2>
          </div>

          <ul className="max-w-[68ch] space-y-2.5 text-sm leading-[1.55] text-text-secondary">
            {[
              {
                gap: "Keeper checkpoint cadence & retention windows (M1 CLOSED)",
                fix: "Reflector Testnet retains ~20–22h of 5-minute buckets, secondary-oracle retains 64 snapshots, and RedStone M1 adapter (CBT5B2…7BNV) now maintains a 512-entry binary-search checkpoint ring (capturing up to 10 source records per keeper call). Markets unsettled past retention fall back safely to permissionless trigger_emergency_refund() (100% principal safe).",
              },
              {
                gap: "Permissionless Testnet Chaos Lab (lab_mode: true) & single testnet admin/relayer key",
                fix: "On Testnet, set_lab_override/clear_lab_override are intentionally permissionless for Judge Wallet demos. lastprice() strictly gates on lab_mode == true and disable_lab_mode() atomically deletes all active overrides. Mainnet deploys a sealed build with multisig + timelock admin and Phase 4 Bonded Post-Quantum Relayers.",
              },
              {
                gap: "Testnet Judge Wallet sessionStorage & write-path storage TTL extensions",
                fix: "The 1-Click Testnet Judge Wallet stores an ephemeral Friendbot testnet burner secret in browser sessionStorage (strictly Testnet-only; Mainnet supports external wallets such as Freighter only). 30-day storage TTL bumps trigger on write paths plus automatic frontend restorePreamble recovery.",
              },
              {
                gap: "Static functional audit scope (BM-2612-005)",
                fix: "External gpt-6.3-astra review verified all 7 functional criteria CLOSED (0C/0H/0M/0L) on the 5 core Rust files. External runtime adversarial penetration testing precedes high-TVL Mainnet options markets.",
              },
            ].map((item) => (
              <li
                key={item.gap}
                className="rounded-xl border border-border-subtle bg-bg-sunken p-3.5"
              >
                <div className="flex items-start gap-2 text-xs font-semibold text-text-primary">
                  <AlertTriangle
                    size={14}
                    strokeWidth={2}
                    absoluteStrokeWidth
                    className="mt-0.5 shrink-0 text-warning-solid"
                  />
                  <span>Current trade-off: {item.gap}</span>
                </div>
                <p className="mt-1 pl-5.5 text-xs leading-[1.5] text-text-secondary">
                  <strong className="text-text-primary">Next step:</strong>{" "}
                  {item.fix}
                </p>
              </li>
            ))}
          </ul>
        </section>

        {/* Section 7: Post-Hackathon Roadmap */}
        <section
          id="roadmap"
          className="scroll-mt-24 space-y-4 border-t border-separator pt-8"
        >
          <div className="flex items-center gap-2 text-text-primary">
            <CheckCircle2
              size={18}
              strokeWidth={2}
              absoluteStrokeWidth
              className="text-success-solid"
            />
            <h2 className="text-xl font-semibold tracking-[-0.015em]">
              7. Post-Hackathon Roadmap
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
            {[
              {
                phase: "Phase 1 · Live Now (Dec 2026)",
                title: "Bellmark V3.1 Protocol 30 Testnet & Attack Lab",
                status: "SHIPPED",
                points: [
                  "4 V3.1 contracts (M1 512-entry RedStone checkpoint + CAP-87 ML-DSA-44 + 50 bps keeper/treasury fee + XLM/USDC SAC)",
                  "52/52 Rust tests, 29,000 native proptest, Stellar Registry @3.1.0 & 0C/0H/0M/0L Astra functional closure",
                  "30-day multi-venue replay (2,163 ticks) + 18-scenario extreme crash/depeg stress replay",
                ],
              },
              {
                phase: "Phase 2 · Q1 2027",
                title: "Mainnet Read-Only Guard & Circle USDC/EURC Micro-Options",
                status: "NEXT",
                points: [
                  "Zero-custody read-only oracle-guard on Stellar Mainnet Protocol 30 (Reflector + RedStone)",
                  "Circle USDC & EURC SAC FX/crypto micro-options with autonomous 5m/1h/24h epoch factory",
                  "Expand live 3-feed outlier pruning to 5-feed quorum (Reflector DEX + Pyth/Chainlink)",
                ],
              },
              {
                phase: "Phase 3 · Q2 2027",
                title: "Mainnet Venue Launch & Keeper Economy",
                status: "PLANNED",
                points: [
                  "Sealed Mainnet deploy (irreversible disable_lab_mode(), multisig + timelock admin)",
                  "Independent runtime penetration test + Horizon/Mercury P&L & keeper leaderboard indexer",
                  "Stellar RWA, commodities, and emerging-market FX binary spreads",
                ],
              },
              {
                phase: "Phase 4 · Q3 2027+",
                title: "Bonded Post-Quantum Relayer Network & Slashing",
                status: "VISION",
                points: [
                  "Independent CAP-87 ML-DSA-44 operators lock a slashable XLM/USDC (or $BELL utility) bond",
                  "Automated slashing when a feed is repeatedly pruned as an outlier by oracle-guard",
                  "Honest operators share the 25 bps treasury fee — sustainable decentralization + crates.io SDK",
                ],
              },
            ].map((item) => (
              <div
                key={item.phase}
                className="rounded-xl border border-border-subtle bg-bg-sunken p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] font-semibold text-accent-text">
                    {item.phase}
                  </span>
                  <span
                    className={`rounded-md px-2 py-0.5 font-mono text-[10px] font-semibold ${
                      item.status === "SHIPPED"
                        ? "bg-success-subtle text-success-text"
                        : "bg-bg-surface text-text-secondary"
                    }`}
                  >
                    {item.status}
                  </span>
                </div>
                <h3 className="mt-1.5 text-sm font-semibold text-text-primary">
                  {item.title}
                </h3>
                <ul className="mt-2 list-disc space-y-1 pl-4 text-xs leading-[1.5] text-text-secondary">
                  {item.points.map((pt) => (
                    <li key={pt}>{pt}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>

          <div className="rounded-xl border border-border-subtle bg-bg-sunken p-4 font-mono text-[11px] text-text-muted break-all">
            Verified Protocol 30 V3.1 Contracts · Guard:{" "}
            <span className="text-text-primary">{CONTRACTS.oracleGuard}</span> ·
            Market:{" "}
            <span className="text-text-primary">
              {CONTRACTS.predictionMarket}
            </span> ·
            RedStone Adapter:{" "}
            <span className="text-text-primary">{CONTRACTS.redstoneAdapter}</span>
          </div>
        </section>
      </article>
    </div>
  );
}
