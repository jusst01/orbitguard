# Bellmark V3 Whitepaper — Post-Quantum Multi-Oracle Architecture & Trade-Offs

**Version:** 3.0 (rebranded from OrbitGuard · Stellar Hacks: Full Orbit — Protocol 30 "Bell" Testnet)  
**Repository:** https://github.com/jusst01/orbitguard · **Live App:** https://bellmark-jusst.vercel.app  
**Canonical Deployment Manifest:** [`deployments/testnet.json`](../deployments/testnet.json) · **Internal Audit:** [`docs/SECURITY-AUDIT.md`](./SECURITY-AUDIT.md)

---

## 1. Executive Summary

On-chain prediction markets and binary options suffer from two structural vulnerabilities: **single-oracle manipulation risk** (one bad tick permanently settles the pool wrong) and **caller-timing settlement exploits** (reading spot price after expiry lets callers wait until the price crosses the strike).

**Bellmark V3** solves both natively on **Stellar Protocol 30 ("Bell")**:
1. **Flagship Venue (`prediction-market` V3):** Zero-LP-risk pari-mutuel binary options in Native XLM SAC settling strictly against **historical `expiry_time`** via `get_guarded_price_at(asset, expiry_time)`.
2. **Reusable Risk Primitive (`oracle-guard` V3):** A 3-feed SEP-40 median, outlier-pruning, and circuit-breaker contract integrating **Reflector External**, a live **RedStone MultiFeed SEP-40 Adapter**, and Bellmark's **CAP-87 ML-DSA-44** post-quantum secondary oracle.

---

## 2. Four-Contract V3 Architecture

| Contract | V3 Testnet Contract ID | Responsibility |
|---|---|---|
| `redstone-sep40-adapter` | `CBT5B2WDVUGATHOC72XOCT2PMAT4ZJFNYQKBGPPDFM4ZANJB2JZE7BNV` | Wraps official RedStone Testnet MultiFeed (`CBIHT4HVRIT5OMVLSXZ44J2ZAXYBDDGOSCN3LTN2DOC6SWHDS5IP6BK3`) into SEP-40 for XLM/BTC/ETH with overflow-safe `U256→i128`, `ms→s` timestamp conversion, and conversion-first `newest_valid` fallback (`LOW-1`). |
| `secondary-oracle` | `CBDN7BNLQXE4XY3UP7JCSLG32EJCWM76QMISS7ZI6UWFMAD3OABATEYM` | Verifies native **Protocol 30 CAP-87 ML-DSA-44** (NIST FIPS 204 Level 2, context `bellmark-v3-oracle`) and Ed25519 signatures with shared monotonic nonces, strictly monotonic timestamps (`FIX-1`), `+60s` future-timestamp cap (`LOW-2`), a 64-snapshot persistent ring buffer, and atomic `disable_lab_mode()`. |
| `oracle-guard` | `CBX7G7IADU7B6FJSOHWECI74VXXLSPC3VC5BJIQ3SSVYRNTRYPK6YO2Y` | Fault-tolerant 3-feed SEP-40 aggregator (`min_quorum = 2`), per-feed `max_staleness_secs` (`900s` / `86,400s`), active outlier pruning, `FIX-2`/`FIX-3`. **Published on Stellar Registry Testnet:** `unverified/bellmark-oracle-guard@3.1.0` (`f5b5b5cd…5202c`). |
| `prediction-market` | `CC5QKTZUTTFHXRBXMLP5R6KUFGPNAJ4NPGG26DBBT5JNPLRAEIAVUXGX` | Per-market XLM/USDC SAC escrow (`0.1` min stake), **50 bps fee** (`25 bps` keeper bounty / `25 bps` treasury, hard-cap `200 bps`), `U256 mul_div` claim math (`M2`), asset pre-validation (`LOW-3`), historical `expiry_time` settlement, and `Error #17` anti-griefing refund. |

### Reusable 6-Line Soroban Integration

```rust
use sep40::OracleGuardClient;
use soroban_sdk::{Address, Env, Symbol};
pub fn settle_at_expiry(env: &Env, guard_id: &Address, asset: &Symbol, expiry: u64) -> i128 {
    let guard = OracleGuardClient::new(env, guard_id);
    // Live spot: guard.get_guarded_price(asset).price
    guard.get_guarded_price_at(asset, &expiry).price // 10^8 USD median; reverts #4-#7
}
```

---

## 3. Circuit-Breaker Invariants & Deterministic Error Codes

1. **Positivity & Normalization:** Every feed reading must satisfy `price > 0`, `timestamp > 0`, normalized overflow-safely to `10^8` decimals.
2. **Per-Feed Freshness & Quorum:** At least `min_quorum = 2` feeds fresh within their configured staleness window (`900s` Reflector & Secondary, `86,400s` RedStone push; `Guard #4` → `Market #14`).
3. **Outlier Pruning + Spread Ceiling:** With `>= 3` fresh feeds, any single reading outside `200 bps` of the raw median is marked `is_outlier = true`, excluded from the median (`pruned_count`), and markets continue operating on the healthy inlier quorum. When quorum breaks or inlier spread exceeds `200 bps`, `Guard #5` → `Market #15` halts execution.
4. **Intra-Window Jump Guard:** Live spot reads reject jumps `> 1,000 bps` (`10%`) vs `LastAccepted` within `max_staleness_secs` (`Guard #6` → `Market #16`). Historical reads (`get_guarded_price_at`) reject `target_timestamp == 0` or `> ledger.timestamp()` (`Guard #7`) and never overwrite `LastAccepted`.

---

## 4. 30-Day Empirical Multi-Venue Replay

Executed via `node scripts/replay-historical-30d.mjs` across 30 days of public hourly OHLCV candles from Kraken, Coinbase, and Bitstamp ([`evidence/replay-report.json`](../evidence/replay-report.json)):
- **2,163 aligned ticks** (`2,157` full 3-venue overlap across XLM, BTC, ETH)
- **Spread (median / p95 / p99 / max):** XLM `6/19/35/50 bps`, BTC `1/4/7/16 bps`, ETH `2/5/8/24 bps`
- **Natural false halts / false prunes:** `0 / 2,163`
- **Adversarial single-venue `+15%` spoof across 2,157 ticks:**
  - 3-feed outlier pruning kept markets healthy **`2,157 / 2,157` (100%)**
  - 2-feed fallback halted deterministically with `Error #5` **`2,157 / 2,157` (100%)**

---

## 5. Honest Scope & Engineering Trade-Offs (DOC-5)

- **Historical retention window:** Reflector Testnet retains ~20–22 hours of 5-minute buckets, RedStone MultiFeed stores 10 historical records per feed, and `secondary-oracle` retains 64 snapshots in a persistent ring buffer. Markets left unsettled beyond those retention windows gracefully fall back to permissionless `trigger_emergency_refund()` (100% principal safe, assuming keeper/caller settlement within the retention window).
- **Testnet Chaos Lab:** `lab_mode: true` allows judges to inject temporary spoofs on Testnet. `lastprice()` gates strictly on `lab_mode == true` and `disable_lab_mode()` atomically deletes all active overrides for sealed Mainnet builds.
- **Judge Wallet & Mainnet gate:** Ephemeral Friendbot `sessionStorage` wallets are strictly Testnet-only. V3.1 closes `LOW-1/2/3` (`docs/SECURITY-AUDIT.md`) and Astra `M2` (`U256 mul_div`), passes **25,000/25,000 native Rust `proptest`** (`evidence/fuzz-report.json`), and is published on **Stellar Registry Testnet** (`unverified/bellmark-oracle-guard@3.1.0`). Astra `M1` checkpoint-ring adapter (`CBT5B2WDVUGATHOC72XOCT2PMAT4ZJFNYQKBGPPDFM4ZANJB2JZE7BNV`) is deployed on Testnet and wired into the guard (`update_feeds` tx `3b467178…`, staleness 86400 tx `7df07681…`, fresh 3/3 re-verified on-chain 2026-12-26). Mainnet read-only deployment (`docs/MAINNET-READONLY-PLAN.md`) remains gated on final delta re-audit **`GO 0C/0H/0M`** (`BM-2612-005`) and explicit team approval.
