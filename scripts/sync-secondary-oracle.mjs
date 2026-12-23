#!/usr/bin/env node
/**
 * Testnet XLM/BTC/ETH relayer: sign the median of at least two fresh
 * exchange trades within 200 bps, dated at the oldest included trade.
 * Public lab cleanup is best effort, timed from local first observation.
 * --clear-lab checks/clears only; no price signer or exchanges needed.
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

const RPC_URL =
  process.env.SOROBAN_RPC_URL || "https://soroban-testnet.stellar.org";
const NETWORK_PASSPHRASE =
  process.env.STELLAR_NETWORK_PASSPHRASE ||
  "Test SDF Network ; September 2015";
const FRIENDBOT_URL = "https://friendbot.stellar.org";

const ALLOWED_ASSETS = new Set(["XLM", "BTC", "ETH"]);
const MIN_EXCHANGE_SOURCES = 2;
const MAX_SOURCE_SPREAD_BPS = 200;
const MAX_SOURCE_AGE_SECS = 300;
const MAX_SOURCE_FUTURE_SKEW_SECS = 60;
const DEFAULT_ORPHAN_LAB_CLEAR_SECS = 720; // 12 minutes
const LAB_STATE_FILE = "/tmp/orbitguard-lab-override-state.json";

const KRAKEN_PAIR_MAP = {
  XLM: "XXLMZUSD",
  BTC: "XXBTZUSD",
  ETH: "XETHZUSD",
};

const BITSTAMP_PAIR_MAP = {
  XLM: "xlmusd",
  BTC: "btcusd",
  ETH: "ethusd",
};

const nowSec = () => Math.floor(Date.now() / 1000);
const exchanges = new Set(["kraken", "coinbase", "bitstamp"]);

function fresh(t, now) {
  return Number.isSafeInteger(t) && t > 0 &&
    t >= now - MAX_SOURCE_AGE_SECS && t <= now + MAX_SOURCE_FUTURE_SKEW_SECS;
}

export function aggregate(quotes, now = nowSec()) {
  const unique = new Map();
  for (const q of quotes) {
    if (exchanges.has(q.source) && typeof q.price8 === "bigint" && q.price8 > 0n &&
        fresh(q.observedAtSec, now)) unique.set(q.source, q);
  }
  const sources = [...unique.values()];
  if (sources.length < MIN_EXCHANGE_SOURCES) throw new Error("Need two distinct fresh exchanges");
  const values = sources.map(q => q.price8);
  const price8 = medianBigInt(values);
  const max = values.reduce((a, b) => a > b ? a : b);
  const min = values.reduce((a, b) => a < b ? a : b);
  const scaled = (max - min) * 10000n;
  if (price8 <= 0n || scaled > BigInt(MAX_SOURCE_SPREAD_BPS) * price8) {
    throw new Error(`Exchange spread exceeds ${MAX_SOURCE_SPREAD_BPS} bps`);
  }
  return { sources, price8, ts: Math.min(...sources.map(q => q.observedAtSec)),
    sourceSpreadBps: Number(scaled) / Number(price8) };
}

export function checkBeforeSign(sources, now = nowSec()) {
  if (!sources.every(q => fresh(q.observedAtSec, now))) throw new Error("Quote expired before signing");
}

function loadLabSeenState() {
  try {
    const state = JSON.parse(fs.readFileSync(LAB_STATE_FILE, "utf8"));
    if (!state || typeof state !== "object" || Array.isArray(state)) throw new Error("invalid state");
    for (const [key, t] of Object.entries(state)) {
      if (!Number.isSafeInteger(t) || t <= 0 || t > nowSec() || ALLOWED_ASSETS.has(key)) {
        console.warn("[warn] Invalid or unscoped firstSeen ignored; check lab manually");
        delete state[key];
      }
    }
    return state;
  } catch (err) {
    if (err.code !== "ENOENT") console.warn(`[warn] Cannot read lab state: ${err.message}; check manually`);
    return {};
  }
}

function saveLabSeenState(state) {
  const tmp = `${LAB_STATE_FILE}.${crypto.randomUUID()}`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(state), { mode: 0o600, flag: "wx" });
    fs.renameSync(tmp, LAB_STATE_FILE);
  } catch (err) {
    console.warn(`[warn] Cannot persist lab state: ${err.message}; check manually`);
    throw err;
  }
}

export async function reconcileLab({ state, key, read, clear, force, threshold,
  save = saveLabSeenState, clock = nowSec }) {
  const active = await read();
  if (active !== true && active !== false) throw new Error("Unknown lab status");
  if (active) {
    const now = clock();
    if (state[key] === undefined) {
      state[key] = now;
      save(state);
    }
    const age = now - state[key];
    if (!force && age < threshold) return `active(${age}s)`;
    try {
      await clear();
    } catch (err) {
      console.warn(`[warn] Clear response uncertain: ${err.message}; verifying`);
    }
    if (await read() !== false) throw new Error("Lab clear not confirmed");
  }
  if (state[key] !== undefined) {
    delete state[key];
    save(state);
  }
  return "is_lab_overridden=false";
}

function loadEnvLocal() {
  const envPath = path.join(ROOT, ".env.local");
  const vars = {};
  if (fs.existsSync(envPath)) {
    for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq > 0) vars[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
    }
  }
  return { ...vars, ...process.env };
}

function loadDeploymentJson() {
  const p = path.join(ROOT, "deployments/testnet.json");
  if (!fs.existsSync(p)) return null;
  return JSON.parse(fs.readFileSync(p, "utf8"));
}

function ed25519PrivateKeyFromSeedHex(seedHex) {
  const pkcs8Prefix = Buffer.from("302e020100300506032b657004220420", "hex");
  const der = Buffer.concat([pkcs8Prefix, Buffer.from(seedHex, "hex")]);
  return crypto.createPrivateKey({ key: der, format: "der", type: "pkcs8" });
}

// Exchange price fields are decimal strings. Round once to eight places.
function toPrice8(value) {
  if (typeof value !== "string" || !/^\d+(?:\.\d+)?$/.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  const digits = fraction.padEnd(9, "0");
  return BigInt(whole + digits.slice(0, 8)) + (digits[8] >= "5" ? 1n : 0n);
}

function medianBigInt(values) {
  const sorted = [...values].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return sorted[mid - 1] + (sorted[mid] - sorted[mid - 1]) / 2n;
}

async function fetchJsonWithTimeout(url, timeoutMs = 8000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { Accept: "application/json", "User-Agent": "OrbitGuard-Oracle-Relayer/2.0" },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export function parseTrade(source, sym, data, now = nowSec()) {
  let price, observedAtSec;
  if (source === "kraken") {
    const trade = data?.result?.[KRAKEN_PAIR_MAP[sym]]?.at(-1);
    if (!Array.isArray(trade) || typeof trade[2] !== "number") return null;
    price = trade[0];
    observedAtSec = Math.floor(trade[2]); // Unix seconds with fractional precision
  } else if (source === "coinbase") {
    const iso = data?.time;
    if (typeof iso !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(iso)) return null;
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 19) !== iso.slice(0, 19)) return null;
    observedAtSec = Math.floor(ms / 1000);
    price = data.price;
  } else if (source === "bitstamp") {
    const trade = data?.[0];
    if (typeof trade?.date !== "string" || !/^\d+$/.test(trade.date)) return null;
    observedAtSec = Number(trade.date); // Unix seconds, not milliseconds
    price = trade.price;
  } else return null;
  const price8 = toPrice8(price);
  return price8 > 0n && fresh(observedAtSec, now) ? { source, price8, observedAtSec } : null;
}

async function fetchIndependentPrices(sym) {
  const urls = {
    kraken: `https://api.kraken.com/0/public/Trades?pair=${KRAKEN_PAIR_MAP[sym]}&count=1`,
    coinbase: `https://api.exchange.coinbase.com/products/${sym}-USD/ticker`,
    bitstamp: `https://www.bitstamp.net/api/v2/transactions/${BITSTAMP_PAIR_MAP[sym]}/?time=hour`,
  };
  const quotes = await Promise.all(Object.entries(urls).map(async ([source, url]) => {
    try {
      const q = parseTrade(source, sym, await fetchJsonWithTimeout(url));
      if (!q) throw new Error("invalid or stale trade");
      return q;
    } catch (err) {
      console.warn(`[warn] ${source} ${sym}: ${err.message}`);
      return null;
    }
  }));
  return quotes.filter(Boolean);
}

async function waitTx(server, hash) {
  for (let i = 0; i < 30; i++) {
    const res = await server.getTransaction(hash);
    if (res.status === "SUCCESS") return res;
    if (res.status === "FAILED") {
      throw new Error(`Transaction failed on-chain: ${hash}`);
    }
    await new Promise((r) => setTimeout(r, 1200));
  }
  throw new Error(`Timed out waiting for transaction ${hash}`);
}

async function sendSignedTx(server, keypair, builtTx) {
  builtTx.sign(keypair);
  const sendRes = await server.sendTransaction(builtTx);
  if (sendRes.status !== "PENDING") {
    throw new Error(
      `sendTransaction status=${sendRes.status}: ${JSON.stringify(sendRes.errorResult ?? sendRes)}`
    );
  }
  const final = await waitTx(server, sendRes.hash);
  return { hash: sendRes.hash, final };
}

async function simulateRead(server, sourcePubkey, contractId, method, args) {
  const src = new Account(sourcePubkey, "0");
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
    throw new Error(`simulate ${method} failed: ${sim.error}`);
  }
  return sim.result?.retval ? scValToNative(sim.result.retval) : null;
}

async function invokeContract(server, keypair, contractId, method, args) {
  const contract = new Contract(contractId);
  for (let attempt = 0; attempt < 2; attempt++) {
    const account = await server.getAccount(keypair.publicKey());
    const tx = new TransactionBuilder(account, {
      fee: "100000",
      networkPassphrase: NETWORK_PASSPHRASE,
    })
      .addOperation(contract.call(method, ...args))
      .setTimeout(60)
      .build();

    const sim = await server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) {
      throw new Error(`invoke ${method} sim error: ${sim.error}`);
    }

    if (sim.restorePreamble && attempt === 0) {
      console.log(`[restore] Restoring archived state before ${method}…`);
      const restoreAcc = await server.getAccount(keypair.publicKey());
      const restoreTx = new TransactionBuilder(restoreAcc, {
        fee: "100000",
        networkPassphrase: NETWORK_PASSPHRASE,
      })
        .setSorobanData(sim.restorePreamble.transactionData.build())
        .addOperation(Operation.restoreFootprint({}))
        .setTimeout(60)
        .build();
      await sendSignedTx(server, keypair, restoreTx);
      continue;
    }

    const prepared = rpc.assembleTransaction(tx, sim).build();
    return sendSignedTx(server, keypair, prepared);
  }
  throw new Error(`invoke ${method} failed after restore retry`);
}

async function ensureRelayerFunded(server, keypair) {
  try {
    await server.getAccount(keypair.publicKey());
  } catch (err) {
    const msg = String(err?.message ?? err).toLowerCase();
    const isNotFound =
      msg.includes("not found") ||
      msg.includes("404") ||
      msg.includes("account not found");
    if (!isNotFound) {
      throw new Error(`RPC getAccount failed for relayer: ${err?.message ?? err}`);
    }
    console.log(`[fund] Funding relayer ${keypair.publicKey()} via Friendbot…`);
    const res = await fetch(
      `${FRIENDBOT_URL}/?addr=${encodeURIComponent(keypair.publicKey())}`
    );
    if (!res.ok) {
      const txt = await res.text();
      if (!txt.includes("createAccountAlreadyExist")) {
        throw new Error(`Friendbot failed: ${txt}`);
      }
    }
  }
}

export function parseArgs(args) {
  const posArgs = [];
  let threshold;
  for (const arg of args) {
    if (arg === "--clear-lab") continue;
    if (!arg.startsWith("-")) posArgs.push(arg);
    else if (threshold === undefined && /^--orphan-lab-secs=\d+$/.test(arg)) {
      threshold = Number(arg.split("=")[1]);
      if (!Number.isSafeInteger(threshold) || threshold <= 0) throw new Error("Invalid orphan threshold");
    } else throw new Error("Unsupported option or invalid orphan threshold");
  }
  const assets = [...new Set((posArgs[1] ?? "XLM,BTC,ETH").split(",").map(s => s.trim().toUpperCase()))];
  if (posArgs.length > 2 || assets.some(a => !ALLOWED_ASSETS.has(a))) throw new Error("Only XLM/BTC/ETH supported");
  return { assets, contract: posArgs[0], clearLab: args.includes("--clear-lab"),
    threshold: threshold ?? DEFAULT_ORPHAN_LAB_CLEAR_SECS };
}

async function main() {
  const { assets, contract, clearLab, threshold } = parseArgs(process.argv.slice(2));
  const env = loadEnvLocal();
  const deploy = loadDeploymentJson();
  const relayerSecret = env.ORACLE_RELAYER_SECRET || env.DEPLOYER_SECRET;
  if (!relayerSecret) {
    throw new Error("Missing ORACLE_RELAYER_SECRET or DEPLOYER_SECRET in .env.local");
  }

  const secondaryId =
    contract ||
    env.SECONDARY_ORACLE_ID ||
    deploy?.contracts?.secondaryOracle?.id;
  const guardId =
    env.ORACLE_GUARD_ID || deploy?.contracts?.oracleGuard?.id;

  if (!secondaryId) {
    throw new Error("Missing secondary-oracle contract ID");
  }

  const relayerKp = Keypair.fromSecret(relayerSecret);
  const server = new rpc.Server(RPC_URL);
  const state = loadLabSeenState();
  const ready = new Map();
  for (const asset of assets) {
    try {
      const symbol = nativeToScVal(asset, { type: "symbol" });
      const action = await reconcileLab({
        state, key: JSON.stringify([NETWORK_PASSPHRASE, secondaryId, asset]),
        force: clearLab, threshold,
        read: () => simulateRead(server, relayerKp.publicKey(), secondaryId, "is_lab_overridden", [symbol]),
        clear: () => invokeContract(server, relayerKp, secondaryId, "clear_lab_override", [
          new Address(relayerKp.publicKey()).toScVal(), symbol,
        ]),
      });
      console.log(`[lab] ${asset}: ${action}`);
      ready.set(asset, action);
    } catch (err) {
      process.exitCode = 1;
      console.error(`[ERR] ${asset}: ${err.message}; check manually and retry --clear-lab`);
    }
  }
  if (clearLab || !ready.size) return;
  // V3: set ORACLE_PQ_SEED_HEX (32-byte ML-DSA-44 seed) to submit via
  // submit_pq_signed_price (CAP-87, context "bellmark-v3-oracle") instead of Ed25519.
  const pqSeedHex = env.ORACLE_PQ_SEED_HEX;
  let pq = null;
  if (pqSeedHex) {
    if (!/^[0-9a-fA-F]{64}$/.test(pqSeedHex)) throw new Error("Invalid ORACLE_PQ_SEED_HEX");
    const { ml_dsa44 } = await import("@noble/post-quantum/ml-dsa.js");
    pq = { ml_dsa44, keys: ml_dsa44.keygen(new Uint8Array(Buffer.from(pqSeedHex, "hex"))) };
  }
  const secretHex = env.ORACLE_SIGNER_SECRET_HEX;
  if (!pq && (!secretHex || !/^[0-9a-fA-F]{64}$/.test(secretHex))) throw new Error("Missing or invalid ORACLE_SIGNER_SECRET_HEX");
  const privKey = pq ? null : ed25519PrivateKeyFromSeedHex(secretHex);
  await ensureRelayerFunded(server, relayerKp);
  for (const [asset, labAction] of ready) {
    try {
      const { sources, sourceSpreadBps, price8, ts } = aggregate(await fetchIndependentPrices(asset));
      const currentNonceRaw = await simulateRead(
        server,
        relayerKp.publicKey(),
        secondaryId,
        "nonce",
        [nativeToScVal(asset, { type: "symbol" })]
      );
      const nextNonce = BigInt(currentNonceRaw ?? 0) + 1n;

      const payloadBytes = await simulateRead(
        server,
        relayerKp.publicKey(),
        secondaryId,
        "get_signing_payload",
        [
          nativeToScVal(asset, { type: "symbol" }),
          nativeToScVal(price8, { type: "i128" }),
          nativeToScVal(BigInt(ts), { type: "u64" }),
          nativeToScVal(nextNonce, { type: "u64" }),
        ]
      );
      const payloadBuf = Buffer.from(payloadBytes);
      checkBeforeSign(sources);
      const signatureBuf = pq
        ? Buffer.from(pq.ml_dsa44.sign(new Uint8Array(payloadBuf), pq.keys.secretKey,
            { context: new TextEncoder().encode("bellmark-v3-oracle") }))
        : crypto.sign(null, payloadBuf, privKey);

      const { hash } = await invokeContract(
        server,
        relayerKp,
        secondaryId,
        pq ? "submit_pq_signed_price" : "submit_signed_price",
        [
          nativeToScVal(asset, { type: "symbol" }),
          nativeToScVal(price8, { type: "i128" }),
          nativeToScVal(BigInt(ts), { type: "u64" }),
          nativeToScVal(nextNonce, { type: "u64" }),
          nativeToScVal(signatureBuf, { type: "bytes" }),
        ]
      );

      let guardSummary = null;
      if (guardId) {
        try {
          const snap = await simulateRead(
            server,
            relayerKp.publicKey(),
            guardId,
            "inspect_feeds",
            [nativeToScVal(asset, { type: "symbol" })]
          );
          guardSummary = {
            healthy: Boolean(snap?.healthy),
            errorCode: Number(snap?.error_code ?? 0),
            spreadBps: Number(snap?.spread_bps ?? 0),
            freshCount: Number(snap?.fresh_count ?? 0),
          };
        } catch (err) {
          guardSummary = { error: err.message };
        }
      }

      const row = {
        asset,
        sources: sources.map((s) => `${s.source}=${(Number(s.price8) / 1e8).toFixed(asset === "XLM" ? 5 : 2)}`),
        sourceSpreadBps,
        medianPrice8: price8.toString(),
        ts,
        nonce: nextNonce.toString(),
        txHash: hash,
        labAction,
        guard: guardSummary,
      };

      console.log(
        `[OK] ${new Date().toISOString()} ${asset} median=${(Number(price8) / 1e8).toFixed(asset === "XLM" ? 5 : 2)} (${row.sources.join(", ")}; srcSpread=${sourceSpreadBps}bps) nonce=${nextNonce} tx=${hash.slice(0, 12)}… lab=${labAction} guard=${guardSummary?.error ? "unknown" : guardSummary ? `${guardSummary.healthy ? "HEALTHY" : `ERR#${guardSummary.errorCode}`} ${guardSummary.spreadBps}bps` : "n/a"}`
      );
    } catch (err) {
      process.exitCode = 1;
      console.error(`[ERR] ${new Date().toISOString()} ${asset} update failed: ${err?.message ?? err}`);
    }
  }

}

const isDirectRun =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  main().catch((err) => {
    console.error(`[FATAL] ${new Date().toISOString()}`, err);
    process.exit(1);
  });
}
