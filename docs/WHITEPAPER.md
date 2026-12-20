# OrbitGuard V2 Whitepaper — Architecture, Continuity & Post-Hackathon Roadmap

**Version:** 2.0 (Stellar Hacks: Full Orbit — Protocol 30 "Bell" Testnet)  
**Live App:** https://orbitguard-jusst.vercel.app  
**Repository:** https://github.com/jusst01/orbitguard  

---

## 1. Executive Summary & Ecosystem Positioning

On-chain prediction markets and binary options suffer from a recurring catastrophic failure mode: **single-oracle settlement risk**. When a market relies on one unverified price feed, a single exchange wick, RPC glitch, or stale cache at expiry settles the entire pool to the wrong outcome permanently.

**OrbitGuard** solves this on **Stellar Protocol 30 ("Bell")** at two complementary layers:
1. **Flagship Application (`prediction-market`):** Zero-LP-risk pari-mutuel binary options settled in real **Native XLM SAC** (expanding to USDC/EURC SAC on Mainnet), requiring zero passive AMM liquidity providers, enforcing a `0.1 XLM` minimum stake against dust sabotage, and automatically refunding one-sided pools 100%.
2. **Reusable DeFi Risk Primitive (`oracle-guard`):** A modular Soroban multi-oracle median & circuit-breaker contract that any Stellar DeFi protocol (lending, perpetuals, synthetics, prediction markets) can integrate in 6 lines of Rust via `get_guarded_price(asset)`.

---

## 2. Three-Contract V2 Architecture & On-Chain Math

| Contract | V2 Testnet Contract ID | Responsibility |
|---|---|---|
| `secondary-oracle` | `CD4UOSD4E37Y3ICBIRTLBIMRQXBJ5O3NTDTI26Q4DURBTT4O5MZQBSVV` | SEP-40 Ed25519 cryptographically signed price oracle fed every 8 min by an independent **Kraken + Coinbase + Bitstamp** median relayer, with monotonic per-asset nonces, asset allowlist, signer rotation, 30-day persistent TTLs, and reversible Testnet Chaos Lab (`disable_lab_mode()` seals permanently for Mainnet). |
| `oracle-guard` | `CAM6FRVY2P4ZEJ4EPG25R273B7IUZFBXQUVXQF23EHBQA34HUU2JTVOD` | Reads ≥ 2 SEP-40 feeds (Reflector External + Secondary Ed25519) using fault-tolerant `try_decimals()` / `try_lastprice()`, normalizes to `10^8` decimals, prunes outliers on ≥ 3 fresh feeds, and enforces 4 overflow-safe circuit-breaker invariants. |
| `prediction-market` | `CANOY7EL77YZIYEJGNA2EZC4S2OZC2CMCXVV7UWWRUXCJY2GNDRE4QZX` | Pari-mutuel XLM SAC escrow (`0%` Testnet fee, `0.1 XLM` min bet), CEI bet flow, pre-bet & settlement oracle gates, strictly positive lock-to-expiry window, 1-sided auto-refund, and oracle-fault-gated `1,800s` emergency escape hatch (`Error #17` blocks healthy griefing). |

### Reusable 6-Line Soroban Rust Integration (`oracle-guard`)

```rust
use sep40::OracleGuardClient;
use soroban_sdk::{Address, Env, Symbol};
pub fn settle_safely(env: &Env, guard_id: &Address, asset: &Symbol) -> i128 {
    let guard = OracleGuardClient::new(env, guard_id);
    guard.get_guarded_price(asset).price // 10^8 USD median; reverts #4/#5/#6
}
```

### Four Circuit-Breaker Invariants (`oracle-guard` V2)
1. **Strict Positivity:** Every accepted reading must satisfy `price > 0` and `timestamp > 0`.
2. **Freshness + Quorum (CAP-0088 safe):** `ledger_ts.saturating_sub(feed.timestamp) <= 900s` across at least `min_quorum = 2` independent SEP-40 feeds (`Error #4` → `Market Error #14`). Using `saturating_sub` guarantees safe behavior under Protocol 30 CAP-0088 where consecutive ledgers may share the exact same whole-second timestamp.
3. **Overflow-Safe Cross-Feed Deviation Ceiling:** `checked_mul(max_price - min_price, 10_000) / median <= 200 bps` (`2.00%`), returning `u32::MAX` on `i128` overflow so extreme `1e38` spoofs always trip (`Error #5` → `Market Error #15`). On `fresh_count >= 3`, an inlier cluster around the median automatically drops a single spoofed outlier.
4. **Jump Guard:** `|median - last_accepted_price| * 10_000 / last_accepted_price <= 1_000 bps` (`10.00%`) within `max_staleness_secs`, updated on every accepted `get_guarded_price` invocation (`Error #6` → `Market Error #16`).

### Pari-Mutuel Escrow & TTL Math
- Winning bettor payout: `user_winning_stake * (yes_pool + no_pool) / winning_pool`.
- Minimum stake: `MIN_BET_STROOPS = 1_000_000` (`0.1 XLM`), preventing 1-stroop dust sabotage of one-sided auto-refunds.
- One-sided safety: if `yes_pool == 0 || no_pool == 0` at settlement, the market transitions cleanly to `Refunded` (100% principal return, zero division-by-zero).
- Emergency Escape Hatch (V2 anti-griefing): unlocks permissionlessly at `expiry_time + 1_800s` (30 minutes = `2×` staleness window) **only when `oracle-guard::inspect_feeds` reports `!healthy`**. Calling `trigger_emergency_refund` while feeds are healthy reverts with `MarketError::OracleHealthyCannotEmergencyRefund (#17)`.
- Storage Persistence: all 3 V2 contracts extend instance and persistent storage TTLs (`259,200` ledger threshold → `518,400` ledgers ≈ 30 days) on every write, eliminating 7-day Testnet archival surprises.

---

## 3. Fail-Closed Design: Why `Error #14–#17` Are Features

- **`Error #14 (OracleInsufficientFeeds)`:** Trips whenever fewer than 2 fresh SEP-40 feeds updated within `900s`. Our 24/7 Kraken/Coinbase/Bitstamp Ed25519 relayer keeps all 3 assets (`XLM`, `BTC`, `ETH`) green automatically every 8 minutes; judges can still trigger `#14` on demand via the **Stale +30m** Chaos Lab preset.
- **`Error #15 (OracleDeviationExceeded)`:** Proves live manipulation defense. When a `+15%` spoof is injected into `secondary-oracle`, spread jumps to `~1,366 bps` (`> 200 bps`) and Soroban reverts both `oracle-guard::get_guarded_price` (`#5`) and `prediction-market::place_bet` / `settle` (`#15`) on-chain.
- **`Error #16 (OraclePriceJumpExceeded)`:** Halts execution if the guarded median jumps `> 10%` within the intra-window jump horizon.
- **`Error #17 (OracleHealthyCannotEmergencyRefund)`:** Blocks losing bettors from cancelling valid outcomes via emergency refund when oracles are healthy.

---

## 4. Continuity, Sustainable Settlement & Market Lifecycle

1. **Live 24/7 Independent Ed25519 Relayer:** `scripts/sync-secondary-oracle.mjs` fetches live USD spot quotes independently from **Kraken, Coinbase, and Bitstamp**, computes their median, signs canonical Soroban XDR payloads with Ed25519, and publishes every 8 minutes — maintaining real cross-exchange spreads (`~2–30 bps`) without ever mirroring Reflector.
2. **Permissionless Settlement + Keeper Incentives:** `settle(market_id)` is completely permissionless. On Mainnet, a configurable `50 bps` winning-pool fee funds a direct keeper bounty (`10–25 bps` to whoever executes `settle()`) plus multi-region oracle operations.
3. **Outlier-Tolerant 3-of-5 Quorum (Built Into V2):** `oracle-guard` V2 already supports up to 16 SEP-40 feeds with fault-tolerant `try_lastprice()` and outlier pruning when `≥ 3` feeds are fresh — ready to onboard Reflector Stellar DEX, Pyth/Band adapters, and additional bonded Ed25519 signers on Mainnet without redeploying.
4. **Zero-Operator User Safety:** Because settlement and the `1,800s` emergency refund escape hatch are fully permissionless, 100% of escrowed collateral remains recoverable on-chain even if the OrbitGuard team goes offline permanently.

---

## 5. Honest Engineering Audit: Current Trade-Offs & Mainnet Path

| Current V2 Testnet Trade-Off | Concrete Engineering Resolution |
|---|---|
| `settle()` reads the live guarded spot median at call time (after `expiry_time`), and `trigger_emergency_refund()` activates on an unhealthy snapshot after `expiry_time + 1,800s` | Phase 2 adds historical SEP-40 `price(asset, expiry_time)` consensus, narrow settlement windows, and multi-sample sustained outage checks |
| 2-of-2 Testnet quorum (Reflector + 1 independent 3-exchange Ed25519 relayer enforcing `>= 2` fresh sources & `<= 200 bps` source spread) | Expand to 3-of-5 SEP-40 feeds on Mainnet activating V2's built-in outlier-pruning cluster |
| `lab_mode: true` permissionless on Testnet (V2 `disable_lab_mode()` blocks new overrides after clearing active ones); single testnet admin/relayer key | Mainnet deploys a dedicated non-lab V3 build (`__constructor`, `lastprice` gated by `lab_mode`, atomic clear on disable) with multisig + timelock admin and KMS-isolated signer/relayer keys |
| Ephemeral Friendbot Judge Wallet stores burner secret in browser `sessionStorage`; 30d TTL bumps trigger on write paths | Judge Wallet is strictly Testnet-only (Mainnet uses Freighter/hardware wallets only); frontend `restorePreamble` recovers archived idle entries automatically |
| Collateral limited to Native XLM SAC on Testnet | Support per-market SEP-41 collateral (USDC / EURC SAC) for stablecoin-denominated options |
| 26 deterministic Rust unit & security regression tests | Add Proptest stateful invariant fuzzing + external Soroban smart-contract audit prior to Mainnet |

---

## 6. Post-Hackathon Roadmap

- **Phase 1 — Protocol 30 V2 Hardened Testnet (Live, Dec 2026):** 3 V2 Soroban contracts with 30-day TTLs, 26 Rust unit & security tests, 24/7 independent Kraken/Coinbase/Bitstamp Ed25519 relayer, interactive `±200 bps` Corridor Chart, 1-Click Guided Attack Proof (`#5`/`#15`), 1-Click Judge Wallet, Light & Dark modes.
- **Phase 2 — Historical Expiry Pricing & 3-of-5 Quorum (Q1 2027):** Historical SEP-40 `price(asset, expiry_time)` settlement, USDC/EURC SAC collateral, automated rolling `15m`/`1h`/`24h` epoch factory, Reflector DEX + Pyth/Band feeds.
- **Phase 3 — Mainnet Launch & Keeper Economy (Q2 2027):** External Soroban audit, irreversible `disable_lab_mode()`, multi-sig admin, permissionless keeper settlement bounties, Horizon/Mercury event indexer.
- **Phase 4 — Composable `oracle-guard` Crate & RWA Markets (Q3 2027+):** Published crates.io SDK for any Stellar DeFi protocol, FX/commodities/RWA binary spreads, institutional webhooks.
