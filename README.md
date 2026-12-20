# OrbitGuard

**Oracle-Guarded Prediction & Binary Options Market on Stellar Protocol 30 ("Bell")**

Built for **Stellar Hacks: Full Orbit (DoraHacks)**.

- **Live App (Stellar Protocol 30 Testnet — V2):** https://orbitguard-jusst.vercel.app
- **GitHub Repository:** https://github.com/jusst01/orbitguard
- **Whitepaper, Rust SDK & Roadmap:** [`docs/WHITEPAPER.md`](./docs/WHITEPAPER.md) (also readable directly inside the app's **Docs** tab)
- **Judge wallet:** Connect Wallet → 1-Click Testnet Judge Wallet requests test XLM from Friendbot. Funding and availability vary.

OrbitGuard reduces single-oracle manipulation risk by placing a multi-oracle median and circuit breaker (`oracle-guard`) between Reflector External, an Ed25519 secondary feed and a pari-mutuel market (`prediction-market`) using testnet Native XLM SAC. It cannot prevent correlated feed errors or signer compromise.

---

## Architecture

```
  [Reflector External Oracle]      [OrbitGuard Secondary Oracle V2]
    SEP-40 (14 decimals)             SEP-40 + Ed25519 Signed (8 dec)
                                     Kraken/Coinbase/Bitstamp trade median
             \                                 /
              \                               /
               v                             v
             +-----------------------------------+
             |         oracle-guard V2           |
             |  - Fault-tolerant try_lastprice   |
             |  - Overflow-safe 10^8 median      |
             |  - Outlier pruning on >=3 feeds   |
             |  - Quorum >= 2 fresh (<= 900s)    |
             |  - Spread <= 200 bps (2.00%)      |
             |  - Jump <= 1,000 bps (10.00%)     |
             |  - Write-path TTL target: ~30d    |
             +-----------------+-----------------+
                               |
                get_guarded_price / inspect_feeds
                               v
             +-----------------------------------+
             |       prediction-market V2        |
             |  - Native XLM SAC (SEP-41)        |
             |  - 0.1 XLM min bet & CEI escrow   |
             |  - Pre-bet & settle oracle gate   |
             |  - Pari-mutuel 0% fee payout      |
             |  - 1-sided pool 100% auto-refund  |
             |  - 1,800s fault-gated refund (#17)|
             +-----------------------------------+
```

---

## Historical Stellar Protocol 30 Testnet Deployment (V2)

Network: `Test SDF Network ; September 2015` · RPC: `https://soroban-testnet.stellar.org`

Deployment timestamp: `2026-12-18T19:25:00Z`. Write paths target ~518,400 ledgers (~30 days), not a guarantee of remaining TTL. Check current ledger state before use.

| Contract | Role | V2 Contract ID |
|---|---|---|
| `prediction-market` | Pari-mutuel binary options & XLM escrow (V2) | [`CANOY7EL77YZIYEJGNA2EZC4S2OZC2CMCXVV7UWWRUXCJY2GNDRE4QZX`](https://stellar.expert/explorer/testnet/contract/CANOY7EL77YZIYEJGNA2EZC4S2OZC2CMCXVV7UWWRUXCJY2GNDRE4QZX) |
| `oracle-guard` | Multi-oracle median & 4-invariant circuit breaker (V2) | [`CAM6FRVY2P4ZEJ4EPG25R273B7IUZFBXQUVXQF23EHBQA34HUU2JTVOD`](https://stellar.expert/explorer/testnet/contract/CAM6FRVY2P4ZEJ4EPG25R273B7IUZFBXQUVXQF23EHBQA34HUU2JTVOD) |
| `secondary-oracle` | SEP-40 Ed25519 signed feed + Testnet Chaos Lab (V2) | [`CD4UOSD4E37Y3ICBIRTLBIMRQXBJ5O3NTDTI26Q4DURBTT4O5MZQBSVV`](https://stellar.expert/explorer/testnet/contract/CD4UOSD4E37Y3ICBIRTLBIMRQXBJ5O3NTDTI26Q4DURBTT4O5MZQBSVV) |
| Reflector External Oracle | Primary SEP-40 CEX/DEX feed (external) | [`CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63`](https://stellar.expert/explorer/testnet/contract/CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63) |
| Native XLM SAC | SEP-41 collateral asset (external) | [`CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`](https://stellar.expert/explorer/testnet/contract/CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC) |

[Deployment metadata](./deployments/testnet.json) includes historical WASM hashes, TTL observations and transaction references. The deployment timestamp is not a timestamp for all transactions below.

---

## Historical Testnet Transactions and RPC Simulation (V2)

Pool sizes and feed observations describe past runs, not current availability. Submission hashes alone do not establish the off-chain source set or freshness.

1. **Ed25519 feed submissions:**
   - XLM: [`7ab6640b…7728606`](https://stellar.expert/explorer/testnet/tx/7ab6640b55f36ac9e73498c138a39a0ff166c6e52175d8c91db8b76187728606)
   - BTC: [`a44cae55…3537acc`](https://stellar.expert/explorer/testnet/tx/a44cae550a201f99d329ff8ee742170a29cbb90179560257b94e6939c3537acc)
   - ETH: [`ce2eee5f…e74f043`](https://stellar.expert/explorer/testnet/tx/ce2eee5f7702a864f3cdc0ac63e2286f66931a2e25ae82ed4fe10376de74f043)
2. **Market #1 Created & Funded (25 XLM YES + 25 XLM NO):**
   - Create: [`7ae3d3a5…617aae5`](https://stellar.expert/explorer/testnet/tx/7ae3d3a54759b1911387cb934226e2b4b6c3f5eb25d2083a07c8d78d6617aae5)
   - YES 25 XLM: [`e5b45e8d…20af6a5`](https://stellar.expert/explorer/testnet/tx/e5b45e8d06d1291dce9be5ae42341f3cbaa4041019008177e490a6a7c20af6a5)
   - NO 25 XLM: [`342639ed…2ae899a`](https://stellar.expert/explorer/testnet/tx/342639ed4598c7f24e2cbab0992c1b82d685ee09712cc984c84adadbf2ae899a)
3. **RPC settlement simulation against spoofed state (+15%):**
   - Inject +15% spoof: [`97321acf…8f2c5b`](https://stellar.expert/explorer/testnet/tx/97321acfaa51cf524ce71a2534634035685f1a177c368dedacae7e98c28f2c5b)
   - Expected for a spread above 200 bps: guard simulation `#5` and market settlement simulation `#15`. No simulation logs are attached; the exact spread and errors are unverified. These are not failed ledger transactions.
   - Clear override transaction: [`f8fdc438…0b221a`](https://stellar.expert/explorer/testnet/tx/f8fdc4386c2b495ef13d2ae2019d8b26429b2d65f562b7c9f74bc120810b221a)
4. **Clean Settlement, 50 XLM Payout Claim & Historically Funded Markets #2–#4:**
   - Settled YES: [`06f57776…5f07df96`](https://stellar.expert/explorer/testnet/tx/06f57776731f73634d7e7990949b9793c29e00b7518175d6b5f7a48d5f07df96)
   - Claim 50 XLM: [`bd264ec9…c6a010f`](https://stellar.expert/explorer/testnet/tx/bd264ec9abb63d69ee7908b07f075f9d3912f40456c2df9dc3f62e18cc6a010f)
   - Seeded pools at the time: `#2 XLM` (`30 YES / 20 NO`), `#3 ETH` (`25 YES / 25 NO`), `#4 BTC` (`40 YES / 20 NO`).

---

## 60-Second Judge Walkthrough (Web App)

1. Open the [app](https://orbitguard-jusst.vercel.app). Start at **Syncing**, wait for an RPC snapshot and inspect actual feed health. Missing data is not a healthy reading. **Preview +15% Attack** is local only, not an injection.
2. Inspect current pools under **Markets** or create a **60s Express** market with a funded testnet wallet.
3. In **Chaos Lab**, coordinate with other users before running the public +15% XLM demo. Injection and clearing are ledger writes. Check each RPC simulation separately for its expected contract error; timeouts, unreadable results and unexpected success do not prove a block. Cleanup is best effort. After errors or reloads check `is_lab_overridden` and retry clearing if necessary (see below).
4. Compare **Proofs** session records with historical transaction links. Verify current state separately.

---

## Honest Testnet Scope & Mainnet Hardening

- **Public lab:** Anyone can disrupt other users by setting or clearing a shared override. In V2 disabling lab mode blocks new sets but `lastprice` can still read an existing override. Clear and verify every asset before disabling. A non-lab V3 is roadmap only.
- **Cleanup:** Automatic attempts require an active relayer. The default threshold is 720 seconds from local first observation, not injection. State is keyed by network, contract and asset in `/tmp/orbitguard-lab-override-state.json`. File loss can restart the timer; reinjection between polls may go undetected and a new demo could be cleared early. Run one writer and check manually on warnings.
- **Settlement and refunds:** After expiry `settle()` uses guarded spot at call time, not the expiry price. Caller timing can change the outcome. At or after expiry + 1,800 seconds a single unhealthy snapshot during `trigger_emergency_refund()` suffices for a final refund, even without a continuous outage.
- **Signing policy in this repository:** The guard needs both Reflector and the secondary feed. For XLM/BTC/ETH the script takes positive trades from at least two distinct exchanges among Kraken, Coinbase and Bitstamp. Exchange timestamps must fall within `[now − 300, now + 60]` seconds, including immediately before signing. The maximum range is 200 bps of the median, checked without truncating the ratio. The median carries the oldest included timestamp. This is not evidence of the deployed process configuration or uptime.
- **Operational risk:** The shared testnet admin/relayer key concentrates privileges. The judge wallet secret in browser `sessionStorage` is exposed to same-origin scripts. Use disposable testnet credentials only. Archived-state restoration via `restorePreamble` has not been tested end to end here.

---

## Local Development & Verification

### Web Frontend (`web/`)

```bash
cd web
cp .env.example .env.local
pnpm install
pnpm typecheck
pnpm check:contrast
pnpm check:rpc
pnpm build
```

### Independent Ed25519 Oracle Relayer

```bash
node --test scripts/sync-secondary-oracle.test.mjs
```

With a funded `ORACLE_RELAYER_SECRET` (or `DEPLOYER_SECRET`) in `.env.local`, check and clear shared overrides only:

```bash
node scripts/sync-secondary-oracle.mjs --clear-lab
```

This can spend testnet fees and interrupt public demos. No price signer or exchange access is required. Require `is_lab_overridden=false` for each of XLM, BTC and ETH. If active or unknown, coordinate with other users, check RPC and relayer funding, then retry. A transaction hash alone is insufficient.

For normal updates also configure `ORACLE_SIGNER_SECRET_HEX` and run `node scripts/sync-secondary-oracle.mjs`. This can submit prices and clear eligible overrides. `--orphan-lab-secs=N` accepts positive safe integers only. Single-source and custom-asset bypasses are rejected.

### Soroban Contracts (Workspace Root — 26 Unit & Security Tests)

```bash
cargo test --workspace
```
