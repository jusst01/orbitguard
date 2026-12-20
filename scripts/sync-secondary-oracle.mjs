#!/usr/bin/env node
/**
 * OrbitGuard Independent Ed25519 Secondary Oracle Relayer (Stellar Protocol 30 Testnet)
 *
 * Fetches independent live USD spot prices for XLM, BTC, and ETH from three
 * public exchanges (Kraken, Coinbase, Bitstamp), enforces >= 2 fresh agreeing
 * sources (<= 200 bps cross-exchange spread), computes their median,
 * queries the canonical on-chain signing payload from `secondary-oracle`,
 * signs with Ed25519 (`ORACLE_SIGNER_SECRET_HEX` from `.env.local`), and submits
 * `submit_signed_price` directly via `@stellar/stellar-sdk` (no Stellar CLI required).
 *
 * Leaves any active Chaos Lab temporary override intact during active judge demos
 * (< 12 min), and automatically clears orphaned overrides lingering >= 12 min
 * (or immediately if `--clear-lab` is passed) so abandoned spoofs never block
 * subsequent judges.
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

function calcSpreadBps(values) {
  if (values.length < 2) return 0;
  let min = values[0];
  let max = values[0];
  for (const v of values) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const med = medianBigInt(values);
  if (med <= 0n) return Number.MAX_SAFE_INTEGER;
  return Number(((max - min) * 10000n) / med);
}

function loadLabSeenState() {
  try {
    if (fs.existsSync(LAB_STATE_FILE)) {
      return JSON.parse(fs.readFileSync(LAB_STATE_FILE, "utf8"));
    }
  } catch {
    // ignore corrupt temp state
  }
  return {};
}

function saveLabSeenState(state) {
  try {
    fs.writeFileSync(LAB_STATE_FILE, JSON.stringify(state, null, 2) + "\n", {
      mode: 0o600,
    });
  } catch (err) {
    console.warn(`[warn] Failed to persist lab state file: ${err.message}`);
  }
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

function floatToPrice8(val) {
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) return null;
  return BigInt(Math.round(num * 1e8));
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

async function fetchIndependentPrices(assets) {
  const out = {};
  for (const sym of assets) out[sym] = [];

  // 1. Kraken batch ticker
  try {
    const pairs = assets.map((a) => KRAKEN_PAIR_MAP[a]).filter(Boolean).join(",");
    if (pairs) {
      const data = await fetchJsonWithTimeout(
        `https://api.kraken.com/0/public/Ticker?pair=${pairs}`
      );
      if (data?.result) {
        for (const sym of assets) {
          const entry = data.result[KRAKEN_PAIR_MAP[sym]];
          const p8 = entry?.c?.[0] ? floatToPrice8(entry.c[0]) : null;
          if (p8) out[sym].push({ source: "kraken", price8: p8 });
        }
      }
    }
  } catch (err) {
    console.warn(`[warn] Kraken fetch failed: ${err.message}`);
  }

  // 2. Coinbase + 3. Bitstamp per asset (parallel)
  await Promise.all(
    assets.flatMap((sym) => [
      fetchJsonWithTimeout(`https://api.coinbase.com/v2/prices/${sym}-USD/spot`)
        .then((d) => {
          const p8 = floatToPrice8(d?.data?.amount);
          if (p8) out[sym].push({ source: "coinbase", price8: p8 });
        })
        .catch((err) => console.warn(`[warn] Coinbase ${sym} failed: ${err.message}`)),
      BITSTAMP_PAIR_MAP[sym]
        ? fetchJsonWithTimeout(
            `https://www.bitstamp.net/api/v2/ticker/${BITSTAMP_PAIR_MAP[sym]}/`
          )
            .then((d) => {
              const nowSec = Math.floor(Date.now() / 1000);
              const quoteTs = Number(d?.timestamp);
              if (
                Number.isFinite(quoteTs) &&
                quoteTs > 0 &&
                (nowSec - quoteTs > MAX_SOURCE_AGE_SECS ||
                  quoteTs - nowSec > MAX_SOURCE_FUTURE_SKEW_SECS)
              ) {
                console.warn(
                  `[warn] Bitstamp ${sym} quote rejected as stale/skewed (ts=${quoteTs}, now=${nowSec})`
                );
                return;
              }
              const p8 = floatToPrice8(d?.last);
              if (p8) out[sym].push({ source: "bitstamp", price8: p8 });
            })
            .catch((err) => console.warn(`[warn] Bitstamp ${sym} failed: ${err.message}`))
        : Promise.resolve(),
    ])
  );

  return out;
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

async function main() {
  const env = loadEnvLocal();
  const deploy = loadDeploymentJson();
  const args = process.argv.slice(2);
  const clearLab = args.includes("--clear-lab");
  const allowSingleSource = args.includes("--allow-single-source");
  const allowCustomAsset = args.includes("--allow-custom-asset");
  const orphanClearArg = args.find((a) => a.startsWith("--orphan-lab-secs="));
  const orphanLabClearSecs = orphanClearArg
    ? Number(orphanClearArg.split("=")[1])
    : DEFAULT_ORPHAN_LAB_CLEAR_SECS;
  const posArgs = args.filter((a) => !a.startsWith("--"));

  const secretHex = env.ORACLE_SIGNER_SECRET_HEX;
  if (!secretHex || !/^[0-9a-fA-F]{64}$/.test(secretHex)) {
    throw new Error("Missing or invalid ORACLE_SIGNER_SECRET_HEX in .env.local");
  }
  const relayerSecret = env.ORACLE_RELAYER_SECRET || env.DEPLOYER_SECRET;
  if (!relayerSecret) {
    throw new Error("Missing ORACLE_RELAYER_SECRET or DEPLOYER_SECRET in .env.local");
  }

  const secondaryId =
    posArgs[0] ||
    env.SECONDARY_ORACLE_ID ||
    deploy?.contracts?.secondaryOracle?.id;
  const guardId =
    env.ORACLE_GUARD_ID || deploy?.contracts?.oracleGuard?.id;

  if (!secondaryId) {
    throw new Error("Missing secondary-oracle contract ID");
  }

  const assets = (posArgs[1] || "XLM,BTC,ETH")
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);

  if (!allowCustomAsset) {
    const unknown = assets.filter((a) => !ALLOWED_ASSETS.has(a));
    if (unknown.length > 0) {
      throw new Error(
        `Unsupported asset(s): ${unknown.join(", ")}. Allowed: ${[...ALLOWED_ASSETS].join(", ")}`
      );
    }
  }

  const privKey = ed25519PrivateKeyFromSeedHex(secretHex);
  const relayerKp = Keypair.fromSecret(relayerSecret);
  const server = new rpc.Server(RPC_URL);
  await ensureRelayerFunded(server, relayerKp);

  const quotes = await fetchIndependentPrices(assets);
  const labSeenState = loadLabSeenState();
  const results = [];
  let failedCount = 0;

  for (const asset of assets) {
    try {
      const sources = quotes[asset] || [];
      const minRequired = allowSingleSource ? 1 : MIN_EXCHANGE_SOURCES;
      if (sources.length < minRequired) {
        console.error(
          `[ERR] ${asset}: insufficient independent off-chain exchange sources (${sources.length}/${minRequired} required)`
        );
        failedCount++;
        continue;
      }

      const sourceSpreadBps = calcSpreadBps(sources.map((s) => s.price8));
      if (sourceSpreadBps > MAX_SOURCE_SPREAD_BPS) {
        console.error(
          `[ERR] ${asset}: cross-exchange source spread ${sourceSpreadBps}bps exceeds ${MAX_SOURCE_SPREAD_BPS}bps sanity cap (${sources.map((s) => `${s.source}=${Number(s.price8) / 1e8}`).join(", ")})`
        );
        failedCount++;
        continue;
      }

      const price8 = medianBigInt(sources.map((s) => s.price8));
      const ts = Math.floor(Date.now() / 1000);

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
      const signatureBuf = crypto.sign(null, payloadBuf, privKey);

      const { hash } = await invokeContract(
        server,
        relayerKp,
        secondaryId,
        "submit_signed_price",
        [
          nativeToScVal(asset, { type: "symbol" }),
          nativeToScVal(price8, { type: "i128" }),
          nativeToScVal(BigInt(ts), { type: "u64" }),
          nativeToScVal(nextNonce, { type: "u64" }),
          nativeToScVal(signatureBuf, { type: "bytes" }),
        ]
      );

      // Protect active judge demos (< orphanLabClearSecs), but auto-clear orphaned overrides
      const isOverridden = await simulateRead(
        server,
        relayerKp.publicKey(),
        secondaryId,
        "is_lab_overridden",
        [nativeToScVal(asset, { type: "symbol" })]
      );
      let labAction = "none";
      if (isOverridden) {
        const firstSeen = Number(labSeenState[asset] ?? 0);
        const ageSecs = firstSeen > 0 ? ts - firstSeen : 0;
        if (clearLab || (orphanLabClearSecs > 0 && firstSeen > 0 && ageSecs >= orphanLabClearSecs)) {
          await invokeContract(server, relayerKp, secondaryId, "clear_lab_override", [
            new Address(relayerKp.publicKey()).toScVal(),
            nativeToScVal(asset, { type: "symbol" }),
          ]);
          delete labSeenState[asset];
          labAction = clearLab ? "cleared(--clear-lab)" : `auto-cleared(orphan=${ageSecs}s)`;
        } else if (!firstSeen) {
          labSeenState[asset] = ts;
          labAction = "active-demo-kept";
        } else {
          labAction = `active-demo-kept(${ageSecs}s)`;
        }
      } else if (labSeenState[asset]) {
        delete labSeenState[asset];
      }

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
      results.push(row);
      console.log(
        `[OK] ${new Date().toISOString()} ${asset} median=${(Number(price8) / 1e8).toFixed(asset === "XLM" ? 5 : 2)} (${row.sources.join(", ")}; srcSpread=${sourceSpreadBps}bps) nonce=${nextNonce} tx=${hash.slice(0, 12)}… lab=${labAction} guard=${guardSummary ? `${guardSummary.healthy ? "HEALTHY" : `ERR#${guardSummary.errorCode}`} ${guardSummary.spreadBps}bps` : "n/a"}`
      );
    } catch (err) {
      failedCount++;
      console.error(`[ERR] ${new Date().toISOString()} ${asset} update failed: ${err?.message ?? err}`);
    }
  }

  saveLabSeenState(labSeenState);

  if (results.length === 0 || failedCount > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(`[FATAL] ${new Date().toISOString()}`, err);
  process.exit(1);
});
