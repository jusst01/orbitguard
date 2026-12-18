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
  deployedAt: "2026-12-17T08:36:57Z",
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
    "CCVU7ZYBWXJVXHEXVATZM6GZDBQUE4NXCTFXFJZFQ5W4RCEAYXCWOKKR",
  oracleGuard:
    process.env.NEXT_PUBLIC_ORACLE_GUARD_ID ||
    "CCAWZ2VPKHVHHVU7NMNTWMMOJRBP5EYRZ66K4JZMDYJ53IFXODZHLJRI",
  predictionMarket:
    process.env.NEXT_PUBLIC_PREDICTION_MARKET_ID ||
    "CCSS42QNUQP4PLNVSANUNCVBUY6QJKLNW5KZLX752EBGXCODJSVETTEN",
} as const;

export const GUARD_PARAMS = {
  minQuorum: 2,
  maxStalenessSecs: 900,
  maxDeviationBps: 200,
  maxJumpBps: 1000,
  targetDecimals: 8,
  defaultGracePeriodSecs: 900,
  signerPubkeyHex:
    "3c8a101134ccd3944f81b88666aa768ee3ff2fc2f8f6956b36c70ec714b8f1a3",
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
    role: "Pari-Mutuel Binary Options",
    id: CONTRACTS.predictionMarket,
    kind: "orbitguard",
    wasmBytes: 17683,
    wasmHash:
      "338dada322761dcb34f19807b99cf9893abc5a22e67e5cfb781b54f1da37eebf",
    deployTx:
      "4bab96b4235044d234bad7b67859d0bcda37941a0991f1ab20a7e4f7c73711ec",
    initTx:
      "19c1567024fe053e24abfafbfaf1dba97bb9b6a7530b50be662112da14eebfc4",
    summary:
      "Zero-LP-risk XLM SAC escrow, pre-bet oracle guard check, permissionless settlement, and 900s grace-period emergency refund.",
  },
  {
    key: "oracleGuard",
    name: "oracle-guard",
    role: "Multi-Oracle Median & Circuit Breaker",
    id: CONTRACTS.oracleGuard,
    kind: "orbitguard",
    wasmBytes: 12868,
    wasmHash:
      "36e5de410a2e314a47e3221a0b92d5de14db5230d5d237a5d4f211fb52daa910",
    deployTx:
      "fe3f4439fce96c1b681ce6f40cd3180c4849480091848b5470c686b92869c96a",
    initTx:
      "063e87d17d6a31b489b50a30f7c46b2fe08cc16a6fb8fa231481823a1c74e9bc",
    summary:
      "Normalizes ≥2 SEP-40 feeds to 10⁸ decimals; enforces quorum ≥2, staleness ≤900s, spread ≤200 bps, and jump ≤1000 bps (CAP-0088 safe).",
  },
  {
    key: "secondaryOracle",
    name: "secondary-oracle",
    role: "SEP-40 Ed25519 Signed Feed + Chaos Lab",
    id: CONTRACTS.secondaryOracle,
    kind: "orbitguard",
    wasmBytes: 9053,
    wasmHash:
      "1125f7bd069522d0455aade05d8421ab4ef6cac954c8134bbb95392ecce0dcbf",
    deployTx:
      "b984a7fac1182d740644dee5d498c206f24e80df60b3c9b430d519f5206e9b75",
    initTx:
      "b97a9344b59abad02017fc9e448753e24f75008b3535e172d0fce90e11583431",
    summary:
      "Verifies on-chain Ed25519 signatures with monotonic per-asset nonces plus isolated Testnet Chaos-Lab overrides for live attack testing.",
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
    id: "m1-create",
    step: "Market #1 created",
    action: "prediction-market::create_market (XLM binary option)",
    outcome: "Open escrow initialized on Protocol 30 Testnet",
    txHash:
      "c5779cdc0fc0ded47eb3e8b06a1d45ae3ce55d655fc721f59f16e080e2166cbd",
    category: "lifecycle",
  },
  {
    id: "m1-yes",
    step: "25 XLM staked on YES",
    action: "prediction-market::place_bet (Deployer → YES)",
    outcome: "Pre-bet oracle quorum passed; 25 XLM escrowed via SAC",
    txHash:
      "6a8a3e445325fcba65b15c42b65a11490e1381f5546c41f793a0b8823a3380ff",
    category: "lifecycle",
  },
  {
    id: "m1-no",
    step: "25 XLM staked on NO",
    action: "prediction-market::place_bet (Bettor 2 → NO)",
    outcome: "Two-sided 50 XLM pari-mutuel pool locked for settlement",
    txHash:
      "4ec98f944f5cf39ff62a77eacfa2fd2f46a6036bff4a422f89c421c152845229",
    category: "lifecycle",
  },
  {
    id: "atk-inject",
    step: "+15% oracle manipulation injected",
    action: "secondary-oracle::set_lab_override (XLM +15% spoof)",
    outcome: "Secondary feed diverged 1,412 bps from Reflector",
    txHash:
      "687c0b97a52bd68d921d08a024f059e4db1580fd9a769f2966c59bb7d16273c6",
    category: "attack",
  },
  {
    id: "atk-reject",
    step: "Circuit breaker blocked settlement",
    action: "prediction-market::settle (attempted under +15% spoof)",
    outcome: "Reverted cleanly on-chain — zero corrupted payout",
    contractError:
      "Error(Contract, #15) OracleDeviationExceeded (oracle-guard #5, spread_bps=1412 > 200)",
    category: "attack",
  },
  {
    id: "atk-clear",
    step: "Spoof cleared, quorum restored",
    action: "secondary-oracle::clear_lab_override (XLM)",
    outcome: "Dual-feed spread returned within ≤200 bps tolerance",
    txHash:
      "0ff68dd6f4b804f381e67f33bd1c2b7847a47d3c52a496f8ebc75766d8327ff9",
    category: "attack",
  },
  {
    id: "m1-settle",
    step: "Market #1 settled YES",
    action: "prediction-market::settle (guarded median price)",
    outcome: "Finalized SettledYes with verified dual-oracle median",
    txHash:
      "e03edc69b53065cc8f15fd74a1de03e86bc6a28297e4bebe20a26828e401a905",
    category: "lifecycle",
  },
  {
    id: "m1-claim",
    step: "50 XLM winning payout claimed",
    action: "prediction-market::claim (0% protocol fee)",
    outcome: "Full 50 XLM transferred from contract escrow to winner",
    txHash:
      "b7db626ed13c62f286c26f295a989a7be60d4b4646edc5bb03a9e556ff475f75",
    category: "lifecycle",
  },
  {
    id: "m2-create",
    step: "Market #2 live (XLM 14d)",
    action: "prediction-market::create_market (XLM)",
    outcome: "Active binary market on Stellar Testnet",
    txHash:
      "46e86b4d91b4574298b0e9b5a474f38e2ac231be75cf15e0155c58a7205c0771",
    category: "market",
  },
  {
    id: "m3-create",
    step: "Market #3 live (ETH 14d)",
    action: "prediction-market::create_market (ETH)",
    outcome: "Active binary market on Stellar Testnet",
    txHash:
      "daf77126b93287ab739b6cd0825330a389ac49fb7911fc16c6745c0f2bac95c9",
    category: "market",
  },
  {
    id: "m4-create",
    step: "Market #4 live (BTC 14d)",
    action: "prediction-market::create_market (BTC)",
    outcome: "Active binary market on Stellar Testnet",
    txHash:
      "5b1cc922799a0bb59ac88dc6225fa958d04e568d2eebc33c69412f0bf8f3c9d3",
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
      "Median price moved more than 10.00% (1,000 bps) against last accepted settlement price.",
  },
};

export const MARKET_ERROR_MAP: Record<number, { name: string; message: string }> =
  {
    1: { name: "AlreadyInitialized", message: "Contract already initialized." },
    2: { name: "NotInitialized", message: "Contract is not initialized." },
    3: {
      name: "InvalidMarketParams",
      message:
        "Invalid parameters: strike must be > 0, lock time must be in the future, and expiry ≥ lock time.",
    },
    4: { name: "MarketNotFound", message: "Market ID not found on-chain." },
    5: {
      name: "BettingClosed",
      message: "Betting window has locked or market is already finalized.",
    },
    6: { name: "InvalidAmount", message: "Stake amount must be greater than 0 XLM." },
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
        "Emergency refund unlocks only after expiry_time + 900s grace period.",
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
  };

export const ORACLE_ERROR_MAP: Record<number, { name: string; message: string }> = {
  1: { name: "AlreadyInitialized", message: "Secondary oracle already initialized." },
  2: { name: "NotInitialized", message: "Secondary oracle is not initialized." },
  3: { name: "InvalidPrice", message: "Oracle price must be strictly positive." },
  4: { name: "InvalidNonce", message: "Nonce must be strictly greater than last nonce." },
  5: { name: "LabModeDisabled", message: "Testnet Chaos-Lab mode is permanently disabled." },
  6: { name: "UnsupportedAsset", message: "Asset is not supported by secondary oracle." },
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
