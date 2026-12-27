# JUDGES.md — Bellmark V3 Verification Map (SDF 100-Point Rubric)

**Project:** Bellmark (rebranded from OrbitGuard) · **Hackathon:** Stellar Hacks: Full Orbit (DoraHacks `#2507`)  
**Network:** Stellar Protocol 30 ("Bell") Testnet · **Canonical Manifest:** [`deployments/testnet.json`](./deployments/testnet.json)

Every claim below links directly to an on-chain transaction, reproducible CLI command, or recorded evidence file.

---

## 1. Quick Start (1 Command)

```bash
pnpm --dir web install && pnpm --dir web check:rpc && pnpm --dir web dev
```

Live check (`pnpm --dir web check:rpc`) verifies `Ledger` Protocol 30, `3/3` healthy feeds (Reflector + RedStone Adapter + Bellmark PQ Secondary), 4 V3 markets, and `place_bet` XDR simulation.

---

## 2. Claim → Verifiable Proof Map

### Innovation (25 pts)
| Claim | Exact Proof |
|---|---|
| **Native Protocol 30 CAP-87 ML-DSA-44 verification** (`env.crypto().ml_dsa_44_verify`, FIPS 204 Level 2) | Contract [`CDNNRS…AMGP`](https://stellar.expert/explorer/testnet/contract/CDNNRS6E55LYMVGK4DB3XMNVT4335ZPNPDHHMSBGXSWGNBGTEXK6AMGP) · Signer TX [`16dcf966…`](https://stellar.expert/explorer/testnet/tx/16dcf966ad3f47c66ee0e81da1b6181dd7ea117824bec5fae14e4e9662ef5903) · PQ Submit TX [`02d3e26c…`](https://stellar.expert/explorer/testnet/tx/02d3e26c52a15f92a5a43d0eec9e7ddd3c10563d91579b46b9661867d3aeee4a) |
| **Live RedStone MultiFeed wrapped to SEP-40** (`CBIHT4…`, XLM/BTC/ETH, `ms → s`, `U256 → i128`) | Adapter [`CA7RCL…542O`](https://stellar.expert/explorer/testnet/contract/CA7RCL5KQQEVPUW7ST34YU536EDXWTDHXDT5L2EK2H5LH7KLYTZI542O) · Staleness TX [`7758a9d7…`](https://stellar.expert/explorer/testnet/tx/7758a9d709d1efffa70e637d457a2c9f04cc7890f997b2f28a622852dcdbe89e) |
| **3-feed outlier pruning (`is_outlier` / `pruned_count`)** | +15% spoof TX [`19855036…`](https://stellar.expert/explorer/testnet/tx/19855036b02b6d480fc61dbf62913fe2ab2a3ed5565bd276372cec03e7033f57) → `healthy=true, pruned=1, spread_bps=22` (historical unaffected `31 bps`) · Clear TX [`d9c2e060…`](https://stellar.expert/explorer/testnet/tx/d9c2e06048a07de7627d107aabb9252a6d39220a6b712fad9c85c74020008216) |

### Market Fit (25 pts)
| Claim | Exact Proof |
|---|---|
| **Historical `expiry_time` settlement** (closes caller-timing exploits) | `prediction-market` [`CBCDXD…WEKX`](https://stellar.expert/explorer/testnet/contract/CBCDXDJYSVXOETHE2GFG63EZDKMWAL2XNGQEEK2DOTA6HTOKYO36WEKX) · Settle TX [`bd48a2c5…`](https://stellar.expert/explorer/testnet/tx/bd48a2c51fe607e23939e097fcf22c24e4aa5f54d223871d76c09c9d90a08982) · Claim TX [`85c3e9b7…`](https://stellar.expert/explorer/testnet/tx/85c3e9b7706bb03a86498f6be3cdec5eb31e8a4173a65a820a5b4ffad9bf28f4) |
| **Reusable 6-line DeFi primitive (`oracle-guard`)** | Guard [`CC7B37…74Q6`](https://stellar.expert/explorer/testnet/contract/CC7B37ZGJZXO4FKOPQ7CB2FL3XH6QG2PWZQGYNEGRMPPMJSY3BL774Q6) · Docs tab / `crates/sep40/src/lib.rs` |
| **Zero-LP pari-mutuel & anti-griefing escape hatch** | `MIN_BET_STROOPS = 1_000_000` (0.1 XLM), 1-sided 100% auto-refund, `Error #17` blocks emergency refund when expiry snapshot is healthy |

### Working Product (30 pts)
| Claim | Exact Proof |
|---|---|
| **4 live V3 contracts with ~30d TTLs** | Verified via `pnpm --dir web check:rpc` and `deployments/testnet.json` |
| **Zero-setup Judge Wallet, 3-Feed 2-Tier Chart & live Chaos Lab** | Web app: live 3-feed chart (`Reflector` + `RedStone Adapter ◆` + `Bellmark CAP-87 PQ`) with `Tier 1: +15% Pruned (2/3 healthy)` vs `Tier 2: Halt #15` previews, 1-Click Testnet Judge Wallet (Friendbot), 60s Express launcher, and zero-gas Protocol 30 RPC verifiers (`pq_signer()` SHA-256 inspector + `inspect_feeds_at` + live `GuardError #7`) |
| **3 open 14-day two-sided markets** | `#2 XLM` ([TX](https://stellar.expert/explorer/testnet/tx/c704bd3a6ba6ec73c4867e65b8563639e1427ca6af5f6e4214b2ce7845f1193f)) · `#3 ETH` ([TX](https://stellar.expert/explorer/testnet/tx/fad379539ffcff8cb650852673323f9013c2565de3d7112cf0767678011435d3)) · `#4 BTC` ([TX](https://stellar.expert/explorer/testnet/tx/630c8f39228932533b0559fe203f1e15119d4d7e393474b8658399488acfd25d)) |

### Code Quality & Empirical Evidence (20 pts)
| Claim | Exact Proof |
|---|---|
| **Pre-audit fixes `FIX-1/2/3` verified** | `FIX-1` monotonic timestamps (`#8` in `secondary-oracle`), `FIX-2` reject zero/future `target_timestamp` (`#7` in `oracle-guard` — live RPC confirmed), `FIX-3` preserve `feed_staleness_secs` on `update_feeds` |
| **30-day multi-venue replay (2,163 hourly ticks)** | `node scripts/replay-historical-30d.mjs` → [`evidence/replay-report.json`](./evidence/replay-report.json) (`0` natural false halts; `2,157/2,157` spoofed ticks pruned in 3-feed mode; `2,157/2,157` halted `#5` in 2-feed mode) |
| **Stellar Registry Testnet (Reproducible Build)** | `unverified/bellmark-oracle-guard@3.1.0` · WASM `c912309f…e846` (`17,868 B`, `rustc 1.100.1`, byte-identical to deployed `CBX7G7…YO2Y`) · TX [`f5b5b5cd…`](https://stellar.expert/explorer/testnet/tx/f5b5b5cddc9edb6c642bd41f4faf333a2062be531127b472e9d4b1f287a5202c) |
| **Native Rust `proptest` 29,000 cases + 52/52 tests** | [`evidence/fuzz-report.json`](./evidence/fuzz-report.json) (`29,000/29,000 PASS` across 4 V3.1 contracts; `52/52` workspace tests `rustc 1.100.1`; M1 512-entry checkpoint ring `CBT5B2…` wired TX `3b467178…`) |
| **18-scenario extreme stress replay** | `node scripts/stress-replay-extreme.mjs` → [`evidence/stress-replay-report.json`](./evidence/stress-replay-report.json) (30–90% crashes, 20% flash-crash, depegs, ±3% spread blowouts, collusion) |
| **External Astra Functional Verification (`BM-2612-005`)** | `gpt-6.3-astra @ 1df0e26`: **all 7 criteria CLOSED (`0C / 0H / 0M / 0L`)** (static functional scope; runtime adversarial scope noted openly) |
| **50 bps Fee Split & Multi-Collateral Proof (V3.1)** | Market `#1` XLM ([settle `d1b9808e…`](https://stellar.expert/explorer/testnet/tx/d1b9808e0745e4475dba0a5147826753235b2d9570b3c791f49e9333abe58a68), `1.25M` keeper + `1.25M` treasury) · Market `#5` USDC SAC ([settle `0c67236f…`](https://stellar.expert/explorer/testnet/tx/0c67236f515d4788fce0d6d25874d01b76dee179e26ece6769cf6d657ea39264), `50k` keeper + `50k` treasury) |
| **Deterministic 12,000-case CI mirror (Node BigInt)** | `node scripts/fuzz-invariants-10k.mjs` → [`evidence/fuzz-math-10k.json`](./evidence/fuzz-math-10k.json) (`12,000/12,000 PASS`) |
| **Internal security audit (Gemini Neon XHigh, 5 `.rs` files @ `49f5306`)** | [`docs/SECURITY-AUDIT.md`](./docs/SECURITY-AUDIT.md) — **`CRITICAL: 0 \| HIGH: 0 \| MEDIUM: 0 \| LOW: 3 \| INFO: 4`** (`GO` for Testnet; Mainnet gated) |
| **Relayer unit tests** | `node --test scripts/sync-secondary-oracle.test.mjs` (`6/6 PASS`) |
| **Rust tests** | `cargo test --workspace` (31+ tests on Slice A; +3 regression tests in `3e9e6aa`) |

---

## 3. Honest Disclosures & Pending Pre-Mainnet Gates

- **Historical retention window (`DOC-5`):** Reflector Testnet keeps ~20–22h of 5-minute buckets, RedStone MultiFeed keeps 10 records/feed, and `secondary-oracle` keeps a 64-snapshot ring buffer. Markets left unsettled beyond those windows fall back safely to `trigger_emergency_refund()` (100% principal refund).
- **In-flight & roadmap disclosures:**
  - External `gpt-6.3-astra` static functional review (`BM-2612-005 @ 1df0e26`) confirmed `0C / 0H / 0M / 0L` across all 7 criteria; runtime adversarial penetration testing precedes high-TVL Mainnet options markets.
  - Read-only Mainnet `oracle-guard` deployment (`docs/MAINNET-READONLY-PLAN.md`, zero user custody) & 1080p demo video are tracked in `BM-2612-006`.
  - Long-term sustainability: **Phase 4 Bonded Post-Quantum Relayer Network** (slashable `XLM`/`USDC` or `$BELL` utility bonds earning a share of the `25 bps` treasury settlement fee).
