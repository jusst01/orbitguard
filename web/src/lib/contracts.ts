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
  deployedAt: "2026-12-24T01:17:05Z",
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
    "CCMIADXSSL3V6YZZAKEQNRSBJTKZPAO7FQZM6LODESFTKR6TJF522LWG",
  xlmSac:
    process.env.NEXT_PUBLIC_XLM_SAC_ID ||
    "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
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
  signerPubkeyHex:
    "2f0b3a211b4469558e729df48c1edaed933b3fd9e5e15fb3a15f294ec9a00f34",
  pqSignerPubkeySha256:
    "95687e61cc26635353b78f1b0c6e22d57f8c9ee933abb6cdcd9b764f4fae2ebf",
} as const;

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
    role: "Historical-Expiry Binary Options (V3)",
    id: CONTRACTS.predictionMarket,
    kind: "bellmark",
    wasmBytes: 18839,
    wasmHash:
      "0a7d30405572d24a062b4b61cd31abb623ec38c5bb8cbc1b3858741ae4406fd6",
    deployTx:
      "e3b8fb2c36a74d52d2c2ed338b54e144f441e6109fd66da368b8d5f32de8dd52",
    initTx:
      "2ed8f99a9e0b230a6241d0c807dfcc215dba094558b5d031b452d93a9ae5e3e1",
    summary:
      "Zero-LP-risk XLM SAC escrow (0.1 XLM min stake) settling against historical expiry_time via get_guarded_price_at(), plus oracle-fault-gated 1,800s emergency refund (Error #17 blocks healthy griefing).",
  },
  {
    key: "oracleGuard",
    name: "oracle-guard",
    role: "3-Feed Median, Outlier Pruning & Circuit Breaker (V3)",
    id: CONTRACTS.oracleGuard,
    kind: "bellmark",
    wasmBytes: 17868,
    wasmHash:
      "c912309fbfe3ca35f0cd0bcbb5bb776047e96563d380f9dbeffcb6eef1d3e846",
    deployTx:
      "9f9cf59ddff9cbddfd40dff02394a0f05a5369ad8429b2d7b8118bf3e26a4d4f",
    initTx:
      "571a46d1d4ac0bbbbccd800b6b468d066b02c749e3e3bcb7d149ccb754cce01d",
    summary:
      "Aggregates Reflector, RedStone MultiFeed Adapter, and Bellmark PQ Secondary with per-feed staleness, active outlier pruning (pruned_count / is_outlier), historical price guards, and FIX-2/FIX-3 hardening.",
  },
  {
    key: "secondaryOracle",
    name: "secondary-oracle",
    role: "CAP-87 ML-DSA-44 + Ed25519 Signed Feed (V3)",
    id: CONTRACTS.secondaryOracle,
    kind: "bellmark",
    wasmBytes: 12210,
    wasmHash:
      "d38727c8f197a50f255152ddeae97353d3b71c1d24cfcfbcac0d51aecda26c6d",
    deployTx:
      "3e91e391fbd46e3ed2693197b8894c560818c0279430c7192e878e71352b27ba",
    initTx:
      "75c370beb6e898a3889020ed86eea9842198f2afbb3f2e3be809cdcdf6d2a74e",
    summary:
      "Verifies native Protocol 30 ML-DSA-44 (NIST FIPS 204) and Ed25519 signatures with shared monotonic nonces, strictly monotonic timestamps (FIX-1), 64-snapshot historical ring buffer, and atomic disable_lab_mode().",
  },
  {
    key: "redstoneAdapter",
    name: "redstone-sep40-adapter",
    role: "RedStone MultiFeed → SEP-40 Wrapper (V3)",
    id: CONTRACTS.redstoneAdapter,
    kind: "bellmark",
    wasmBytes: 4632,
    wasmHash:
      "a080896ba6d6f80f4879e8974ef592aed9ed08dae91417b5d8269b83b0a53b71",
    deployTx:
      "88de4906295a3b7087b854562ee466989ccb645272c1212243af2f6b6b907609",
    initTx:
      "33e62ce6c413fb682608864b59911b534a8539d98447fb7d3f91ea6dd0f44605",
    summary:
      "Wraps RedStone's live Testnet MultiFeed contract into standard SEP-40 for XLM, BTC, and ETH with overflow-safe U256→i128 conversion, ms→s timestamps, and floor-aligned history lookups.",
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
    id: "rs-staleness",
    step: "RedStone per-feed staleness set",
    action: "oracle-guard::set_feed_staleness (86,400s)",
    outcome: "Aligned RedStone Push heartbeat with 900s fast feeds for 3/3 uptime",
    txHash:
      "7758a9d709d1efffa70e637d457a2c9f04cc7890f997b2f28a622852dcdbe89e",
    category: "lifecycle",
  },
  {
    id: "pq-signer",
    step: "CAP-87 ML-DSA-44 signer registered",
    action: "secondary-oracle::set_pq_signer (1,312-byte key)",
    outcome: "Post-quantum FIPS 204 Level 2 verifying key anchored on-chain",
    txHash:
      "16dcf966ad3f47c66ee0e81da1b6181dd7ea117824bec5fae14e4e9662ef5903",
    category: "lifecycle",
  },
  {
    id: "pq-submit",
    step: "ML-DSA-44 post-quantum price submitted",
    action: "secondary-oracle::submit_pq_signed_price (CAP-87)",
    outcome: "Verified 2,420-byte PQ signature natively in Soroban host (context bellmark-v3-oracle)",
    txHash:
      "02d3e26c52a15f92a5a43d0eec9e7ddd3c10563d91579b46b9661867d3aeee4a",
    category: "lifecycle",
  },
  {
    id: "feed-xlm",
    step: "Independent Ed25519 XLM feed signed",
    action: "secondary-oracle::submit_signed_price (Kraken+Coinbase+Bitstamp)",
    outcome: "Cross-exchange consensus synced with monotonic nonce & timestamp",
    txHash:
      "d0c63ddcb6daa8334216340e677a6355aeb5d6ee0c3875e1167f8cd31fed2b4d",
    category: "lifecycle",
  },
  {
    id: "m1-create",
    step: "Market #1 created (XLM binary option)",
    action: "prediction-market::create_market",
    outcome: "Open escrow initialized on Protocol 30 Testnet (30d TTL)",
    txHash:
      "801be4cd97cb5702e4810ec7edead553668635430cad0fc21a54a93661b30582",
    category: "lifecycle",
  },
  {
    id: "m1-yes",
    step: "YES stake escrowed",
    action: "prediction-market::place_bet (Deployer → YES)",
    outcome: "Pre-bet 3-feed oracle quorum passed; collateral locked in SAC",
    txHash:
      "e67eb7b116fef536906a327a7c565cc2f8a5f05b89ca89452e072ef3fdcd745a",
    category: "lifecycle",
  },
  {
    id: "m1-no",
    step: "NO stake escrowed",
    action: "prediction-market::place_bet (Bettor 2 → NO)",
    outcome: "Two-sided pari-mutuel pool locked for historical expiry settlement",
    txHash:
      "afaf50c0433c08ff4f2dab220bdbb4167624e46b620b4a767b4c4920aaacc49e",
    category: "lifecycle",
  },
  {
    id: "atk-inject",
    step: "+15% oracle manipulation injected",
    action: "secondary-oracle::set_lab_override (XLM +15% spoof)",
    outcome: "3-feed guard pruned 1 outlier — spot healthy=true (22 bps), historical@expiry unaffected (31 bps)",
    txHash:
      "19855036b02b6d480fc61dbf62913fe2ab2a3ed5565bd276372cec03e7033f57",
    contractError:
      "Outlier pruned: healthy=true pruned=1 spread_bps=22 | Historical@expiry: healthy=true pruned=0 spread_bps=31",
    category: "attack",
  },
  {
    id: "atk-clear",
    step: "Spoof cleared → 3/3 feed quorum restored",
    action: "secondary-oracle::clear_lab_override (XLM)",
    outcome: "Returned cleanly to persistent signed feed without disrupting markets",
    txHash:
      "d9c2e06048a07de7627d107aabb9252a6d39220a6b712fad9c85c74020008216",
    category: "attack",
  },
  {
    id: "m1-settle",
    step: "Market #1 settled at historical expiry_time",
    action: "prediction-market::settle (get_guarded_price_at)",
    outcome: "Finalized SettledYes using historical expiry median — immune to caller timing",
    txHash:
      "bd48a2c51fe607e23939e097fcf22c24e4aa5f54d223871d76c09c9d90a08982",
    category: "lifecycle",
  },
  {
    id: "m1-claim",
    step: "Winning payout claimed",
    action: "prediction-market::claim (0% protocol fee)",
    outcome: "Full pari-mutuel payout transferred from escrow to winner",
    txHash:
      "85c3e9b7706bb03a86498f6be3cdec5eb31e8a4173a65a820a5b4ffad9bf28f4",
    category: "lifecycle",
  },
  {
    id: "m2-create",
    step: "Market #2 live (XLM 14d)",
    action: "prediction-market::create_market (XLM)",
    outcome: "Active two-sided binary market seeded on V3 Testnet",
    txHash:
      "c704bd3a6ba6ec73c4867e65b8563639e1427ca6af5f6e4214b2ce7845f1193f",
    category: "market",
  },
  {
    id: "m3-create",
    step: "Market #3 live (ETH 14d)",
    action: "prediction-market::create_market (ETH)",
    outcome: "Active two-sided binary market seeded on V3 Testnet",
    txHash:
      "fad379539ffcff8cb650852673323f9013c2565de3d7112cf0767678011435d3",
    category: "market",
  },
  {
    id: "m4-create",
    step: "Market #4 live (BTC 14d)",
    action: "prediction-market::create_market (BTC)",
    outcome: "Active two-sided binary market seeded on V3 Testnet",
    txHash:
      "630c8f39228932533b0559fe203f1e15119d4d7e393474b8658399488acfd25d",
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
