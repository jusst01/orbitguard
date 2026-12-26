# BM-2612-004 — Bellmark V3.1 + Proptest + Registry (Testnet)

Basis: origin/main 73dd6f6 (wave-2 proptest oracle-guard already merged).
Blackboard jusst01/agent-blackboard was not cloneable from this environment
(no git credentials), so M1/M2 were closed from the brief paraphrase +
docs/SECURITY-AUDIT.md LOW-1/2/3. This report lives in orbitguard reviews/
until Blackboard push access is available from the main-chat environment.

## Audit closure
- M1 / LOW-1 (redstone-sep40-adapter history): conversion now happens before
  newest-record selection (`newest_valid`); malformed zero/overflow newest
  record falls back to prior valid record in both `price()` and `lastprice()`.
  Regression test `malformed_newest_record_falls_back_to_prior_valid`.
- M2 (prediction-market claim overflow): payout math via U256 `mul_div`.
- LOW-2 (secondary-oracle): signed writes reject timestamp > ledger + 60s.
- LOW-3 (prediction-market): `create_market` pre-validates asset health
  against oracle-guard.

## V3.1 upgrade
- Configurable settlement fee, default 50 bps = 25 keeper bounty (paid to
  `settle(keeper, market_id)` caller) + 25 treasury; hard cap 200 bps,
  keeper <= fee enforced in init and `set_fee_config`. Fee bps snapshotted
  per market; winners split `distributable_pool` (total - fee). One-sided
  pools refund 100% with no fee.
- `collateral_token` per market (create_market param); place_bet/claim/fee
  transfers use the market's token. Native XLM SAC markets seeded; USDC SAC
  cycle proven with test-issued USDC SAC
  CBTLGZ327PJRC7AVJCYBN53X6RSL44J4ITSAY2EJWYO5K5GNQR7KRLR2 (issuer=deployer).
  Circle testnet USDC SAC CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA
  recorded in deployments; no funded trustline was available.

## Proptest
Native Rust proptest across 4 contracts, 25,000 cases total, all passing:
oracle-guard 12,000 (wave 2) + prediction-market 8,000 (U256 mul_div, fee
split) + redstone adapter 3,000 (newest_valid) + secondary-oracle 2,000
(future timestamp). Evidence: evidence/fuzz-report.json.

## Testnet deployment (V3.1)
- redstoneSep40Adapter CCMIADXSSL3V6YZZAKEQNRSBJTKZPAO7FQZM6LODESFTKR6TJF522LWG
- secondaryOracle CBDN7BNLQXE4XY3UP7JCSLG32EJCWM76QMISS7ZI6UWFMAD3OABATEYM
- oracleGuard CBX7G7IADU7B6FJSOHWECI74VXXLSPC3VC5BJIQ3SSVYRNTRYPK6YO2Y
- predictionMarket CC5QKTZUTTFHXRBXMLP5R6KUFGPNAJ4NPGG26DBBT5JNPLRAEIAVUXGX
- Guard healthy fresh 3/3 XLM/BTC/ETH at deploy; ML-DSA-44 submit
  c00e8bc1aef0f4b915c710b0d6d275cef926d31c147f9556cd84ee5fecd6ecfc
- Market #1 historical settle d1b9808e0745e4475dba0a5147826753235b2d9570b3c791f49e9333abe58a68
  SettledYes, keeper bounty 1,250,000 stroops, treasury fee 1,250,000,
  distributable 497,500,000; claim 465a2cd09da7430496a4e484ef1a4b71d48e88925b8609cccbd9121211e4041d
- USDC market #5 settle 0c67236f515d4788fce0d6d25874d01b76dee179e26ece6769cf6d657ea39264
  keeper bounty 50,000, treasury fee 50,000 (7-decimal USDC units)
- Full TX evidence in deployments/testnet.json (version v3.1).

## Registry
oracle-guard published to Stellar Registry Testnet unverified/bellmark-oracle-guard@3.1.0,
publish_hash TX f5b5b5cddc9edb6c642bd41f4faf333a2062be531127b472e9d4b1f287a5202c,
fetch_hash verified c912309f... (direct invoke; registry CLI binary cannot
connect RPC through this environment proxy). Wasm hash
c912309fbfe3ca35f0cd0bcbb5bb776047e96563d380f9dbeffcb6eef1d3e846 (unchanged
oracle-guard code, reproducible with rustc 1.100.1 + stellar-cli 30.1.0).

No mainnet. No DoraHacks submission.
