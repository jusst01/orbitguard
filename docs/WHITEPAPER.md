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
| `redstone-sep40-adapter` | `CA7RCL5KQQEVPUW7ST34YU536EDXWTDHXDT5L2EK2H5LH7KLYTZI542O` | Wraps official RedStone Testnet MultiFeed (`CBIHT4HVRIT5OMVLSXZ44J2ZAXYBDDGOSCN3LTN2DOC6SWHDS5IP6BK3`) into SEP-40 for XLM/BTC/ETH with overflow-safe `U256→i128`, `ms→s` timestamp conversion, and floor-aligned 10-record history lookup. |
| `secondary-oracle` | `CDNNRS6E55LYMVGK4DB3XMNVT4335ZPNPDHHMSBGXSWGNBGTEXK6AMGP` | Verifies native **Protocol 30 CAP-87 ML-DSA-44** (NIST FIPS 204 Level 2, context `bellmark-v3-oracle`) and Ed25519 signatures with shared monotonic nonces, strictly monotonic timestamps (`FIX-1`, `NonMonotonicTimestamp #8`), a 64-snapshot persistent ring buffer for historical floor lookup, and atomic `disable_lab_mode()` (`lastprice()` gated on `lab_mode == true`). |
| `oracle-guard` | `CC7B37ZGJZXO4FKOPQ7CB2FL3XH6QG2PWZQGYNEGRMPPMJSY3BL774Q6` | Fault-tolerant 3-feed SEP-40 aggregator (`min_quorum = 2`), per-feed `max_staleness_secs` (`900s` fast feeds / `86,400s` RedStone push), active outlier pruning (`is_outlier` / `pruned_count`), `inspect_feeds_at`/`get_guarded_price_at` rejecting zero/future targets (`FIX-2`, `InvalidTargetTimestamp #7`), and staleness preservation on `update_feeds` (`FIX-3`). |
| `prediction-market` | `CBCDXDJYSVXOETHE2GFG63EZDKMWAL2XNGQEEK2DOTA6HTOKYO36WEKX` | Pari-mutuel XLM SAC escrow (`0%` Testnet fee, `0.1 XLM` min stake), CEI bet flow, historical `expiry_time` settlement, 1-sided 100% auto-refund, and `1,800s` emergency escape hatch checked against `inspect_feeds_at(expiry_time)` (`Error #17` blocks griefing when historical expiry is healthy). |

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
- **Judge Wallet & Mainnet gate:** Ephemeral Friendbot `sessionStorage` wallets are strictly Testnet-only. Internal Gemini Neon XHigh review ([`docs/SECURITY-AUDIT.md`](./SECURITY-AUDIT.md)) found `0 CRITICAL / 0 HIGH / 0 MEDIUM / 3 LOW / 4 INFO`, and the 12,000-case deterministic BigInt mirror ([`evidence/fuzz-math-10k.json`](../evidence/fuzz-math-10k.json)) passed `12,000/12,000`. Mainnet deployment remains gated on multisig admin, KMS-isolated keys, native Rust `proptest` (`BM-2612-003`), external Blind Red-Team Audit (`BM-2612-002`), and explicit team approval.
