import {
  Account,
  Address,
  Contract,
  Operation,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import {
  CONTRACTS,
  GUARD_PARAMS,
  MAINNET_GUARD,
  STELLAR_CONFIG,
  type SupportedAsset,
  decodeContractError,
} from "./contracts";

const READ_SOURCE =
  "GDGQMMXCFIEI4TJ4QFWLWQEWF5LMDQA6YSLADYFLM6MUBZVJTMEREXL3";

let cachedServer: rpc.Server | null = null;
let cachedReflectorDecimals: number | null = null;

export function getRpcServer(): rpc.Server {
  if (!cachedServer) {
    cachedServer = new rpc.Server(STELLAR_CONFIG.rpcUrl);
  }
  return cachedServer;
}

export interface FeedReading {
  feed: string;
  label: string;
  rawPrice: bigint;
  normalizedPrice: bigint;
  decimals: number;
  timestamp: number;
  ageSecs: number;
  isFresh: boolean;
  isValid: boolean;
  isOutlier: boolean;
}

export interface GuardSnapshot {
  asset: SupportedAsset;
  medianPrice: bigint;
  minPrice: bigint;
  maxPrice: bigint;
  spreadBps: number;
  freshCount: number;
  totalFeeds: number;
  prunedCount: number;
  healthy: boolean;
  errorCode: number;
  ledgerTimestamp: number;
  readings: FeedReading[];
}

export type MarketStatusName =
  | "Open"
  | "SettledYes"
  | "SettledNo"
  | "Refunded";

export interface MarketRecord {
  id: number;
  creator: string;
  asset: string;
  strikePrice: bigint;
  isAbove: boolean;
  lockTime: number;
  expiryTime: number;
  gracePeriod: number;
  yesPool: bigint;
  noPool: bigint;
  status: MarketStatusName;
  settlementPrice: bigint;
  settledAt: number;
  collateralToken: string;
  settlementFeeBps: number;
  keeperBountyBps: number;
  distributablePool: bigint;
  keeperBountyPaid: bigint;
  treasuryFeePaid: bigint;
}

export interface UserPosition {
  yesStake: bigint;
  noStake: bigint;
  claimed: boolean;
}

export interface SecondaryOracleMeta {
  isLabOverridden: boolean;
  nonce: number;
}

export interface HistoricalPricePoint {
  timestamp: number;
  price8: bigint;
}

export interface WalletSigner {
  publicKey: string;
  signTransaction: (xdrStr: string) => Promise<string>;
}

export interface TxResult {
  hash: string;
  returnValue?: unknown;
}

export function getReflectorReading(
  snapshot: GuardSnapshot | null | undefined
): FeedReading | null {
  if (!snapshot) return null;
  return (
    snapshot.readings.find((r) => r.feed === CONTRACTS.reflectorOracle) ??
    snapshot.readings[0] ??
    null
  );
}

export function getRedstoneReading(
  snapshot: GuardSnapshot | null | undefined
): FeedReading | null {
  if (!snapshot) return null;
  return (
    snapshot.readings.find((r) => r.feed === CONTRACTS.redstoneAdapter) ??
    snapshot.readings[1] ??
    null
  );
}

export function getSecondaryReading(
  snapshot: GuardSnapshot | null | undefined
): FeedReading | null {
  if (!snapshot) return null;
  return (
    snapshot.readings.find((r) => r.feed === CONTRACTS.secondaryOracle) ??
    snapshot.readings[2] ??
    snapshot.readings[1] ??
    null
  );
}

function toBigInt(val: unknown): bigint {
  if (typeof val === "bigint") return val;
  if (typeof val === "number") return BigInt(Math.trunc(val));
  if (typeof val === "string" && val.length > 0) return BigInt(val);
  return 0n;
}

function toNumber(val: unknown): number {
  if (typeof val === "number") return val;
  if (typeof val === "bigint") return Number(val);
  if (typeof val === "string" && val.length > 0) return Number(val);
  return 0;
}

function normalizeStatus(raw: unknown): MarketStatusName {
  const s = Array.isArray(raw) ? String(raw[0] ?? "Open") : String(raw ?? "Open");
  if (s === "SettledYes" || s === "SettledNo" || s === "Refunded") return s;
  return "Open";
}

function labelForFeed(addr: string): string {
  if (addr === CONTRACTS.reflectorOracle) {
    return "Reflector External (SEP-40)";
  }
  if (addr === CONTRACTS.redstoneAdapter) {
    return "RedStone MultiFeed (SEP-40 Adapter)";
  }
  if (addr === CONTRACTS.secondaryOracle) {
    return "Bellmark Secondary (CAP-87 ML-DSA-44)";
  }
  return "SEP-40 Oracle Feed";
}

async function simulateRead(
  contractId: string,
  method: string,
  args: xdr.ScVal[],
  sourcePubkey = READ_SOURCE
): Promise<unknown> {
  const server = getRpcServer();
  const source = new Account(sourcePubkey, "0");
  const contract = new Contract(contractId);
  const tx = new TransactionBuilder(source, {
    fee: "100",
    networkPassphrase: STELLAR_CONFIG.networkPassphrase,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(30)
    .build();

  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) {
    throw new Error(sim.error);
  }
  if (!sim.result?.retval) {
    return null;
  }
  return scValToNative(sim.result.retval);
}

export async function getLatestLedgerInfo(): Promise<{
  sequence: number;
  protocolVersion: number;
}> {
  const server = getRpcServer();
  const ledger = await server.getLatestLedger();
  return {
    sequence: toNumber(ledger.sequence),
    protocolVersion: toNumber(ledger.protocolVersion),
  };
}

function parseGuardSnapshot(
  asset: SupportedAsset,
  raw: Record<string, unknown>
): GuardSnapshot {
  const rawReadings = Array.isArray(raw?.readings)
    ? (raw.readings as Record<string, unknown>[])
    : [];

  const readings: FeedReading[] = rawReadings.map((r) => {
    const feed = String(r.feed ?? "");
    return {
      feed,
      label: labelForFeed(feed),
      rawPrice: toBigInt(r.raw_price),
      normalizedPrice: toBigInt(r.normalized_price),
      decimals: toNumber(r.decimals),
      timestamp: toNumber(r.timestamp),
      ageSecs: toNumber(r.age_secs),
      isFresh: Boolean(r.is_fresh),
      isValid: Boolean(r.is_valid),
      isOutlier: Boolean(r.is_outlier),
    };
  });

  return {
    asset,
    medianPrice: toBigInt(raw?.median_price),
    minPrice: toBigInt(raw?.min_price),
    maxPrice: toBigInt(raw?.max_price),
    spreadBps: toNumber(raw?.spread_bps),
    freshCount: toNumber(raw?.fresh_count),
    totalFeeds: toNumber(raw?.total_feeds),
    prunedCount: toNumber(raw?.pruned_count),
    healthy: Boolean(raw?.healthy),
    errorCode: toNumber(raw?.error_code),
    ledgerTimestamp: toNumber(raw?.ledger_timestamp),
    readings,
  };
}

export async function inspectFeeds(
  asset: SupportedAsset
): Promise<GuardSnapshot> {
  const raw = (await simulateRead(CONTRACTS.oracleGuard, "inspect_feeds", [
    nativeToScVal(asset, { type: "symbol" }),
  ])) as Record<string, unknown>;

  return parseGuardSnapshot(asset, raw);
}

let cachedMainnetServer: rpc.Server | null = null;

/** Live read of the Mainnet oracle-guard (read-only, 1 feed). Simulation only, no signing. */
export async function inspectMainnetGuard(): Promise<GuardSnapshot> {
  if (!cachedMainnetServer) {
    cachedMainnetServer = new rpc.Server(MAINNET_GUARD.rpcUrl);
  }
  const source = new Account(
    "GCU3WEYCWLU7ATVAR7KDOAS6CYKHA7TRL7GW4Q76YN5ZTMKYX7OD6IFQ",
    "0"
  );
  const contract = new Contract(MAINNET_GUARD.contractId);
  const tx = new TransactionBuilder(source, {
    fee: "100",
    networkPassphrase: MAINNET_GUARD.networkPassphrase,
  })
    .addOperation(
      contract.call("inspect_feeds", nativeToScVal("XLM", { type: "symbol" }))
    )
    .setTimeout(30)
    .build();
  const sim = await cachedMainnetServer.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) {
    throw new Error(sim.error);
  }
  if (!sim.result?.retval) {
    throw new Error("Mainnet guard returned no value");
  }
  return parseGuardSnapshot(
    "XLM",
    scValToNative(sim.result.retval) as Record<string, unknown>
  );
}

export async function inspectFeedsAt(
  asset: SupportedAsset,
  targetTimestamp: number
): Promise<GuardSnapshot> {
  const ts = BigInt(Math.max(0, Math.floor(targetTimestamp)));
  const raw = (await simulateRead(CONTRACTS.oracleGuard, "inspect_feeds_at", [
    nativeToScVal(asset, { type: "symbol" }),
    nativeToScVal(ts, { type: "u64" }),
  ])) as Record<string, unknown>;

  return parseGuardSnapshot(asset, raw);
}

export async function simulateGuardedPriceAt(
  asset: SupportedAsset,
  targetTimestamp: number
): Promise<
  | {
      ok: true;
      price: bigint;
      spreadBps: number;
      freshCount: number;
      timestamp: number;
    }
  | {
      ok: false;
      code?: number;
      name?: string;
      friendly: string;
      raw: string;
    }
> {
  try {
    const ts = BigInt(Math.max(0, Math.floor(targetTimestamp)));
    const raw = (await simulateRead(
      CONTRACTS.oracleGuard,
      "get_guarded_price_at",
      [
        nativeToScVal(asset, { type: "symbol" }),
        nativeToScVal(ts, { type: "u64" }),
      ]
    )) as Record<string, unknown>;

    return {
      ok: true,
      price: toBigInt(raw?.price),
      spreadBps: toNumber(raw?.spread_bps),
      freshCount: toNumber(raw?.fresh_count),
      timestamp: toNumber(raw?.timestamp),
    };
  } catch (err) {
    const decoded = decodeContractError(err, "guard");
    return {
      ok: false,
      code: decoded.code,
      name: decoded.name,
      friendly: decoded.friendly,
      raw: decoded.raw,
    };
  }
}

export interface PqSignerInfo {
  configured: boolean;
  byteLength: number;
  hexPreview: string;
  sha256Hex: string | null;
  expectedSha256Hex: string;
  matchesManifest: boolean;
}

export async function getSecondaryPqSigner(): Promise<PqSignerInfo> {
  const raw = await simulateRead(CONTRACTS.secondaryOracle, "pq_signer", []);
  const expectedSha256Hex = GUARD_PARAMS.pqSignerPubkeySha256;
  if (!(raw instanceof Uint8Array) || raw.length === 0) {
    return {
      configured: false,
      byteLength: 0,
      hexPreview: "",
      sha256Hex: null,
      expectedSha256Hex,
      matchesManifest: false,
    };
  }

  let fullHex = "";
  for (let i = 0; i < raw.length; i++) {
    fullHex += raw[i].toString(16).padStart(2, "0");
  }
  const hexPreview =
    fullHex.length > 32
      ? `${fullHex.slice(0, 16)}…${fullHex.slice(-16)}`
      : fullHex;

  let sha256Hex: string | null = null;
  if (typeof globalThis.crypto?.subtle?.digest === "function") {
    const buf = new Uint8Array(raw.byteLength);
    buf.set(raw);
    const digest = await globalThis.crypto.subtle.digest("SHA-256", buf);
    const digestBytes = new Uint8Array(digest);
    sha256Hex = Array.from(digestBytes)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }

  return {
    configured: true,
    byteLength: raw.byteLength,
    hexPreview,
    sha256Hex,
    expectedSha256Hex,
    matchesManifest: sha256Hex === expectedSha256Hex,
  };
}

export async function getSecondaryOracleMeta(
  asset: SupportedAsset
): Promise<SecondaryOracleMeta> {
  const [overridden, nonce] = await Promise.all([
    simulateRead(CONTRACTS.secondaryOracle, "is_lab_overridden", [
      nativeToScVal(asset, { type: "symbol" }),
    ]),
    simulateRead(CONTRACTS.secondaryOracle, "nonce", [
      nativeToScVal(asset, { type: "symbol" }),
    ]),
  ]);

  return {
    isLabOverridden: Boolean(overridden),
    nonce: toNumber(nonce),
  };
}

async function getReflectorDecimals(): Promise<number> {
  if (cachedReflectorDecimals !== null) return cachedReflectorDecimals;
  try {
    const raw = await simulateRead(CONTRACTS.reflectorOracle, "decimals", []);
    const dec = toNumber(raw);
    if (dec >= 0 && dec <= 30) {
      cachedReflectorDecimals = dec;
      return dec;
    }
  } catch {
    // Fall back to canonical Reflector external oracle decimals (14)
  }
  return 14;
}

function scaleTo8Decimals(rawPrice: bigint, decimals: number): bigint {
  if (decimals === 8) return rawPrice;
  if (decimals > 8) {
    return rawPrice / 10n ** BigInt(decimals - 8);
  }
  return rawPrice * 10n ** BigInt(8 - decimals);
}

export async function getReflectorPriceHistory(
  asset: SupportedAsset,
  maxRecords = 20
): Promise<HistoricalPricePoint[]> {
  const assetScVal = xdr.ScVal.scvVec([
    nativeToScVal("Other", { type: "symbol" }),
    nativeToScVal(asset, { type: "symbol" }),
  ]);

  const decimals = await getReflectorDecimals();
  const recordAttempts = [maxRecords, 12, 6];
  for (const count of recordAttempts) {
    try {
      const raw = await simulateRead(CONTRACTS.reflectorOracle, "prices", [
        assetScVal,
        nativeToScVal(count, { type: "u32" }),
      ]);
      if (!Array.isArray(raw) || raw.length === 0) continue;

      const byTs = new Map<number, bigint>();
      for (const item of raw as Array<Record<string, unknown>>) {
        const rawPrice = toBigInt(item?.price);
        const ts = toNumber(item?.timestamp);
        if (rawPrice <= 0n || ts <= 0) continue;
        const normalized8 = scaleTo8Decimals(rawPrice, decimals);
        if (normalized8 > 0n) {
          byTs.set(ts, normalized8);
        }
      }

      const sorted = Array.from(byTs.entries())
        .map(([timestamp, price8]) => ({ timestamp, price8 }))
        .sort((a, b) => a.timestamp - b.timestamp);

      if (sorted.length > 0) return sorted;
    } catch {
      // Try smaller window before falling back
    }
  }
  return [];
}

export async function listRecentMarkets(limit = 20): Promise<MarketRecord[]> {
  const raw = (await simulateRead(
    CONTRACTS.predictionMarket,
    "list_recent_markets",
    [nativeToScVal(limit, { type: "u32" })]
  )) as Record<string, unknown>[];

  if (!Array.isArray(raw)) return [];

  return raw.map((m) => ({
    id: toNumber(m.id),
    creator: String(m.creator ?? ""),
    asset: String(m.asset ?? ""),
    strikePrice: toBigInt(m.strike_price),
    isAbove: Boolean(m.is_above),
    lockTime: toNumber(m.lock_time),
    expiryTime: toNumber(m.expiry_time),
    gracePeriod: toNumber(m.grace_period),
    yesPool: toBigInt(m.yes_pool),
    noPool: toBigInt(m.no_pool),
    status: normalizeStatus(m.status),
    settlementPrice: toBigInt(m.settlement_price),
    settledAt: toNumber(m.settled_at),
    collateralToken: String(m.collateral_token ?? CONTRACTS.xlmSac),
    settlementFeeBps: toNumber(m.settlement_fee_bps),
    keeperBountyBps: toNumber(m.keeper_bounty_bps),
    distributablePool: toBigInt(m.distributable_pool),
    keeperBountyPaid: toBigInt(m.keeper_bounty_paid),
    treasuryFeePaid: toBigInt(m.treasury_fee_paid),
  }));
}

export async function getUserPosition(
  marketId: number,
  bettor: string
): Promise<UserPosition> {
  const raw = (await simulateRead(CONTRACTS.predictionMarket, "get_position", [
    nativeToScVal(BigInt(marketId), { type: "u64" }),
    new Address(bettor).toScVal(),
  ])) as Record<string, unknown>;

  return {
    yesStake: toBigInt(raw?.yes_stake),
    noStake: toBigInt(raw?.no_stake),
    claimed: Boolean(raw?.claimed),
  };
}

export async function getXlmBalanceStroops(address: string): Promise<bigint> {
  const res = await fetch(
    `${STELLAR_CONFIG.horizonUrl}/accounts/${encodeURIComponent(address)}`,
    { cache: "no-store" }
  );
  if (res.status === 404) return 0n;
  if (!res.ok) {
    throw new Error(`Horizon balance lookup failed (${res.status})`);
  }
  const data = (await res.json()) as {
    balances?: Array<{ asset_type: string; balance: string }>;
  };
  const native = data.balances?.find((b) => b.asset_type === "native");
  if (!native) return 0n;
  const [whole, frac = ""] = native.balance.split(".");
  return BigInt(whole) * 10_000_000n + BigInt((frac + "0000000").slice(0, 7));
}

export async function fundWithFriendbot(address: string): Promise<void> {
  const res = await fetch(
    `${STELLAR_CONFIG.friendbotUrl}/?addr=${encodeURIComponent(address)}`
  );
  if (!res.ok) {
    const body = await res.text();
    if (body.includes("createAccountAlreadyExist")) {
      return;
    }
    throw new Error(`Friendbot funding failed (${res.status}): ${body}`);
  }
}

export async function simulateGuardedPrice(asset: SupportedAsset): Promise<
  | {
      ok: true;
      price: bigint;
      spreadBps: number;
      freshCount: number;
      timestamp: number;
    }
  | {
      ok: false;
      code?: number;
      name?: string;
      friendly: string;
      raw: string;
    }
> {
  try {
    const raw = (await simulateRead(
      CONTRACTS.oracleGuard,
      "get_guarded_price",
      [nativeToScVal(asset, { type: "symbol" })]
    )) as Record<string, unknown>;

    return {
      ok: true,
      price: toBigInt(raw?.price),
      spreadBps: toNumber(raw?.spread_bps),
      freshCount: toNumber(raw?.fresh_count),
      timestamp: toNumber(raw?.timestamp),
    };
  } catch (err) {
    const decoded = decodeContractError(err, "guard");
    return {
      ok: false,
      code: decoded.code,
      name: decoded.name,
      friendly: decoded.friendly,
      raw: decoded.raw,
    };
  }
}

export async function simulateMarketBetGuard(
  marketId: number,
  callerPubkey?: string
): Promise<
  | {
      ok: true;
      marketId: number;
    }
  | {
      ok: false;
      marketId: number;
      code?: number;
      name?: string;
      friendly: string;
      raw: string;
    }
> {
  const actor = callerPubkey || READ_SOURCE;
  try {
    await simulateRead(
      CONTRACTS.predictionMarket,
      "place_bet",
      [
        new Address(actor).toScVal(),
        nativeToScVal(BigInt(marketId), { type: "u64" }),
        encodeSideEnum("Yes"),
        nativeToScVal(10_000_000n, { type: "i128" }),
      ],
      actor
    );
    return { ok: true, marketId };
  } catch (err) {
    const decoded = decodeContractError(err, "market");
    return {
      ok: false,
      marketId,
      code: decoded.code,
      name: decoded.name,
      friendly: decoded.friendly,
      raw: decoded.raw,
    };
  }
}

async function waitForTxConfirmation(
  server: rpc.Server,
  txHash: string
): Promise<TxResult> {
  for (let attempt = 0; attempt < 30; attempt++) {
    const status = await server.getTransaction(txHash);
    if (status.status === "SUCCESS") {
      const returnValue = status.returnValue
        ? scValToNative(status.returnValue)
        : undefined;
      return { hash: txHash, returnValue };
    }
    if (status.status === "FAILED") {
      throw new Error(`Transaction failed on-chain (hash: ${txHash})`);
    }
    await new Promise((resolve) => setTimeout(resolve, 1200));
  }
  throw new Error(
    `Transaction ${txHash.slice(0, 12)}… did not confirm within 36s. Verify on stellar.expert before retrying.`
  );
}

async function sendSignedTx(
  server: rpc.Server,
  wallet: WalletSigner,
  preparedTx: ReturnType<TransactionBuilder["build"]>
): Promise<TxResult> {
  const signedXdr = await wallet.signTransaction(preparedTx.toXDR());
  const signedTx = TransactionBuilder.fromXDR(
    signedXdr,
    STELLAR_CONFIG.networkPassphrase
  );

  const sendRes = await server.sendTransaction(signedTx);
  if (sendRes.status !== "PENDING") {
    throw new Error(
      `RPC rejected transaction (${sendRes.status}): ${JSON.stringify(sendRes.errorResult ?? sendRes)}`
    );
  }
  return waitForTxConfirmation(server, sendRes.hash);
}

async function submitContractCall(
  wallet: WalletSigner,
  contractId: string,
  method: string,
  args: xdr.ScVal[]
): Promise<TxResult> {
  const server = getRpcServer();
  const contract = new Contract(contractId);

  for (let attempt = 0; attempt < 2; attempt++) {
    const account = await server.getAccount(wallet.publicKey);
    const built = new TransactionBuilder(account, {
      fee: "150000",
      networkPassphrase: STELLAR_CONFIG.networkPassphrase,
    })
      .addOperation(contract.call(method, ...args))
      .setTimeout(180)
      .build();

    const sim = await server.simulateTransaction(built);
    if (rpc.Api.isSimulationError(sim)) {
      throw new Error(sim.error);
    }

    // Automatically restore any archived Soroban footprint entries before re-simulating
    if (rpc.Api.isSimulationRestore(sim) && attempt === 0) {
      const restoreAcc = await server.getAccount(wallet.publicKey);
      const restoreTx = new TransactionBuilder(restoreAcc, {
        fee: "150000",
        networkPassphrase: STELLAR_CONFIG.networkPassphrase,
      })
        .setSorobanData(sim.restorePreamble.transactionData.build())
        .addOperation(Operation.restoreFootprint({}))
        .setTimeout(180)
        .build();
      await sendSignedTx(server, wallet, restoreTx);
      continue;
    }

    const prepared = rpc.assembleTransaction(built, sim).build();
    return sendSignedTx(server, wallet, prepared);
  }

  throw new Error(`Contract call ${method} failed after footprint restoration.`);
}

export function encodeSideEnum(side: "Yes" | "No"): xdr.ScVal {
  return xdr.ScVal.scvVec([nativeToScVal(side, { type: "symbol" })]);
}

export async function placeBetOnChain(
  wallet: WalletSigner,
  marketId: number,
  side: "Yes" | "No",
  amountStroops: bigint
): Promise<TxResult> {
  return submitContractCall(wallet, CONTRACTS.predictionMarket, "place_bet", [
    new Address(wallet.publicKey).toScVal(),
    nativeToScVal(BigInt(marketId), { type: "u64" }),
    encodeSideEnum(side),
    nativeToScVal(amountStroops, { type: "i128" }),
  ]);
}

export async function createMarketOnChain(
  wallet: WalletSigner,
  params: {
    asset: SupportedAsset;
    strikePrice8: bigint;
    lockTime: number;
    expiryTime: number;
    isAbove: boolean;
  }
): Promise<TxResult> {
  return submitContractCall(
    wallet,
    CONTRACTS.predictionMarket,
    "create_market",
    [
      new Address(wallet.publicKey).toScVal(),
      nativeToScVal(params.asset, { type: "symbol" }),
      nativeToScVal(params.strikePrice8, { type: "i128" }),
      nativeToScVal(BigInt(params.lockTime), { type: "u64" }),
      nativeToScVal(BigInt(params.expiryTime), { type: "u64" }),
      nativeToScVal(params.isAbove, { type: "bool" }),
      new Address(CONTRACTS.xlmSac).toScVal(),
    ]
  );
}

export async function settleMarketOnChain(
  wallet: WalletSigner,
  marketId: number
): Promise<TxResult> {
  return submitContractCall(wallet, CONTRACTS.predictionMarket, "settle", [
    new Address(wallet.publicKey).toScVal(),
    nativeToScVal(BigInt(marketId), { type: "u64" }),
  ]);
}

export async function triggerEmergencyRefundOnChain(
  wallet: WalletSigner,
  marketId: number
): Promise<TxResult> {
  return submitContractCall(
    wallet,
    CONTRACTS.predictionMarket,
    "trigger_emergency_refund",
    [nativeToScVal(BigInt(marketId), { type: "u64" })]
  );
}

export async function claimPayoutOnChain(
  wallet: WalletSigner,
  marketId: number
): Promise<TxResult> {
  return submitContractCall(wallet, CONTRACTS.predictionMarket, "claim", [
    new Address(wallet.publicKey).toScVal(),
    nativeToScVal(BigInt(marketId), { type: "u64" }),
  ]);
}

export async function setLabOverrideOnChain(
  wallet: WalletSigner,
  asset: SupportedAsset,
  price8: bigint,
  timestampSecs: number
): Promise<TxResult> {
  return submitContractCall(
    wallet,
    CONTRACTS.secondaryOracle,
    "set_lab_override",
    [
      new Address(wallet.publicKey).toScVal(),
      nativeToScVal(asset, { type: "symbol" }),
      nativeToScVal(price8, { type: "i128" }),
      nativeToScVal(BigInt(timestampSecs), { type: "u64" }),
    ]
  );
}

export async function clearLabOverrideOnChain(
  wallet: WalletSigner,
  asset: SupportedAsset
): Promise<TxResult> {
  return submitContractCall(
    wallet,
    CONTRACTS.secondaryOracle,
    "clear_lab_override",
    [
      new Address(wallet.publicKey).toScVal(),
      nativeToScVal(asset, { type: "symbol" }),
    ]
  );
}
