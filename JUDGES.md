# JUDGES.md — Bellmark V3.1 Verification Map (SDF 100-Point Rubric)

**Project:** Bellmark (rebranded from OrbitGuard) · **Hackathon:** Stellar Hacks: Full Orbit (DoraHacks `#2507`)  
**Network:** Stellar Protocol 30 ("Bell") Testnet (3-feed + escrow + Chaos Lab) + **Mainnet guard live (read-only, 1 feed)** · **Manifests:** [`deployments/testnet.json`](./deployments/testnet.json) · [`deployments/mainnet-readonly.json`](./deployments/mainnet-readonly.json)

Every claim below links directly to an on-chain transaction, reproducible CLI command, or recorded evidence file.

**Headline:** A prediction market whose oracle cannot be quietly spoofed — a +15% single-feed attack is pruned live in the Chaos Lab, and the same oracle-guard is already live on Stellar Mainnet.

**Demo video (1080p, 141.6s):** https://youtu.be/SAOf2CJ6v4E ([1080p MP4 mirror](https://github.com/jusst01/orbitguard/releases/download/v3.1-demo/bellmark-v31-demo-1080p-v3.mp4))

## 0. Mainnet Guard — Live (read-only, honest 1-feed)

| Claim | Exact Proof |
|---|---|
| **Same V3.1 guard WASM live on Mainnet** (`c912309f…e846`, byte-identical to Testnet + Registry) | Contract [`CBEPWV2OH6NSUM2XSLOO3IONTX7T3BDBEEXK6CRZBQEOVKWWSNV2Q5DF`](https://stellar.expert/explorer/public/contract/CBEPWV2OH6NSUM2XSLOO3IONTX7T3BDBEEXK6CRZBQEOVKWWSNV2Q5DF) · Upload [`f7e5820a…`](https://stellar.expert/explorer/public/tx/f7e5820ad5688c0b481081d20b0334c6ce25238622f908ffeae964544b67e69c) · Create [`1362d16a…`](https://stellar.expert/explorer/public/tx/1362d16a47484b9bc8ed9449a33476cb07f27d72dd91c83381132854cce3eeec) · Init [`997aa383…`](https://stellar.expert/explorer/public/tx/997aa383b83d4037db3e9f0adb6a8eb363ebb45a2d8728693b1293376b86cea7) |
| **Healthy 1/1 at deploy, live reading on front page** | `inspect_feeds(XLM)` healthy 1/1 (Reflector External mainnet `CAFJZQWS…34DLN`, quorum 1, staleness 900s, deviation 200 bps, jump 1,000 bps) · live strip at https://bellmark-jusst.vercel.app · record [`deployments/mainnet-readonly.json`](./deployments/mainnet-readonly.json) |
| **Honest scope** | Mainnet = guard only, 1 feed, read-only. No escrow/market/user funds on mainnet. Full 3-feed product on Testnet below. |
| **Chaos Lab prune/restore on V3.1 (2026-12-28)** | Inject +15% TX [`bccfd9c8…`](https://stellar.expert/explorer/testnet/tx/bccfd9c8abcaa6c4432d9c74aad46dbe95650cea4e5740b6dc70bc69312160e5) (ledger 6,482,679, `lab_override_set` on secondary `CBDN7BNL…`) → outlier pruned 2/3 healthy → clear/restore TX [`f79ac31d…`](https://stellar.expert/explorer/testnet/tx/f79ac31d3549864b8e33a3210e80660336b88ca4ae7942dcff884472d5d84ca3) (ledger 6,482,681, back to 3/3) |

---

## 1. Quick Start (1 Command)

```bash
pnpm --dir web install && pnpm --dir web check:rpc && pnpm --dir web dev
```

Live check (`pnpm --dir web check:rpc`) verifies `Ledger` Protocol 30, `3/3` healthy feeds (Reflector + RedStone Adapter + Bellmark PQ Secondary), 5 V3.1 markets, and `place_bet` XDR simulation.

---

## 2. Claim → Verifiable Proof Map

### Innovation (25 pts)
| Claim | Exact Proof |
|---|---|
| **Native Protocol 30 CAP-87 ML-DSA-44 verification** (`env.crypto().ml_dsa_44_verify`, FIPS 204 Level 2) | Contract [`CBDN7BNL…TEYM`](https://stellar.expert/explorer/testnet/contract/CBDN7BNLQXE4XY3UP7JCSLG32EJCWM76QMISS7ZI6UWFMAD3OABATEYM) · Deploy [`650de729…`](https://stellar.expert/explorer/testnet/tx/650de7299e00d29635053673b03950822620b73816131e5da338632e1d511311) · Init [`de106e43…`](https://stellar.expert/explorer/testnet/tx/de106e43fcf2ba65532ba1996daaa6bbedbd8bb5367bbeeba98f727fa3de356c) · CAP-87 PQ Submit TX [`c00e8bc1…`](https://stellar.expert/explorer/testnet/tx/c00e8bc1aef0f4b915c710b0d6d275cef926d31c147f9556cd84ee5fecd6ecfc) |
| **Live RedStone MultiFeed wrapped to SEP-40** (`CBIHT4…`, XLM/BTC/ETH, `ms → s`, `U256 → i128`) | Adapter M1 [`CBT5B2WD…7BNV`](https://stellar.expert/explorer/testnet/contract/CBT5B2WDVUGATHOC72XOCT2PMAT4ZJFNYQKBGPPDFM4ZANJB2JZE7BNV) (512-entry checkpoint ring) · wiring TX [`3b467178…`](https://stellar.expert/explorer/testnet/tx/3b46717890635ffb2aeff3c9f7951f927eeafede4ada9317466074d498b2de1e) |
| **3-feed outlier pruning (`is_outlier` / `pruned_count`)** | V3.1 Chaos Lab 2026-12-28: inject [`bccfd9c8…`](https://stellar.expert/explorer/testnet/tx/bccfd9c8abcaa6c4432d9c74aad46dbe95650cea4e5740b6dc70bc69312160e5) → pruned 2/3 → restore [`f79ac31d…`](https://stellar.expert/explorer/testnet/tx/f79ac31d3549864b8e33a3210e80660336b88ca4ae7942dcff884472d5d84ca3) 3/3 · earlier +15% spoof TX [`19855036…`](https://stellar.expert/explorer/testnet/tx/19855036b02b6d480fc61dbf62913fe2ab2a3ed5565bd276372cec03e7033f57) → `healthy=true, pruned=1, spread_bps=22` (historical unaffected `31 bps`) · Clear TX [`d9c2e060…`](https://stellar.expert/explorer/testnet/tx/d9c2e06048a07de7627d107aabb9252a6d39220a6b712fad9c85c74020008216) |

### Market Fit (25 pts)
| Claim | Exact Proof |
|---|---|
| **Historical `expiry_time` settlement** (closes caller-timing exploits) | `prediction-market` [`CC5QKTZU…VGX`](https://stellar.expert/explorer/testnet/contract/CC5QKTZUTTFHXRBXMLP5R6KUFGPNAJ4NPGG26DBBT5JNPLRAEIAVUXGX) · Market `#1` XLM Settle TX [`d1b9808e…`](https://stellar.expert/explorer/testnet/tx/d1b9808e0745e4475dba0a5147826753235b2d9570b3c791f49e9333abe58a68) · Claim TX [`465a2cd0…`](https://stellar.expert/explorer/testnet/tx/465a2cd09da7430496a4e484ef1a4b71d48e88925b8609cccbd9121211e4041d) |
| **Reusable 5-line DeFi primitive (`oracle-guard`)** | Guard Testnet 3-feed [`CBX7G7IA…YO2Y`](https://stellar.expert/explorer/testnet/contract/CBX7G7IADU7B6FJSOHWECI74VXXLSPC3VC5BJIQ3SSVYRNTRYPK6YO2Y) · Guard Mainnet 1-feed [`CBEPWV2O…5DF`](https://stellar.expert/explorer/public/contract/CBEPWV2OH6NSUM2XSLOO3IONTX7T3BDBEEXK6CRZBQEOVKWWSNV2Q5DF) · 5-line import example in [`README.md`](./README.md) · client trait `crates/sep40/src/lib.rs`; first consumer = `prediction-market` escrow `CC5QKTZU…VGX` |
| **Zero-LP pari-mutuel & anti-griefing escape hatch** | `MIN_BET_STROOPS = 1_000_000` (0.1 XLM), 1-sided 100% auto-refund, `Error #17` blocks emergency refund when expiry snapshot is healthy |

### Working Product (30 pts)
| Claim | Exact Proof |
|---|---|
| **4 live V3.1 contracts with ~30d TTLs** | Verified via `pnpm --dir web check:rpc` and `deployments/testnet.json` |
| **Zero-setup Judge Wallet, 3-Feed 2-Tier Chart & live Chaos Lab** | Web app: live 3-feed chart (`Reflector` + `RedStone Adapter ◆` + `Bellmark CAP-87 PQ`) with `Tier 1: +15% Pruned (2/3 healthy)` vs `Tier 2: Halt #15` previews, 1-Click Testnet Judge Wallet (Friendbot), 60s Express launcher, and zero-gas Protocol 30 RPC verifiers (`pq_signer()` SHA-256 inspector + `inspect_feeds_at` + live `GuardError #7`) |
| **3 open 14-day two-sided markets** | `#2 XLM` ([TX](https://stellar.expert/explorer/testnet/tx/11e7c10583c53b7bc3e2f52ccd9a66f313dd5cbfad46729b008ce23cdf0193d5)) · `#3 ETH` ([TX](https://stellar.expert/explorer/testnet/tx/2df24ae7a4580badb21d27460cd043d4f8cd3dc0fbf12d8250fb9f0673dc0e87)) · `#4 BTC` ([TX](https://stellar.expert/explorer/testnet/tx/b280c69bf1685784fe13bbda4069f1ddcd763f60d559f4ee32ca9734c4982de5)) |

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
| **Internal security audit (Gemini Neon XHigh, 5 `.rs` files @ `49f5306`)** | [`docs/SECURITY-AUDIT.md`](./docs/SECURITY-AUDIT.md) — **`CRITICAL: 0 \| HIGH: 0 \| MEDIUM: 0 \| LOW: 3 \| INFO: 4`** (`GO` for Testnet; read-only Mainnet guard since deployed live 1/1 — section 0) |
| **Relayer unit tests** | `node --test scripts/sync-secondary-oracle.test.mjs` (`6/6 PASS`) |

---

## 3. Honest Disclosures & Remaining Gates (Mainnet guard live; escrow stays Testnet)

- **Historical retention window (`DOC-5`):** Reflector Testnet keeps ~20–22h of 5-minute buckets, RedStone MultiFeed keeps 10 records/feed, and `secondary-oracle` keeps a 64-snapshot ring buffer. Markets left unsettled beyond those windows fall back safely to `trigger_emergency_refund()` (100% principal refund).
- **In-flight & roadmap disclosures:**
  - External `gpt-6.3-astra` static functional review (`BM-2612-005 @ 1df0e26`) confirmed `0C / 0H / 0M / 0L` across all 7 criteria; runtime adversarial penetration testing precedes high-TVL Mainnet options markets.
  - Read-only Mainnet `oracle-guard` is **live** (`CBEPWV2O…5DF`, 1-feed Reflector External, zero user custody, section 0 above) and the 1080p demo video is public on GitHub Releases.
  - Long-term sustainability: **Phase 4 Bonded Post-Quantum Relayer Network** (slashable `XLM`/`USDC` or `$BELL` utility bonds earning a share of the `25 bps` treasury settlement fee).
