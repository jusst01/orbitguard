#!/usr/bin/env node
/** Bellmark V3.1 Testnet deployment + proof suite (BM-2612-004).
 * Testnet only. Secrets are written to V3_SECRETS_FILE or .env.local (gitignored), never printed.
 * Requires @stellar/stellar-sdk and @noble/post-quantum resolvable from web/ or NODE_PATH. */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
let sdk, noble;
try {
  const r = createRequire(path.join(ROOT, "web/package.json"));
  sdk = r("@stellar/stellar-sdk");
  noble = await import(path.join(ROOT, "web/node_modules/@noble/post-quantum/ml-dsa.js"));
} catch {
  const r = createRequire(path.join(process.env.TOOLS_NODE || "/tmp", "package.json"));
  sdk = r("@stellar/stellar-sdk");
  noble = await import(path.join(process.env.TOOLS_NODE, "node_modules/@noble/post-quantum/ml-dsa.js"));
}
const { Account, Address, Contract, Keypair, Operation, TransactionBuilder, nativeToScVal, rpc, scValToNative, xdr } = sdk;
const { ml_dsa44 } = noble;

const RPC_URL = "https://soroban-testnet.stellar.org";
const HORIZON_URL = "https://horizon-testnet.stellar.org";
const NETWORK_PASSPHRASE = "Test SDF Network ; September 2015";
const REFLECTOR = "CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63";
const REDSTONE_MULTIFEED = "CBIHT4HVRIT5OMVLSXZ44J2ZAXYBDDGOSCN3LTN2DOC6SWHDS5IP6BK3";
const NATIVE_XLM_SAC = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const WASMS = {
  redstoneSep40Adapter: "redstone_sep40_adapter.wasm",
  secondaryOracle: "secondary_oracle.wasm",
  oracleGuard: "oracle_guard.wasm",
  predictionMarket: "prediction_market.wasm",
};

async function fund(pk) {
  const res = await fetch(`https://friendbot.stellar.org/?addr=${encodeURIComponent(pk)}`);
  if (!res.ok) { const t = await res.text(); if (!/already|exist/i.test(t)) console.warn(`friendbot warn ${pk}: ${t.slice(0,120)}`); }
}
async function waitTx(server, hash) {
  for (let i = 0; i < 60; i++) {
    const r = await server.getTransaction(hash);
    if (r.status === "SUCCESS") return r;
    if (r.status === "FAILED") throw new Error(`tx FAILED ${hash}`);
    await new Promise((r2) => setTimeout(r2, 1200));
  }
  throw new Error(`timeout tx ${hash}`);
}
async function submit(server, signer, op) {
  const account = await server.getAccount(signer.publicKey());
  const built = new TransactionBuilder(account, { fee: "200000", networkPassphrase: NETWORK_PASSPHRASE })
    .addOperation(op).setTimeout(90).build();
  const sim = await server.simulateTransaction(built);
  if (rpc.Api.isSimulationError(sim)) throw new Error(`sim: ${sim.error}`);
  const prepared = rpc.assembleTransaction(built, sim).build();
  prepared.sign(signer);
  const send = await server.sendTransaction(prepared);
  if (send.status !== "PENDING") throw new Error(`send ${send.status} ${JSON.stringify(send.errorResult ?? "")}`);
  const final = await waitTx(server, send.hash);
  return { hash: send.hash, returnValue: final.returnValue ? scValToNative(final.returnValue) : undefined };
}
const invoke = (server, signer, id, method, args) =>
  submit(server, signer, new Contract(id).call(method, ...args));
async function read(server, src, id, method, args) {
  const tx = new TransactionBuilder(new Account(src, "0"), { fee: "100", networkPassphrase: NETWORK_PASSPHRASE })
    .addOperation(new Contract(id).call(method, ...args)).setTimeout(30).build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  return sim.result?.retval ? scValToNative(sim.result.retval) : null;
}
const addr = (a) => new Address(a).toScVal();
const sym = (s) => nativeToScVal(s, { type: "symbol" });
const i128 = (v) => nativeToScVal(BigInt(v), { type: "i128" });
const u64 = (v) => nativeToScVal(BigInt(v), { type: "u64" });
const u32 = (v) => nativeToScVal(v, { type: "u32" });
const bool = (v) => nativeToScVal(v, { type: "bool" });
const bytes = (v) => nativeToScVal(Buffer.from(v), { type: "bytes" });
const side = (s) => xdr.ScVal.scvVec([sym(s)]);

function edKey(seedHex) {
  const der = Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), Buffer.from(seedHex, "hex")]);
  const priv = crypto.createPrivateKey({ key: der, format: "der", type: "pkcs8" });
  const spki = crypto.createPublicKey(priv).export({ format: "der", type: "spki" });
  return { priv, pubRaw: spki.subarray(spki.length - 32) };
}
async function medians() {
  const K = { XLM: "XXLMZUSD", BTC: "XXBTZUSD", ETH: "XETHZUSD" };
  const B = { XLM: "xlmusd", BTC: "btcusd", ETH: "ethusd" };
  const q = { XLM: [], BTC: [], ETH: [] };
  try {
    const k = await fetch("https://api.kraken.com/0/public/Ticker?pair=XXLMZUSD,XXBTZUSD,XETHZUSD").then((r) => r.json());
    for (const s of Object.keys(q)) { const v = Number(k?.result?.[K[s]]?.c?.[0]); if (v > 0) q[s].push(BigInt(Math.round(v * 1e8))); }
  } catch {}
  await Promise.all(Object.keys(q).flatMap((s) => [
    fetch(`https://api.coinbase.com/v2/prices/${s}-USD/spot`).then((r) => r.json())
      .then((d) => { const v = Number(d?.data?.amount); if (v > 0) q[s].push(BigInt(Math.round(v * 1e8))); }).catch(() => {}),
    fetch(`https://www.bitstamp.net/api/v2/ticker/${B[s]}/`).then((r) => r.json())
      .then((d) => { const v = Number(d?.last); if (v > 0) q[s].push(BigInt(Math.round(v * 1e8))); }).catch(() => {}),
  ]));
  const out = {};
  for (const s of Object.keys(q)) {
    const a = q[s].sort((x, y) => (x < y ? -1 : 1));
    if (!a.length) throw new Error(`no price ${s}`);
    out[s] = a[Math.floor(a.length / 2)];
  }
  return out;
}
async function ledgerTs(server) {
  const latest = await server.getLatestLedger();
  try {
    const h = await fetch(`${HORIZON_URL}/ledgers/${latest.sequence}`).then((r) => r.json());
    if (h?.closed_at) return { sequence: latest.sequence, protocol: latest.protocolVersion, ts: Math.floor(Date.parse(h.closed_at) / 1000) };
  } catch {}
  return { sequence: latest.sequence, protocol: latest.protocolVersion, ts: Math.floor(Date.now() / 1000) };
}

async function main() {
  const server = new rpc.Server(RPC_URL);
  const info = await ledgerTs(server);
  console.log(`[START] testnet ledger ${info.sequence} protocol ${info.protocol} ts ${info.ts}`);
  const deployer = process.env.DEPLOYER_SECRET ? Keypair.fromSecret(process.env.DEPLOYER_SECRET) : Keypair.random();
  const bettor2 = process.env.BETTOR2_SECRET ? Keypair.fromSecret(process.env.BETTOR2_SECRET) : Keypair.random();
  const signerSeed = process.env.ORACLE_SIGNER_SECRET_HEX || crypto.randomBytes(32).toString("hex");
  const ed = edKey(signerSeed);
  const pqSeed = process.env.PQ_SEED_HEX ? Buffer.from(process.env.PQ_SEED_HEX, "hex") : crypto.randomBytes(32);
  const pq = ml_dsa44.keygen(new Uint8Array(pqSeed));
  await Promise.all([fund(deployer.publicKey()), fund(bettor2.publicKey())]);
  console.log(`[KEYS] deployer ${deployer.publicKey()} bettor2 ${bettor2.publicKey()}`);

  const contracts = JSON.parse(process.env.EXISTING_CONTRACTS || "{}");
  for (const [name, file] of Object.entries(WASMS)) {
    if (contracts[name]) continue;
    const wasm = fs.readFileSync(path.join(ROOT, "target/wasm32v1-none/release", file));
    const up = await submit(server, deployer, Operation.uploadContractWasm({ wasm }));
    const wasmHash = Buffer.from(up.returnValue).toString("hex");
    const dep = await submit(server, deployer, Operation.createCustomContract({
      address: Address.fromString(deployer.publicKey()), wasmHash: Buffer.from(wasmHash, "hex"), salt: crypto.randomBytes(32),
    }));
    contracts[name] = { id: String(dep.returnValue), wasmHash, wasmBytes: wasm.length, uploadTx: up.hash, deployTx: dep.hash };
    console.log(`[DEPLOY] ${name} ${contracts[name].id} upload ${up.hash} deploy ${dep.hash}`);
  }
  const A = contracts.redstoneSep40Adapter.id, S = contracts.secondaryOracle.id,
        G = contracts.oracleGuard.id, M = contracts.predictionMarket.id;
  contracts.redstoneSep40Adapter.initTx = contracts.redstoneSep40Adapter.initTx || (await invoke(server, deployer, A, "init", [addr(deployer.publicKey()), addr(REDSTONE_MULTIFEED)])).hash;
  console.log("[INIT-STEP] secondaryOracle publen", ed.pubRaw.length, signerSeed.length, S); contracts.secondaryOracle.initTx = contracts.secondaryOracle.initTx || (await invoke(server, deployer, S, "init",
    [addr(deployer.publicKey()), bytes(ed.pubRaw), u32(8), u32(60), bool(true), addr(NATIVE_XLM_SAC)])).hash;
  console.log("[INIT-STEP] oracleGuard"); contracts.oracleGuard.initTx = contracts.oracleGuard.initTx || (await invoke(server, deployer, G, "init",
    [addr(deployer.publicKey()), xdr.ScVal.scvVec([addr(REFLECTOR), addr(A), addr(S)]), u32(2), u64(900), u32(200), u32(1000)])).hash;
  console.log("[INIT-STEP] staleness"); const stalenessTx = (await invoke(server, deployer, G, "set_feed_staleness", [addr(A), u64(86400)])).hash;
  console.log("[INIT-STEP] predictionMarket"); contracts.predictionMarket.initTx = contracts.predictionMarket.initTx || (await invoke(server, deployer, M, "init",
    [addr(deployer.publicKey()), addr(G), addr(NATIVE_XLM_SAC), addr(bettor2.publicKey()), u32(50), u32(25), u64(1800)])).hash;
  console.log(`[INIT] adapter ${contracts.redstoneSep40Adapter.initTx} secondary ${contracts.secondaryOracle.initTx} guard ${contracts.oracleGuard.initTx} staleness ${stalenessTx} market ${contracts.predictionMarket.initTx}`);

  const secretsFile = process.env.V3_SECRETS_FILE || path.join(ROOT, ".env.local");
  fs.writeFileSync(secretsFile, [
    `DEPLOYER_PUBLIC=${deployer.publicKey()}`, `DEPLOYER_SECRET=${deployer.secret()}`,
    `BETTOR2_PUBLIC=${bettor2.publicKey()}`, `BETTOR2_SECRET=${bettor2.secret()}`,
    `ORACLE_SIGNER_SECRET_HEX=${signerSeed}`, `PQ_SEED_HEX=${pqSeed.toString("hex")}`,
    `REDSTONE_ADAPTER_ID=${A}`, `SECONDARY_ORACLE_ID=${S}`, `ORACLE_GUARD_ID=${G}`, `PREDICTION_MARKET_ID=${M}`, "",
  ].join("\n"), { mode: 0o600 });

  const prices = await medians();
  if (process.env.RESUME_PROOF) { var proofResume = JSON.parse(process.env.RESUME_PROOF); }
  let xlmTs = 0;
  const proof = typeof proofResume !== "undefined" ? proofResume : {};
  for (const s of (process.env.RESUME_PROOF ? [] : ["XLM", "BTC", "ETH"])) {
    const ts = Math.floor(Date.now() / 1000); if (s === "XLM") xlmTs = ts;
    const payload = await read(server, deployer.publicKey(), S, "get_signing_payload", [sym(s), i128(prices[s]), u64(ts), u64(1)]);
    const sig = crypto.sign(null, Buffer.from(payload), ed.priv);
    const r = await invoke(server, deployer, S, "submit_signed_price", [sym(s), i128(prices[s]), u64(ts), u64(1), bytes(sig)]);
    proof[`independentFeed${s}`] = r.hash;
    const snap = await read(server, deployer.publicKey(), G, "inspect_feeds", [sym(s)]);
    console.log(`[ORACLE] ${s} price8=${prices[s]} healthy=${snap.healthy} fresh=${snap.fresh_count}/${snap.total_feeds} pruned=${snap.pruned_count} spread=${snap.spread_bps} err=${snap.error_code} tx=${r.hash}`);
  }
  // ML-DSA-44 proof: set PQ signer, submit XLM nonce 2.
  if (!process.env.RESUME_PROOF) proof.setPqSigner = (await invoke(server, deployer, S, "set_pq_signer", [bytes(pq.publicKey)])).hash;
  if (!process.env.RESUME_PROOF) {
    const ts = Math.max(Math.floor(Date.now() / 1000), xlmTs + 1); // FIX-1 monotonic
    const payload = await read(server, deployer.publicKey(), S, "get_signing_payload", [sym("XLM"), i128(prices.XLM), u64(ts), u64(2)]);
    const sig = ml_dsa44.sign(new Uint8Array(payload), pq.secretKey, { context: new TextEncoder().encode("bellmark-v3-oracle") });
    const r = await invoke(server, deployer, S, "submit_pq_signed_price", [sym("XLM"), i128(prices.XLM), u64(ts), u64(2), bytes(sig)]);
    proof.mlDsa44Submit = r.hash;
    console.log(`[PQ] ML-DSA-44 submit tx=${r.hash}`);
  }
  // Market 1 historical settle proof.
  if (!process.env.RESUME_PROOF) {
  const now = (await ledgerTs(server)).ts;
  const lock = now + 40, expiry = now + 65;
  const strike = (prices.XLM * 90n) / 100n;
  proof.market1Create = (await invoke(server, deployer, M, "create_market",
    [addr(deployer.publicKey()), sym("XLM"), i128(strike), u64(lock), u64(expiry), bool(true), addr(NATIVE_XLM_SAC)])).hash;
  proof.market1BetYes = (await invoke(server, deployer, M, "place_bet",
    [addr(deployer.publicKey()), u64(1), side("Yes"), i128(250_000_000n)])).hash;
  proof.market1BetNo = (await invoke(server, bettor2, M, "place_bet",
    [addr(bettor2.publicKey()), u64(1), side("No"), i128(250_000_000n)])).hash;
  console.log(`[M1] create ${proof.market1Create} expiry ${expiry}, waiting…`);
  while ((await ledgerTs(server)).ts < expiry + 2) await new Promise((r) => setTimeout(r, 3000));
  // Spot outlier proof via lab override; historical floor lookup must ignore it.
  proof.labOverrideInject = (await invoke(server, deployer, S, "set_lab_override",
    [addr(deployer.publicKey()), sym("XLM"), i128((prices.XLM * 115n) / 100n), u64(Math.floor(Date.now() / 1000))])).hash;
  const spotSnap = await read(server, deployer.publicKey(), G, "inspect_feeds", [sym("XLM")]);
  const histSnap = await read(server, deployer.publicKey(), G, "inspect_feeds_at", [sym("XLM"), u64(expiry)]);
  proof.outlierSpotSnapshot = `healthy=${spotSnap.healthy} pruned=${spotSnap.pruned_count} spread_bps=${spotSnap.spread_bps} error_code=${spotSnap.error_code}`;
  proof.historicalSnapshot = `healthy=${histSnap.healthy} pruned=${histSnap.pruned_count} spread_bps=${histSnap.spread_bps} error_code=${histSnap.error_code}`;
  console.log(`[ATK] spot ${proof.outlierSpotSnapshot} | historical@expiry ${proof.historicalSnapshot}`);
  proof.labOverrideCleared = (await invoke(server, deployer, S, "clear_lab_override", [addr(deployer.publicKey()), sym("XLM")])).hash;
  const settle = await invoke(server, deployer, M, "settle", [addr(deployer.publicKey()), u64(1)]); proof.keeperBountyPaid = String(settle.returnValue?.keeper_bounty_paid); proof.treasuryFeePaid = String(settle.returnValue?.treasury_fee_paid); proof.distributablePool = String(settle.returnValue?.distributable_pool);
  proof.historicalSettle = settle.hash;
  console.log(`[M1] historical settle tx=${settle.hash} status=${settle.returnValue?.status}`);
  proof.market1Claim = (await invoke(server, deployer, M, "claim", [addr(deployer.publicKey()), u64(1)])).hash;
  }
  // Seed 3 open markets.
  const base = (await ledgerTs(server)).ts, fourteen = 14 * 86400;
  const specs = [["market2CreateXlm14d", "XLM"], ["market3CreateEth14d", "ETH"], ["market4CreateBtc14d", "BTC"]];
  for (let idx = 0; idx < specs.length; idx++) {
    const [key, asset] = specs[idx];
    const strike8 = (prices[asset] * 1015n) / 1000n;
    const cr = await invoke(server, deployer, M, "create_market",
      [addr(deployer.publicKey()), sym(asset), i128(strike8), u64(base + fourteen - 3600), u64(base + fourteen), bool(true), addr(NATIVE_XLM_SAC)]);
    proof[key] = cr.hash;
    try {
      await invoke(server, deployer, M, "place_bet", [addr(deployer.publicKey()), u64(idx + 2), side("Yes"), i128(200_000_000n)]);
      await invoke(server, bettor2, M, "place_bet", [addr(bettor2.publicKey()), u64(idx + 2), side("No"), i128(200_000_000n)]);
    } catch (e) { console.warn(`[SEED] ${asset} bet warn: ${e.message}`); }
    console.log(`[OPEN] ${asset} market ${idx + 2} create ${cr.hash}`);
  }
  const finalLedger = (await server.getLatestLedger()).sequence;
  const ttls = {};
  for (const [name, c] of Object.entries(contracts)) {
    const res = await server.getLedgerEntries(new Contract(c.id).getFootprint());
    const liveUntil = res.entries?.[0]?.liveUntilLedgerSeq ?? 0;
    ttls[name] = { liveUntilLedgerSeq: liveUntil, approxDaysRemaining: Number((((liveUntil - finalLedger) * 5) / 86400).toFixed(1)) };
  }
  const deployment = {
    network: "testnet", networkPassphrase: NETWORK_PASSPHRASE, rpcUrl: RPC_URL, horizonUrl: HORIZON_URL,
    friendbotUrl: "https://friendbot.stellar.org", explorerBase: "https://stellar.expert/explorer/testnet",
    protocolVersion: info.protocol, deployedAt: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"), version: "v3.1",
    externalContracts: { reflectorExternalOracle: REFLECTOR, redStoneMultiFeed: REDSTONE_MULTIFEED, nativeXlmSac: NATIVE_XLM_SAC },
    contracts: {
      redstoneSep40Adapter: { ...contracts.redstoneSep40Adapter, decimals: 8, assets: ["XLM", "BTC", "ETH"] },
      secondaryOracle: { ...contracts.secondaryOracle, signerPubkeyHex: Buffer.from(ed.pubRaw).toString("hex"),
        pqSignerPubkeySha256: crypto.createHash("sha256").update(pq.publicKey).digest("hex"),
        decimals: 8, resolution: 60, labMode: true, independentSources: ["Kraken", "Coinbase", "Bitstamp"] },
      oracleGuard: { ...contracts.oracleGuard, feeds: [REFLECTOR, A, S], minQuorum: 2, maxStalenessSecs: 900,
        feedStalenessSecs: { [A]: 86400 }, setFeedStalenessTx: stalenessTx, maxDeviationBps: 200, maxJumpBps: 1000 },
      predictionMarket: { ...contracts.predictionMarket, defaultGracePeriodSecs: 1800, minBetStroops: 1000000, settlementFeeBps: 50, keeperBountyBps: 25, maxSettlementFeeBps: 200, treasury: bettor2.publicKey(), collateralPerMarket: true },
    },
    publicAccounts: { deployer: deployer.publicKey(), bettor2: bettor2.publicKey() },
    instanceTtls: ttls, verifiedProofTransactions: proof,
  };
  fs.writeFileSync(path.join(ROOT, "deployments/testnet.json"), JSON.stringify(deployment, null, 2) + "\n");
  console.log("[DONE] deployments/testnet.json v3.1 written");
}
main().catch((e) => { console.error("[FATAL]", e.message); process.exit(1); });
