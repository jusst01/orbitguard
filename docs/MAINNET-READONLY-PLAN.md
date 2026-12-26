# Bellmark V3.1 — Read-Only Stellar Mainnet Deployment Plan

> [!CAUTION]
> **GATED — DO NOT EXECUTE YET.** Deploy to Stellar Mainnet **ONLY** after:
> 1. **`BM-2612-005`** closes Astra **`M1`** (`redstone-sep40-adapter` history window) and returns an external **Hermes #1 Astra verdict of `GO — 0 CRITICAL / 0 HIGH / 0 MEDIUM`**.
> 2. **Explicit Jallu ACC** after funding a fresh Mainnet deployer account (`G…`).

---

## 1. Scope & Zero-Custody Safety Architecture

- **Read-Only Risk Primitive ONLY:** Deploy `oracle-guard` (plus optionally a sealed `lab_mode: false` `secondary-oracle` and/or a thin Mainnet RedStone `Asset::Stellar -> Asset::Other` adapter).
- **Zero User Funds / Zero Custody:** Do **NOT** deploy `prediction-market` escrow to Mainnet during the hackathon. A read-only `oracle-guard` verifies live multi-oracle consensus on Protocol 30 Mainnet with zero user-loss surface.

---

## 2. Verified Live Stellar Mainnet Protocol 30 Oracles

Checked live on **2026-12-26** via `https://mainnet.sorobanrpc.com` (**Ledger `#66,194,902`, Protocol 30**):

| Component | Mainnet Address | Verified Live Output |
|---|---|---|
| Soroban Mainnet RPC | `https://mainnet.sorobanrpc.com` | Ledger `#66,194,902`, Protocol `30` |
| **Reflector External SEP-40** | `CAFJZQWSED6YAWZU3GWRTOCNPPCGBN32L7QV43XX5LZLFTK6JLN34DLN` | `lastprice(Other("XLM"))` → `{ price: 11534948990786, timestamp: 1798265700 }` (`14 dec`) |
| **RedStone Mainnet SEP-40** | `CBMGLKUQZVSAIL5CPDDAWSUY7MAKXISHMOZEVLMBUWBMFGHRJSR4WYRF` | `decimals() = 8`, supports `Asset::Stellar(...)` (`CAS3J7…` Native XLM SAC, `CCW67T…` Circle USDC) + `Other("earnUSDC_PPS")` |
| Native XLM SAC (Mainnet) | `CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA` | Canonical native XLM asset contract |
| Circle USDC SAC (Mainnet) | `CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75` | Canonical Circle USDC on Stellar Mainnet |

> **Note on RedStone Mainnet asset format:** RedStone Mainnet `CBMGLK…WYRF` indexes Stellar assets via `Asset::Stellar(contract_id)` rather than `Asset::Other("XLM")`, so `lastprice(Other("XLM"))` returns `null`. Pair Reflector External (`CAFJZQ…DLN`) with either Reflector Stellar DEX (`CALI2BYU2JE6WVRUFYTS6MSBNEHGJ35P4AVCZYF3B6QOE3QKOB2PLE6M` — verify live before deploy) + sealed `secondary-oracle` (`lab_mode: false`), or a tiny `Asset::Stellar -> Asset::Other` SEP-40 alias shim for `CBMGLK…WYRF`.

---

## 3. Funding Pathway: ETH (Base) → XLM (Stellar Mainnet)

Estimated deployment cost for read-only `oracle-guard` + 30-day TTLs: **`~3–6 XLM`** (1 XLM account reserve + WASM upload/deploy/init + TTL bumps; send **`~$2–$5`** / **`15–40 XLM`** for comfortable buffer).

### Route A — Lowest Fee (~0.01 XLM withdrawal)
1. Deposit ETH on **Base** to a CEX supporting Base deposits + Stellar withdrawals (Binance, Bybit, OKX, Coinbase, or Indodax).
2. Spot-swap **`ETH → XLM`**.
3. Withdraw **`XLM`** on the **Stellar network** directly to the fresh Mainnet deployer `G…` address (**no memo required** for self-custody `G…`).

### Route B — No-CEX Instant Swap (2–5 minutes)
1. Open **ChangeNOW**, **SimpleSwap**, or **FixedFloat**.
2. Select **`ETH (Base)` → `XLM (Stellar)`**.
3. Paste the fresh Mainnet deployer `G…` address (no memo), send the exact quoted ETH amount on Base, and wait 2–5 minutes for XLM arrival.

---

## 4. Exact Reproducible Build & Read-Only Deploy Commands (Run Only After Astra `GO`)

```bash
# 1. Verify reproducible WASM hash matches Stellar Registry @3.1.0 (c912309f...e846)
RUSTUP_TOOLCHAIN=1.100.1 stellar contract build --package oracle-guard
sha256sum target/wasm32v1-none/release/oracle_guard.wasm

# 2. Configure Mainnet RPC & create/import dedicated Mainnet deployer identity (never commit secret!)
stellar network add mainnet \
  --rpc-url https://mainnet.sorobanrpc.com \
  --network-passphrase "Public Global Stellar Network ; September 2015"
# Fund DEPLOYER_PUBKEY via Route A or B above, then verify balance:
curl -s "https://horizon.stellar.org/accounts/${DEPLOYER_PUBKEY}" | jq '.balances[] | select(.asset_type=="native")'

# 3. Deploy read-only oracle-guard (17,868 bytes)
stellar contract deploy \
  --wasm target/wasm32v1-none/release/oracle_guard.wasm \
  --source bellmark-mainnet \
  --network mainnet

# 4. Initialize with Mainnet SEP-40 feeds (min_quorum=2, max_staleness=900, max_dev_bps=200, max_jump_bps=1000)
stellar contract invoke \
  --id "${MAINNET_GUARD_ID}" \
  --source bellmark-mainnet \
  --network mainnet \
  -- init \
  --admin "${DEPLOYER_PUBKEY}" \
  --feeds '["<FEED_1>","<FEED_2>","<FEED_3>"]' \
  --min_quorum 2 \
  --max_staleness_secs 900 \
  --max_deviation_bps 200 \
  --max_jump_bps 1000

# 5. If deploying secondary-oracle, IMMEDIATELY seal lab_mode:
# stellar contract invoke --id "${MAINNET_SEC_ID}" --source bellmark-mainnet --network mainnet -- disable_lab_mode

# 6. Read-only smoke check on Mainnet
stellar contract invoke --id "${MAINNET_GUARD_ID}" --network mainnet -- inspect_feeds --asset XLM
```

Record final Mainnet contract IDs and TX hashes in `deployments/mainnet-readonly.json` (public addresses & TXs only — never commit private keys).
