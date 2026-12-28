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
  deployedAt: "2026-12-25T23:19:16Z",
} as const;

export const CONTRACTS = {
  reflectorOracle:
    process.env.NEXT_PUBLIC_REFLECTOR_ORACLE_ID ||
    "CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63",
  redstoneMultiFeed:
    process.env.NEXT_PUBLIC_REDSTONE_MULTIFEED_ID ||
    "CBIHT4HVRIT5OMVLSXZ44J2ZAXYBDDGOSCN3LTN2DOC6SWHDS5IP6BK3",
  redstoneAdapter:
    process.env.NEXT_PUBLIC_REDSTONE_ADAPTER_ID ||
    "CBT5B2WDVUGATHOC72XOCT2PMAT4ZJFNYQKBGPPDFM4ZANJB2JZE7BNV",
  xlmSac:
    process.env.NEXT_PUBLIC_XLM_SAC_ID ||
    "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
  testUsdcSac:
    process.env.NEXT_PUBLIC_TEST_USDC_SAC_ID ||
    "CBTLGZ327PJRC7AVJCYBN53X6RSL44J4ITSAY2EJWYO5K5GNQR7KRLR2",
  circleTestnetUsdcSac:
    "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
  secondaryOracle:
    process.env.NEXT_PUBLIC_SECONDARY_ORACLE_ID ||
    "CBDN7BNLQXE4XY3UP7JCSLG32EJCWM76QMISS7ZI6UWFMAD3OABATEYM",
  oracleGuard:
    process.env.NEXT_PUBLIC_ORACLE_GUARD_ID ||
    "CBX7G7IADU7B6FJSOHWECI74VXXLSPC3VC5BJIQ3SSVYRNTRYPK6YO2Y",
  predictionMarket:
    process.env.NEXT_PUBLIC_PREDICTION_MARKET_ID ||
    "CC5QKTZUTTFHXRBXMLP5R6KUFGPNAJ4NPGG26DBBT5JNPLRAEIAVUXGX",
} as const;

export const GUARD_PARAMS = {
  minQuorum: 2,
  maxStalenessSecs: 900,
  redstoneStalenessSecs: 86_400,
  maxDeviationBps: 200,
  maxJumpBps: 1000,
  targetDecimals: 8,
  defaultGracePeriodSecs: 1800,
  minBetStroops: 1_000_000n,
  settlementFeeBps: 50,
  keeperBountyBps: 25,
  treasuryFeeBps: 25,
  maxSettlementFeeBps: 200,
  registryPackage: "unverified/bellmark-oracle-guard@3.1.0",
  registryPublishTx:
    "f5b5b5cddc9edb6c642bd41f4faf333a2062be531127b472e9d4b1f287a5202c",
  registryWasmHash:
    "c912309fbfe3ca35f0cd0bcbb5bb776047e96563d380f9dbeffcb6eef1d3e846",
  signerPubkeyHex:
    "2f0b3a211b4469558e729df48c1edaed933b3fd9e5e15fb3a15f294ec9a00f34",
  pqSignerPubkeySha256:
    "95687e61cc26635353b78f1b0c6e22d57f8c9ee933abb6cdcd9b764f4fae2ebf",
} as const;

export function collateralSymbolForToken(tokenId?: string): "USDC" | "XLM" {
  if (
    tokenId === CONTRACTS.testUsdcSac ||
    tokenId === CONTRACTS.circleTestnetUsdcSac
  ) {
    return "USDC";
  }
  return "XLM";
}

export const SUPPORTED_ASSETS = ["XLM", "BTC", "ETH"] as const;
export type SupportedAsset = (typeof SUPPORTED_ASSETS)[number];

export interface ContractRegistryEntry {
  key: string;
  name: string;
  role: string;
  id: string;
  kind: "bellmark" | "external";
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
    role: "Historical-Expiry Binary Options (V3.1)",
    id: CONTRACTS.predictionMarket,
    kind: "bellmark",
    wasmBytes: 19454,
    wasmHash:
      "d8041ae9d612a42a19c5ff4e77f859f2c33a9193009e15254e263d8393436e74",
    deployTx:
      "6f2d35d4e55ec2cda4dcc7bd77b23bca02bc8bc953368010f270336797cad53d",
    initTx:
      "79559c2209fbfb6ae45011f5855935b54cb9cfebf9a6074a0e0ecb8a9e7796b5",
    summary:
      "Per-market XLM/USDC SAC escrow (0.1 min stake), U256 overflow-safe mul_div claim math (M2), 50 bps settlement fee (25 bps keeper bounty / 25 bps treasury), historical expiry_time settlement, and Error #17 anti-griefing refund.",
  },
  {
    key: "oracleGuard",
    name: "oracle-guard",
    role: "3-Feed Median, Outlier Pruning & Stellar Registry @3.1.0",
    id: CONTRACTS.oracleGuard,
    kind: "bellmark",
    wasmBytes: 17868,
    wasmHash:
      "c912309fbfe3ca35f0cd0bcbb5bb776047e96563d380f9dbeffcb6eef1d3e846",
    deployTx:
      "178f71a2cb9fd202fe501f1846050aec68c745049e766542973212438954d889",
    initTx:
      "bc7d7b819cdeede542816bb83a6d57d5b37e9baf46c6cf49270fdb5a573b35b8",
    summary:
      "Aggregates Reflector, RedStone MultiFeed Adapter, and Bellmark PQ Secondary with per-feed staleness, active outlier pruning (pruned_count / is_outlier), historical price guards, and reproducible Stellar Registry publish unverified/bellmark-oracle-guard@3.1.0.",
  },
  {
    key: "secondaryOracle",
    name: "secondary-oracle",
    role: "CAP-87 ML-DSA-44 + Ed25519 Signed Feed (V3.1)",
    id: CONTRACTS.secondaryOracle,
    kind: "bellmark",
    wasmBytes: 12277,
    wasmHash:
      "72e089028ab923da1c98455fc3bf269134cb7b0e5eb8e3f3fae5c9371f15e393",
    deployTx:
      "650de7299e00d29635053673b03950822620b73816131e5da338632e1d511311",
    initTx:
      "de106e43fcf2ba65532ba1996daaa6bbedbd8bb5367bbeeba98f727fa3de356c",
    summary:
      "Verifies native Protocol 30 ML-DSA-44 (NIST FIPS 204) and Ed25519 signatures with shared monotonic nonces, strictly monotonic timestamps (FIX-1), +60s future-timestamp cap (LOW-2), 64-snapshot ring buffer, and atomic disable_lab_mode().",
  },
  {
    key: "redstoneAdapter",
    name: "redstone-sep40-adapter",
    role: "RedStone MultiFeed → SEP-40 Wrapper (V3.1 · M1 Checkpoint)",
    id: CONTRACTS.redstoneAdapter,
    kind: "bellmark",
    wasmBytes: 7845,
    wasmHash:
      "8c871636f1878a0196f6af5d34d0bc5aff191fd8133eea467a61d72af6610e91",
    deployTx:
      "bbe06e95a4d25731d2d76263f95c5784647c268398bd6fef55b0485956700516",
    initTx:
      "b581b1eb2a5a4b0591a1a6be4b62ac807eb91a9972c0c89565dfb46108d0141e",
    summary:
      "Wraps RedStone Testnet MultiFeed into SEP-40 (XLM/BTC/ETH) with conversion-first newest_valid fallback (LOW-1) and a 512-entry binary-search checkpoint ring closing Astra M1.",
  },
  {
    key: "reflectorOracle",
    name: "Reflector External Oracle",
    role: "Feed #1 — External CEX/DEX SEP-40 Feed",
    id: CONTRACTS.reflectorOracle,
    kind: "external",
    summary:
      "Live Stellar Testnet Reflector external market oracle (14 decimals, 300s historical buckets, ~20–22h empirical retention).",
  },
  {
    key: "redstoneMultiFeed",
    name: "RedStone MultiFeed Adapter",
    role: "Feed #2 Upstream — Push Oracle Contract",
    id: CONTRACTS.redstoneMultiFeed,
    kind: "external",
    summary:
      "Official Stellar Testnet RedStone push MultiFeed adapter (8 decimals, millisecond timestamps, 10 historical records per feed).",
  },
  {
    key: "xlmSac",
    name: "Native XLM SAC",
    role: "SEP-41 Settlement Collateral",
    id: CONTRACTS.xlmSac,
    kind: "external",
    summary:
      "Canonical Stellar Asset Contract wrapping native Testnet XLM (7 decimals / stroops) for escrow bets, payouts, and keeper bounties.",
  },
  {
    key: "testUsdcSac",
    name: "Testnet USDC SAC",
    role: "SEP-41 Multi-Collateral Proof (Market #5)",
    id: CONTRACTS.testUsdcSac,
    kind: "external",
    summary:
      "7-decimal Testnet USDC SAC proving per-market collateral_token escrow & keeper/treasury fee split on Market #5 (Circle Testnet USDC SAC recorded in deployments/testnet.json).",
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
    id: "registry-v31",
    step: "Stellar Registry Testnet published",
    action: "publish_hash (unverified/bellmark-oracle-guard@3.1.0)",
    outcome: "Byte-identical reproducible WASM c912309f…e846 (rustc 1.100.1, 17,868 bytes) anchored in subregistry",
    txHash:
      "f5b5b5cddc9edb6c642bd41f4faf333a2062be531127b472e9d4b1f287a5202c",
    category: "lifecycle",
  },
  {
    id: "m1-wired",
    step: "M1 checkpoint adapter wired on-chain",
    action: "oracle-guard::update_feeds (CBT5B2…7BNV)",
    outcome: "Replaced 10-record limit with 512-entry binary-search checkpoint ring (Astra M1 CLOSED)",
    txHash:
      "3b46717890635ffb2aeff3c9f7951f927eeafede4ada9317466074d498b2de1e",
    category: "lifecycle",
  },
  {
    id: "m1-checkpoint",
    step: "RedStone M1 XLM checkpoint stored",
    action: "redstone-sep40-adapter::checkpoint (XLM)",
    outcome: "Merged full source window into 512-entry persistent ring (first capture: 10 historical records)",
    txHash:
      "971718e5326b7da62109b98a65899baede5aa2a21f030b8bd469dcb32b51ce20",
    category: "lifecycle",
  },
  {
    id: "rs-staleness",
    step: "RedStone M1 per-feed staleness set",
    action: "oracle-guard::set_feed_staleness (CBT5B2…, 86,400s)",
    outcome: "Aligned M1 checkpoint adapter heartbeat with 900s fast feeds for 3/3 uptime",
    txHash:
      "7df0768188fd133907fe33945c7586ac643ff24d6ddbb63aa4e9b30a5ad3f3d9",
    category: "lifecycle",
  },
  {
    id: "pq-submit",
    step: "ML-DSA-44 post-quantum price submitted",
    action: "secondary-oracle::submit_pq_signed_price (CAP-87)",
    outcome: "Verified 2,420-byte PQ signature natively in Soroban host (context bellmark-v3-oracle)",
    txHash:
      "c00e8bc1aef0f4b915c710b0d6d275cef926d31c147f9556cd84ee5fecd6ecfc",
    category: "lifecycle",
  },
  {
    id: "feed-xlm",
    step: "Independent Ed25519 XLM feed signed",
    action: "secondary-oracle::submit_signed_price (Kraken+Coinbase+Bitstamp)",
    outcome: "Cross-exchange consensus synced with monotonic nonce & +60s future cap (LOW-2)",
    txHash:
      "02cadd0a44c1e6d80186ae642faa4e7d31d6a5cfebb6aeefb0166a5683f8a96b",
    category: "lifecycle",
  },
  {
    id: "m1-create",
    step: "Market #1 created (XLM binary option)",
    action: "prediction-market::create_market (XLM SAC, 50 bps fee)",
    outcome: "Open escrow initialized on V3.1 Testnet (30d TTL, asset pre-validated LOW-3)",
    txHash:
      "2c4cedaf0a8d7b251b332482d51bae78e0c44b322c64a889340d42579164de91",
    category: "lifecycle",
  },
  {
    id: "m1-settle",
    step: "Market #1 settled + keeper bounty paid",
    action: "prediction-market::settle (keeper, #1)",
    outcome: "SettledYes at expiry_time · 1,250,000 stroops keeper bounty + 1,250,000 treasury (distributable 497.5M)",
    txHash:
      "d1b9808e0745e4475dba0a5147826753235b2d9570b3c791f49e9333abe58a68",
    category: "lifecycle",
  },
  {
    id: "m1-claim",
    step: "Winning payout claimed (U256 mul_div)",
    action: "prediction-market::claim (M2 overflow-safe)",
    outcome: "Net pari-mutuel payout transferred from escrow to winner",
    txHash:
      "465a2cd09da7430496a4e484ef1a4b71d48e88925b8609cccbd9121211e4041d",
    category: "lifecycle",
  },
  {
    id: "m5-create",
    step: "Market #5 created (USDC SAC collateral)",
    action: "prediction-market::create_market (USDC SAC)",
    outcome: "Proved per-market collateral_token beyond native XLM",
    txHash:
      "bf9068bf33aea3c83473c5c8c10740ab3dc64e06f3ab71f11bb72c52fef3a0af",
    category: "market",
  },
  {
    id: "m5-settle",
    step: "Market #5 USDC settled + fee split",
    action: "prediction-market::settle (USDC)",
    outcome: "50,000 USDC units keeper bounty + 50,000 treasury paid on-chain",
    txHash:
      "0c67236f515d4788fce0d6d25874d01b76dee179e26ece6769cf6d657ea39264",
    category: "market",
  },
  {
    id: "m5-claim",
    step: "Market #5 USDC winning claim",
    action: "prediction-market::claim (USDC)",
    outcome: "USDC SAC payout claimed via U256 mul_div",
    txHash:
      "7b85c5765e35e7ddb8a1e2f732717982c8f8450529c89bb76a9f097f1316fec7",
    category: "market",
  },
  {
    id: "m2-create",
    step: "Market #2 live (XLM 14d)",
    action: "prediction-market::create_market (XLM SAC)",
    outcome: "Active two-sided binary market seeded on V3.1 Testnet",
    txHash:
      "11e7c10583c53b7bc3e2f52ccd9a66f313dd5cbfad46729b008ce23cdf0193d5",
    category: "market",
  },
  {
    id: "m3-create",
    step: "Market #3 live (ETH 14d)",
    action: "prediction-market::create_market (XLM SAC)",
    outcome: "Active two-sided binary market seeded on V3.1 Testnet",
    txHash:
      "2df24ae7a4580badb21d27460cd043d4f8cd3dc0fbf12d8250fb9f0673dc0e87",
    category: "market",
  },
  {
    id: "m4-create",
    step: "Market #4 live (BTC 14d)",
    action: "prediction-market::create_market (XLM SAC)",
    outcome: "Active two-sided binary market seeded on V3.1 Testnet",
    txHash:
      "b280c69bf1685784fe13bbda4069f1ddcd763f60d559f4ee32ca9734c4982de5",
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
      "Fewer than 2 SEP-40 oracle feeds met their freshness window.",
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
  7: {
    name: "InvalidTargetTimestamp",
    label: "Invalid Historical Target",
    detail:
      "Historical target_timestamp must be non-zero and at or before current ledger timestamp (FIX-2).",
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
        "Error #14 — Insufficient fresh oracle feeds (< 2 within configured staleness window). Sync secondary oracle in Chaos Lab to restore quorum.",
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
        "Error #17 — Historical expiry oracle is healthy! Emergency refund is blocked to prevent winner-griefing — call settle() instead.",
    },
    18: {
      name: "InvalidFeeConfig",
      message:
        "Error #18 — Invalid fee configuration (settlement_fee_bps <= 200 and keeper_bounty_bps <= settlement_fee_bps).",
    },
    19: {
      name: "UnsupportedAsset",
      message:
        "Error #19 — Asset is not supported or unhealthy in oracle-guard at market creation (LOW-3).",
    },
  };

export const ORACLE_ERROR_MAP: Record<number, { name: string; message: string }> = {
  1: { name: "AlreadyInitialized", message: "Secondary oracle already initialized." },
  2: { name: "NotInitialized", message: "Secondary oracle is not initialized." },
  3: { name: "InvalidPrice", message: "Oracle price and timestamp must be strictly positive." },
  4: { name: "InvalidNonce", message: "Nonce must be strictly greater than last nonce." },
  5: { name: "LabModeDisabled", message: "Testnet Chaos-Lab mode is permanently disabled." },
  6: { name: "UnsupportedAsset", message: "Asset is not registered in secondary oracle allowlist." },
  7: { name: "PqSignerNotSet", message: "CAP-87 ML-DSA-44 post-quantum signer has not been configured yet." },
  8: { name: "NonMonotonicTimestamp", message: "Signed price timestamp must strictly exceed the previous timestamp (FIX-1)." },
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

export const MAINNET_GUARD = {
  contractId: "CBEPWV2OH6NSUM2XSLOO3IONTX7T3BDBEEXK6CRZBQEOVKWWSNV2Q5DF",
  rpcUrl: "https://mainnet.sorobanrpc.com",
  networkPassphrase: "Public Global Stellar Network ; September 2015",
  explorerUrl:
    "https://stellar.expert/explorer/public/contract/CBEPWV2OH6NSUM2XSLOO3IONTX7T3BDBEEXK6CRZBQEOVKWWSNV2Q5DF",
  feedLabel: "Reflector External",
  deployedAt: "2026-12-28",
} as const;
