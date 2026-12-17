# OrbitGuard Phase 1 (Soroban Smart Contracts + Testnet Deploy) Implementation Plan

> **For agentic workers:** Execute task-by-task using TDD (red-green-refactor) and fresh verification commands before every claim.

**Goal:** Build, unit-test, and deploy OrbitGuard's 3 modular Soroban smart contracts (`secondary-oracle`, `oracle-guard`, `prediction-market`) onto Stellar Protocol 30 Testnet with real live Reflector SEP-40 integration and verified end-to-end Testnet transactions.

**Architecture:** Cargo workspace under `C:\Users\jallu\.gemini\antigravity\scratch\orbitguard` containing three independent `soroban-sdk` v30 crates compiled to `wasm32v1-none`. Shared SEP-40 types follow Reflector's exact XDR layout (`Asset::Stellar(Address) | Asset::Other(Symbol)`, `PriceData { price: i128, timestamp: u64 }`).

**Tech Stack:** Rust (`wasm32v1-none`), `soroban-sdk` v30, `stellar-cli` v30, Stellar Testnet RPC (`https://soroban-testnet.stellar.org`).

**Spec:** `docs/design.md`

## Global Constraints
- Target `wasm32v1-none`, `soroban-sdk = "30.0.0"` (or latest 30.x compatible with installed `stellar-cli`).
- Never commit private keys, seed phrases, `.env`, or Testnet secret keys to git.
- CAP-0088 safe: never assume consecutive ledgers have strictly increasing `env.ledger().timestamp()`; use `>=` and `saturating_sub`.
- Live Reflector Testnet CEX/DEX Oracle: `CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63`.
- Live Testnet Native XLM SAC: `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`.

## Review Focus (Edge Cases Pinned by Tests)
1. **CAP-0088 same-second consecutive ledgers:** placing a bet and locking/settling when `feed.timestamp == ledger_ts` or two actions occur in the same Unix second must not underflow or allow double claims.
2. **One-sided pool at expiry:** if only YES bettors exist (`no_pool == 0`), `settle` transitions cleanly to `Refunded` and returns 100% principal without division-by-zero.
3. **Stale / manipulated oracle circuit trip + emergency escape hatch:** when feeds diverge >200 bps or go stale >900s, `settle` fails with typed error; after `expiry_time + grace_period`, `trigger_emergency_refund` unlocks 100% principal refund.
4. **Ed25519 replay & tampering on `secondary-oracle`:** reusing an old nonce or modifying price/timestamp fails signature/nonce verification.
5. **Double-claim & wrong-side claim prevention:** winning bettor can claim only once; losing bettor receives explicit error (`NothingToClaim`).

---

### Task 1: Toolchain Setup & Live Reflector Testnet Verification
- Install Rust toolchain + `wasm32v1-none` target + `stellar-cli` prebuilt binary.
- Verify `rustc --version`, `rustup target list --installed`, `stellar --version`.
- Query live Reflector Testnet contract `CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63` (`decimals`, `resolution`, `lastprice` for `XLM`, `BTC`, `ETH`) to verify exact live XDR & freshness.

### Task 2: `secondary-oracle` Contract (SEP-40 + Ed25519 Signed Updates + Chaos Lab)
**Files:**
- `Cargo.toml` (workspace)
- `contracts/secondary-oracle/Cargo.toml`
- `contracts/secondary-oracle/src/lib.rs`
- `contracts/secondary-oracle/src/test.rs`

**Interfaces:**
- `init(env, admin: Address, signer_pubkey: BytesN<32>, decimals: u32, resolution: u32)`
- `submit_signed_price(env, asset: Symbol, price: i128, timestamp: u64, nonce: u64, signature: BytesN<64>)`
- `set_lab_override(env, caller: Address, asset: Symbol, price: i128, timestamp: u64)` (admin or open Testnet lab flag for demo assets)
- `clear_lab_override(env, caller: Address, asset: Symbol)`
- SEP-40 read interface: `decimals() -> u32`, `resolution() -> u32`, `lastprice(asset: Asset) -> Option<PriceData>`, `price(asset: Asset, timestamp: u64) -> Option<PriceData>`, `assets() -> Vec<Asset>`

**TDD Steps:** Write failing tests (Ed25519 valid update, invalid signature rejection, nonce replay rejection, SEP-40 read, lab override + clear) → run `cargo test -p secondary-oracle` (RED) → implement minimal contract → run tests (GREEN) → commit.

### Task 3: `oracle-guard` Contract (Multi-Oracle Median + Circuit Breaker)
**Files:**
- `contracts/oracle-guard/Cargo.toml`
- `contracts/oracle-guard/src/lib.rs`
- `contracts/oracle-guard/src/test.rs`

**Interfaces:**
- `init(env, admin: Address, feeds: Vec<Address>, min_quorum: u32, max_staleness_secs: u64, max_deviation_bps: u32, max_jump_bps: u32)`
- `get_guarded_price(env, asset: Symbol) -> Result<GuardedPrice, GuardError>` (writes `last_accepted_price` when healthy; emits `GuardPassed` / `CircuitTripped`)
- `inspect_feeds(env, asset: Symbol) -> GuardSnapshot` (non-reverting telemetry read for frontend & pre-checks: returns per-feed normalized price, age, spread_bps, healthy flag, reason code)
- `get_config(env) -> GuardConfig`, `update_feeds(env, feeds: Vec<Address>)` (admin auth)

**TDD Steps:** Write failing tests (2-feed & 3-feed median normalization across 14-dec and 8-dec feeds, CAP-0088 `feed_ts == ledger_ts` safe, stale feed trips `InsufficientFreshFeeds`, >200 bps spread trips `OracleDeviationExceeded`, >1000 bps jump trips `PriceJumpExceeded`, `inspect_feeds` non-reverting telemetry) → run `cargo test -p oracle-guard` (RED) → implement → run tests (GREEN) → commit.

### Task 4: `prediction-market` Contract (Pari-Mutuel Binary Options + XLM SAC + Escape Hatch)
**Files:**
- `contracts/prediction-market/Cargo.toml`
- `contracts/prediction-market/src/lib.rs`
- `contracts/prediction-market/src/test.rs`

**Interfaces:**
- `init(env, admin: Address, oracle_guard: Address, collateral_token: Address, default_grace_period: u64)`
- `create_market(env, creator: Address, asset: Symbol, strike_price: i128, lock_time: u64, expiry_time: u64, is_above: bool) -> Result<u64, MarketError>`
- `place_bet(env, bettor: Address, market_id: u64, side: Side, amount: i128) -> Result<(), MarketError>`
- `settle(env, market_id: u64) -> Result<Market, MarketError>`
- `trigger_emergency_refund(env, market_id: u64) -> Result<Market, MarketError>`
- `claim(env, bettor: Address, market_id: u64) -> Result<i128, MarketError>`
- Views: `get_market(env, market_id: u64)`, `get_position(env, market_id: u64, bettor: Address)`, `market_count(env) -> u64`

**TDD Steps:** Write failing tests (create + bet YES/NO + settle YES + claim exact pari-mutuel payout, lock-time front-run rejection, oracle circuit trip blocks bet & blocks settle, emergency refund after grace period returns 100% principal, one-sided pool refunds cleanly, double-claim & losing-side claim rejected, CAP-0088 same-second bet/lock/settle) → run `cargo test -p prediction-market` (RED) → implement → run full `cargo test` workspace suite (GREEN) → build optimized WASMs with `stellar contract build` → commit.

### Task 5: Stellar Testnet Deployment & End-to-End On-Chain Verification
- Build all 3 WASMs (`target/wasm32v1-none/release/*.wasm`).
- Generate & Friendbot-fund dedicated Testnet deployer + demo bettor accounts (stored ONLY in local Stellar CLI config / gitignored `.env.local`, NEVER committed).
- Deploy `secondary-oracle`, `oracle-guard` (pointing to live Reflector Testnet + `secondary-oracle`), and `prediction-market` (pointing to `oracle-guard` + Native XLM SAC).
- Execute & capture real verified Testnet TX hashes for:
  1. Live Reflector + Secondary signed price read (`inspect_feeds` healthy, spread < 200 bps).
  2. `create_market` + YES bet + NO bet (real Testnet XLM transferred into contract).
  3. **Live Oracle Attack Demo:** inject +15% spoof on `secondary-oracle` → `settle` / `get_guarded_price` reverts on-chain with `OracleDeviationExceeded`!
  4. Clear spoof → restore healthy consensus → `settle` succeeds on-chain → winning bettor `claim`s XLM payout!
- Save verified Contract IDs & TX hashes to `deployments/testnet.json` (public addresses & TX hashes only — zero secrets!).
- Commit & generate clean **Phase 2 Handoff Prompt** for Next.js frontend + Vercel deployment + DoraHacks submission.
