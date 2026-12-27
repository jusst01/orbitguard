# Bellmark V3.1 Whitepaper — Post-Quantum Multi-Oracle Architecture, Economics & Sustainability

**Version:** 3.1 (rebranded from OrbitGuard · Stellar Hacks: Full Orbit — Protocol 30 "Bell" Testnet)  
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
| `redstone-sep40-adapter` | `CBT5B2WDVUGATHOC72XOCT2PMAT4ZJFNYQKBGPPDFM4ZANJB2JZE7BNV` | Wraps official RedStone Testnet MultiFeed (`CBIHT4HVRIT5OMVLSXZ44J2ZAXYBDDGOSCN3LTN2DOC6SWHDS5IP6BK3`) into SEP-40 for XLM/BTC/ETH with overflow-safe `U256→i128`, `ms→s` timestamp conversion, conversion-first `newest_valid` fallback (`LOW-1`), and a **512-entry binary-search checkpoint ring** closing Astra `M1`. |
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

## 5. Market Differentiation, Economics & Phase 4 Bonded Post-Quantum Relayer Network

### Why Bellmark Solves Real Options & Prediction-Market Pain Points
- **Zero-Dispute vs. Polymarket/UMA & Scam-Wick Protection:** Voting-based resolution lets whales dispute high-stakes markets, and single-oracle feeds let one bad exchange wick settle options wrong. Bellmark settles deterministically against a 3-feed median at historical `expiry_time`, pruning single-feed spoofs (`2/3 healthy`) and halting fail-closed on catastrophic divergence.
- **Zero-LP, Zero-Greeks vs. 0DTE & AMM Options (Lyra/Hegic):** Retail traders lose to wide spreads, IV/theta crush, and complex Greeks, while AMM option LPs bleed to toxic flow. Bellmark's pari-mutuel micro-options need **zero passive LPs** and fit **Stellar FX (EUR/JPY), crypto, and RWA spreads** with per-market XLM/USDC SAC collateral.

### Live On-Chain Revenue & Sustainability (Shipped in V3.1)
- **50 bps settlement fee** (`hard-cap 200 bps`, `0%` on 1-sided refunds):
  - **`25 bps` permissionless keeper bounty** paid directly to any caller executing `settle(keeper, market_id)`.
  - **`25 bps` protocol treasury fee** funding continuous multi-oracle infrastructure.

### Phase 4 Sustainability: Bonded Post-Quantum Relayer Network (Q3 2027+)
Rather than relying on inflationary token emissions or a single operator key, Bellmark decentralizes its CAP-87 ML-DSA-44 feed through a **Bonded Post-Quantum Relayer Network**:
1. **Slashable Security Bond:** Independent ML-DSA-44 relayer operators lock an on-chain bond in `XLM`/`USDC` (or an optional `$BELL` utility token).
2. **Automated Outlier Slashing:** Feeds repeatedly flagged and pruned as outliers by `oracle-guard` trigger deterministic slashing of the operator's bond — making manipulation economically negative.
3. **Real Fee-Backed Yield:** Honest operators earn a pro-rata share of the **`25 bps` treasury settlement fee**, aligning long-term security directly with real protocol volume.

---

## 6. Empirical Evidence, Verification & Honest Scope

- **Tests & Native Fuzzing (`rustc 1.100.1`):** **`52/52` workspace tests PASS** and **`29,000/29,000` native Rust `proptest` cases PASS** ([`evidence/fuzz-report.json`](../evidence/fuzz-report.json)), plus `12,000/12,000` Node BigInt CI mirror ([`evidence/fuzz-math-10k.json`](../evidence/fuzz-math-10k.json)).
- **18-Scenario Extreme Stress Replay:** `node scripts/stress-replay-extreme.mjs` ([`evidence/stress-replay-report.json`](../evidence/stress-replay-report.json)) covering 30–90% crashes, 20% 1-tick flash crashes, persistent venue depegs, ±3% spread blowouts, stale feeds, and 2-of-3 collusion.
- **External Audit (`BM-2612-005` @ `1df0e26`):** `gpt-6.3-astra` verified **all 7 functional criteria CLOSED (`0C / 0H / 0M / 0L`)** (`M1`, `M2`, `LOW-1/2/3`, `fee-split`, `collateral_token`); static functional scope — runtime adversarial penetration testing precedes high-TVL Mainnet options markets.
- **Historical retention & keeper cadence:** Reflector Testnet retains ~20–22h of 5-minute buckets, `secondary-oracle` retains 64 snapshots, and RedStone M1 adapter (`CBT5B2…7BNV`) keeps a **512-entry binary-search checkpoint ring** (capturing up to 10 source records per keeper call). Markets unsettled past retention fall back safely to permissionless `trigger_emergency_refund()` (100% principal safe).
- **Testnet Chaos Lab & Mainnet gate:** `lab_mode: true` is strictly Testnet-only (`disable_lab_mode()` atomically clears overrides for sealed Mainnet builds). Ephemeral Friendbot `sessionStorage` wallets are Testnet-only. Read-only Mainnet `oracle-guard` plan lives in [`docs/MAINNET-READONLY-PLAN.md`](./MAINNET-READONLY-PLAN.md) (zero user custody).
