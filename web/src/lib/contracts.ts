export const STELLAR_CONFIG = {
  network: "testnet" as const,
  networkPassphrase: "Test SDF Network ; September 2015",
  rpcUrl:
    process.env.NEXT_PUBLIC_SOROBAN_RPC_URL ||
    "https://soroban-testnet.stellar.org",
  horizonUrl: "https://horizon-testnet.stellar.org",
  friendbotUrl: "https://friendbot.stellar.org",
  explorerBase: "https://stellar.expert/explorer/testnet",
  protocolVersion: 30,
  protocolCodename: "Bell",
  deployedAt: "2026-12-18T19:25:00Z",
} as const;

export const CONTRACTS = {
  reflectorOracle:
    process.env.NEXT_PUBLIC_REFLECTOR_ORACLE_ID ||
    "CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63",
  xlmSac:
    process.env.NEXT_PUBLIC_XLM_SAC_ID ||
    "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
  secondaryOracle:
    process.env.NEXT_PUBLIC_SECONDARY_ORACLE_ID ||
    "CD4UOSD4E37Y3ICBIRTLBIMRQXBJ5O3NTDTI26Q4DURBTT4O5MZQBSVV",
  oracleGuard:
    process.env.NEXT_PUBLIC_ORACLE_GUARD_ID ||
    "CAM6FRVY2P4ZEJ4EPG25R273B7IUZFBXQUVXQF23EHBQA34HUU2JTVOD",
  predictionMarket:
    process.env.NEXT_PUBLIC_PREDICTION_MARKET_ID ||
    "CANOY7EL77YZIYEJGNA2EZC4S2OZC2CMCXVV7UWWRUXCJY2GNDRE4QZX",
} as const;

export const GUARD_PARAMS = {
  minQuorum: 2,
  maxStalenessSecs: 900,
  maxDeviationBps: 200,
  maxJumpBps: 1000,
  targetDecimals: 8,
  defaultGracePeriodSecs: 1800,
  minBetStroops: 1_000_000n,
  signerPubkeyHex:
    "12ab6cf41b4eeb47c0e46ddc45bbb057d9b772c03105307f5512c3318f150347",
} as const;

export const SUPPORTED_ASSETS = ["XLM", "BTC", "ETH"] as const;
export type SupportedAsset = (typeof SUPPORTED_ASSETS)[number];

export interface ContractRegistryEntry {
  key: string;
  name: string;
  role: string;
  id: string;
  kind: "orbitguard" | "external";
  wasmBytes?: number;
  wasmHash?: string;
  deployTx?: string;
  initTx?: string;
  summary: string;
}

export const CONTRACT_REGISTRY: ContractRegistryEntry[] = [
  {
    key: "predictionMarket",
    name: "prediction-market",
    role: "Pari-Mutuel Binary Options (V2)",
    id: CONTRACTS.predictionMarket,
    kind: "orbitguard",
    wasmBytes: 18576,
    wasmHash:
      "d114ea6ddaa747a36a85bbcdb6787666fd3f4a9dcd94c2c476121772114be98a",
    deployTx:
      "e97acfd417bc8416098b56c48ac7af03584c94ba137604c77e0c1ccb2e8c0715",
    initTx:
      "6f1255ba03e96ec6a7398996611142af08d98b4f5717e62291eefe0651508229",
    summary:
      "Zero-LP-risk XLM SAC escrow (0.1 XLM min stake), CEI bet flow, oracle-fault-gated 1,800s emergency refund (Error #17 blocks healthy griefing), and 30-day persistent TTLs.",
  },
  {
    key: "oracleGuard",
    name: "oracle-guard",
    role: "Multi-Oracle Median & Circuit Breaker (V2)",
    id: CONTRACTS.oracleGuard,
    kind: "orbitguard",
    wasmBytes: 13842,
    wasmHash:
      "34dcdb16da6228899c0036d5efe1394e15ab6ccd702bdec6978fc20e96fa35aa",
    deployTx:
      "362728bce1a3cc5fabe24253e216fc5604d713307620a333fdaf7b893ac8fce9",
    initTx:
      "362e8d530bcaec2e118ab0a159ac80a996d21f1a61661d1cada1ca97fa717488",
    summary:
      "Overflow-safe & fault-tolerant SEP-40 aggregator; normalizes to 10⁸ decimals, drops outliers on ≥3 feeds, enforces quorum ≥2, staleness ≤900s, spread ≤200 bps, and jump ≤1000 bps.",
  },
  {
    key: "secondaryOracle",
    name: "secondary-oracle",
    role: "SEP-40 Ed25519 Signed Feed + Chaos Lab (V2)",
    id: CONTRACTS.secondaryOracle,
    kind: "orbitguard",
    wasmBytes: 9699,
    wasmHash:
      "6f32af91e76143d4a3879a4673d1792028aa679d0a3eb705125ff9da021162f9",
    deployTx:
      "7a7424e6d5a70dc600fb5e838f436fbca39e4564bbfd6b4c15a5a27c274b2c55",
    initTx:
      "3840f0675c795e882b1939da585b0bfbae18506c132760b9beedd80b081a2b43",
    summary:
      "Verifies on-chain Ed25519 signatures from our independent Kraken/Coinbase/Bitstamp median relayer with monotonic nonces, asset allowlist, signer rotation, and isolated Chaos Lab overrides.",
  },
  {
    key: "reflectorOracle",
    name: "Reflector External Oracle",
    role: "Primary SEP-40 CEX/DEX Price Feed",
    id: CONTRACTS.reflectorOracle,
    kind: "external",
    summary:
      "Live Stellar Testnet Reflector external market oracle (14-decimal native output normalized on-chain by oracle-guard).",
  },
  {
    key: "xlmSac",
    name: "Native XLM SAC",
    role: "SEP-41 Settlement Collateral",
    id: CONTRACTS.xlmSac,
    kind: "external",
    summary:
      "Canonical Stellar Asset Contract wrapping native Testnet XLM (7 decimals / stroops) for escrow bets and payouts.",
  },
];

export interface VerifiedProofTx {
  id: string;
  step: string;
  action: string;
  outcome: string;
  txHash?: string;
  contractError?: string;
  category: "lifecycle" | "attack" | "market";
}

export const VERIFIED_PROOF_TXS: VerifiedProofTx[] = [
  {
    id: "feed-xlm",
    step: "Independent Ed25519 XLM feed signed",
    action: "secondary-oracle::submit_signed_price (Kraken+Coinbase+Bitstamp)",
    outcome: "Real cross-exchange consensus verified (2/2 Healthy, 28 bps vs Reflector)",
    txHash:
      "7ab6640b55f36ac9e73498c138a39a0ff166c6e52175d8c91db8b76187728606",
    category: "lifecycle",
  },
  {
    id: "m1-create",
    step: "Market #1 created",
    action: "prediction-market::create_market (XLM binary option)",
    outcome: "Open escrow initialized on Protocol 30 Testnet (30d TTL)",
    txHash:
      "7ae3d3a54759b1911387cb934226e2b4b6c3f5eb25d2083a07c8d78d6617aae5",
    category: "lifecycle",
  },
  {
    id: "m1-yes",
    step: "25 XLM staked on YES",
    action: "prediction-market::place_bet (Deployer → YES)",
    outcome: "Pre-bet oracle quorum passed; 25 XLM escrowed via SAC",
    txHash:
      "e5b45e8d06d1291dce9be5ae42341f3cbaa4041019008177e490a6a7c20af6a5",
    category: "lifecycle",
  },
  {
    id: "m1-no",
    step: "25 XLM staked on NO",
    action: "prediction-market::place_bet (Bettor 2 → NO)",
    outcome: "Two-sided 50 XLM pari-mutuel pool locked for settlement",
    txHash:
      "342639ed4598c7f24e2cbab0992c1b82d685ee09712cc984c84adadbf2ae899a",
    category: "lifecycle",
  },
  {
    id: "atk-inject",
    step: "+15% oracle manipulation injected",
    action: "secondary-oracle::set_lab_override (XLM +15% spoof)",
    outcome: "Secondary feed diverged 1,366 bps from Reflector",
    txHash:
      "97321acfaa51cf524ce71a2534634035685f1a177c368dedacae7e98c28f2c5b",
    category: "attack",
  },
  {
    id: "atk-reject",
    step: "Circuit breaker blocked settlement",
    action: "prediction-market::settle (attempted under +15% spoof)",
    outcome: "Reverted cleanly on-chain — zero corrupted payout",
    contractError:
      "Error(Contract, #15) OracleDeviationExceeded (oracle-guard #5, spread_bps=1366 > 200)",
    category: "attack",
  },
  {
    id: "atk-clear",
    step: "Spoof cleared → live Ed25519 restored",
    action: "secondary-oracle::clear_lab_override (XLM)",
    outcome: "Snapped back to independent signed price within ≤200 bps tolerance",
    txHash:
      "f8fdc4386c2b495ef13d2ae2019d8b26429b2d65f562b7c9f74bc120810b221a",
    category: "attack",
  },
  {
    id: "m1-settle",
    step: "Market #1 settled YES",
    action: "prediction-market::settle (guarded median price)",
    outcome: "Finalized SettledYes with verified dual-oracle median",
    txHash:
      "06f57776731f73634d7e7990949b9793c29e00b7518175d6b5f7a48d5f07df96",
    category: "lifecycle",
  },
  {
    id: "m1-claim",
    step: "50 XLM winning payout claimed",
    action: "prediction-market::claim (0% protocol fee)",
    outcome: "Full 50 XLM transferred from contract escrow to winner",
    txHash:
      "bd264ec9abb63d69ee7908b07f075f9d3912f40456c2df9dc3f62e18cc6a010f",
    category: "lifecycle",
  },
  {
    id: "m2-create",
    step: "Market #2 live (XLM 14d · 50 XLM seeded)",
    action: "prediction-market::create_market (XLM ≥ $0.1188)",
    outcome: "Active two-sided binary market (30 YES / 20 NO)",
    txHash:
      "4a36dc7e97e495ec92a4b985c509088a4f8244be03403e685e9c243a3182e1a4",
    category: "market",
  },
  {
    id: "m3-create",
    step: "Market #3 live (ETH 14d · 50 XLM seeded)",
    action: "prediction-market::create_market (ETH ≥ $1,520)",
    outcome: "Active two-sided binary market (25 YES / 25 NO)",
    txHash:
      "bba6a73edaf027dda32b1c05461514d662aa0a1fb5ca72913c6beae70c1ac42b",
    category: "market",
  },
  {
    id: "m4-create",
    step: "Market #4 live (BTC 14d · 60 XLM seeded)",
    action: "prediction-market::create_market (BTC ≥ $46,400)",
    outcome: "Active two-sided binary market (40 YES / 20 NO)",
    txHash:
      "b9390edeed72a1a4ccb91fe69be8b584ffef9860bc5fc8983cc874ab818ac990",
    category: "market",
  },
];

export const GUARD_ERROR_MAP: Record<
  number,
  { name: string; label: string; detail: string }
> = {
  0: {
    name: "Healthy",
    label: "Circuit Armed",
    detail: "All oracle invariants satisfied (quorum, freshness, spread, jump).",
  },
  1: {
    name: "AlreadyInitialized",
    label: "Already Initialized",
    detail: "Oracle guard configuration has already been initialized.",
  },
  2: {
    name: "NotInitialized",
    label: "Not Initialized",
    detail: "Oracle guard contract has not been initialized.",
  },
  3: {
    name: "InvalidConfig",
    label: "Invalid Config",
    detail: "Oracle guard configuration parameters are invalid.",
  },
  4: {
    name: "InsufficientFreshFeeds",
    label: "Stale / Quorum Fault",
    detail:
      "Fewer than 2 SEP-40 oracle feeds updated within the 900s freshness window.",
  },
  5: {
    name: "OracleDeviationExceeded",
    label: "Spread Exceeded (>200 bps)",
    detail:
      "Cross-feed price spread exceeded the 2.00% (200 bps) manipulation ceiling.",
  },
  6: {
    name: "PriceJumpExceeded",
    label: "Jump Guard Tripped (>10%)",
    detail:
      "Median price moved more than 10.00% (1,000 bps) against last accepted price.",
  },
};

export const MARKET_ERROR_MAP: Record<number, { name: string; message: string }> =
  {
    1: { name: "AlreadyInitialized", message: "Contract already initialized." },
    2: { name: "NotInitialized", message: "Contract is not initialized." },
    3: {
      name: "InvalidMarketParams",
      message:
        "Invalid parameters: strike must be > 0, lock time in the future, and expiry strictly > lock time.",
    },
    4: { name: "MarketNotFound", message: "Market ID not found on-chain." },
    5: {
      name: "BettingClosed",
      message: "Betting window has locked or market is already finalized.",
    },
    6: {
      name: "InvalidAmount",
      message: "Stake amount must be at least 0.1 XLM (1,000,000 stroops).",
    },
    7: {
      name: "OracleCircuitTripped",
      message: "Oracle Guard circuit breaker tripped — transaction blocked.",
    },
    8: {
      name: "NotExpiredYet",
      message: "Market has not reached its expiry timestamp yet.",
    },
    9: { name: "AlreadySettled", message: "Market is already settled or refunded." },
    10: {
      name: "GracePeriodNotElapsed",
      message:
        "Emergency refund unlocks only after expiry_time + 1,800s (30m) grace period.",
    },
    11: {
      name: "MarketNotFinalized",
      message: "Market must be settled or refunded before claiming.",
    },
    12: { name: "AlreadyClaimed", message: "Payout for this position was already claimed." },
    13: {
      name: "NothingToClaim",
      message: "This wallet has no winning or refundable stake in this market.",
    },
    14: {
      name: "OracleInsufficientFeeds",
      message:
        "Error #14 — Insufficient fresh oracle feeds (< 2 within 900s). Sync secondary oracle in Chaos Lab to restore quorum.",
    },
    15: {
      name: "OracleDeviationExceeded",
      message:
        "Error #15 — OracleDeviationExceeded: feed spread > 200 bps (2.00%). Circuit breaker blocked manipulation!",
    },
    16: {
      name: "OraclePriceJumpExceeded",
      message:
        "Error #16 — OraclePriceJumpExceeded: median jumped > 1,000 bps (10%). Circuit breaker halted execution.",
    },
    17: {
      name: "OracleHealthyCannotEmergencyRefund",
      message:
        "Error #17 — Oracle is healthy! Emergency refund is blocked to prevent winner-griefing — call settle() instead.",
    },
  };

export const ORACLE_ERROR_MAP: Record<number, { name: string; message: string }> = {
  1: { name: "AlreadyInitialized", message: "Secondary oracle already initialized." },
  2: { name: "NotInitialized", message: "Secondary oracle is not initialized." },
  3: { name: "InvalidPrice", message: "Oracle price and timestamp must be strictly positive." },
  4: { name: "InvalidNonce", message: "Nonce must be strictly greater than last nonce." },
  5: { name: "LabModeDisabled", message: "Testnet Chaos-Lab mode is permanently disabled." },
  6: { name: "UnsupportedAsset", message: "Asset is not registered in secondary oracle allowlist." },
};

export function decodeContractError(
  rawError: unknown,
  source: "market" | "guard" | "oracle" = "market"
): {
  code?: number;
  name?: string;
  friendly: string;
  raw: string;
} {
  const raw =
    rawError instanceof Error
      ? rawError.message
      : typeof rawError === "string"
        ? rawError
        : JSON.stringify(rawError);

  const match = raw.match(/Error\(Contract,\s*#(\d+)\)/i);
  if (match) {
    const code = Number(match[1]);
    if (source === "guard" && GUARD_ERROR_MAP[code]) {
      return {
        code,
        name: GUARD_ERROR_MAP[code].name,
        friendly: `Error #${code} (${GUARD_ERROR_MAP[code].name}): ${GUARD_ERROR_MAP[code].detail}`,
        raw,
      };
    }
    if (source === "oracle" && ORACLE_ERROR_MAP[code]) {
      return {
        code,
        name: ORACLE_ERROR_MAP[code].name,
        friendly: `Error #${code} (${ORACLE_ERROR_MAP[code].name}): ${ORACLE_ERROR_MAP[code].message}`,
        raw,
      };
    }
    if (source === "market" && MARKET_ERROR_MAP[code]) {
      return {
        code,
        name: MARKET_ERROR_MAP[code].name,
        friendly: MARKET_ERROR_MAP[code].message,
        raw,
      };
    }
  }
  return { friendly: raw, raw };
}

export function explorerTxUrl(txHash: string): string {
  return `${STELLAR_CONFIG.explorerBase}/tx/${txHash}`;
}

export function explorerContractUrl(contractId: string): string {
  return `${STELLAR_CONFIG.explorerBase}/contract/${contractId}`;
}

export function explorerAccountUrl(address: string): string {
  return `${STELLAR_CONFIG.explorerBase}/account/${address}`;
}
