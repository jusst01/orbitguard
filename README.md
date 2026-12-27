# Bellmark (ex-OrbitGuard)

**Post-Quantum, Multi-Oracle Guarded Binary Options & Reusable SEP-40 Price Guard on Stellar Protocol 30 ("Bell")**

Built for **Stellar Hacks: Full Orbit (DoraHacks #2507)**.

- **Live App (Stellar Protocol 30 Testnet — V3.1):** https://bellmark-jusst.vercel.app *(also https://orbitguard-jusst.vercel.app)*
- **Stellar Registry (Testnet Reproducible Build):** `unverified/bellmark-oracle-guard@3.1.0` ([TX `f5b5b5cd…5202c`](https://stellar.expert/explorer/testnet/tx/f5b5b5cddc9edb6c642bd41f4faf333a2062be531127b472e9d4b1f287a5202c))
- **GitHub Repository:** https://github.com/jusst01/orbitguard
- **Judge Verification Map:** [`JUDGES.md`](./JUDGES.md) · **Agent/CI Guide:** [`AGENTS.md`](./AGENTS.md)
- **Internal Security Audit:** [`docs/SECURITY-AUDIT.md`](./docs/SECURITY-AUDIT.md) *(0C/0H/0M/3L/4I; LOW-1/2/3 patched in V3.1)*
- **Mainnet Read-Only Plan:** [`docs/MAINNET-READONLY-PLAN.md`](./docs/MAINNET-READONLY-PLAN.md) *(GATED post-Astra `GO`)*
- **Whitepaper & Rust SDK:** [`docs/WHITEPAPER.md`](./docs/WHITEPAPER.md) (also inside the app's **Docs** tab)
- **Judge wallet:** Connect Wallet → **1-Click Testnet Judge Wallet** requests test XLM from Friendbot (no Freighter install required).

---

## How to run

Run this single command from the repository root to install frontend dependencies, verify live Stellar Protocol 30 Testnet RPC health (`3/3` feeds), and launch the interactive app on `http://localhost:3000`:

```bash
pnpm --dir web install && pnpm --dir web check:rpc && pnpm --dir web dev
```

Other one-line checks:
- `cargo test --workspace` — run all **52/52** Soroban Rust unit/regression tests + **29,000-case native Rust `proptest`** across 4 contracts (`evidence/fuzz-report.json`; requires Rust + `wasm32v1-none`)
- `node scripts/stress-replay-extreme.mjs` — reproduce the 18-scenario crash/depeg/spread-blowout stress replay (`evidence/stress-replay-report.json`)
- `node scripts/fuzz-invariants-10k.mjs` — run the 12,000-case deterministic BigInt CI mirror (`evidence/fuzz-math-10k.json`, `12,000/12,000 PASS`)
- `node scripts/replay-historical-30d.mjs` — reproduce the 30-day multi-venue oracle replay (`evidence/replay-report.json`)
- `node --test scripts/sync-secondary-oracle.test.mjs` — run relayer quorum & timestamp verification tests (`6/6`)
- `cargo test --workspace` — run all Soroban Rust contract tests (`34` unit & security regression tests on Slice A + FIX-1/2/3; requires Rust + `wasm32v1-none`)

---

## Architecture (Bellmark V3)

Bellmark closes two structural failure modes of on-chain prediction markets: **(1) single-oracle manipulation** and **(2) caller-timing settlement exploits**.

```
 [Reflector External]   [RedStone MultiFeed Adapter]   [Bellmark Secondary V3]
  SEP-40 (14 dec)        CBIHT4... -> SEP-40 (8 dec)    CAP-87 ML-DSA-44 + Ed25519
  300s hist buckets      ms->s, U256->i128, 86.4ks      Kraken/Coinbase/Bitstamp
           \                        |                           /
            \                       |                          /
             v                      v                         v
            +---------------------------------------------------+
            |                 oracle-guard V3                   |
            |  - 3-feed fault-tolerant SEP-40 quorum (min=2)    |
            |  - Per-feed staleness (900s fast / 86.4ks push)   |
            |  - Active outlier pruning (is_outlier/pruned_cnt) |
            |  - Spread <= 200 bps | Jump <= 1,000 bps          |
            |  - Historical get_guarded_price_at(asset, ts)     |
            |  - FIX-2: rejects ts == 0 or ts > ledger_ts (#7)  |
            |  - FIX-3: preserves staleness on update_feeds     |
            +-------------------------+-------------------------+
                                      |
                       get_guarded_price_at(expiry_time)
                                      v
            +---------------------------------------------------+
            |               prediction-market V3                |
            |  - Native XLM SAC (SEP-41), 0.1 XLM min stake     |
            |  - Historical expiry_time settlement (anti-gaming)|
            |  - 1-sided pool 100% auto-refund                  |
            |  - 1,800s fault-gated refund (#17 blocks grief)   |
            +---------------------------------------------------+
```

---

## Live Stellar Protocol 30 Testnet Deployment (V3.1)

Network: `Test SDF Network ; September 2015` · RPC: `https://soroban-testnet.stellar.org`  
Deployed: `2026-12-25T23:19:16Z` · All 4 Bellmark V3.1 contracts extended to `~30-day` instance/persistent TTLs (`liveUntilLedgerSeq 6,961,761–6,961,780`). Full metadata in [`deployments/testnet.json`](./deployments/testnet.json).

| Contract | Role | V3.1 Testnet Contract ID |
|---|---|---|
| `prediction-market` | Per-market XLM/USDC SAC, 50 bps fee (25 keeper / 25 treasury), U256 `mul_div` | [`CC5QKTZUTTFHXRBXMLP5R6KUFGPNAJ4NPGG26DBBT5JNPLRAEIAVUXGX`](https://stellar.expert/explorer/testnet/contract/CC5QKTZUTTFHXRBXMLP5R6KUFGPNAJ4NPGG26DBBT5JNPLRAEIAVUXGX) |
| `oracle-guard` | 3-feed median, outlier pruning · **Stellar Registry `@3.1.0`** | [`CBX7G7IADU7B6FJSOHWECI74VXXLSPC3VC5BJIQ3SSVYRNTRYPK6YO2Y`](https://stellar.expert/explorer/testnet/contract/CBX7G7IADU7B6FJSOHWECI74VXXLSPC3VC5BJIQ3SSVYRNTRYPK6YO2Y) |
| `secondary-oracle` | CAP-87 ML-DSA-44 + Ed25519 feed, +60s future cap (`LOW-2`) | [`CBDN7BNLQXE4XY3UP7JCSLG32EJCWM76QMISS7ZI6UWFMAD3OABATEYM`](https://stellar.expert/explorer/testnet/contract/CBDN7BNLQXE4XY3UP7JCSLG32EJCWM76QMISS7ZI6UWFMAD3OABATEYM) |
| `redstone-sep40-adapter` | RedStone MultiFeed → SEP-40 wrapper (`newest_valid` `LOW-1`) | [`CBT5B2WDVUGATHOC72XOCT2PMAT4ZJFNYQKBGPPDFM4ZANJB2JZE7BNV`](https://stellar.expert/explorer/testnet/contract/CBT5B2WDVUGATHOC72XOCT2PMAT4ZJFNYQKBGPPDFM4ZANJB2JZE7BNV) |
| Reflector External Oracle | Feed #1 (external SEP-40, 14 dec) | [`CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63`](https://stellar.expert/explorer/testnet/contract/CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63) |
| RedStone MultiFeed Adapter | Feed #2 upstream (external push oracle, 8 dec, ms ts) | [`CBIHT4HVRIT5OMVLSXZ44J2ZAXYBDDGOSCN3LTN2DOC6SWHDS5IP6BK3`](https://stellar.expert/explorer/testnet/contract/CBIHT4HVRIT5OMVLSXZ44J2ZAXYBDDGOSCN3LTN2DOC6SWHDS5IP6BK3) |
| Native XLM SAC | SEP-41 collateral asset | [`CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`](https://stellar.expert/explorer/testnet/contract/CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC) |
| Testnet USDC SAC | SEP-41 multi-collateral proof (Market #5) | [`CBTLGZ327PJRC7AVJCYBN53X6RSL44J4ITSAY2EJWYO5K5GNQR7KRLR2`](https://stellar.expert/explorer/testnet/contract/CBTLGZ327PJRC7AVJCYBN53X6RSL44J4ITSAY2EJWYO5K5GNQR7KRLR2) |

### Key Verified V3.1 Proof Transactions
- **Stellar Registry Testnet `publish_hash` (`unverified/bellmark-oracle-guard@3.1.0`):** [`f5b5b5cd…5202c`](https://stellar.expert/explorer/testnet/tx/f5b5b5cddc9edb6c642bd41f4faf333a2062be531127b472e9d4b1f287a5202c) (byte-identical WASM `c912309f…e846`)
- **RedStone per-feed staleness (`86,400s`):** [`991b570d…d7472`](https://stellar.expert/explorer/testnet/tx/991b570d32aaea44aaef354bef38071e740e426386422c4e431fc5c77aad7472)
- **CAP-87 ML-DSA-44 post-quantum price submission:** [`c00e8bc1…6ecfc`](https://stellar.expert/explorer/testnet/tx/c00e8bc1aef0f4b915c710b0d6d275cef926d31c147f9556cd84ee5fecd6ecfc)
- **Market #1 historical `expiry_time` settle (`1,250,000` keeper bounty + `1,250,000` treasury):** [`d1b9808e…58a68`](https://stellar.expert/explorer/testnet/tx/d1b9808e0745e4475dba0a5147826753235b2d9570b3c791f49e9333abe58a68)
- **Market #1 winning payout claim (`U256 mul_div`):** [`465a2cd0…4041d`](https://stellar.expert/explorer/testnet/tx/465a2cd09da7430496a4e484ef1a4b71d48e88925b8609cccbd9121211e4041d)
- **Market #5 USDC SAC settle (`50,000` keeper + `50,000` treasury):** [`0c67236f…39264`](https://stellar.expert/explorer/testnet/tx/0c67236f515d4788fce0d6d25874d01b76dee179e26ece6769cf6d657ea39264) · Claim: [`7b85c576…6fec7`](https://stellar.expert/explorer/testnet/tx/7b85c5765e35e7ddb8a1e2f732717982c8f8450529c89bb76a9f097f1316fec7)
- **Open 14-day Markets:** `#2 XLM` ([`11e7c105…`](https://stellar.expert/explorer/testnet/tx/11e7c10583c53b7bc3e2f52ccd9a66f313dd5cbfad46729b008ce23cdf0193d5)) · `#3 ETH` ([`2df24ae7…`](https://stellar.expert/explorer/testnet/tx/2df24ae7a4580badb21d27460cd043d4f8cd3dc0fbf12d8250fb9f0673dc0e87)) · `#4 BTC` ([`b280c69b…`](https://stellar.expert/explorer/testnet/tx/b280c69bf1685784fe13bbda4069f1ddcd763f60d559f4ee32ca9734c4982de5))

---

## 30-Day Empirical Multi-Venue Replay

Reproduce live with `node scripts/replay-historical-30d.mjs` (outputs [`evidence/replay-report.json`](./evidence/replay-report.json)).

| Asset | Aligned Ticks (3-venue) | Spread (med / p95 / p99 / max) | Max 1h Jump | Natural Halts | +15% Spoof (3-feed / 2-feed) |
|---|---|---|---|---|---|
| **XLM/USD** | 721 (719) | 6 / 19 / 35 / 50 bps | 715 bps | 0 | 719/719 pruned · 719/719 halted `#5` |
| **BTC/USD** | 721 (719) | 1 / 4 / 7 / 16 bps | 511 bps | 0 | 719/719 pruned · 719/719 halted `#5` |
| **ETH/USD** | 721 (719) | 2 / 5 / 8 / 24 bps | 704 bps | 0 | 719/719 pruned · 719/719 halted `#5` |

---

## Honest Scope & Limitations (DOC-5)

- **Historical retention window & keeper liveness:** `secondary-oracle` stores the latest 64 snapshots per asset, Reflector Testnet retains ~20–22 hours of 5-minute buckets, and the RedStone M1 adapter (`CBT5B2…7BNV`) keeps a **512-entry binary-search checkpoint ring** (capturing up to 10 source records per keeper call). Markets left unsettled beyond those windows gracefully fall back to permissionless `trigger_emergency_refund()` (100% principal safe).
- **Testnet Chaos Lab:** `lab_mode: true` is enabled on Testnet so judges can test outlier pruning and circuit-breaker halts safely. `lastprice()` strictly gates on `lab_mode == true` and `disable_lab_mode()` atomically deletes all active overrides.
- **Testnet-only keys, audit closure & sustainability:** Browser `sessionStorage` Judge Wallet is strictly Testnet-only. External **`gpt-6.3-astra`** functional review (`BM-2612-005 @ 1df0e26`) confirmed **all 7 criteria CLOSED (`0C / 0H / 0M / 0L`)** (static functional scope), with **52/52 Rust tests**, **29,000/29,000 native Rust `proptest` cases** (`evidence/fuzz-report.json`), **18-scenario stress replay** (`evidence/stress-replay-report.json`), and **Stellar Registry Testnet** `unverified/bellmark-oracle-guard@3.1.0` (`f5b5b5cd…`). Long-term decentralization roadmap: **Phase 4 Bonded Post-Quantum Relayer Network** (slashable `XLM`/`USDC`/`$BELL` bonds sharing the `25 bps` treasury settlement fee). Read-only Mainnet `oracle-guard` deployment plan: [`docs/MAINNET-READONLY-PLAN.md`](./docs/MAINNET-READONLY-PLAN.md).
