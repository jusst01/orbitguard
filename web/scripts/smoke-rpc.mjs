import {
  Account,
  Address,
  Contract,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RPC_URL = "https://soroban-testnet.stellar.org";
const PASSPHRASE = "Test SDF Network ; September 2015";
// Contract IDs come from deployments/testnet.json so redeploys never leave
// this smoke test pointing at a stale deployment.
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const deployment = JSON.parse(
  fs.readFileSync(path.resolve(__dirname, "../../deployments/testnet.json"), "utf8")
);
const DEPLOYER = deployment.publicAccounts.deployer;
const GUARD_ID = deployment.contracts.oracleGuard.id;
const MARKET_ID = deployment.contracts.predictionMarket.id;

const server = new rpc.Server(RPC_URL);
const src = new Account(DEPLOYER, "0");

async function simCall(contractId, method, args) {
  const c = new Contract(contractId);
  const tx = new TransactionBuilder(src, { fee: "100", networkPassphrase: PASSPHRASE })
    .addOperation(c.call(method, ...args))
    .setTimeout(30)
    .build();
  return server.simulateTransaction(tx);
}

const ledger = await server.getLatestLedger();
console.log(`[PASS] Ledger #${ledger.sequence} (Protocol ${ledger.protocolVersion})`);

for (const sym of ["XLM", "BTC", "ETH"]) {
  const sim = await simCall(GUARD_ID, "inspect_feeds", [
    nativeToScVal(sym, { type: "symbol" }),
  ]);
  if (rpc.Api.isSimulationError(sim)) {
    throw new Error(`inspect_feeds(${sym}) failed: ${sim.error}`);
  }
  const snap = scValToNative(sim.result.retval);
  console.log(
    `[PASS] inspect_feeds(${sym}): healthy=${snap.healthy} error_code=${snap.error_code} fresh=${snap.fresh_count}/${snap.total_feeds} spread=${snap.spread_bps}bps`
  );
}

const mSim = await simCall(MARKET_ID, "list_recent_markets", [
  nativeToScVal(20, { type: "u32" }),
]);
if (rpc.Api.isSimulationError(mSim)) {
  throw new Error(`list_recent_markets failed: ${mSim.error}`);
}
const markets = scValToNative(mSim.result.retval);
console.log(`[PASS] list_recent_markets: ${markets.length} markets on-chain`);

const pSim = await simCall(MARKET_ID, "get_position", [
  nativeToScVal(1n, { type: "u64" }),
  new Address(DEPLOYER).toScVal(),
]);
if (rpc.Api.isSimulationError(pSim)) {
  throw new Error(`get_position failed: ${pSim.error}`);
}
const pos = scValToNative(pSim.result.retval);
console.log(
  `[PASS] get_position(#1, deployer): yes=${pos.yes_stake} no=${pos.no_stake} claimed=${pos.claimed}`
);

// Verify Side enum XDR encoding against live prediction-market::place_bet on Market #2
const sideYes = xdr.ScVal.scvVec([nativeToScVal("Yes", { type: "symbol" })]);
const betSim = await simCall(MARKET_ID, "place_bet", [
  new Address(DEPLOYER).toScVal(),
  nativeToScVal(2n, { type: "u64" }),
  sideYes,
  nativeToScVal(10_000_000n, { type: "i128" }),
]);
if (rpc.Api.isSimulationError(betSim)) {
  if (/Error\(Contract,\s*#(14|15|16|5)\)/.test(betSim.error)) {
    console.log(
      `[PASS] place_bet Side enum XDR accepted by contract (clean circuit-breaker error: ${betSim.error.match(/Error\(Contract,\s*#\d+\)/)?.[0]})`
    );
  } else {
    throw new Error(`Unexpected place_bet simulation error: ${betSim.error}`);
  }
} else {
  console.log(`[PASS] place_bet Side enum XDR accepted & simulated cleanly on Market #2!`);
}
