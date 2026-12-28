# DoraHacks Submission Draft — Bellmark (Stellar Hacks: Full Orbit)

> Copy-paste ready. Team list intentionally left blank for the team lead to fill.
> Deadline: 2026-12-29 20:00 UTC. Do not submit without explicit team-lead approval.

## Project Name

Bellmark

## One-Line Pitch

A prediction market whose oracle cannot be quietly spoofed: a +15% single-feed attack is pruned live in the Chaos Lab, and the same oracle-guard is already live on Stellar Mainnet.

## Description

Prediction markets settle on oracle prices, so a single manipulated feed — or a caller who waits until after expiry to settle at a favorable spot price — can drain a pool without breaking any contract logic. Bellmark closes both failure modes on Stellar Protocol 30.

**oracle-guard** is a reusable SEP-40 price guard that reads three independent feeds — Reflector External, a RedStone MultiFeed adapter with a 512-entry checkpoint ring, and Bellmark's own secondary oracle signed with native CAP-87 ML-DSA-44 post-quantum signatures. It takes the median, prunes outliers, and halts fail-closed when feeds diverge beyond 200 bps or jump beyond 1,000 bps. Judges can attack it themselves: the Chaos Lab injects a real +15% spoof on-chain in one click, the guard prunes the outlier and keeps settling at 2/3 healthy, then restores to 3/3 (inject TX bccfd9c8…, restore TX f79ac31d…, 2026-12-28).

**prediction-market** is the guard's first consuming contract: zero-LP pari-mutuel binary markets (XLM and USDC SAC collateral, 50 bps fee split 25 keeper / 25 treasury) that settle strictly at the historical `expiry_time` price via `get_guarded_price_at`, closing caller-timing exploits. One-sided pools auto-refund 100%.

**The same guard is already live on Stellar Mainnet** (read-only, 1 feed): CBEPWV2OH6NSUM2XSLOO3IONTX7T3BDBEEXK6CRZBQEOVKWWSNV2Q5DF, healthy 1/1 on Reflector External, WASM byte-identical to the Testnet deployment and the Stellar Registry package `unverified/bellmark-oracle-guard@3.1.0`. Honest scope: mainnet is guard-only with no escrow or user funds; the full 3-feed product runs on Testnet.

Evidence: 52/52 Rust tests, 29,000-case native proptest, 18-scenario stress replay, 30-day multi-venue replay (2,157/2,157 spoofed ticks pruned in 3-feed mode), external functional review closed 0C/0H/0M/0L. Every claim maps to a transaction or reproducible command in JUDGES.md.

Roadmap: Phase 4 Bonded Post-Quantum Relayer Network — slashable bonds for relayers sharing the treasury fee — decentralizes the post-quantum feed.

## Links

- Live app (Testnet 3-feed + escrow + Chaos Lab): https://bellmark-jusst.vercel.app
- Mainnet oracle-guard: https://stellar.expert/explorer/public/contract/CBEPWV2OH6NSUM2XSLOO3IONTX7T3BDBEEXK6CRZBQEOVKWWSNV2Q5DF
- Demo video (1080p): https://github.com/jusst01/orbitguard/releases/download/v3.1-demo/bellmark-v31-demo-1080p-v3.mp4
- GitHub: https://github.com/jusst01/orbitguard
- Judge verification map: https://github.com/jusst01/orbitguard/blob/main/JUDGES.md

## Testnet Contracts (V3.1)

- oracle-guard (3-feed): CBX7G7IADU7B6FJSOHWECI74VXXLSPC3VC5BJIQ3SSVYRNTRYPK6YO2Y
- prediction-market: CC5QKTZUTTFHXRBXMLP5R6KUFGPNAJ4NPGG26DBBT5JNPLRAEIAVUXGX
- secondary-oracle (CAP-87 ML-DSA-44): CBDN7BNLQXE4XY3UP7JCSLG32EJCWM76QMISS7ZI6UWFMAD3OABATEYM
- redstone-sep40-adapter (M1): CBT5B2WDVUGATHOC72XOCT2PMAT4ZJFNYQKBGPPDFM4ZANJB2JZE7BNV

## How to Test (2 minutes)

1. Open https://bellmark-jusst.vercel.app — Overview shows the live Testnet 3/3 quorum and a live Mainnet guard reading strip.
2. Chaos Lab tab → "Run 1-Click +15% XLM Proof" — watch the outlier get pruned (2/3 healthy) and the quorum restore to 3/3, with explorer links for both transactions.
3. Markets tab → connect the 1-click Testnet Judge Wallet (Friendbot, no Freighter needed) and place a bet.
4. Proofs tab / JUDGES.md for every contract, TX, test and replay behind the claims.

## Team

<!-- TEAM LIST: to be filled by team lead before submit. -->

## Screenshots

<!-- Attach: overview healthy 3/3, markets, proofs (prepared 2026-12-28). -->
