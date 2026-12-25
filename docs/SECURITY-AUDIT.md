# Bellmark V3 — Internal Security Audit Report (Gemini Neon XHigh)

- **Audit Date:** 2026-12-25
- **Target Commit:** `49f5306` (contract code unchanged since Slice A merge `90b2fd8`; verified `git diff 90b2fd8 -- contracts/ crates/` is empty)
- **Auditor:** Antigravity Lead Orchestrator — **Internal Line-by-Line Review (Gemini Neon XHigh)**
- **External Blind Audit Status:** Queued separately in Blackboard task **`BM-2612-002`** (Hermes #1 Astra super-diet blind red-team audit — *not yet completed; this document does NOT substitute for `BM-2612-002`*)
- **Verdict:** **`GO` for Stellar Protocol 30 Testnet & Hackathon Submission** · **`NO-GO` for Mainnet until `BM-2612-002` + `BM-2612-003` close and explicit team approval is granted.**

---

## 1. Scope (5 Core Rust Source Files)

1. `crates/sep40/src/lib.rs` — shared SEP-40 trait, `FeedReading`, `GuardSnapshot`, `GuardError` (`#1–#7`), `OracleGuardInterface`
2. `contracts/redstone-sep40-adapter/src/lib.rs` — RedStone MultiFeed (`CBIHT4…`) → SEP-40 adapter (`U256 → i128`, `ms → s`, 10-record history floor)
3. `contracts/secondary-oracle/src/lib.rs` — CAP-87 ML-DSA-44 + Ed25519 oracle, monotonic nonce & timestamp (`FIX-1` `#8`), 64-snapshot ring buffer, atomic `disable_lab_mode()`
4. `contracts/oracle-guard/src/lib.rs` — 3-feed fault-tolerant median, per-feed `max_staleness_secs`, outlier pruning, `FIX-2` (`InvalidTargetTimestamp` `#7`), `FIX-3` (preserve staleness on `update_feeds`)
5. `contracts/prediction-market/src/lib.rs` — Native XLM SAC pari-mutuel binary options settling via `get_guarded_price_at(asset, expiry_time)`

---

## 2. Summary of Findings

| Severity | Count | Status |
|---|---|---|
| **CRITICAL** | **0** | Clear |
| **HIGH** | **0** | Clear |
| **MEDIUM** | **0** | Clear |
| **LOW** | **3** | Documented (post-hackathon hardening backlog) |
| **INFO** | **4** | Informational / cosmetic notes |

---

## 3. Verified Security Controls (Checked Line-by-Line)

- **Access Control & Auth:** Every admin/config mutation calls `admin.require_auth()`. Market bets/claims authenticate the user (`bettor.require_auth()`). Testnet-only `set_lab_override` / `clear_lab_override` strictly require `lab_mode == true`; `disable_lab_mode()` atomically clears every active override and `lastprice()` ignores overrides when `lab_mode == false`.
- **Arithmetic & Overflow Safety:** `oracle-guard::calc_bps` uses `checked_mul(10_000)` + `checked_div(base)` returning `u32::MAX` on overflow so extreme spoofs always trip the circuit breaker. `sorted_median` uses `a + (b - a) / 2`. `normalize_price` rejects `raw <= 0` and `decimals > 38`.
- **Reentrancy / CEI Pattern:** `prediction-market::claim` marks `pos.claimed = true` and writes persistent storage *before* invoking `token.transfer(...)`.
- **Pre-Audit Regressions (`FIX-1/2/3`):**
  - `FIX-1`: `secondary-oracle` strictly rejects `timestamp <= last.timestamp` with `OracleError::NonMonotonicTimestamp (#8)`.
  - `FIX-2`: `oracle-guard::get_guarded_price_at` rejects `target_timestamp == 0` or `> ledger.timestamp()` with `GuardError::InvalidTargetTimestamp (#7)` and never mutates `LastAccepted`.
  - `FIX-3`: `oracle-guard::update_feeds` preserves per-feed `feed_staleness_secs` overrides by feed address.
- **Anti-Griefing & Zero-Custody Safety:** `MIN_BET_STROOPS = 1_000_000` (`0.1 XLM`) prevents dust sabotage. One-sided pools auto-refund 100%. `trigger_emergency_refund` checks `inspect_feeds_at(expiry_time)` and reverts with `Error #17` when expiry feeds are healthy.

---

## 4. Low & Informational Findings

### LOW Findings (`3`)

- **`LOW-1` — Newest-first record selection before conversion**
  - **Location:** `contracts/redstone-sep40-adapter/src/lib.rs:145-158`
  - **Detail:** `price()` selects the newest RedStone record by `package_timestamp` *before* calling `Self::convert()`. If RedStone ever wrote a malformed `0`-price record at the newest timestamp, the adapter would return `None` instead of falling back to the prior valid record.
  - **Impact:** Fail-closed availability dip on one feed (3-feed quorum stays healthy via Reflector + Secondary). Zero fund-loss risk.
  - **Recommended fix:** Filter/convert valid positive records before picking the newest floor-aligned timestamp.

- **`LOW-2` — Missing upper-bound future timestamp check on signed oracle writes**
  - **Location:** `contracts/secondary-oracle/src/lib.rs:191-224`
  - **Detail:** `submit_signed_price` and `submit_pq_signed_price` enforce strict monotonicity (`timestamp > last.timestamp`) but do not enforce `timestamp <= env.ledger().timestamp() + MAX_FUTURE_SKEW_SECS`. A compromised relayer key submitting `u64::MAX` could permanently block subsequent updates via `FIX-1`.
  - **Impact:** Requires compromised oracle signing key; `oracle-guard` still rejects future timestamps on reads via `MAX_FUTURE_SKEW_SECS` (`60s`).
  - **Recommended fix:** Add `timestamp <= env.ledger().timestamp().saturating_add(MAX_FUTURE_SKEW_SECS)` inside `check_price_and_nonce`.

- **`LOW-3` — `create_market` does not pre-validate `asset` against `oracle-guard`**
  - **Location:** `contracts/prediction-market/src/lib.rs:236-296`
  - **Detail:** Any caller can create a market record for an unsupported asset symbol.
  - **Impact:** Zero collateral can be escrowed because `place_bet` enforces `guard.try_inspect_feeds` and rejects unsupported assets (`Error #14`). Only minor market-list clutter risk.
  - **Recommended fix:** Require healthy/supported asset check in `create_market` or restrict allowed symbols to configured registry assets.

### Informational Notes (`4`)

- **`INFO-1`:** Cosmetic doc comment still referencing "OrbitGuard" in `crates/sep40/src/lib.rs:22`.
- **`INFO-2`:** `redstone-sep40-adapter` init check on self-address and read-only TTL bump semantics (`contracts/redstone-sep40-adapter/src/lib.rs:91-102`).
- **`INFO-3`:** `calc_bps` uses floor truncation for fractional `< 1 bps` spreads (`contracts/oracle-guard/src/lib.rs:113`).
- **`INFO-4`:** Multi-winner integer stroop floor division can leave `<= winners - 1` stroops of indivisible dust in the contract escrow (`contracts/prediction-market/src/lib.rs:518-534`).

---

## 5. Complementary Verification & Pending External Gates

- **Deterministic 12,000-Case Invariant Fuzz (Node BigInt Mirror):** `node scripts/fuzz-invariants-10k.mjs` → `evidence/fuzz-math-10k.json` (mirrored to `web/src/data/fuzz-math-10k.json`).
- **30-Day Empirical Multi-Venue Replay:** `node scripts/replay-historical-30d.mjs` → `evidence/replay-report.json` (`2,163` ticks, `0` false halts, `2,157/2,157` `+15%` spoofs pruned in 3-feed mode).
- **Pending Pre-Mainnet Gates:**
  - `BM-2612-002`: External Blind Red-Team Audit (Hermes #1 Astra).
  - `BM-2612-003`: Native Rust `proptest` (`10,000+` cases against Soroban host) + Testnet Stellar Registry reproducible build.
