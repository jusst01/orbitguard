# OrbitGuard — Architecture & Design Specification

**Hackathon:** Stellar Hacks: Full Orbit (DoraHacks)  
**Target Network:** Stellar Protocol 30 ("Bell") Testnet  
**Positioning:** Oracle-Guarded Prediction & Binary Options Market on Stellar  

## 1. Core Contracts (Modular 3-Contract Architecture)

1. **`secondary-oracle` (SEP-40 Signed Attestation Oracle + Testnet Attack Lab)**
   - Implements SEP-40 interface (`lastprice`, `price`, `decimals`, `resolution`, `assets`).
   - Production price updates verify on-chain Ed25519 signatures (`env.crypto().ed25519_verify`) over a domain-separated payload `(contract_id, asset, price, timestamp, nonce)` with monotonic per-asset nonce replay protection.
   - Exposes a clearly isolated **Testnet Chaos-Lab** mode (`set_lab_override` / `clear_lab_override`) gated to explicit lab mode so judges can trigger real on-chain staleness or >2% manipulation faults without corrupting production feeds.

2. **`oracle-guard` (Multi-Oracle Median & Circuit Breaker)**
   - Reads ≥ 2 SEP-40 oracles on-chain:
     - Feed #1: Live **Reflector Testnet External CEX/DEX Oracle** (`CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63`).
     - Feed #2: OrbitGuard **`secondary-oracle`** (SEP-40 Ed25519 signed feed).
     - Extensible to 3+ SEP-40 feeds.
   - Normalizes all feed prices to 8 decimals (`10^8`) via each oracle's `decimals()`.
   - Enforces 4 on-chain circuit-breaker invariants:
     1. Rejects non-positive prices (`price <= 0`).
     2. Staleness + Quorum: `ledger_ts.saturating_sub(feed.timestamp) <= max_staleness_secs` (default `900s`) across at least `min_quorum` feeds (`InsufficientFreshFeeds`).
     3. Cross-Feed Deviation: `(max - min) * 10_000 / median <= max_deviation_bps` (default `200` bps = `2.00%`) (`OracleDeviationExceeded`).
     4. Jump Guard: against last accepted guarded price per asset, rejects sudden uncorroborated jumps `> max_jump_bps` (default `1000` bps = `10%`) (`PriceJumpExceeded`).
   - Hardened for **Protocol 30 CAP-0088** (consecutive ledgers may share the exact same whole-second `env.ledger().timestamp()`).

3. **`prediction-market` (Pari-Mutuel Binary Options Market)**
   - Collateral: Real **Testnet Native XLM SAC** (`CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`) via SEP-41 `token::Client`.
   - Lifecycle: `Open` (`now < lock_time`) → `Locked` (`lock_time <= now < expiry_time`) → `Settled(Yes | No)` (`now >= expiry_time`, reading `oracle-guard::get_guarded_price`) **OR** `Refunded`.
   - Betting (`place_bet`) checks oracle health before accepting stake so users cannot bet into a broken oracle state.
   - Zero-LP-risk Pari-Mutuel math (`0%` protocol fee on Testnet): winner payout = `user_stake * (yes_pool + no_pool) / winning_pool`.
   - One-sided pool safety: if either side has `0` stake at expiry, market transitions to `Refunded` (100% principal return, no division-by-zero).
   - **Emergency Escape Hatch (`trigger_emergency_refund`):** if `now >= expiry_time + grace_period` and market is still unsettled (e.g., oracle permanently halted/tripped), anyone can transition the market to `Refunded` so funds are never locked.
