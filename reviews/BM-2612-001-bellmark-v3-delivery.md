# BM-2612-001 Bellmark V3 — Slice A Delivery (Muse-2)

Basis: `main @ 23f9e1d`, branch `bm-2612-001-slice-a`. Testnet only; no mainnet, no DoraHacks submission.

## Implemented
- `contracts/redstone-sep40-adapter`: wraps RedStone MultiFeed `CBIHT4HVRIT5OMVLSXZ44J2ZAXYBDDGOSCN3LTN2DOC6SWHDS5IP6BK3` as SEP-40 (decimals 8, assets XLM/BTC/ETH, `lastprice`, historical `price` via `read_price_history(feed,10)` floor on `package_timestamp/1000`, overflow-safe U256→i128).
- `oracle-guard` V3: 3 feeds (Reflector, RedStone adapter, Secondary), `min_quorum=2`, per-feed `set_feed_staleness` (adapter 86,400s), `FeedReading.is_outlier`, `GuardSnapshot.pruned_count`, `inspect_feeds_at`/`get_guarded_price_at` (freshness vs target, no jump-guard, never overwrites `LastAccepted`).
- `secondary-oracle` V3: CAP-87 ML-DSA-44 (`set_pq_signer`, `submit_pq_signed_price`, context `bellmark-v3-oracle`, shared monotonic nonce, `PqPriceUpdated`), 64-snapshot historical ring buffer with floor lookup, `disable_lab_mode` atomically deletes all lab overrides and `lastprice` gates on lab mode. Relayer `scripts/sync-secondary-oracle.mjs` supports `ORACLE_PQ_SEED_HEX` via `@noble/post-quantum`.
- `prediction-market` V3: `settle` uses `get_guarded_price_at(expiry_time)`; emergency refund checks `inspect_feeds_at(expiry_time)` and still rejects #17 when expiry price is healthy.

## Tests
`cargo test --workspace`: **31 passed, 0 failed** (oracle-guard 10, prediction-market 9, redstone adapter 1, secondary-oracle 11 incl. ML-DSA-44 valid/wrong-context/replay, ring-buffer floor, disable-lab-mode regression).
Toolchain: rustc/cargo 1.100.1, wasm32v1-none, stellar-cli 30.1.0. `stellar contract build --optimize` succeeded for all 4 contracts.

## Testnet V3 deployment (Protocol 30)
- redstoneSep40Adapter: `CANUIBYTURLRF6GPNB3W4IK2OJJTJCCKYKW6NCPYYP4PLLMGSPXOUT6U`
- secondaryOracle: `CATBPEWBPQLZSCTRMX46D4EZBTP7NAFIANK4KSISOX4AENTYIJUV6E4R`
- oracleGuard: `CBA3V45JHTUZH2MNHRRSCNFWUYSAANOZ6Y6HDTQA2ZRLXEUOR7YBGZF3`
- predictionMarket: `CAVR25QPUIVPDQAMOWZHXHSGVD5EVAMO4MBCOQFYNRJWXOYZNVGUR4IQ`
- Full IDs/TXs/TTLs (~30 days) in `deployments/testnet.json` (`version: "v3"`), deploy script `scripts/deploy-v3-testnet.mjs`.

## Proof transactions
- Guard healthy 3/3 on XLM (spread 16 bps), BTC (38 bps), ETH (3 bps) after independent signed feeds.
- ML-DSA-44 submit: `1f2fcd2ee927af7c7728b2f1ce3fe94ddb85251f5038b77332ced9c7e18e7251`
- Spot +15% lab spoof pruned (`healthy=true pruned=1 spread_bps=13`); historical@expiry unaffected (`healthy=true pruned=0 spread_bps=16`).
- Historical settle (SettledYes): `e7c192d5e0b6140a5213321cef7b91c29e2ff3ddfb910b9224702e2ca7c506ad`, claim `5c6e972d1038bfd1945f6699b26e2f1b9c031baaba50ff85a288ba995f598a93`.
- Seeded open markets #2 XLM, #3 ETH, #4 BTC (14-day).

## Breaking changes for Slice C integration
- `FeedReading` gains `is_outlier`; `GuardSnapshot` gains `pruned_count`; `GuardConfig` gains `feed_staleness_secs`.
- Guard client interface gains `inspect_feeds_at` / `get_guarded_price_at`.
