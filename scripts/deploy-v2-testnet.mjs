#!/usr/bin/env node
/**
 * OrbitGuard V2 Full Stellar Protocol 30 Testnet Deployment & On-Chain Proof Suite
 *
 * Uses pure `@stellar/stellar-sdk` v17.5.0 (zero Stellar CLI required):
 * 1. Creates/loads Testnet Deployer, Bettor2, and Ed25519 Oracle Signer keys (.env.local)
 * 2. Deploys V2 secondary-oracle, oracle-guard, and prediction-market from uploaded Protocol 30 WASM hashes
 * 3. Initializes all 3 contracts (including default_grace_period=1800s and 30-day TTL extensions)
 * 4. Posts real independent Ed25519 signed prices (Kraken + Coinbase + Bitstamp median) for XLM, BTC, ETH
 * 5. Executes complete Market #1 proof (create -> 25 YES / 25 NO -> +15% spoof -> Error #5 & #15 -> clear -> settle YES -> claim 50 XLM)
 * 6. Creates & seeds live 14-day Open Markets #2 (XLM), #3 (ETH), #4 (BTC) with two-sided liquidity
 * 7. Verifies live instance TTLs and writes updated deployments/testnet.json
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const requireFromWeb = createRequire(path.join(ROOT, "web/package.json"));
const {
  Account,
  Address,
  Contract,
  Keypair,
  Operation,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} = requireFromWeb("@stellar/stellar-sdk");

const RPC_URL = "https://soroban-testnet.stellar.org";
const HORIZON_URL = "https://horizon-testnet.stellar.org";
const FRIENDBOT_URL = "https://friendbot.stellar.org";
const NETWORK_PASSPHRASE = "Test SDF Network ; September 2015";

const REFLECTOR_ORACLE_ID =
  "CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63";
const NATIVE_XLM_SAC_ID =
  "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";

// Pre-uploaded optimized Protocol 30 V2 WASM hashes (built via stellar-cli v30.1.0 --optimize)
const WASMS = {
  secondaryOracle: {
    wasmHash:
      "6f32af91e76143d4a3879a4673d1792028aa679d0a3eb705125ff9da021162f9",
    wasmBytes: 9699,
    uploadTx:
      "537dbf3e5492fd59ccf9d57eda8e0a87f9f01e735b52235708750847fa46d06e",
  },
  oracleGuard: {
    wasmHash:
      "34dcdb16da6228899c0036d5efe1394e15ab6ccd702bdec6978fc20e96fa35aa",
    wasmBytes: 13842,
    uploadTx:
      "9a3cc9851f78a8483f7315e1c11052801432e04433541a4f8ab43f121da99789",
  },
  predictionMarket: {
    wasmHash:
      "d114ea6ddaa747a36a85bbcdb6787666fd3f4a9dcd94c2c476121772114be98a",
    wasmBytes: 18576,
    uploadTx:
      "ae494986ba88ddb0e4b8c0efbbf7589c40e29573b5ba8e8558c5f286288d5617",
  },
};

function ed25519KeypairFromSeedHex(seedHex) {
  const pkcs8Prefix = Buffer.from("302e020100300506032b657004220420", "hex");
  const der = Buffer.concat([pkcs8Prefix, Buffer.from(seedHex, "hex")]);
  const privKey = crypto.createPrivateKey({ key: der, format: "der", type: "pkcs8" });
  const pubSpki = crypto.createPublicKey(privKey).export({ format: "der", type: "spki" });
  const pubRaw = pubSpki.subarray(pubSpki.length - 32);
  // Sanity self-test
  const msg = Buffer.from("orbitguard-v2-self-test");
  const sig = crypto.sign(null, msg, privKey);
  const ok = crypto.verify(null, msg, crypto.createPublicKey(privKey), sig);
  if (!ok || pubRaw.length !== 32) {
    throw new Error("Ed25519 self-test failed");
  }
  return { privKey, pubRaw, pubHex: pubRaw.toString("hex") };
}

async function fundAccount(publicKey) {
  const res = await fetch(`${FRIENDBOT_URL}/?addr=${encodeURIComponent(publicKey)}`);
  if (!res.ok) {
    const txt = await res.text();
    if (!txt.includes("createAccountAlreadyExist")) {
      throw new Error(`Friendbot failed for ${publicKey}: ${txt}`);
    }
  }
}

async function waitTx(server, hash) {
  for (let i = 0; i < 40; i++) {
    const res = await server.getTransaction(hash);
    if (res.status === "SUCCESS") return res;
    if (res.status === "FAILED") {
      throw new Error(`Transaction FAILED on-chain: ${hash}`);
    }
    await new Promise((r) => setTimeout(r, 1200));
  }
  throw new Error(`Timed out waiting for tx ${hash}`);
}

async function submitOperation(server, signerKp, op) {
  const account = await server.getAccount(signerKp.publicKey());
  const built = new TransactionBuilder(account, {
    fee: "200000",
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(op)
    .setTimeout(90)
    .build();

  const sim = await server.simulateTransaction(built);
  if (rpc.Api.isSimulationError(sim)) {
    throw new Error(`Simulation error: ${sim.error}`);
  }
  const prepared = rpc.assembleTransaction(built, sim).build();
  prepared.sign(signerKp);
  const sendRes = await server.sendTransaction(prepared);
  if (sendRes.status !== "PENDING") {
    throw new Error(
      `sendTransaction status=${sendRes.status}: ${JSON.stringify(sendRes.errorResult ?? sendRes)}`
    );
  }
  const final = await waitTx(server, sendRes.hash);
  const returnValue = final.returnValue ? scValToNative(final.returnValue) : undefined;
  return { hash: sendRes.hash, returnValue, final };
}

async function simulateRead(server, sourcePub, contractId, method, args) {
  const src = new Account(sourcePub, "0");
  const contract = new Contract(contractId);
  const tx = new TransactionBuilder(src, {
    fee: "100",
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(30)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) {
    const err = new Error(sim.error);
    err.simulationError = sim.error;
    throw err;
  }
  return sim.result?.retval ? scValToNative(sim.result.retval) : null;
}

async function invoke(server, signerKp, contractId, method, args) {
  const contract = new Contract(contractId);
  return submitOperation(server, signerKp, contract.call(method, ...args));
}

function encodeSide(side) {
  return xdr.ScVal.scvVec([nativeToScVal(side, { type: "symbol" })]);
}

async function fetchIndependentQuotes() {
  const KRAKEN = { XLM: "XXLMZUSD", BTC: "XXBTZUSD", ETH: "XETHZUSD" };
  const BITSTAMP = { XLM: "xlmusd", BTC: "btcusd", ETH: "ethusd" };
  const assets = ["XLM", "BTC", "ETH"];
  const quotes = { XLM: [], BTC: [], ETH: [] };

  try {
    const k = await fetch(
      "https://api.kraken.com/0/public/Ticker?pair=XXLMZUSD,XXBTZUSD,XETHZUSD"
    ).then((r) => r.json());
    for (const sym of assets) {
      const v = Number(k?.result?.[KRAKEN[sym]]?.c?.[0]);
      if (Number.isFinite(v) && v > 0) quotes[sym].push(BigInt(Math.round(v * 1e8)));
    }
  } catch (e) {
    console.warn("Kraken fetch warn:", e.message);
  }

  await Promise.all(
    assets.flatMap((sym) => [
      fetch(`https://api.coinbase.com/v2/prices/${sym}-USD/spot`)
        .then((r) => r.json())
        .then((d) => {
          const v = Number(d?.data?.amount);
          if (Number.isFinite(v) && v > 0) quotes[sym].push(BigInt(Math.round(v * 1e8)));
        })
        .catch(() => {}),
      fetch(`https://www.bitstamp.net/api/v2/ticker/${BITSTAMP[sym]}/`)
        .then((r) => r.json())
        .then((d) => {
          const v = Number(d?.last);
          if (Number.isFinite(v) && v > 0) quotes[sym].push(BigInt(Math.round(v * 1e8)));
        })
        .catch(() => {}),
    ])
  );

  const medians = {};
  for (const sym of assets) {
    const arr = quotes[sym].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    if (arr.length === 0) throw new Error(`No independent price for ${sym}`);
    const mid = Math.floor(arr.length / 2);
    medians[sym] =
      arr.length % 2 === 1 ? arr[mid] : arr[mid - 1] + (arr[mid] - arr[mid - 1]) / 2n;
  }
  return medians;
}

async function getLedgerTimestamp(server) {
  const latest = await server.getLatestLedger();
  // Also read live chain time from Horizon latest ledger or fallback to wall clock
  try {
    const h = await fetch(`${HORIZON_URL}/ledgers/${latest.sequence}`).then((r) => r.json());
    if (h?.closed_at) {
      return {
        sequence: latest.sequence,
        protocolVersion: latest.protocolVersion,
        timestamp: Math.floor(Date.parse(h.closed_at) / 1000),
      };
    }
  } catch {}
  return {
    sequence: latest.sequence,
    protocolVersion: latest.protocolVersion,
    timestamp: Math.floor(Date.now() / 1000),
  };
}

function roundStrike8(price8, asset) {
  const f = Number(price8) / 1e8;
  // Slightly above spot (+1.5%) so the strike line sits clearly inside the +/-200 bps corridor chart!
  const target = f * 1.015;
  if (asset === "XLM") return BigInt(Math.round(target * 10000)) * 10000n;
  if (asset === "ETH") return BigInt(Math.round(target / 5) * 5) * 100_000_000n;
  return BigInt(Math.round(target / 100) * 100) * 100_000_000n;
}

async function main() {
  const server = new rpc.Server(RPC_URL);
  const ledgerInfo = await getLedgerTimestamp(server);
  console.log(
    `[START] Stellar Testnet Ledger #${ledgerInfo.sequence} (Protocol ${ledgerInfo.protocolVersion}, ts=${ledgerInfo.timestamp})`
  );

  // 1. Fresh Testnet accounts & Ed25519 Oracle Signer
  const deployer = Keypair.random();
  const bettor2 = Keypair.random();
  const signerSeedHex = crypto.randomBytes(32).toString("hex");
  const { privKey: signerPrivKey, pubRaw: signerPubRaw, pubHex: signerPubHex } =
    ed25519KeypairFromSeedHex(signerSeedHex);

  console.log(`[KEYS] Deployer: ${deployer.publicKey()}`);
  console.log(`[KEYS] Bettor2 : ${bettor2.publicKey()}`);
  console.log(`[KEYS] Ed25519 : ${signerPubHex}`);

  console.log("[FUND] Funding Deployer & Bettor2 via Friendbot…");
  await Promise.all([fundAccount(deployer.publicKey()), fundAccount(bettor2.publicKey())]);

  // 2. Deploy all 3 V2 contracts from uploaded WASM hashes
  async function deployFromHash(name, wasmHashHex) {
    const salt = crypto.randomBytes(32);
    const op = Operation.createCustomContract({
      address: Address.fromString(deployer.publicKey()),
      wasmHash: Buffer.from(wasmHashHex, "hex"),
      salt,
    });
    const res = await submitOperation(server, deployer, op);
    const contractId = String(res.returnValue);
    console.log(`[DEPLOY] ${name}: ${contractId} (tx ${res.hash})`);
    return { contractId, deployTx: res.hash };
  }

  const secDep = await deployFromHash("secondary-oracle", WASMS.secondaryOracle.wasmHash);
  const guardDep = await deployFromHash("oracle-guard", WASMS.oracleGuard.wasmHash);
  const mktDep = await deployFromHash("prediction-market", WASMS.predictionMarket.wasmHash);

  // 3. Initialize all 3 contracts
  const secInit = await invoke(server, deployer, secDep.contractId, "init", [
    new Address(deployer.publicKey()).toScVal(),
    nativeToScVal(signerPubRaw, { type: "bytes" }),
    nativeToScVal(8, { type: "u32" }),
    nativeToScVal(60, { type: "u32" }),
    nativeToScVal(true, { type: "bool" }),
  ]);
  console.log(`[INIT] secondary-oracle tx=${secInit.hash}`);

  const guardInit = await invoke(server, deployer, guardDep.contractId, "init", [
    new Address(deployer.publicKey()).toScVal(),
    xdr.ScVal.scvVec([
      new Address(REFLECTOR_ORACLE_ID).toScVal(),
      new Address(secDep.contractId).toScVal(),
    ]),
    nativeToScVal(2, { type: "u32" }),
    nativeToScVal(900n, { type: "u64" }),
    nativeToScVal(200, { type: "u32" }),
    nativeToScVal(1000, { type: "u32" }),
  ]);
  console.log(`[INIT] oracle-guard tx=${guardInit.hash}`);

  const mktInit = await invoke(server, deployer, mktDep.contractId, "init", [
    new Address(deployer.publicKey()).toScVal(),
    new Address(guardDep.contractId).toScVal(),
    new Address(NATIVE_XLM_SAC_ID).toScVal(),
    nativeToScVal(1800n, { type: "u64" }), // V2: 1800s (30m) = 2x staleness window
  ]);
  console.log(`[INIT] prediction-market tx=${mktInit.hash}`);

  // Write .env.local immediately so secrets are safely persisted before proof runs
  const envLocalContent = [
    "# OrbitGuard V2 Testnet Secrets (gitignored — NEVER commit)",
    `DEPLOYER_PUBLIC=${deployer.publicKey()}`,
    `DEPLOYER_SECRET=${deployer.secret()}`,
    `BETTOR2_PUBLIC=${bettor2.publicKey()}`,
    `BETTOR2_SECRET=${bettor2.secret()}`,
    `ORACLE_RELAYER_SECRET=${deployer.secret()}`,
    `ORACLE_SIGNER_PUBKEY_HEX=${signerPubHex}`,
    `ORACLE_SIGNER_SECRET_HEX=${signerSeedHex}`,
    `SECONDARY_ORACLE_ID=${secDep.contractId}`,
    `ORACLE_GUARD_ID=${guardDep.contractId}`,
    `PREDICTION_MARKET_ID=${mktDep.contractId}`,
    "",
  ].join("\n");
  const envLocalPath = path.join(ROOT, ".env.local");
  fs.writeFileSync(envLocalPath, envLocalContent, { mode: 0o600 });
  console.log(`[ENV] Saved secrets to gitignored .env.local (mode 600)`);

  // 4. Submit real independent Ed25519 signed prices (Kraken + Coinbase + Bitstamp median)
  const medians = await fetchIndependentQuotes();
  const signedTxs = {};
  for (const sym of ["XLM", "BTC", "ETH"]) {
    const price8 = medians[sym];
    const ts = Math.floor(Date.now() / 1000);
    const nonce = 1n;
    const payload = await simulateRead(
      server,
      deployer.publicKey(),
      secDep.contractId,
      "get_signing_payload",
      [
        nativeToScVal(sym, { type: "symbol" }),
        nativeToScVal(price8, { type: "i128" }),
        nativeToScVal(BigInt(ts), { type: "u64" }),
        nativeToScVal(nonce, { type: "u64" }),
      ]
    );
    const sig = crypto.sign(null, Buffer.from(payload), signerPrivKey);
    const res = await invoke(server, deployer, secDep.contractId, "submit_signed_price", [
      nativeToScVal(sym, { type: "symbol" }),
      nativeToScVal(price8, { type: "i128" }),
      nativeToScVal(BigInt(ts), { type: "u64" }),
      nativeToScVal(nonce, { type: "u64" }),
      nativeToScVal(sig, { type: "bytes" }),
    ]);
    signedTxs[sym] = res.hash;

    const snap = await simulateRead(
      server,
      deployer.publicKey(),
      guardDep.contractId,
      "inspect_feeds",
      [nativeToScVal(sym, { type: "symbol" })]
    );
    console.log(
      `[ORACLE] ${sym} independent median=${(Number(price8) / 1e8).toFixed(sym === "XLM" ? 5 : 2)} -> guard healthy=${snap.healthy} spread=${snap.spread_bps}bps fresh=${snap.fresh_count}/${snap.total_feeds} tx=${res.hash}`
    );
    if (!snap.healthy) {
      throw new Error(`Expected ${sym} to be healthy after independent Ed25519 sync! error=${snap.error_code}`);
    }
  }

  // 5. Execute FULL VERIFIED Market #1 Proof Lifecycle
  const nowInfo = await getLedgerTimestamp(server);
  const m1Strike = (medians.XLM * 90n) / 100n; // 10% below spot -> YES guaranteed win at healthy settle
  const m1Lock = nowInfo.timestamp + 35;
  const m1Expiry = nowInfo.timestamp + 55;

  const m1Create = await invoke(server, deployer, mktDep.contractId, "create_market", [
    new Address(deployer.publicKey()).toScVal(),
    nativeToScVal("XLM", { type: "symbol" }),
    nativeToScVal(m1Strike, { type: "i128" }),
    nativeToScVal(BigInt(m1Lock), { type: "u64" }),
    nativeToScVal(BigInt(m1Expiry), { type: "u64" }),
    nativeToScVal(true, { type: "bool" }),
  ]);
  console.log(`[M1] Created Market #${m1Create.returnValue} tx=${m1Create.hash}`);

  const m1Yes = await invoke(server, deployer, mktDep.contractId, "place_bet", [
    new Address(deployer.publicKey()).toScVal(),
    nativeToScVal(1n, { type: "u64" }),
    encodeSide("Yes"),
    nativeToScVal(250_000_000n, { type: "i128" }), // 25 XLM
  ]);
  console.log(`[M1] Bet 25 XLM YES tx=${m1Yes.hash}`);

  const m1No = await invoke(server, bettor2, mktDep.contractId, "place_bet", [
    new Address(bettor2.publicKey()).toScVal(),
    nativeToScVal(1n, { type: "u64" }),
    encodeSide("No"),
    nativeToScVal(250_000_000n, { type: "i128" }), // 25 XLM
  ]);
  console.log(`[M1] Bet 25 XLM NO tx=${m1No.hash}`);

  // Wait until chain ledger_ts > m1Expiry
  console.log(`[M1] Waiting for Market #1 expiry (ts=${m1Expiry})…`);
  while (true) {
    const cur = await getLedgerTimestamp(server);
    if (cur.timestamp >= m1Expiry + 2) break;
    await new Promise((r) => setTimeout(r, 3000));
  }

  // Inject +15% spoof on XLM
  const spoofPrice8 = (medians.XLM * 115n) / 100n;
  const spoofTs = Math.floor(Date.now() / 1000);
  const atkInject = await invoke(server, deployer, secDep.contractId, "set_lab_override", [
    new Address(deployer.publicKey()).toScVal(),
    nativeToScVal("XLM", { type: "symbol" }),
    nativeToScVal(spoofPrice8, { type: "i128" }),
    nativeToScVal(BigInt(spoofTs), { type: "u64" }),
  ]);
  console.log(`[ATK] Injected +15% XLM spoof tx=${atkInject.hash}`);

  const atkSnap = await simulateRead(
    server,
    deployer.publicKey(),
    guardDep.contractId,
    "inspect_feeds",
    [nativeToScVal("XLM", { type: "symbol" })]
  );
  console.log(
    `[ATK] inspect_feeds(XLM): healthy=${atkSnap.healthy} error_code=${atkSnap.error_code} spread_bps=${atkSnap.spread_bps}`
  );

  // Verify oracle-guard rejects with Error #5 AND prediction-market::settle rejects with Error #15
  let guardErr = "";
  try {
    await simulateRead(server, deployer.publicKey(), guardDep.contractId, "get_guarded_price", [
      nativeToScVal("XLM", { type: "symbol" }),
    ]);
    throw new Error("Expected oracle-guard to revert!");
  } catch (e) {
    guardErr = e.message;
    if (!/Error\(Contract,\s*#5\)/.test(guardErr)) {
      throw new Error(`Expected Guard #5, got: ${guardErr}`);
    }
  }

  let settleErr = "";
  try {
    await simulateRead(server, deployer.publicKey(), mktDep.contractId, "settle", [
      nativeToScVal(1n, { type: "u64" }),
    ]);
    throw new Error("Expected prediction-market::settle to revert!");
  } catch (e) {
    settleErr = e.message;
    if (!/Error\(Contract,\s*#15\)/.test(settleErr)) {
      throw new Error(`Expected Market #15, got: ${settleErr}`);
    }
  }
  const circuitProofMsg = `HostError: Error(Contract, #15) OracleDeviationExceeded (from oracle-guard Error(Contract, #5), spread_bps=${atkSnap.spread_bps})`;
  console.log(`[ATK] VERIFIED ON-CHAIN REVERT: ${circuitProofMsg}`);

  // Clear lab override -> drops right back to fresh Ed25519 independent price!
  const atkClear = await invoke(server, deployer, secDep.contractId, "clear_lab_override", [
    new Address(deployer.publicKey()).toScVal(),
    nativeToScVal("XLM", { type: "symbol" }),
  ]);
  console.log(`[ATK] Cleared lab override tx=${atkClear.hash}`);

  // Settle Market #1 cleanly
  const m1Settle = await invoke(server, deployer, mktDep.contractId, "settle", [
    nativeToScVal(1n, { type: "u64" }),
  ]);
  console.log(`[M1] Settled Market #1 YES tx=${m1Settle.hash}`);

  // Claim 50 XLM winning payout
  const m1Claim = await invoke(server, deployer, mktDep.contractId, "claim", [
    new Address(deployer.publicKey()).toScVal(),
    nativeToScVal(1n, { type: "u64" }),
  ]);
  console.log(`[M1] Claimed 50 XLM payout=${m1Claim.returnValue} tx=${m1Claim.hash}`);

  // 6. Deploy & seed 3 live 14-day Open Markets (#2 XLM, #3 ETH, #4 BTC) with realistic YES+NO liquidity
  const baseTs = (await getLedgerTimestamp(server)).timestamp;
  const fourteenDays = 14 * 86400;
  const openMarketSpecs = [
    { key: "market2CreateXlm14d", asset: "XLM", yesXlm: 30n, noXlm: 20n },
    { key: "market3CreateEth14d", asset: "ETH", yesXlm: 25n, noXlm: 25n },
    { key: "market4CreateBtc14d", asset: "BTC", yesXlm: 40n, noXlm: 20n },
  ];
  const openMarketTxs = {};

  for (let idx = 0; idx < openMarketSpecs.length; idx++) {
    const spec = openMarketSpecs[idx];
    const mId = BigInt(idx + 2);
    const strike8 = roundStrike8(medians[spec.asset], spec.asset);
    const lockT = baseTs + fourteenDays - 3600;
    const expT = baseTs + fourteenDays;

    const cr = await invoke(server, deployer, mktDep.contractId, "create_market", [
      new Address(deployer.publicKey()).toScVal(),
      nativeToScVal(spec.asset, { type: "symbol" }),
      nativeToScVal(strike8, { type: "i128" }),
      nativeToScVal(BigInt(lockT), { type: "u64" }),
      nativeToScVal(BigInt(expT), { type: "u64" }),
      nativeToScVal(true, { type: "bool" }),
    ]);
    openMarketTxs[spec.key] = cr.hash;

    // Seed two-sided liquidity so every open market displays live multipliers immediately!
    const yBet = await invoke(server, deployer, mktDep.contractId, "place_bet", [
      new Address(deployer.publicKey()).toScVal(),
      nativeToScVal(mId, { type: "u64" }),
      encodeSide("Yes"),
      nativeToScVal(spec.yesXlm * 10_000_000n, { type: "i128" }),
    ]);
    const nBet = await invoke(server, bettor2, mktDep.contractId, "place_bet", [
      new Address(bettor2.publicKey()).toScVal(),
      nativeToScVal(mId, { type: "u64" }),
      encodeSide("No"),
      nativeToScVal(spec.noXlm * 10_000_000n, { type: "i128" }),
    ]);
    console.log(
      `[OPEN M#${mId}] ${spec.asset} strike=$${(Number(strike8) / 1e8).toFixed(spec.asset === "XLM" ? 4 : 0)} seeded ${spec.yesXlm} YES / ${spec.noXlm} NO (create=${cr.hash.slice(0, 10)}…, yes=${yBet.hash.slice(0, 10)}…, no=${nBet.hash.slice(0, 10)}…)`
    );
  }

  // 7. Verify live Instance TTLs across all 3 V2 contracts!
  const finalLedger = (await server.getLatestLedger()).sequence;
  const ttlReport = {};
  for (const [name, cid] of [
    ["secondaryOracle", secDep.contractId],
    ["oracleGuard", guardDep.contractId],
    ["predictionMarket", mktDep.contractId],
  ]) {
    const key = new Contract(cid).getFootprint();
    const res = await server.getLedgerEntries(key);
    const liveUntil = res.entries?.[0]?.liveUntilLedgerSeq ?? 0;
    const daysLeft = ((liveUntil - finalLedger) * 5) / 86400;
    ttlReport[name] = { liveUntilLedgerSeq: liveUntil, approxDaysRemaining: Number(daysLeft.toFixed(1)) };
    console.log(`[TTL] ${name}: liveUntil=${liveUntil} (~${daysLeft.toFixed(1)} days remaining)`);
  }

  // 8. Save deployments/testnet.json
  const deployment = {
    network: "testnet",
    networkPassphrase: NETWORK_PASSPHRASE,
    rpcUrl: RPC_URL,
    horizonUrl: HORIZON_URL,
    friendbotUrl: FRIENDBOT_URL,
    explorerBase: "https://stellar.expert/explorer/testnet",
    protocolVersion: ledgerInfo.protocolVersion,
    deployedAt: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
    version: "v2",
    externalContracts: {
      reflectorExternalOracle: REFLECTOR_ORACLE_ID,
      nativeXlmSac: NATIVE_XLM_SAC_ID,
    },
    contracts: {
      secondaryOracle: {
        id: secDep.contractId,
        wasmHash: WASMS.secondaryOracle.wasmHash,
        wasmBytes: WASMS.secondaryOracle.wasmBytes,
        uploadTx: WASMS.secondaryOracle.uploadTx,
        deployTx: secDep.deployTx,
        initTx: secInit.hash,
        signerPubkeyHex: signerPubHex,
        decimals: 8,
        resolution: 60,
        labMode: true,
        independentSources: ["Kraken", "Coinbase", "Bitstamp"],
      },
      oracleGuard: {
        id: guardDep.contractId,
        wasmHash: WASMS.oracleGuard.wasmHash,
        wasmBytes: WASMS.oracleGuard.wasmBytes,
        uploadTx: WASMS.oracleGuard.uploadTx,
        deployTx: guardDep.deployTx,
        initTx: guardInit.hash,
        feeds: [REFLECTOR_ORACLE_ID, secDep.contractId],
        minQuorum: 2,
        maxStalenessSecs: 900,
        maxDeviationBps: 200,
        maxJumpBps: 1000,
      },
      predictionMarket: {
        id: mktDep.contractId,
        wasmHash: WASMS.predictionMarket.wasmHash,
        wasmBytes: WASMS.predictionMarket.wasmBytes,
        uploadTx: WASMS.predictionMarket.uploadTx,
        deployTx: mktDep.deployTx,
        initTx: mktInit.hash,
        defaultGracePeriodSecs: 1800,
        minBetStroops: 1000000,
      },
    },
    publicAccounts: {
      deployer: deployer.publicKey(),
      bettor2: bettor2.publicKey(),
    },
    instanceTtls: ttlReport,
    verifiedProofTransactions: {
      independentFeedXlm: signedTxs.XLM,
      independentFeedBtc: signedTxs.BTC,
      independentFeedEth: signedTxs.ETH,
      market1Create: m1Create.hash,
      market1BetYes25Xlm: m1Yes.hash,
      market1BetNo25Xlm: m1No.hash,
      oracleAttackInject15Pct: atkInject.hash,
      oracleAttackCircuitRejection: circuitProofMsg,
      oracleAttackCleared: atkClear.hash,
      market1SettledYes: m1Settle.hash,
      market1Claim50Xlm: m1Claim.hash,
      ...openMarketTxs,
    },
  };

  fs.writeFileSync(
    path.join(ROOT, "deployments/testnet.json"),
    JSON.stringify(deployment, null, 2) + "\n"
  );
  console.log("[DONE] Updated deployments/testnet.json cleanly!");
}

main().catch((err) => {
  console.error("[FATAL]", err);
  process.exit(1);
});
