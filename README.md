# Bellmark (ex-OrbitGuard)

**Post-Quantum, Multi-Oracle Guarded Binary Options & Reusable SEP-40 Price Guard on Stellar Protocol 30 ("Bell")**

Built for **Stellar Hacks: Full Orbit (DoraHacks #2507)**.

- **Live App (Stellar Protocol 30 Testnet — V3):** https://bellmark-jusst.vercel.app *(also https://orbitguard-jusst.vercel.app)*
- **GitHub Repository:** https://github.com/jusst01/orbitguard
- **Judge Verification Map:** [`JUDGES.md`](./JUDGES.md) · **Agent/CI Guide:** [`AGENTS.md`](./AGENTS.md)
- **Internal Security Audit:** [`docs/SECURITY-AUDIT.md`](./docs/SECURITY-AUDIT.md) *(0 CRITICAL / 0 HIGH / 0 MEDIUM / 3 LOW / 4 INFO)*
- **Whitepaper & Rust SDK:** [`docs/WHITEPAPER.md`](./docs/WHITEPAPER.md) (also inside the app's **Docs** tab)
- **Judge wallet:** Connect Wallet → **1-Click Testnet Judge Wallet** requests test XLM from Friendbot (no Freighter install required).

---

## How to run

Run this single command from the repository root to install frontend dependencies, verify live Stellar Protocol 30 Testnet RPC health (`3/3` feeds), and launch the interactive app on `http://localhost:3000`:

```bash
pnpm --dir web install && pnpm --dir web check:rpc && pnpm --dir web dev
```

Other one-line checks:
- `node scripts/fuzz-invariants-10k.mjs` — run the 12,000-case deterministic BigInt property invariant fuzz suite (`evidence/fuzz-math-10k.json`, `12,000/12,000 PASS`)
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

## Live Stellar Protocol 30 Testnet Deployment (V3 — Post-FIX-1/2/3)

Network: `Test SDF Network ; September 2015` · RPC: `https://soroban-testnet.stellar.org`  
Deployed: `2026-12-24T01:17:05Z` · All 4 Bellmark contracts extended to `~30-day` instance/persistent TTLs (`liveUntilLedgerSeq 6,928,636–6,928,640`). Full metadata in [`deployments/testnet.json`](./deployments/testnet.json).

| Contract | Role | V3 Testnet Contract ID |
|---|---|---|
| `prediction-market` | Historical-expiry binary options & XLM SAC escrow | [`CBCDXDJYSVXOETHE2GFG63EZDKMWAL2XNGQEEK2DOTA6HTOKYO36WEKX`](https://stellar.expert/explorer/testnet/contract/CBCDXDJYSVXOETHE2GFG63EZDKMWAL2XNGQEEK2DOTA6HTOKYO36WEKX) |
| `oracle-guard` | 3-feed median, outlier pruning & circuit breaker | [`CC7B37ZGJZXO4FKOPQ7CB2FL3XH6QG2PWZQGYNEGRMPPMJSY3BL774Q6`](https://stellar.expert/explorer/testnet/contract/CC7B37ZGJZXO4FKOPQ7CB2FL3XH6QG2PWZQGYNEGRMPPMJSY3BL774Q6) |
| `secondary-oracle` | CAP-87 ML-DSA-44 + Ed25519 feed, 64-snap ring buffer | [`CDNNRS6E55LYMVGK4DB3XMNVT4335ZPNPDHHMSBGXSWGNBGTEXK6AMGP`](https://stellar.expert/explorer/testnet/contract/CDNNRS6E55LYMVGK4DB3XMNVT4335ZPNPDHHMSBGXSWGNBGTEXK6AMGP) |
| `redstone-sep40-adapter` | RedStone MultiFeed → SEP-40 wrapper (XLM/BTC/ETH) | [`CA7RCL5KQQEVPUW7ST34YU536EDXWTDHXDT5L2EK2H5LH7KLYTZI542O`](https://stellar.expert/explorer/testnet/contract/CA7RCL5KQQEVPUW7ST34YU536EDXWTDHXDT5L2EK2H5LH7KLYTZI542O) |
| Reflector External Oracle | Feed #1 (external SEP-40, 14 dec) | [`CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63`](https://stellar.expert/explorer/testnet/contract/CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63) |
| RedStone MultiFeed Adapter | Feed #2 upstream (external push oracle, 8 dec, ms ts) | [`CBIHT4HVRIT5OMVLSXZ44J2ZAXYBDDGOSCN3LTN2DOC6SWHDS5IP6BK3`](https://stellar.expert/explorer/testnet/contract/CBIHT4HVRIT5OMVLSXZ44J2ZAXYBDDGOSCN3LTN2DOC6SWHDS5IP6BK3) |
| Native XLM SAC | SEP-41 collateral asset | [`CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`](https://stellar.expert/explorer/testnet/contract/CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC) |

### Key Verified V3 Proof Transactions
- **RedStone per-feed staleness (`86,400s`):** [`7758a9d7…dcdbe89e`](https://stellar.expert/explorer/testnet/tx/7758a9d709d1efffa70e637d457a2c9f04cc7890f997b2f28a622852dcdbe89e)
- **CAP-87 ML-DSA-44 signer registration:** [`16dcf966…2ef5903`](https://stellar.expert/explorer/testnet/tx/16dcf966ad3f47c66ee0e81da1b6181dd7ea117824bec5fae14e4e9662ef5903)
- **CAP-87 ML-DSA-44 post-quantum price submission:** [`02d3e26c…3aeee4a`](https://stellar.expert/explorer/testnet/tx/02d3e26c52a15f92a5a43d0eec9e7ddd3c10563d91579b46b9661867d3aeee4a)
- **+15% Spoof injected (outlier pruned, market stayed healthy 2/3 @ `22 bps`):** [`19855036…e7033f57`](https://stellar.expert/explorer/testnet/tx/19855036b02b6d480fc61dbf62913fe2ab2a3ed5565bd276372cec03e7033f57)
- **Spoof cleared:** [`d9c2e060…20008216`](https://stellar.expert/explorer/testnet/tx/d9c2e06048a07de7627d107aabb9252a6d39220a6b712fad9c85c74020008216)
- **Historical `expiry_time` settle (`SettledYes`):** [`bd48a2c5…a08982`](https://stellar.expert/explorer/testnet/tx/bd48a2c51fe607e23939e097fcf22c24e4aa5f54d223871d76c09c9d90a08982)
- **Winning payout claim:** [`85c3e9b7…9bf28f4`](https://stellar.expert/explorer/testnet/tx/85c3e9b7706bb03a86498f6be3cdec5eb31e8a4173a65a820a5b4ffad9bf28f4)
- **Open 14-day Markets:** `#2 XLM` ([`c704bd3a…`](https://stellar.expert/explorer/testnet/tx/c704bd3a6ba6ec73c4867e65b8563639e1427ca6af5f6e4214b2ce7845f1193f)) · `#3 ETH` ([`fad37953…`](https://stellar.expert/explorer/testnet/tx/fad379539ffcff8cb650852673323f9013c2565de3d7112cf0767678011435d3)) · `#4 BTC` ([`630c8f39…`](https://stellar.expert/explorer/testnet/tx/630c8f39228932533b0559fe203f1e15119d4d7e393474b8658399488acfd25d))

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

- **Historical retention window & keeper liveness:** `secondary-oracle` stores the latest 64 snapshots per asset, Reflector Testnet retains ~20–22 hours of 5-minute buckets, and RedStone MultiFeed stores 10 historical records per feed. Markets left unsettled beyond those windows gracefully fall back to permissionless `trigger_emergency_refund()` (100% principal safe, assuming keeper/caller settlement within the retention window).
- **Testnet Chaos Lab:** `lab_mode: true` is enabled on Testnet so judges can test outlier pruning and circuit-breaker halts safely. In V3, `lastprice()` strictly gates on `lab_mode == true` and `disable_lab_mode()` atomically deletes all active overrides.
- **Testnet-only keys & pending external gates:** Browser `sessionStorage` Judge Wallet is strictly Testnet-only. An internal Gemini Neon XHigh code review (`docs/SECURITY-AUDIT.md`) found `0 CRITICAL / 0 HIGH / 0 MEDIUM / 3 LOW / 4 INFO`, and a 12,000-case Node BigInt invariant fuzz suite (`evidence/fuzz-math-10k.json`) passed `12,000/12,000`. Mainnet deployment remains gated until native Rust `proptest` + Testnet Stellar Registry (`BM-2612-003`) and the external Blind Red-Team Audit (`BM-2612-002`) complete.
