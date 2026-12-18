# OrbitGuard

**Oracle-Guarded Prediction & Binary Options Market on Stellar Protocol 30 ("Bell")**

Built for **Stellar Hacks: Full Orbit (DoraHacks)**.

- **Live App (Stellar Protocol 30 Testnet):** https://orbitguard-jusst.vercel.app
- **GitHub Repository:** https://github.com/jusst01/orbitguard
- **Whitepaper, Continuity & Roadmap:** [`docs/WHITEPAPER.md`](./docs/WHITEPAPER.md) (also readable directly inside the app's **Docs** tab)
- **Zero-Install Judge Mode:** Click **Connect Wallet → 1-Click Testnet Judge Wallet** (auto-funded via Stellar Friendbot) to test live bets, on-chain ±200 bps corridor charts, Chaos Lab attack injection, circuit-breaker reverts, settlement, and XLM payout claims directly in Light or Dark mode.

OrbitGuard eliminates single-oracle manipulation risk in on-chain binary options by placing a **multi-oracle median & circuit-breaker contract (`oracle-guard`)** directly between live SEP-40 price feeds and a zero-LP-risk **pari-mutuel prediction market (`prediction-market`)** settled in real Native XLM SAC.

---

## Architecture

```
  [Reflector External Oracle]      [OrbitGuard Secondary Oracle]
    SEP-40 (14 decimals)             SEP-40 + Ed25519 Signed (8 dec)
             \                                 /
              \                               /
               v                             v
             +---------------------------------+
             |          oracle-guard           |
             |  - Normalize feeds to 10^8      |
             |  - Quorum >= 2 fresh (<= 900s)  |
             |  - Spread <= 200 bps (2.00%)    |
             |  - Jump <= 1,000 bps (10.00%)   |
             |  - CAP-0088 timestamp hardened  |
             +----------------+----------------+
                              |
              get_guarded_price / inspect_feeds
                              v
             +---------------------------------+
             |        prediction-market        |
             |  - Native XLM SAC (SEP-41)      |
             |  - Pre-bet oracle health check  |
             |  - Pari-mutuel 0% fee payout    |
             |  - 1-sided pool auto-refund     |
             |  - 900s emergency escape hatch  |
             +---------------------------------+
```

---

## Live Stellar Protocol 30 Testnet Contracts

Network: `Test SDF Network ; September 2015` · RPC: `https://soroban-testnet.stellar.org`

| Contract | Role | Contract ID |
|---|---|---|
| `prediction-market` | Pari-mutuel binary options & XLM escrow | [`CCSS42QNUQP4PLNVSANUNCVBUY6QJKLNW5KZLX752EBGXCODJSVETTEN`](https://stellar.expert/explorer/testnet/contract/CCSS42QNUQP4PLNVSANUNCVBUY6QJKLNW5KZLX752EBGXCODJSVETTEN) |
| `oracle-guard` | Multi-oracle median & 4-invariant circuit breaker | [`CCAWZ2VPKHVHHVU7NMNTWMMOJRBP5EYRZ66K4JZMDYJ53IFXODZHLJRI`](https://stellar.expert/explorer/testnet/contract/CCAWZ2VPKHVHHVU7NMNTWMMOJRBP5EYRZ66K4JZMDYJ53IFXODZHLJRI) |
| `secondary-oracle` | SEP-40 Ed25519 signed feed + Testnet Chaos Lab | [`CCVU7ZYBWXJVXHEXVATZM6GZDBQUE4NXCTFXFJZFQ5W4RCEAYXCWOKKR`](https://stellar.expert/explorer/testnet/contract/CCVU7ZYBWXJVXHEXVATZM6GZDBQUE4NXCTFXFJZFQ5W4RCEAYXCWOKKR) |
| Reflector External Oracle | Primary SEP-40 CEX/DEX feed (external) | [`CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63`](https://stellar.expert/explorer/testnet/contract/CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63) |
| Native XLM SAC | SEP-41 collateral asset (external) | [`CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`](https://stellar.expert/explorer/testnet/contract/CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC) |

Full deployment metadata, WASM hashes, and verified live transaction hashes are recorded in [`deployments/testnet.json`](./deployments/testnet.json).

---

## Verified On-Chain Proof Highlights

1. **Market #1 Created & Funded (25 XLM YES + 25 XLM NO):**
   - Create: [`c5779cdc…e2166cbd`](https://stellar.expert/explorer/testnet/tx/c5779cdc0fc0ded47eb3e8b06a1d45ae3ce55d655fc721f59f16e080e2166cbd)
   - YES 25 XLM: [`6a8a3e44…a3380ff`](https://stellar.expert/explorer/testnet/tx/6a8a3e445325fcba65b15c42b65a11490e1381f5546c41f793a0b8823a3380ff)
   - NO 25 XLM: [`4ec98f94…2845229`](https://stellar.expert/explorer/testnet/tx/4ec98f944f5cf39ff62a77eacfa2fd2f46a6036bff4a422f89c421c152845229)
2. **Live +15% Oracle Manipulation Attack Blocked On-Chain:**
   - Inject +15% spoof: [`687c0b97…d16273c6`](https://stellar.expert/explorer/testnet/tx/687c0b97a52bd68d921d08a024f059e4db1580fd9a769f2966c59bb7d16273c6)
   - Settlement attempt under spoof: **Reverted on-chain** with `Error(Contract, #15) OracleDeviationExceeded` (`oracle-guard #5`, `spread_bps=1412 > 200`)
   - Clear override: [`0ff68dd6…8327ff9`](https://stellar.expert/explorer/testnet/tx/0ff68dd6f4b804f381e67f33bd1c2b7847a47d3c52a496f8ebc75766d8327ff9)
3. **Clean Settlement & 50 XLM Payout Claim:**
   - Settled YES: [`e03edc69…401a905`](https://stellar.expert/explorer/testnet/tx/e03edc69b53065cc8f15fd74a1de03e86bc6a28297e4bebe20a26828e401a905)
   - Claim 50 XLM: [`b7db626e…f475f75`](https://stellar.expert/explorer/testnet/tx/b7db626ed13c62f286c26f295a989a7be60d4b4646edc5bb03a9e556ff475f75)

---

## 60-Second Judge Walkthrough (Web App)

1. Open the OrbitGuard web app (`web/`). Live Protocol 30 telemetry from `oracle-guard::inspect_feeds` and all markets from `prediction-market::list_recent_markets` load immediately without a wallet.
2. Click **Connect Wallet → 1-Click Testnet Judge Wallet** (auto-generates an ephemeral Testnet keypair in `sessionStorage` and funds 10,000 Testnet XLM via Stellar Friendbot — or connect **Freighter** on Testnet).
3. If the Secondary Oracle feed is older than 900s, notice the live circuit breaker displaying **`Circuit Tripped · Stale / Quorum Fault`**, then click **Sync Feed (Restore 2/2)** to sync Secondary Oracle to live Reflector price (`0 bps` spread, `2/2` quorum).
4. Stake Testnet XLM on an open market (or deploy a fresh **3m Demo** market via **Create Market**).
5. Switch to **Oracle Chaos Lab**, click **+15% Spoof**, and click **Verify `get_guarded_price`** to watch the live Protocol 30 node reject execution with `Error(Contract, #5) OracleDeviationExceeded` (and `prediction-market` reject bets/settlement with `Error #15`).
6. Click **Sync to Reflector** or **Clear Lab Override**, settle expired markets, and claim XLM payouts with verifiable `stellar.expert` links.

---

## Local Development

### Web Frontend (`web/`)

```bash
cd web
cp .env.example .env.local
pnpm install
pnpm dev
```

Production build & verification:

```bash
cd web
pnpm typecheck
pnpm build
node scripts/check-contrast.mjs
```

### Soroban Contracts (Workspace Root)

```bash
cargo test
```
