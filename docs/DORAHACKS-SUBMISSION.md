> **GATED — DO NOT SUBMIT TO DORAHACKS OR POST TO X WITHOUT EXPLICIT JALLU ACC.**  
> **Event:** Stellar Hacks: Full Orbit (DoraHacks `#2507`) · **Deadline:** `2026-12-29 20:00 UTC` (`30 Des 2026 03:00 WIB`)  
> **Synced From:** `orbitguard` `main` (V3.1 + Mainnet strip + YouTube demo), `deployments/testnet.json` (V3.1), `deployments/mainnet-readonly.json` (Mainnet 1-feed), and release `v3.1-demo`

# Bellmark V3.1 — DoraHacks `#2507` Submission Copy (Ready to Paste)

## Project Name
`Bellmark` *(ex-OrbitGuard)*

## Short Tagline (96 chars, <= 100)
`Post-quantum, multi-oracle guarded binary options & reusable SEP-40 guard on Stellar Protocol 30`

## Headline Pitch
`A prediction market whose oracle cannot be quietly spoofed: a +15% single-feed attack is pruned live in the Chaos Lab, and the same oracle-guard is already live on Stellar Mainnet.`

## Links (All Live & Verified)
- **Live App (Testnet V3.1 3-feed + escrow + Chaos Lab + live Mainnet guard strip):** https://bellmark-jusst.vercel.app *(backup: https://orbitguard-jusst.vercel.app)*
- **Demo Video (1080p, 141.6s — YouTube):** https://youtu.be/SAOf2CJ6v4E *(MP4 mirror: https://github.com/jusst01/orbitguard/releases/download/v3.1-demo/bellmark-v31-demo-1080p-v3.mp4 · release: https://github.com/jusst01/orbitguard/releases/tag/v3.1-demo)*
- **Mainnet `oracle-guard` (read-only, honest 1-feed Reflector External, live `1/1 healthy`):** https://stellar.expert/explorer/public/contract/CBEPWV2OH6NSUM2XSLOO3IONTX7T3BDBEEXK6CRZBQEOVKWWSNV2Q5DF
- **Stellar Registry Testnet (reproducible build, byte-identical WASM `c912309f…e846`):** `unverified/bellmark-oracle-guard@3.1.0` — https://stellar.expert/explorer/testnet/tx/f5b5b5cddc9edb6c642bd41f4faf333a2062be531127b472e9d4b1f287a5202c
- **GitHub Repository:** https://github.com/jusst01/orbitguard
- **Judge Verification Map (`claim → proof`):** https://github.com/jusst01/orbitguard/blob/main/JUDGES.md
- **Native Rust `proptest` (29,000/29,000 PASS, 52/52 tests):** https://github.com/jusst01/orbitguard/blob/main/evidence/fuzz-report.json
- **Extreme Stress Replay (18 scenarios):** https://github.com/jusst01/orbitguard/blob/main/evidence/stress-replay-report.json
- **30-Day Empirical Replay (2,163 ticks, 0 false halts, 2,157/2,157 spoofs pruned):** https://github.com/jusst01/orbitguard/blob/main/evidence/replay-report.json

---

## Problem
Prediction markets and retail short-duration options fail in three concrete ways:
1. **Dispute & single-oracle manipulation risk:** UMA whale votes (Polymarket) or a single exchange scam wick can permanently settle an entire pool to the wrong side.
2. **Caller-timing settlement exploits:** Reading spot price when `settle()` is called lets anyone wait until price crosses the strike *after* expiry.
3. **0DTE & AMM-LP friction:** Retail traders lose to wide spreads, IV/theta crush, and complex Greeks, while AMM option LPs bleed to toxic flow.

## Solution & Architecture
**Bellmark** delivers **zero-dispute, scam-wick-proof pari-mutuel binary options** backed by a reusable SEP-40 price guard on **Stellar Protocol 30 ("Bell")**:

- **`oracle-guard` (reusable SEP-40 primitive):** Aggregates three independent feeds on Testnet — **Reflector External SEP-40** (`14` dec, `300s` buckets), **RedStone MultiFeed SEP-40 Adapter (M1)** (`CBT5B2…7BNV`, `512`-entry binary-search checkpoint ring, `U256→i128`, `ms→s`, `86,400s` push heartbeat), and **Bellmark Secondary Oracle** (`CBDN7B…TEYM`, native CAP-87 **ML-DSA-44** post-quantum + Ed25519 signatures from Kraken/Coinbase/Bitstamp). Computes the median, actively prunes outliers (`is_outlier` / `pruned_count`), and halts fail-closed when feeds diverge beyond `200 bps` or jump beyond `1,000 bps` (`FIX-2` rejects zero/future `target_timestamp` with `GuardError #7`; `FIX-3` preserves per-feed staleness on `update_feeds`).
- **`prediction-market` (first consuming contract):** Zero-LP pari-mutuel binary options supporting per-market **XLM & USDC SAC** collateral (`50 bps` fee split: **`25 bps` keeper bounty / `25 bps` treasury**), `U256 mul_div` payout math, `0.1 XLM` minimum stake against dust sabotage, 100% auto-refund on one-sided pools, strict historical settlement via `get_guarded_price_at(asset, expiry_time)`, and a **`1,800s` fault-gated emergency refund** (`Error #17` blocks griefing refunds when expiry history is healthy).

### Mainnet Honest Scope (Read-Only, 1-Feed)
The exact V3.1 `oracle-guard` WASM (`c912309f…e846`, `17,868 B`, byte-identical to Testnet `CBX7G7…YO2Y` and Stellar Registry `unverified/bellmark-oracle-guard@3.1.0`) is **already live on Stellar Mainnet**:
- **Contract:** [`CBEPWV2OH6NSUM2XSLOO3IONTX7T3BDBEEXK6CRZBQEOVKWWSNV2Q5DF`](https://stellar.expert/explorer/public/contract/CBEPWV2OH6NSUM2XSLOO3IONTX7T3BDBEEXK6CRZBQEOVKWWSNV2Q5DF)
- **Deploy TXs:** upload [`f7e5820a…`](https://stellar.expert/explorer/public/tx/f7e5820ad5688c0b481081d20b0334c6ce25238622f908ffeae964544b67e69c) · create [`1362d16a…`](https://stellar.expert/explorer/public/tx/1362d16a47484b9bc8ed9449a33476cb07f27d72dd91c83381132854cce3eeec) · init [`997aa383…`](https://stellar.expert/explorer/public/tx/997aa383b83d4037db3e9f0adb6a8eb363ebb45a2d8728693b1293376b86cea7)
- **Feed & Status:** **1 feed only** — Reflector External Mainnet (`CAFJZQWSED6YAWZU3GWRTOCNPPCGBN32L7QV43XX5LZLFTK6JLN34DLN`), quorum `1`, staleness `900s`, deviation cap `200 bps`, jump cap `1,000 bps` — verified **live `1/1 healthy`** on `XLM`, `BTC`, and `ETH` (ledger `#66230172`, Protocol 30).
- **Explicit non-claims:** **No escrow, no `prediction-market`, no user funds on Mainnet, and NOT 3-feed on Mainnet.** Reflector Stellar DEX and RedStone Mainnet index `Asset::Stellar` and return `null` for `Asset::Other("XLM")`, so they cannot be wired as-is. Extra feeds can be added later via `update_feeds`. The full 3-feed quorum, escrow markets, and Chaos Lab run on Testnet.

### Phase 4 Sustainability — Bonded Post-Quantum Relayer Network
Independent CAP-87 ML-DSA-44 relayer operators lock slashable `XLM`/`USDC` (or `$BELL` utility) security bonds. Feeds repeatedly pruned as outliers by `oracle-guard` are automatically slashed, while honest operators earn a share of the **`25 bps` treasury settlement fee** — decentralizing the post-quantum feed sustainably.

---

## Why Bellmark Fits Stellar Protocol 30 ("Bell") — SDF 100-Point Rubric

### 1. Innovation (25 pts) — Native CAP-87 ML-DSA-44 + 3-Feed Outlier Pruning
- **Native Protocol 30 CAP-87 PQ verification:** `secondary-oracle` (`CBDN7B…TEYM`) verifies NIST FIPS 204 **ML-DSA-44** signatures natively via `env.crypto().ml_dsa_44_verify(&pubkey, &msg, &sig, b"bellmark-v3-oracle")` alongside Ed25519 under a shared monotonic nonce and strictly monotonic timestamp (`FIX-1`, `+60s` future cap `LOW-2`). Live PQ submit TX: [`c00e8bc1…`](https://stellar.expert/explorer/testnet/tx/c00e8bc1aef0f4b915c710b0d6d275cef926d31c147f9556cd84ee5fecd6ecfc).
- **RedStone MultiFeed M1 Checkpoint Adapter:** `redstone-sep40-adapter` (`CBT5B2…7BNV`) wraps live RedStone Testnet (`CBIHT4…`) into SEP-40 with a **512-entry binary-search checkpoint ring** (capturing up to 10 source records per keeper call), `newest_valid` (`LOW-1`), `U256→i128` overflow safety, and `ms→s` normalization. Wired to `oracle-guard` via TX [`3b467178…`](https://stellar.expert/explorer/testnet/tx/3b46717890635ffb2aeff3c9f7951f927eeafede4ada9317466074d498b2de1e) with per-feed staleness `86,400s` (TX [`7df07681…`](https://stellar.expert/explorer/testnet/tx/7df0768188fd133907fe33945c7586ac643ff24d6ddbb63aa4e9b30a5ad3f3d9)).
- **Two-tier defense:** On a healthy `3/3` quorum, a `+15%` single-feed spoof is pruned (`healthy=true, pruned=1, 2/3 healthy`). When quorum breaks or feeds diverge catastrophically, the circuit breaker halts fail-closed (`GuardError #4/#5/#6/#7` → `Market Error #14/#15/#16`).

### 2. Market Fit (25 pts) — True Historical Settlement & Reusable Guard Primitive
- **Historical `expiry_time` settlement:** `settle(market_id)` reads `get_guarded_price_at(asset, market.expiry_time)`, closing caller-timing exploits after expiry.
  - Market `#1` (**XLM** SAC): settle TX [`d1b9808e…`](https://stellar.expert/explorer/testnet/tx/d1b9808e0745e4475dba0a5147826753235b2d9570b3c791f49e9333abe58a68) (`1,250,000` keeper bounty + `1,250,000` treasury) · claim TX [`465a2cd0…`](https://stellar.expert/explorer/testnet/tx/465a2cd09da7430496a4e484ef1a4b71d48e88925b8609cccbd9121211e4041d) (`U256 mul_div`).
  - Market `#5` (**USDC** SAC): settle TX [`0c67236f…`](https://stellar.expert/explorer/testnet/tx/0c67236f515d4788fce0d6d25874d01b76dee179e26ece6769cf6d657ea39264) (`50,000` keeper + `50,000` treasury) · claim TX [`7b85c576…`](https://stellar.expert/explorer/testnet/tx/7b85c5765e35e7ddb8a1e2f732717982c8f8450529c89bb76a9f097f1316fec7).
- **Reusable 5-line Soroban import:** Any Stellar protocol can call `OracleGuardClient::new(&env, &guard_address)` (`inspect_feeds` / `get_guarded_price` / `get_guarded_price_at`) pointing at Mainnet `CBEPWV2O…5DF` (1-feed) or Testnet `CBX7G7IA…YO2Y` (3-feed).
- **Zero-LP & escape-hatch safety:** `0.1 XLM` min stake, 100% auto-refund on one-sided pools, and permissionless `trigger_emergency_refund()` past `expiry_time + 1,800s` (reverts with `Error #17` if expiry history is healthy).

### 3. Working Product (30 pts) — Live Testnet V3.1 + Mainnet Guard + 1080p Demo Video
- **Live terminal (https://bellmark-jusst.vercel.app):** Testnet V3.1 `3/3` healthy quorum strip **side-by-side with live Mainnet `oracle-guard` reading strip**, shield-bell favicon/manifest, 1-Click Testnet Judge Wallet (Friendbot, zero Freighter install), 3-Feed 2-Tier Chart, zero-gas `pq_signer()` (`1,312 B`) SHA-256 inspector, Anti-Time-Travel RPC verifier (`inspect_feeds_at` + live `GuardError #7`), and 1-command local startup (`pnpm --dir web install && pnpm --dir web check:rpc && pnpm --dir web dev`).
- **Live Chaos Lab V3.1 proof (2026-12-28):** `+15%` spoof inject TX [`bccfd9c8…`](https://stellar.expert/explorer/testnet/tx/bccfd9c8abcaa6c4432d9c74aad46dbe95650cea4e5740b6dc70bc69312160e5) (pruned, `2/3 healthy`) → clear/restore TX [`f79ac31d…`](https://stellar.expert/explorer/testnet/tx/f79ac31d3549864b8e33a3210e80660336b88ca4ae7942dcff884472d5d84ca3) (`3/3 healthy`).
- **Open 14-day two-sided Testnet markets:** `#2 XLM` ([`11e7c105…`](https://stellar.expert/explorer/testnet/tx/11e7c10583c53b7bc3e2f52ccd9a66f313dd5cbfad46729b008ce23cdf0193d5)) · `#3 ETH` ([`2df24ae7…`](https://stellar.expert/explorer/testnet/tx/2df24ae7a4580badb21d27460cd043d4f8cd3dc0fbf12d8250fb9f0673dc0e87)) · `#4 BTC` ([`b280c69b…`](https://stellar.expert/explorer/testnet/tx/b280c69bf1685784fe13bbda4069f1ddcd763f60d559f4ee32ca9734c4982de5)).
- **1080p Demo Video (141.6s):** https://youtu.be/SAOf2CJ6v4E *(MP4 mirror: https://github.com/jusst01/orbitguard/releases/download/v3.1-demo/bellmark-v31-demo-1080p-v3.mp4)*

### 4. Code Quality (20 pts) — Native Rust Fuzzing, Replays & Independent Audit Closure
- **52/52 Soroban Rust tests + 29,000/29,000 native Rust `proptest`** across all 4 V3.1 contracts (`rustc 1.100.1`) → [`evidence/fuzz-report.json`](https://github.com/jusst01/orbitguard/blob/main/evidence/fuzz-report.json).
- **12,000/12,000 deterministic Node BigInt CI mirror** (`seed 0xBE113030`) → [`evidence/fuzz-math-10k.json`](https://github.com/jusst01/orbitguard/blob/main/evidence/fuzz-math-10k.json).
- **18-scenario extreme stress replay** (30–90% crashes, 20% flash-crash, depegs, ±3% spread blowouts, collusion) → [`evidence/stress-replay-report.json`](https://github.com/jusst01/orbitguard/blob/main/evidence/stress-replay-report.json).
- **30-day multi-venue empirical replay** (`2,163` aligned hourly ticks, `2,157` full 3-venue overlap across Kraken/Coinbase/Bitstamp, `0` natural false halts, **`2,157/2,157` `+15%` spoofs pruned** in 3-feed mode, `2,157/2,157` halted `#5` in 2-feed mode) → [`evidence/replay-report.json`](https://github.com/jusst01/orbitguard/blob/main/evidence/replay-report.json).
- **Relayer unit tests:** `node --test scripts/sync-secondary-oracle.test.mjs` (`6/6 PASS`).
- **External `gpt-6.3-astra` functional review (`BM-2612-005 @ 1df0e26`):** **7/7 criteria CLOSED (`0C / 0H / 0M / 0L`)** — static functional scope explicitly noted (runtime adversarial penetration testing precedes high-TVL Mainnet options markets).
- **Internal preliminary security audit (Gemini Neon XHigh, 5 `.rs` files @ `49f5306`):** `0C / 0H / 0M / 3L / 4I` ([`docs/SECURITY-AUDIT.md`](https://github.com/jusst01/orbitguard/blob/main/docs/SECURITY-AUDIT.md)); `LOW-1/2/3` patched in V3.1.
- **Stellar Registry Testnet reproducible build:** `unverified/bellmark-oracle-guard@3.1.0` (`publish_hash` TX [`f5b5b5cd…`](https://stellar.expert/explorer/testnet/tx/f5b5b5cddc9edb6c642bd41f4faf333a2062be531127b472e9d4b1f287a5202c), WASM `c912309f…e846`).

---

## Verified Contract Table (Testnet V3.1 + Mainnet Read-Only 1-Feed)

| Network | Contract | Contract ID | Notes |
|---|---|---|---|
| **Testnet V3.1** | `oracle-guard` | `CBX7G7IADU7B6FJSOHWECI74VXXLSPC3VC5BJIQ3SSVYRNTRYPK6YO2Y` | 3-feed median, outlier pruning · Registry `@3.1.0` |
| **Testnet V3.1** | `prediction-market` | `CC5QKTZUTTFHXRBXMLP5R6KUFGPNAJ4NPGG26DBBT5JNPLRAEIAVUXGX` | XLM/USDC SAC, `50 bps` (`25`/`25`), `U256 mul_div` |
| **Testnet V3.1** | `secondary-oracle` | `CBDN7BNLQXE4XY3UP7JCSLG32EJCWM76QMISS7ZI6UWFMAD3OABATEYM` | CAP-87 ML-DSA-44 + Ed25519, `+60s` cap (`LOW-2`) |
| **Testnet V3.1** | `redstone-sep40-adapter` (M1) | `CBT5B2WDVUGATHOC72XOCT2PMAT4ZJFNYQKBGPPDFM4ZANJB2JZE7BNV` | 512-entry binary-search checkpoint ring (`LOW-1`) |
| **Mainnet (Read-Only)** | `oracle-guard` | `CBEPWV2OH6NSUM2XSLOO3IONTX7T3BDBEEXK6CRZBQEOVKWWSNV2Q5DF` | **Honest 1-feed** Reflector External (`CAFJZQWS…34DLN`), byte-identical WASM `c912309f…e846`, zero escrow |

---

## How to Test (2 Minutes)
1. Open https://bellmark-jusst.vercel.app — Overview displays the live **Testnet `3/3` quorum** side-by-side with the **live Mainnet `oracle-guard` reading strip** (`CBEPWV2O…5DF`, `1/1 healthy`).
2. **Chaos Lab** tab → click **Run 1-Click +15% XLM Proof** — watch the outlier get pruned (`2/3 healthy`) and restored (`3/3 healthy`) with on-chain explorer links.
3. **Markets** tab → connect the **1-Click Testnet Judge Wallet** (Friendbot, no Freighter required) and simulate/place a bet on `#2 XLM`, `#3 ETH`, or `#4 BTC`.
4. **Proofs** & **Docs** tabs (or [`JUDGES.md`](https://github.com/jusst01/orbitguard/blob/main/JUDGES.md)) → inspect `pq_signer()` SHA-256, `GuardError #7` live anti-time-travel verifier, 30-day & 18-scenario replays, 5-line Rust SDK, and Phase 4 roadmap.

## Honest Scope & Limitations (`DOC-5`)
- **Historical retention window:** `secondary-oracle` retains 64 snapshots per asset, Reflector Testnet retains ~20–22h of 5-minute buckets, and the M1 RedStone adapter (`CBT5B2…7BNV`) keeps a 512-entry checkpoint ring (capturing up to 10 source records per keeper call). Markets left unsettled past those windows fall back safely to permissionless `trigger_emergency_refund()` (100% principal refund).
- **Testnet Chaos Lab:** `lab_mode: true` is strictly Testnet-only for judge demos; `lastprice()` gates on `lab_mode == true` and `disable_lab_mode()` atomically clears overrides. Browser `sessionStorage` burner wallets are Testnet-only.
- **Per-feed freshness windows (not one ceiling):** Reflector and the Bellmark Secondary are fast feeds with a `900s` staleness window; RedStone on Stellar is a push oracle (writes only on deviation/heartbeat), so its adapter carries an `86,400s` window. An "oldest feed age" above `900s` in screenshots/telemetry is the RedStone heartbeat reading still inside its own window — the guard judges each feed against its own window, and quorum needs ≥2 fresh feeds. Mainnet's single Reflector feed uses the `900s` window.
- **Mainnet & audit scope:** Mainnet hosts read-only `oracle-guard` only (1-feed Reflector External, zero user custody). External `gpt-6.3-astra` review (`BM-2612-005`) covered static functional scope (`0C/0H/0M/0L`); runtime adversarial penetration testing precedes high-TVL Mainnet options markets.

## Team
<!-- TEAM LIST: single remaining placeholder — to be filled by team lead (Jallu) before submit. -->

## Pre-Submit Gate Checklist
- [x] V3.1 Testnet deployed & live (`3/3 HEALTHY`, `5` markets, `pnpm --dir web check:rpc` PASS)
- [x] Mainnet read-only `oracle-guard` live (`CBEPWV2O…5DF`, honest 1-feed Reflector External `1/1 healthy`)
- [x] Live Vercel app (`https://bellmark-jusst.vercel.app`, HTTP 200, Mainnet strip + favicon live)
- [x] 1080p Demo Video live on YouTube (`https://youtu.be/SAOf2CJ6v4E`) + GitHub Release `v3.1-demo` MP4 mirror (141.6s, 41.5 MB, HTTP 200)
- [x] Stellar Registry Testnet `unverified/bellmark-oracle-guard@3.1.0` (`f5b5b5cd…`, byte-identical WASM `c912309f…e846`)
- [x] 52/52 Rust tests + 29,000/29,000 native Rust `proptest` + 12,000/12,000 Node BigInt CI mirror + 18-scenario stress replay + 30-day multi-venue replay
- [x] External `gpt-6.3-astra` functional review (`BM-2612-005`: 7/7 CLOSED `0C/0H/0M/0L`) + Phase 4 Bonded PQ Relayer Network roadmap
- [x] DoraHacks submission copy synced with `main` (zero stale IDs; one placeholder remains: Team list above, awaiting team lead)
- [x] Five healthy-state screenshots (1440x972) ready to attach as backup evidence if live fetch shows Checking/Syncing: bellmark-submit-1-overview-mainnet-live.png [MAINNET 1/1 + TESTNET 3/3] (Overview recaptured 29 Dec 2026: Mainnet Guard Live strip = Mainnet read-only guard Healthy 1/1 XLM via Reflector External; 3-feed quorum matrix = Testnet Healthy 3/3 — the 3/3 is Testnet evidence, not Mainnet), bellmark-submit-2-markets-healthy.png [TESTNET] (Markets escrow on Testnet, Circuit Armed Healthy, quorum 3/3; per-feed freshness windows: fast feeds ≤900s, RedStone push ≤86,400s), bellmark-submit-3-proofs-v31.png [TESTNET] (Proofs V3.1 Testnet deployed contracts; Mainnet guard contract is the separate CBEPWV2O…5DF linked above), bellmark-submit-4-chaos-lab.png [TESTNET] (Chaos Lab Guided Attack Proof console on Testnet, live spread within limit), bellmark-submit-5-docs-whitepaper.png [DOCS] (Docs Whitepaper positioning and 3-feed stack; 5-line Rust SDK)
- [x] Dark-mode screenshot set (1440x972, captured 29 Dec 2026, team lead picks light or dark set): bellmark-dark-1-overview.png [MAINNET 1/1 + TESTNET 3/3] (Mainnet Guard Live strip Healthy 1/1 = Mainnet read-only guard; LIVE Coinbase chart + 3-feed quorum matrix 3/3 = Testnet), bellmark-dark-2-chart-tier1-pruned.png [TESTNET] (Tier 1 +15% Pruned toggle active, OUTLIER PRUNED 2/3), bellmark-dark-3-markets.png [TESTNET] (Open #4/#3/#2 + Settled #5 + 1-Click Testnet Judge Wallet; freshness windows per-feed: fast ≤900s, RedStone push ≤86,400s), bellmark-dark-4-proofs.png [TESTNET + TESTS] (29,000/29,000 proptest + 52/52 tests + audit 0/0/0/0; contract IDs shown are Testnet), bellmark-dark-5-chaos-lab.png [TESTNET] (Circuit Armed Healthy 3/3, threat telemetry, inject +15% proof log)
- [x] YouTube demo video live for DoraHacks inline player: https://youtu.be/SAOf2CJ6v4E (GitHub Release MP4 above stays as backup)
- [x] **Explicit Jallu ACC** received 29 Dec 2026 for Muse 1 to submit DoraHacks `#2507` (deadline `2026-12-29 20:00 UTC`); submission held only for Team list + light/dark screenshot set choice. X post still gated separately
