# OrbitGuard

**Oracle-Guarded Prediction & Binary Options Market on Stellar Protocol 30 ("Bell")**

Built for **Stellar Hacks: Full Orbit (DoraHacks)**.

- **Live App (Stellar Protocol 30 Testnet — V2):** https://orbitguard-jusst.vercel.app
- **GitHub Repository:** https://github.com/jusst01/orbitguard
- **Whitepaper, Rust SDK & Roadmap:** [`docs/WHITEPAPER.md`](./docs/WHITEPAPER.md) (also readable directly inside the app's **Docs** tab)
- **Zero-Install Judge Mode:** Click **Connect Wallet → 1-Click Testnet Judge Wallet** (auto-funded 10,000 XLM via Stellar Friendbot) to test funded markets, 60s Express binary options, interactive `±200 bps` corridor charts, 1-Click Guided Attack Proof (`Error #5` & `Error #15`), settlement, and XLM payout claims in Light or Dark mode.

OrbitGuard eliminates single-oracle manipulation risk in on-chain binary options by placing a reusable **multi-oracle median & circuit-breaker contract (`oracle-guard`)** directly between live SEP-40 price feeds (Reflector External + an independent 24/7 Kraken/Coinbase/Bitstamp Ed25519 relayer) and a zero-LP-risk **pari-mutuel prediction market (`prediction-market`)** settled in real Native XLM SAC.

---

## Architecture

```
  [Reflector External Oracle]      [OrbitGuard Secondary Oracle V2]
    SEP-40 (14 decimals)             SEP-40 + Ed25519 Signed (8 dec)
                                     24/7 Kraken+Coinbase+Bitstamp median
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
             |  - CAP-0088 + 30d persistent TTL  |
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

## Live Stellar Protocol 30 Testnet Contracts (V2)

Network: `Test SDF Network ; September 2015` · RPC: `https://soroban-testnet.stellar.org` · Instance TTLs: **30 days** (`~518,400` ledgers auto-extended on every write)

| Contract | Role | V2 Contract ID |
|---|---|---|
| `prediction-market` | Pari-mutuel binary options & XLM escrow (V2) | [`CANOY7EL77YZIYEJGNA2EZC4S2OZC2CMCXVV7UWWRUXCJY2GNDRE4QZX`](https://stellar.expert/explorer/testnet/contract/CANOY7EL77YZIYEJGNA2EZC4S2OZC2CMCXVV7UWWRUXCJY2GNDRE4QZX) |
| `oracle-guard` | Multi-oracle median & 4-invariant circuit breaker (V2) | [`CAM6FRVY2P4ZEJ4EPG25R273B7IUZFBXQUVXQF23EHBQA34HUU2JTVOD`](https://stellar.expert/explorer/testnet/contract/CAM6FRVY2P4ZEJ4EPG25R273B7IUZFBXQUVXQF23EHBQA34HUU2JTVOD) |
| `secondary-oracle` | SEP-40 Ed25519 signed feed + Testnet Chaos Lab (V2) | [`CD4UOSD4E37Y3ICBIRTLBIMRQXBJ5O3NTDTI26Q4DURBTT4O5MZQBSVV`](https://stellar.expert/explorer/testnet/contract/CD4UOSD4E37Y3ICBIRTLBIMRQXBJ5O3NTDTI26Q4DURBTT4O5MZQBSVV) |
| Reflector External Oracle | Primary SEP-40 CEX/DEX feed (external) | [`CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63`](https://stellar.expert/explorer/testnet/contract/CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63) |
| Native XLM SAC | SEP-41 collateral asset (external) | [`CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`](https://stellar.expert/explorer/testnet/contract/CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC) |

Full deployment metadata, WASM hashes, live TTLs, and verified transaction hashes are recorded in [`deployments/testnet.json`](./deployments/testnet.json).

---

## Verified On-Chain Proof Highlights (V2)

1. **Independent 3-Exchange Ed25519 Signed Feeds (Kraken + Coinbase + Bitstamp):**
   - XLM: [`7ab6640b…7728606`](https://stellar.expert/explorer/testnet/tx/7ab6640b55f36ac9e73498c138a39a0ff166c6e52175d8c91db8b76187728606) (`2/2 Healthy`, real independent spread vs Reflector)
   - BTC: [`a44cae55…3537acc`](https://stellar.expert/explorer/testnet/tx/a44cae550a201f99d329ff8ee742170a29cbb90179560257b94e6939c3537acc) (`2/2 Healthy`)
   - ETH: [`ce2eee5f…e74f043`](https://stellar.expert/explorer/testnet/tx/ce2eee5f7702a864f3cdc0ac63e2286f66931a2e25ae82ed4fe10376de74f043) (`2/2 Healthy`)
2. **Market #1 Created & Funded (25 XLM YES + 25 XLM NO):**
   - Create: [`7ae3d3a5…617aae5`](https://stellar.expert/explorer/testnet/tx/7ae3d3a54759b1911387cb934226e2b4b6c3f5eb25d2083a07c8d78d6617aae5)
   - YES 25 XLM: [`e5b45e8d…20af6a5`](https://stellar.expert/explorer/testnet/tx/e5b45e8d06d1291dce9be5ae42341f3cbaa4041019008177e490a6a7c20af6a5)
   - NO 25 XLM: [`342639ed…2ae899a`](https://stellar.expert/explorer/testnet/tx/342639ed4598c7f24e2cbab0992c1b82d685ee09712cc984c84adadbf2ae899a)
3. **Live +15% Oracle Manipulation Attack Blocked On-Chain:**
   - Inject +15% spoof: [`97321acf…8f2c5b`](https://stellar.expert/explorer/testnet/tx/97321acfaa51cf524ce71a2534634035685f1a177c368dedacae7e98c28f2c5b)
   - Settlement attempt under spoof: **Reverted on-chain** with `Error(Contract, #15) OracleDeviationExceeded` (`oracle-guard #5`, `spread_bps=1366 > 200`)
   - Clear override → restored live Ed25519 feed: [`f8fdc438…0b221a`](https://stellar.expert/explorer/testnet/tx/f8fdc4386c2b495ef13d2ae2019d8b26429b2d65f562b7c9f74bc120810b221a)
4. **Clean Settlement, 50 XLM Payout Claim & Funded Open Markets #2–#4:**
   - Settled YES: [`06f57776…5f07df96`](https://stellar.expert/explorer/testnet/tx/06f57776731f73634d7e7990949b9793c29e00b7518175d6b5f7a48d5f07df96)
   - Claim 50 XLM: [`bd264ec9…c6a010f`](https://stellar.expert/explorer/testnet/tx/bd264ec9abb63d69ee7908b07f075f9d3912f40456c2df9dc3f62e18cc6a010f)
   - Open seeded pools: `#2 XLM` (`30 YES / 20 NO`), `#3 ETH` (`25 YES / 25 NO`), `#4 BTC` (`40 YES / 20 NO`).

---

## 60-Second Judge Walkthrough (Web App)

1. Open [https://orbitguard-jusst.vercel.app](https://orbitguard-jusst.vercel.app). Live Protocol 30 telemetry (`2/2 Healthy` via Reflector + our 24/7 independent Kraken/Coinbase/Bitstamp Ed25519 relayer) and the interactive **±200 bps Oracle Corridor Chart** load immediately above the fold — click **Preview +15% Attack** right on the landing page.
2. Open **Markets** to inspect funded XLM, ETH, and BTC pools, or click **Create Market → 60s Express** (locks in 35s, expires in 60s) with the **1-Click Testnet Judge Wallet** (auto-funded via Friendbot).
3. Switch to **Chaos Lab** and click **Run 1-Click +15% XLM Proof** to execute a live 3-step proof (with automatic cleanup on error): inject `+15%` spoof on-chain → watch the secondary dot breach the `±200 bps` corridor & simulation-verify BOTH `oracle-guard (#5)` and `prediction-market (#15)` revert against live spoofed state → clear back to the live Ed25519 feed.
4. Inspect **Proofs** (persisted across tab reloads in `sessionStorage`, plus permanent on-chain V2 proof hashes) and **Docs** (including the copyable 6-line Rust `oracle-guard` SDK snippet).

---

## Honest Testnet Scope & Mainnet Hardening

OrbitGuard V2 is explicitly scoped and audited as a **Stellar Protocol 30 Testnet** deployment:
- **Permissionless Testnet Chaos Lab (`lab_mode: true`):** `set_lab_override` / `clear_lab_override` are intentionally permissionless on Testnet so any judge can trigger live manipulation proofs with the 1-Click Judge Wallet. Our background relayer auto-clears orphaned overrides lingering `>= 12 min` so abandoned demos never block subsequent judges. Mainnet deploys a dedicated non-lab V3 build (with `lastprice` gating `lab_mode` + atomic override clearing in `disable_lab_mode()`).
- **Settlement & Emergency Refund Semantics:** `settle()` reads the live guarded spot median at settlement call time after `expiry_time`, and `trigger_emergency_refund()` unlocks after `expiry_time + 1,800s` if `inspect_feeds` is unhealthy at call time. Phase 2 adds SEP-40 historical `price(asset, expiry_time)` consensus, narrow settlement windows, and multi-sample sustained outage verification.
- **2-of-2 Live Quorum & Relayer Safeguards:** Live Testnet uses `2-of-2` feeds (Reflector External + our independent 3-exchange Kraken/Coinbase/Bitstamp Ed25519 relayer enforcing `>= 2` fresh sources and `<= 200 bps` cross-exchange spread). Phase 2 expands to `3-of-5` feeds activating V2's built-in outlier pruning.
- **Testnet Operational Keys & Judge Wallet:** Testnet uses a single admin/relayer keypair and stores the ephemeral Friendbot Judge Wallet secret in browser `sessionStorage` (strictly Testnet-only). Storage TTL extensions (`30d`) run on contract write paths alongside frontend `restorePreamble` recovery. Mainnet moves to `__constructor`, multisig + timelock admin, KMS-isolated signer/relayer keys, and external wallets only.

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
node scripts/sync-secondary-oracle.mjs
```

### Soroban Contracts (Workspace Root — 26 Unit & Security Tests)

```bash
cargo test --workspace
```
