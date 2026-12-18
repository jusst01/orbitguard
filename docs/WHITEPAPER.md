# OrbitGuard Whitepaper — Architecture, Continuity & Post-Hackathon Roadmap

**Version:** 1.0 (Stellar Hacks: Full Orbit — Protocol 30 "Bell" Testnet)  
**Live App:** https://orbitguard-jusst.vercel.app  
**Repository:** https://github.com/jusst01/orbitguard  

---

## 1. Executive Summary & Ecosystem Positioning

On-chain prediction markets and binary options suffer from a recurring catastrophic failure mode: **single-oracle settlement risk**. When a market relies on one unverified price feed, a single exchange wick, RPC glitch, or stale cache at expiry settles the entire pool to the wrong outcome permanently.

**OrbitGuard** solves this on **Stellar Protocol 30 ("Bell")** at two complementary layers:
1. **Flagship Application (`prediction-market`):** Zero-LP-risk pari-mutuel binary options settled in real **Native XLM SAC** (expanding to USDC/EURC SAC on Mainnet), requiring zero passive AMM liquidity providers and automatically refunding one-sided pools 100%.
2. **Reusable DeFi Risk Primitive (`oracle-guard`):** A modular Soroban multi-oracle median & circuit-breaker contract that any Stellar DeFi protocol (lending, perpetuals, synthetics, prediction markets) can query via `get_guarded_price(asset)`.

---

## 2. Three-Contract Architecture & On-Chain Math

| Contract | Testnet Contract ID | Responsibility |
|---|---|---|
| `secondary-oracle` | `CCVU7ZYBWXJVXHEXVATZM6GZDBQUE4NXCTFXFJZFQ5W4RCEAYXCWOKKR` | SEP-40 Ed25519 cryptographically signed price oracle with monotonic per-asset nonce replay protection and reversible Testnet Chaos Lab (`disable_lab_mode()` seals permanently for Mainnet). |
| `oracle-guard` | `CCAWZ2VPKHVHHVU7NMNTWMMOJRBP5EYRZ66K4JZMDYJ53IFXODZHLJRI` | Reads ≥ 2 SEP-40 feeds (Reflector External + Secondary Oracle), normalizes decimals to `10^8`, computes median, and enforces 4 hard circuit-breaker invariants. |
| `prediction-market` | `CCSS42QNUQP4PLNVSANUNCVBUY6QJKLNW5KZLX752EBGXCODJSVETTEN` | Pari-mutuel XLM SAC escrow (`0%` Testnet fee), pre-bet oracle gate, anti-front-run lock window, permissionless settlement, 1-sided auto-refund, and 900s emergency escape hatch. |

### Four Circuit-Breaker Invariants (`oracle-guard`)
1. **Strict Positivity:** Every accepted reading must satisfy `price > 0`.
2. **Freshness + Quorum (CAP-0088 safe):** `ledger_ts.saturating_sub(feed.timestamp) <= 900s` across at least `min_quorum = 2` independent SEP-40 feeds (`Error #4` → `Market Error #14`). Using `saturating_sub` guarantees safe behavior under Protocol 30 CAP-0088 where consecutive ledgers may share the exact same whole-second timestamp.
3. **Cross-Feed Deviation Ceiling:** `(max_price - min_price) * 10_000 / median <= 200 bps` (`2.00%`) (`Error #5` → `Market Error #15`).
4. **Jump Guard:** `|median - last_accepted_price| * 10_000 / last_accepted_price <= 1_000 bps` (`10.00%`) (`Error #6` → `Market Error #16`).

### Pari-Mutuel Escrow Math
- Winning bettor payout: `user_winning_stake * (yes_pool + no_pool) / winning_pool`.
- One-sided safety: if `yes_pool == 0 || no_pool == 0` at settlement, the market transitions cleanly to `Refunded` (100% principal return, zero division-by-zero).
- Emergency Escape Hatch: if `now >= expiry_time + 900s` while still unsettled (e.g., prolonged oracle outage), anyone can invoke `trigger_emergency_refund(market_id)` to unlock 100% principal recovery.

---

## 3. Fail-Closed Design: Why `Error #14` & `Error #15` Are Features

- **`Error #14 (OracleInsufficientFeeds)`:** Occurs when fewer than 2 fresh SEP-40 feeds updated within `900s`. On Testnet, Reflector auto-updates every ~5 minutes while `secondary-oracle` updates on-demand via `scripts/sync-secondary-oracle.mjs` or the 1-click UI **Sync Feed** button. After 15 minutes idle, `oracle-guard` deliberately halts betting/settlement rather than falling back silently to 1 oracle.
- **`Error #15 (OracleDeviationExceeded)`:** Proves live manipulation defense. When a `+15%` spoof is injected into `secondary-oracle`, spread jumps to ~`1,400 bps` (`> 200 bps`) and Soroban reverts both `get_guarded_price` (`#5`) and `prediction-market::settle` (`#15`) on-chain.

---

## 4. Continuity, Sustainable Settlement & Market Lifecycle

1. **Permissionless Settlement + Keeper Incentives:** `settle(market_id)` is completely permissionless. On Mainnet, a configurable `50 bps` winning-pool fee funds a direct keeper bounty (`10–25 bps` to whoever executes `settle()`) plus protocol oracle operations, creating a self-sustaining competitive bot market for instant expiry settlement.
2. **Automated Rolling Epochs:** An Epoch Factory schedules recurring `15m`, `1h`, `24h`, and `7d` markets struck at-the-money from the live guarded median across XLM, BTC, ETH, and Stellar ecosystem pairs.
3. **3-of-5 Decentralized Oracle Quorum:** Expanding from Testnet's 2-of-2 quorum to a 3-of-5 SEP-40 quorum (Reflector External, Reflector Stellar DEX, Pyth/Band adapters, and 2 independent bonded Ed25519 signers) eliminates downtime when any single feed lags or gets spoofed.
4. **Zero-Operator User Safety:** Because settlement and the `900s` emergency refund escape hatch are fully permissionless, 100% of escrowed collateral remains recoverable on-chain even if the OrbitGuard team goes offline permanently.

---

## 5. Honest Engineering Audit: Current Gaps & Improvements

| Current Testnet Gap | Concrete Engineering Resolution |
|---|---|
| 2-of-2 Testnet quorum pauses when Secondary Oracle ages >900s | Deploy redundant 3-minute Ed25519 signer cron + upgrade `oracle-guard` to 3-of-5 SEP-40 quorum |
| `lab_mode: true` active for live judge attack demos | Invoke irreversible `disable_lab_mode()` upon Mainnet deployment |
| Collateral limited to Native XLM SAC | Support per-market SEP-41 collateral (USDC / EURC SAC) for stablecoin-denominated options |
| Direct RPC polling for recent markets | Add automated Soroban TTL extension keepers + Mercury/SubQuery indexer for portfolio history & batch claims |
| Unit tests only (18 Rust tests) | Add Proptest stateful invariant fuzzing + external Soroban smart-contract audit prior to Mainnet |

---

## 6. Post-Hackathon Roadmap

- **Phase 1 — Protocol 30 Testnet MVP (Live, Dec 2026):** 3 modular contracts, 18 unit tests, live Reflector SEP-40 corridor chart, live Chaos Lab, 1-Click Judge Wallet, Light & Dark modes.
- **Phase 2 — Autonomous Continuity & 3-of-5 Quorum (Q1 2027):** Redundant 24/7 Ed25519 keeper relayers, 3-of-5 SEP-40 quorum, USDC/EURC SAC collateral, automated rolling epoch factory.
- **Phase 3 — Mainnet Launch & Keeper Economy (Q2 2027):** External Soroban audit, irreversible `disable_lab_mode()`, keeper settlement bounties, automated TTL maintenance.
- **Phase 4 — Composable `oracle-guard` SDK (Q3 2027+):** Open-source Rust crate for any Stellar DeFi protocol, permissionless custom markets (FX/RWA benchmarks), institutional webhooks.
