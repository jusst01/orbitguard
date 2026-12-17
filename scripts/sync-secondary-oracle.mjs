#!/usr/bin/env node
/**
 * OrbitGuard Secondary Oracle Live Sync Script (Testnet)
 * Reads live SEP-40 prices from Reflector Testnet, builds the canonical on-chain
 * signing payload, signs with Ed25519 (ORACLE_SIGNER_SECRET_HEX from .env.local),
 * and submits signed updates to OrbitGuard's `secondary-oracle` contract.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const STELLAR_BIN =
  process.env.STELLAR_BIN || "C:\\Program Files (x86)\\Stellar CLI\\stellar.exe";
const NETWORK = process.env.STELLAR_NETWORK || "testnet";
const SOURCE = process.env.STELLAR_SOURCE || "orbitguard-deployer";
const REFLECTOR_ID =
  "CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63";

function loadEnvLocal() {
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) {
    throw new Error(".env.local not found (must contain ORACLE_SIGNER_SECRET_HEX)");
  }
  const vars = {};
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq > 0) vars[trimmed.slice(0, eq)] = trimmed.slice(eq + 1);
  }
  return vars;
}

function runStellar(args) {
  const out = execFileSync(STELLAR_BIN, args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  return out.trim();
}

function ed25519PrivateKeyFromSeedHex(seedHex) {
  // PKCS#8 DER prefix for raw 32-byte Ed25519 private key seed (RFC 8410)
  const pkcs8Prefix = Buffer.from("302e020100300506032b657004220420", "hex");
  const der = Buffer.concat([pkcs8Prefix, Buffer.from(seedHex, "hex")]);
  return crypto.createPrivateKey({ key: der, format: "der", type: "pkcs8" });
}

function normalize14To8(price14Str) {
  return (BigInt(price14Str) / 1_000_000n).toString();
}

function main() {
  const envVars = loadEnvLocal();
  const secretHex = envVars.ORACLE_SIGNER_SECRET_HEX;
  if (!secretHex || secretHex.length !== 64) {
    throw new Error("Invalid ORACLE_SIGNER_SECRET_HEX in .env.local");
  }
  const privKey = ed25519PrivateKeyFromSeedHex(secretHex);

  const secondaryId = process.argv[2] || envVars.SECONDARY_ORACLE_ID;
  if (!secondaryId) {
    throw new Error("Pass secondary-oracle Contract ID as argv[2]");
  }
  const assets = (process.argv[3] || "XLM,BTC,ETH").split(",");
  const results = [];

  for (const asset of assets) {
    // 1. Read live Reflector Testnet price (14 decimals)
    const reflJson = runStellar([
      "contract",
      "invoke",
      "--id",
      REFLECTOR_ID,
      "--network",
      NETWORK,
      "--source-account",
      SOURCE,
      "--send=no",
      "--",
      "lastprice",
      "--asset",
      JSON.stringify({ Other: asset }),
    ]);
    const reflData = JSON.parse(reflJson);
    const price8 = normalize14To8(reflData.price);
    const ts = Math.floor(Date.now() / 1000);

    // 2. Read current per-asset nonce from secondary-oracle
    const currentNonceStr = runStellar([
      "contract",
      "invoke",
      "--id",
      secondaryId,
      "--network",
      NETWORK,
      "--source-account",
      SOURCE,
      "--send=no",
      "--",
      "nonce",
      "--asset",
      asset,
    ]);
    const nextNonce = (BigInt(currentNonceStr.replace(/"/g, "")) + 1n).toString();

    // 3. Get exact canonical signing payload bytes from contract
    const payloadHexRaw = runStellar([
      "contract",
      "invoke",
      "--id",
      secondaryId,
      "--network",
      NETWORK,
      "--source-account",
      SOURCE,
      "--send=no",
      "--",
      "get_signing_payload",
      "--asset",
      asset,
      "--price",
      price8,
      "--timestamp",
      String(ts),
      "--nonce",
      nextNonce,
    ]);
    const payloadHex = payloadHexRaw.replace(/^"|"$/g, "");
    const signatureHex = crypto
      .sign(null, Buffer.from(payloadHex, "hex"), privKey)
      .toString("hex");

    // 4. Submit real signed TX on Stellar Testnet
    const submitOut = execFileSync(
      STELLAR_BIN,
      [
        "contract",
        "invoke",
        "--id",
        secondaryId,
        "--network",
        NETWORK,
        "--source-account",
        SOURCE,
        "--",
        "submit_signed_price",
        "--asset",
        asset,
        "--price",
        price8,
        "--timestamp",
        String(ts),
        "--nonce",
        nextNonce,
        "--signature",
        signatureHex,
      ],
      { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }
    );

    results.push({
      asset,
      reflectorPrice14: reflData.price,
      reflectorTimestamp: reflData.timestamp,
      secondaryPrice8: price8,
      secondaryTimestamp: ts,
      nonce: nextNonce,
      output: submitOut.trim(),
    });
    console.log(
      `[OK] ${asset}: synced price8=${price8} ts=${ts} nonce=${nextNonce}`
    );
  }

  console.log(JSON.stringify(results, null, 2));
}

main();
