"use client";

import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Compass,
  Cpu,
  RefreshCw,
  ShieldCheck,
  Wrench,
} from "lucide-react";
import { CONTRACTS, GUARD_PARAMS } from "@/lib/contracts";
import type { WorkspaceTab } from "./Header";

interface DocsViewProps {
  onNavigate: (tab: WorkspaceTab) => void;
}

const TOC_ITEMS = [
  { id: "positioning", label: "1. Positioning & Vision" },
  { id: "architecture", label: "2. Contract Math & Invariants" },
  { id: "error-codes", label: "3. Why Error #14 & #15 Happen" },
  { id: "continuity", label: "4. Market Settlement & Continuity" },
  { id: "limitations", label: "5. Honest Gaps & Improvements" },
  { id: "roadmap", label: "6. Post-Hackathon Roadmap" },
];

export function DocsView({ onNavigate }: DocsViewProps) {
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
          <span>OrbitGuard Whitepaper</span>
        </div>
        <p className="mt-1 font-mono text-[11px] text-text-muted">
          v1.0 · Stellar Protocol 30 ("Bell")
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

        <div className="mt-5 border-t border-separator pt-4 space-y-2">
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

      {/* Main Whitepaper Editorial Column (Read mode: 65-72ch measure) */}
      <article className="surface-card min-w-0 space-y-10 rounded-2xl p-6 sm:p-8 lg:col-span-9">
        <header className="border-b border-separator pb-6">
          <h1 className="text-2xl font-semibold leading-[1.15] tracking-[-0.02em] text-text-primary sm:text-3xl">
            OrbitGuard Technical Whitepaper, Continuity &amp; Roadmap
          </h1>
          <p className="mt-2.5 max-w-[68ch] text-sm leading-[1.6] text-text-secondary">
            Complete architecture, circuit-breaker specification, fail-closed
            execution model, sustainable settlement continuity plan, honest
            engineering trade-offs, and post-hackathon path to Stellar Mainnet.
          </p>
        </header>

        {/* Section 1: Positioning */}
        <section id="positioning" className="scroll-mt-24 space-y-3">
          <div className="flex items-center gap-2 text-text-primary">
            <Compass
              size={18}
              strokeWidth={2}
              absoluteStrokeWidth
              className="text-accent-solid"
            />
            <h2 className="text-xl font-semibold tracking-[-0.015em]">
              1. Positioning &amp; Vision
            </h2>
          </div>
          <p className="max-w-[68ch] text-sm leading-[1.65] text-text-secondary">
            OrbitGuard occupies two complementary layers in the Stellar DeFi
            stack:
          </p>
          <ul className="max-w-[68ch] list-disc space-y-2 pl-5 text-sm leading-[1.6] text-text-secondary">
            <li>
              <strong className="text-text-primary">
                Flagship Application — Zero-LP-Risk Binary Options:
              </strong>{" "}
              A transparent, non-custodial pari-mutuel prediction market settled
              in Native XLM SAC (expanding to USDC/EURC SAC on Mainnet). Users
              express directional views on XLM, BTC, and ETH without requiring
              passive AMM liquidity providers to absorb adverse selection.
            </li>
            <li>
              <strong className="text-text-primary">
                Reusable Infrastructure Primitive —{" "}
                <code className="font-mono text-xs text-text-primary">
                  oracle-guard
                </code>
                :
              </strong>{" "}
              A standalone Soroban multi-oracle median &amp; circuit-breaker
              contract that any Stellar lending, perpetuals, or structured
              product can query via{" "}
              <code className="font-mono text-xs text-text-primary">
                get_guarded_price(asset)
              </code>{" "}
              to harden against single-oracle spoofing and staleness.
            </li>
          </ul>
        </section>

        {/* Section 2: Architecture & Math */}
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
              2. Contract Architecture &amp; On-Chain Math
            </h2>
          </div>

          <p className="max-w-[68ch] text-sm leading-[1.65] text-text-secondary">
            OrbitGuard splits responsibility across three modular Soroban Rust
            contracts verified by 18 unit tests and deployed live on Stellar
            Protocol 30 Testnet:
          </p>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div className="rounded-xl border border-border-subtle bg-bg-sunken p-4">
              <div className="font-mono text-xs font-semibold text-accent-text">
                secondary-oracle
              </div>
              <p className="mt-1.5 text-xs leading-[1.55] text-text-secondary">
                SEP-40 oracle verifying on-chain Ed25519 signatures over{" "}
                <code className="font-mono">
                  (contract_id, asset, price, ts, nonce)
                </code>{" "}
                with strictly monotonic per-asset replay protection. Includes a
                one-way <code className="font-mono">disable_lab_mode()</code>{" "}
                seal for Mainnet.
              </p>
            </div>
            <div className="rounded-xl border border-border-subtle bg-bg-sunken p-4">
              <div className="font-mono text-xs font-semibold text-accent-text">
                oracle-guard
              </div>
              <p className="mt-1.5 text-xs leading-[1.55] text-text-secondary">
                Queries ≥ 2 SEP-40 feeds (Reflector External + Secondary),
                scales every reading to <code className="font-mono">10⁸</code>{" "}
                decimals, computes the median, and halts if any of the 4
                circuit-breaker invariants fail.
              </p>
            </div>
            <div className="rounded-xl border border-border-subtle bg-bg-sunken p-4">
              <div className="font-mono text-xs font-semibold text-accent-text">
                prediction-market
              </div>
              <p className="mt-1.5 text-xs leading-[1.55] text-text-secondary">
                Escrows real Native XLM via SEP-41 SAC. Gates both{" "}
                <code className="font-mono">place_bet</code> and{" "}
                <code className="font-mono">settle</code> on{" "}
                <code className="font-mono">oracle-guard</code>, auto-refunds
                1-sided pools, and enforces a 900s emergency escape hatch.
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-border-subtle bg-bg-sunken p-4 font-mono text-xs leading-[1.7] text-text-primary overflow-x-auto">
            <div className="text-text-muted">// 4 On-Chain Circuit-Breaker Invariants (oracle-guard)</div>
            <div>1. Positivity:  price_i &gt; 0</div>
            <div>2. Quorum+Age:  count(ledger_ts.saturating_sub(ts_i) &lt;= {GUARD_PARAMS.maxStalenessSecs}s) &gt;= {GUARD_PARAMS.minQuorum}</div>
            <div>3. Spread Gate: (max_p - min_p) * 10_000 / median_p &lt;= {GUARD_PARAMS.maxDeviationBps} bps (2.00%)</div>
            <div>4. Jump Guard:  |median_p - last_accepted_p| * 10_000 / last_accepted_p &lt;= {GUARD_PARAMS.maxJumpBps} bps (10%)</div>
            <div className="mt-2 text-text-muted">// Pari-Mutuel Settlement Math (0% Testnet fee, zero LP risk)</div>
            <div>payout = user_winning_stake * (yes_pool + no_pool) / winning_pool</div>
            <div>if yes_pool == 0 || no_pool == 0  =&gt;  status = Refunded (100% principal return)</div>
          </div>
        </section>

        {/* Section 3: Why Error #14 & #15 Happen */}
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
              3. Why{" "}
              <code className="font-mono text-lg">Error #14</code> &amp;{" "}
              <code className="font-mono text-lg">Error #15</code> Revert (By
              Design, Not a Bug)
            </h2>
          </div>
          <p className="max-w-[68ch] text-sm leading-[1.65] text-text-secondary">
            OrbitGuard is intentionally{" "}
            <strong className="text-text-primary">fail-closed</strong>. Rather
            than silently degrading to a single oracle when a feed drops out or
            diverges,{" "}
            <code className="font-mono text-xs text-text-primary">
              prediction-market
            </code>{" "}
            maps every guard fault to a deterministic Soroban contract error:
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
                    Fewer than 2 fresh SEP-40 feeds within 900s
                  </td>
                  <td className="py-3">
                    <strong className="text-text-primary">
                      Fail-closed quorum protection.
                    </strong>{" "}
                    On Testnet, Reflector refreshes every ~5m while Secondary
                    Oracle is updated on-demand; after 15m idle it trips cleanly
                    so you never bet on 1 oracle. Click{" "}
                    <strong>Sync Feed (Restore 2/2)</strong> to refresh.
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
                    Proves a spoofed oracle cannot settle a market to the wrong
                    outcome. Clears automatically once feeds converge within
                    ≤200 bps.
                  </td>
                </tr>
                <tr>
                  <td className="py-3 pr-4 font-mono font-semibold text-danger-text whitespace-nowrap">
                    Guard #6 / Market #16
                  </td>
                  <td className="py-3 pr-4">
                    Median jumped &gt; 1,000 bps (10%) vs last settlement
                  </td>
                  <td className="py-3">
                    Halts flash-crash or coordinated spike execution until
                    verified or emergency refund grace period elapses.
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        {/* Section 4: Market Continuity & Settlement Sustainability */}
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
              4. Market Settlement, Continuity &amp; Economic Sustainability
            </h2>
          </div>
          <p className="max-w-[68ch] text-sm leading-[1.65] text-text-secondary">
            A serious DeFi protocol must answer what happens after hackathon
            day: how markets continuously open, stay live, settle reliably, and
            protect users even if the founding team goes offline.
          </p>

          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
            <div className="rounded-xl border border-border-subtle bg-bg-sunken p-4">
              <h3 className="text-sm font-semibold text-text-primary">
                Permissionless Settlement &amp; Keeper Bounties
              </h3>
              <p className="mt-1.5 text-xs leading-[1.55] text-text-secondary">
                <code className="font-mono">settle(market_id)</code> has zero
                admin gate — any wallet or bot can settle an expired market. For
                Mainnet sustainability, a modest configurable fee (e.g.{" "}
                <strong className="text-text-primary">50 bps total</strong> from
                the winning pool) splits between a{" "}
                <strong className="text-text-primary">
                  permissionless keeper settlement tip
                </strong>{" "}
                (covering Soroban gas + profit so independent bots race to
                settle promptly) and protocol oracle operations.
              </p>
            </div>

            <div className="rounded-xl border border-border-subtle bg-bg-sunken p-4">
              <h3 className="text-sm font-semibold text-text-primary">
                Autonomous Rolling Market Epochs
              </h3>
              <p className="mt-1.5 text-xs leading-[1.55] text-text-secondary">
                Instead of manual one-off listings, a scheduled Epoch Factory
                deploys predictable recurring binary windows (
                <code className="font-mono">15m</code>,{" "}
                <code className="font-mono">1h</code>,{" "}
                <code className="font-mono">24h</code>,{" "}
                <code className="font-mono">7d</code>) struck at-the-money using
                the current guarded median — keeping continuous trading volume
                and liquidity cycling cleanly across epochs.
              </p>
            </div>

            <div className="rounded-xl border border-border-subtle bg-bg-sunken p-4">
              <h3 className="text-sm font-semibold text-text-primary">
                3-of-5 Decentralized Oracle Quorum
              </h3>
              <p className="mt-1.5 text-xs leading-[1.55] text-text-secondary">
                Upgrading from Testnet’s 2-of-2 quorum to a{" "}
                <strong className="text-text-primary">
                  3-of-5 independent SEP-40 quorum
                </strong>{" "}
                (Reflector External CEX/DEX, Reflector Stellar DEX, Pyth/Band
                Stellar adapters, plus 2 independent bonded Ed25519 signers)
                ensures any single feed downtime or spoof is automatically
                dropped as an outlier without halting markets.
              </p>
            </div>

            <div className="rounded-xl border border-border-subtle bg-bg-sunken p-4">
              <h3 className="text-sm font-semibold text-text-primary">
                Zero-Operator Escape Hatch Guarantee
              </h3>
              <p className="mt-1.5 text-xs leading-[1.55] text-text-secondary">
                Even in a worst-case catastrophe where all operators vanish and
                all oracles freeze,{" "}
                <code className="font-mono">trigger_emergency_refund</code>{" "}
                unlocks permissionlessly at{" "}
                <code className="font-mono">expiry_time + 900s</code>. Every
                user can independently claim 100% of their escrowed collateral
                directly from Soroban.
              </p>
            </div>
          </div>
        </section>

        {/* Section 5: Honest Limitations & What Can Be Improved */}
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
              5. Honest Engineering Audit: Current Gaps &amp; Planned
              Improvements
            </h2>
          </div>
          <p className="max-w-[68ch] text-sm leading-[1.65] text-text-secondary">
            We prefer transparent engineering over hype. Here are the exact
            limitations in the current Protocol 30 Testnet build and how we will
            close each before Mainnet:
          </p>

          <ul className="max-w-[68ch] space-y-2.5 text-sm leading-[1.55] text-text-secondary">
            {[
              {
                gap: "2-of-2 Testnet quorum pauses when Secondary Oracle ages >900s",
                fix: "Deploy an automated multi-region Ed25519 keeper cron (every 3 minutes) and expand oracle-guard to a 3-of-5 SEP-40 quorum so a single stale feed never pauses betting.",
              },
              {
                gap: "Chaos Lab override mode (lab_mode: true) is active on Testnet",
                fix: "Mainnet deployment immediately executes the irreversible disable_lab_mode() call so temporary overrides are cryptographically impossible in production.",
              },
              {
                gap: "Single-asset collateral (Native XLM SAC)",
                fix: "Parameterize prediction-market per-market collateral token so traders can stake USDC / EURC SAC without XLM volatility exposure.",
              },
              {
                gap: "Soroban storage TTL archival & portfolio indexing",
                fix: "Add automated TTL extension keepers for active markets plus a Mercury / Horizon event indexer for instant historical P&L, leaderboards, and multi-market batch claiming.",
              },
              {
                gap: "Formal security audit & invariant fuzzing",
                fix: "Expand our 18 Rust unit tests with stateful Proptest fuzzing across extreme pool ratios, dust stakes, and timestamp edge cases, followed by an external Soroban audit.",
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
                  <span>Current gap: {item.gap}</span>
                </div>
                <p className="mt-1 pl-5.5 text-xs leading-[1.5] text-text-secondary">
                  <strong className="text-text-primary">Improvement:</strong>{" "}
                  {item.fix}
                </p>
              </li>
            ))}
          </ul>
        </section>

        {/* Section 6: Post-Hackathon Roadmap */}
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
              6. Post-Hackathon Roadmap
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
            {[
              {
                phase: "Phase 1 · Live Now (Dec 2026)",
                title: "Protocol 30 Testnet MVP & Attack Lab",
                status: "SHIPPED",
                points: [
                  "3 modular Soroban contracts deployed & verified on Protocol 30 Testnet",
                  "18 Rust unit tests + live +15% spoof revert proofs (#5 / #15)",
                  "Live On-Chain Corridor Chart, 1-Click Judge Wallet, Light & Dark modes",
                ],
              },
              {
                phase: "Phase 2 · Q1 2027",
                title: "Autonomous Continuity & 3-of-5 Quorum",
                status: "NEXT",
                points: [
                  "24/7 redundant Ed25519 oracle relayers + Reflector DEX + Pyth/Band feeds",
                  "USDC & EURC SAC stablecoin collateral markets alongside Native XLM",
                  "Automated rolling 15m / 1h / 24h epoch market factory + event indexer",
                ],
              },
              {
                phase: "Phase 3 · Q2 2027",
                title: "Mainnet Launch & Keeper Economy",
                status: "PLANNED",
                points: [
                  "External Soroban smart-contract security audit + Proptest fuzz suite",
                  "Mainnet deploy with permanent disable_lab_mode() seal",
                  "Permissionless keeper settlement bounties & automated TTL maintenance",
                ],
              },
              {
                phase: "Phase 4 · Q3 2027+",
                title: "Composable oracle-guard SDK & Custom Markets",
                status: "VISION",
                points: [
                  "Open-source Rust crate so any Stellar DeFi app plugs into oracle-guard",
                  "Permissionless custom market creation (FX, commodities, RWA benchmarks)",
                  "Multi-leg binary spreads & institutional API webhooks",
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
            Verified Protocol 30 Testnet Contracts · Guard:{" "}
            <span className="text-text-primary">{CONTRACTS.oracleGuard}</span> ·
            Market:{" "}
            <span className="text-text-primary">
              {CONTRACTS.predictionMarket}
            </span>
          </div>
        </section>
      </article>
    </div>
  );
}
