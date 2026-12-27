# AGENTS.md — Bellmark V3 (ex-OrbitGuard)

Machine- and judge-readable quickstart for running, inspecting, and verifying **Bellmark V3** on Stellar Protocol 30 ("Bell") Testnet.

## One-Command Start & Live Verification

```bash
pnpm --dir web install && pnpm --dir web check:rpc && pnpm --dir web dev
```

Note: `package.json` lives in `web/`, not the repository root.

## Repository Layout

- `crates/sep40/` — shared SEP-40 trait, `FeedReading` (`is_outlier`), `GuardSnapshot` (`pruned_count`), `GuardError` (`#1–#7`), `OracleGuardInterface` (`inspect_feeds_at`, `get_guarded_price_at`).
- `contracts/redstone-sep40-adapter/` — wraps live RedStone Testnet MultiFeed (`CBIHT4...`) into SEP-40 (XLM/BTC/ETH, `U256 -> i128`, `ms -> s`; source history is capped at 10 records by RedStone itself, so BM-2612-005 adds permissionless `checkpoint(asset)` persistent ring, 512/asset, hourly keeper cadence, merged into the `price` floor lookup).
- `contracts/secondary-oracle/` — Protocol 30 **CAP-87 ML-DSA-44** + Ed25519 oracle, shared monotonic nonce, strictly monotonic timestamp (`FIX-1` `#8`), 64-snapshot ring buffer, atomic `disable_lab_mode()`.
- `contracts/oracle-guard/` — 3-feed median, per-feed `max_staleness_secs`, outlier pruning, `FIX-2` (`InvalidTargetTimestamp` `#7`), `FIX-3` (preserve staleness on `update_feeds`).
- `contracts/prediction-market/` — Native XLM SAC pari-mutuel binary options settling via `get_guarded_price_at(asset, expiry_time)`.
- `evidence/fuzz-report.json` — **29,000-case** native Rust `proptest` + **52/52** workspace tests across all 4 V3.1 contracts (mirrored to `web/src/data/fuzz-report.json`).
- `scripts/stress-replay-extreme.mjs` — 18-scenario crash/depeg/spread-blowout/collusion replay (`evidence/stress-replay-report.json` + mirrored `web/src/data/stress-replay-report.json`).
- `scripts/fuzz-invariants-10k.mjs` — 12,000-case deterministic BigInt property invariant fuzz CI mirror (`evidence/fuzz-math-10k.json` + mirrored `web/src/data/fuzz-math-10k.json`).
- `docs/MAINNET-READONLY-PLAN.md` — gated read-only Stellar Mainnet deployment runbook & ETH (Base) → XLM funding routes.
- `scripts/replay-historical-30d.mjs` — reproducible 30-day multi-venue replay (`evidence/replay-report.json` + mirrored `web/src/data/replay-report.json`).
- `docs/SECURITY-AUDIT.md` — internal Gemini Neon XHigh line-by-line review of the 5 core Rust files (`0 CRITICAL / 0 HIGH / 0 MEDIUM / 3 LOW / 4 INFO`).
- `scripts/sync-secondary-oracle.mjs` — independent Kraken/Coinbase/Bitstamp relayer (supports `ORACLE_PQ_SEED_HEX` for ML-DSA-44 or `ORACLE_SIGNER_SECRET_HEX` for Ed25519).
- `deployments/testnet.json` — canonical V3 Testnet contract IDs, WASM hashes, TTLs, and verified TX proofs.
- `web/` — Next.js 15 / React 19 interactive terminal (Overview, Markets, Chaos Lab, Proofs, Docs).

## Verification Commands

- Live RPC smoke test (reads `deployments/testnet.json`): `pnpm --dir web check:rpc`
- Web typecheck, contrast, production build: `pnpm --dir web typecheck && pnpm --dir web check:contrast && pnpm --dir web build`
- Relayer unit tests: `node --test scripts/sync-secondary-oracle.test.mjs`
- 12,000-case invariant fuzz mirror: `node scripts/fuzz-invariants-10k.mjs`
- 30-day empirical replay: `node scripts/replay-historical-30d.mjs`
- Rust contracts (requires `rustc`/`cargo` + `wasm32v1-none`): `cargo test --workspace`

## Rules

- **Testnet only.** Do not deploy to Stellar Mainnet or commit `.env.local` / signing keys.
- All proof claims must match `deployments/testnet.json`, `evidence/replay-report.json`, and live RPC output.
