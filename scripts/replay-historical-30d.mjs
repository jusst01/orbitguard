#!/usr/bin/env node
/**
 * Bellmark V3 — 30-Day Empirical Multi-Venue Oracle Replay
 *
 * Fetches public hourly OHLCV close prices for XLM, BTC, and ETH over the past
 * 30 days from three independent spot exchanges (Kraken, Coinbase, Bitstamp) —
 * zero API keys required — and replays every aligned hourly tick through an
 * exact BigInt replica of `oracle-guard` V3's 4-invariant circuit breaker and
 * outlier-pruning quorum logic.
 *
 * Also executes an adversarial single-venue +15% spoof stress test across every
 * 3-venue tick to measure how often 3-feed outlier pruning preserves liveness
 * vs. a 2-feed quorum halting cleanly with Error #5 (OracleDeviationExceeded).
 *
 * Usage:
 *   node scripts/replay-historical-30d.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const ASSETS = ["XLM", "BTC", "ETH"];
const DAYS = 30;
const HOUR_SECS = 3600;
const MAX_DEVIATION_BPS = 200;
const MAX_JUMP_BPS = 1000;
const MIN_QUORUM = 2;

const KRAKEN_PAIR = { XLM: "XXLMZUSD", BTC: "XXBTZUSD", ETH: "XETHZUSD" };
const BITSTAMP_PAIR = { XLM: "xlmusd", BTC: "btcusd", ETH: "ethusd" };

function toPrice8(raw) {
  const s = typeof raw === "string" ? raw : String(raw);
  if (!/^\d+(?:\.\d+)?$/.test(s)) {
    const n = Number(raw);
    if (!Number.isFinite(n) || n <= 0) return null;
    return BigInt(Math.round(n * 1e8));
  }
  const [whole, frac = ""] = s.split(".");
  const padded = frac.padEnd(9, "0");
  return BigInt(whole + padded.slice(0, 8)) + (padded[8] >= "5" ? 1n : 0n);
}

function floorHour(tsSec) {
  return Math.floor(tsSec / HOUR_SECS) * HOUR_SECS;
}

function calcBps(diff, base) {
  if (diff <= 0n) return 0;
  if (base <= 0n) return 0xffffffff;
  const v = (diff * 10000n) / base;
  return v > 0xffffffffn ? 0xffffffff : Number(v);
}

function absDiff(a, b) {
  return a >= b ? a - b : b - a;
}

function sortedMedian(sorted) {
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return sorted[mid - 1] + (sorted[mid] - sorted[mid - 1]) / 2n;
}

/**
 * Exact BigInt replica of contracts/oracle-guard/src/lib.rs evaluate_at()
 */
function evaluateGuard(prices8, lastAcceptedPrice) {
  if (prices8.length < MIN_QUORUM) {
    return { healthy: false, errorCode: 4, spreadBps: 0, prunedCount: 0, median: 0n };
  }
  const sorted = [...prices8].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const rawMin = sorted[0];
  const rawMax = sorted[sorted.length - 1];
  const rawMedian = sortedMedian(sorted);

  let median = rawMedian;
  let spreadBps = 0;
  let prunedCount = 0;

  if (sorted.length >= 3) {
    const inliers = sorted.filter(
      (p) => calcBps(absDiff(p, rawMedian), rawMedian) <= MAX_DEVIATION_BPS
    );
    prunedCount = sorted.length - inliers.length;
    if (inliers.length < MIN_QUORUM) {
      return {
        healthy: false,
        errorCode: 5,
        spreadBps: calcBps(rawMax - rawMin, rawMedian),
        prunedCount,
        median: rawMedian,
      };
    }
    const inMin = inliers[0];
    const inMax = inliers[inliers.length - 1];
    median = sortedMedian(inliers);
    spreadBps = calcBps(inMax - inMin, median);
  } else {
    spreadBps = calcBps(rawMax - rawMin, rawMedian);
  }

  if (spreadBps > MAX_DEVIATION_BPS) {
    return { healthy: false, errorCode: 5, spreadBps, prunedCount, median };
  }

  let jumpBps = 0;
  if (lastAcceptedPrice !== null && lastAcceptedPrice > 0n) {
    jumpBps = calcBps(absDiff(median, lastAcceptedPrice), lastAcceptedPrice);
    if (jumpBps > MAX_JUMP_BPS) {
      return { healthy: false, errorCode: 6, spreadBps, prunedCount, median, jumpBps };
    }
  }

  return { healthy: true, errorCode: 0, spreadBps, prunedCount, median, jumpBps };
}

function percentile(sortedNums, p) {
  if (sortedNums.length === 0) return 0;
  const idx = Math.min(
    sortedNums.length - 1,
    Math.max(0, Math.ceil((p / 100) * sortedNums.length) - 1)
  );
  return sortedNums[idx];
}

async function fetchJson(url, timeoutMs = 12000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        Accept: "application/json",
        "User-Agent": "Bellmark-Oracle-Replay/3.0",
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchKraken(asset, sinceSec) {
  const pair = KRAKEN_PAIR[asset];
  const data = await fetchJson(
    `https://api.kraken.com/0/public/OHLC?pair=${pair}&interval=60&since=${sinceSec}`
  );
  const rows = data?.result?.[pair] ?? [];
  const map = new Map();
  for (const r of rows) {
    const ts = floorHour(Number(r[0]));
    const close = toPrice8(r[4]);
    if (ts >= sinceSec && close && close > 0n) map.set(ts, close);
  }
  return map;
}

async function fetchCoinbase(asset, startSec, endSec) {
  const map = new Map();
  const chunkSecs = 250 * HOUR_SECS; // Coinbase caps at 300 candles/request
  for (let s = startSec; s < endSec; s += chunkSecs) {
    const e = Math.min(endSec, s + chunkSecs);
    const url =
      `https://api.exchange.coinbase.com/products/${asset}-USD/candles` +
      `?granularity=3600&start=${new Date(s * 1000).toISOString()}&end=${new Date(e * 1000).toISOString()}`;
    const rows = await fetchJson(url);
    if (Array.isArray(rows)) {
      for (const r of rows) {
        const ts = floorHour(Number(r[0]));
        const close = toPrice8(r[4]); // [time, low, high, open, close, volume]
        if (ts >= startSec && ts <= endSec && close && close > 0n) {
          map.set(ts, close);
        }
      }
    }
  }
  return map;
}

async function fetchBitstamp(asset, startSec) {
  const pair = BITSTAMP_PAIR[asset];
  const data = await fetchJson(
    `https://www.bitstamp.net/api/v2/ohlc/${pair}/?step=3600&limit=720`
  );
  const rows = data?.data?.ohlc ?? [];
  const map = new Map();
  for (const r of rows) {
    const ts = floorHour(Number(r.timestamp));
    const close = toPrice8(r.close);
    if (ts >= startSec && close && close > 0n) map.set(ts, close);
  }
  return map;
}

async function replayAsset(asset, startSec, endSec) {
  const [krakenRes, coinbaseRes, bitstampRes] = await Promise.allSettled([
    fetchKraken(asset, startSec),
    fetchCoinbase(asset, startSec, endSec),
    fetchBitstamp(asset, startSec),
  ]);

  const kraken = krakenRes.status === "fulfilled" ? krakenRes.value : new Map();
  const coinbase = coinbaseRes.status === "fulfilled" ? coinbaseRes.value : new Map();
  const bitstamp = bitstampRes.status === "fulfilled" ? bitstampRes.value : new Map();

  if (krakenRes.status === "rejected") console.warn(`[warn] Kraken ${asset}: ${krakenRes.reason.message}`);
  if (coinbaseRes.status === "rejected") console.warn(`[warn] Coinbase ${asset}: ${coinbaseRes.reason.message}`);
  if (bitstampRes.status === "rejected") console.warn(`[warn] Bitstamp ${asset}: ${bitstampRes.reason.message}`);

  const allTs = [...new Set([...kraken.keys(), ...coinbase.keys(), ...bitstamp.keys()])].sort(
    (a, b) => a - b
  );

  const spreads = [];
  let alignedTicks = 0;
  let threeVenueTicks = 0;
  let twoVenueTicks = 0;
  let naturalOutliersPruned = 0;
  let naturalCircuitHalts = 0;
  let maxJumpBps = 0;
  let lastAccepted = null;

  // Adversarial single-venue +15% spoof stress test across all 3-venue ticks
  let spoofTests = 0;
  let spoof3FeedPrunedHealthy = 0;
  let spoof3FeedHalted = 0;
  let spoof2FeedHalted = 0;

  let firstTs = null;
  let lastTs = null;

  for (const ts of allTs) {
    const prices = [];
    if (kraken.has(ts)) prices.push(kraken.get(ts));
    if (coinbase.has(ts)) prices.push(coinbase.get(ts));
    if (bitstamp.has(ts)) prices.push(bitstamp.get(ts));
    if (prices.length < 2) continue;

    if (firstTs === null) firstTs = ts;
    lastTs = ts;
    alignedTicks++;
    if (prices.length === 3) threeVenueTicks++;
    else twoVenueTicks++;

    const res = evaluateGuard(prices, lastAccepted);
    spreads.push(res.spreadBps);
    if (res.prunedCount > 0) naturalOutliersPruned++;
    if (!res.healthy) naturalCircuitHalts++;
    if (res.jumpBps && res.jumpBps > maxJumpBps) maxJumpBps = res.jumpBps;
    if (res.healthy) lastAccepted = res.median;

    if (prices.length === 3) {
      spoofTests++;
      const spoofed3 = [prices[0], prices[1], (prices[2] * 115n) / 100n];
      const s3 = evaluateGuard(spoofed3, null);
      if (s3.healthy && s3.prunedCount >= 1) spoof3FeedPrunedHealthy++;
      else if (!s3.healthy) spoof3FeedHalted++;

      const spoofed2 = [prices[0], (prices[1] * 115n) / 100n];
      const s2 = evaluateGuard(spoofed2, null);
      if (!s2.healthy && s2.errorCode === 5) spoof2FeedHalted++;
    }
  }

  const sortedSpreads = [...spreads].sort((a, b) => a - b);

  return {
    asset,
    windowStartUtc: firstTs ? new Date(firstTs * 1000).toISOString() : null,
    windowEndUtc: lastTs ? new Date(lastTs * 1000).toISOString() : null,
    venueCandleCounts: {
      kraken: kraken.size,
      coinbase: coinbase.size,
      bitstamp: bitstamp.size,
    },
    alignedTicks,
    threeVenueTicks,
    twoVenueTicks,
    spreadDistributionBps: {
      median: percentile(sortedSpreads, 50),
      p95: percentile(sortedSpreads, 95),
      p99: percentile(sortedSpreads, 99),
      max: sortedSpreads.length > 0 ? sortedSpreads[sortedSpreads.length - 1] : 0,
    },
    maxJumpBps,
    naturalOutliersPruned,
    naturalCircuitHalts,
    adversarialSpoofPlus15Pct: {
      ticksTested: spoofTests,
      threeFeedPrunedAndHealthy: spoof3FeedPrunedHealthy,
      threeFeedCircuitHalted: spoof3FeedHalted,
      twoFeedError5Halted: spoof2FeedHalted,
    },
  };
}

async function main() {
  const nowSec = floorHour(Math.floor(Date.now() / 1000));
  const startSec = nowSec - DAYS * 24 * HOUR_SECS;

  console.log(
    `[replay] Replaying ${DAYS}d hourly spot candles (${new Date(startSec * 1000).toISOString()} -> ${new Date(nowSec * 1000).toISOString()}) across Kraken, Coinbase, Bitstamp…`
  );

  const assets = [];
  for (const asset of ASSETS) {
    const summary = await replayAsset(asset, startSec, nowSec);
    assets.push(summary);
    console.log(
      `[${asset}] aligned=${summary.alignedTicks} (3-venue=${summary.threeVenueTicks}) | spread med/p95/p99/max=${summary.spreadDistributionBps.median}/${summary.spreadDistributionBps.p95}/${summary.spreadDistributionBps.p99}/${summary.spreadDistributionBps.max} bps | maxJump=${summary.maxJumpBps} bps | naturalPruned=${summary.naturalOutliersPruned} halts=${summary.naturalCircuitHalts} | +15% spoof: 3-feed pruned=${summary.adversarialSpoofPlus15Pct.threeFeedPrunedAndHealthy}/${summary.adversarialSpoofPlus15Pct.ticksTested}, 2-feed halted#5=${summary.adversarialSpoofPlus15Pct.twoFeedError5Halted}/${summary.adversarialSpoofPlus15Pct.ticksTested}`
    );
  }

  const totalAlignedTicks = assets.reduce((acc, a) => acc + a.alignedTicks, 0);
  const totalThreeVenueTicks = assets.reduce((acc, a) => acc + a.threeVenueTicks, 0);
  const totalNaturalOutliersPruned = assets.reduce((acc, a) => acc + a.naturalOutliersPruned, 0);
  const totalNaturalCircuitHalts = assets.reduce((acc, a) => acc + a.naturalCircuitHalts, 0);
  const totalSpoofTicks = assets.reduce((acc, a) => acc + a.adversarialSpoofPlus15Pct.ticksTested, 0);
  const totalSpoof3Pruned = assets.reduce(
    (acc, a) => acc + a.adversarialSpoofPlus15Pct.threeFeedPrunedAndHealthy,
    0
  );
  const totalSpoof2Halted = assets.reduce(
    (acc, a) => acc + a.adversarialSpoofPlus15Pct.twoFeedError5Halted,
    0
  );

  if (totalAlignedTicks === 0) {
    throw new Error("Zero aligned multi-venue ticks retrieved — refusing to emit empty report");
  }

  const report = {
    schemaVersion: 1,
    generatedAtUtc: new Date().toISOString(),
    reproduceCommand: "node scripts/replay-historical-30d.mjs",
    windowDays: DAYS,
    candleIntervalSecs: HOUR_SECS,
    venues: ["Kraken", "Coinbase", "Bitstamp"],
    guardPolicy: {
      minQuorum: MIN_QUORUM,
      maxDeviationBps: MAX_DEVIATION_BPS,
      maxJumpBps: MAX_JUMP_BPS,
      targetDecimals: 8,
    },
    totals: {
      alignedTicks: totalAlignedTicks,
      threeVenueTicks: totalThreeVenueTicks,
      naturalOutliersPruned: totalNaturalOutliersPruned,
      naturalCircuitHalts: totalNaturalCircuitHalts,
      adversarialSpoofTicksTested: totalSpoofTicks,
      adversarialSpoof3FeedPrunedHealthy: totalSpoof3Pruned,
      adversarialSpoof2FeedHaltedError5: totalSpoof2Halted,
    },
    assets,
  };

  const outPaths = [
    path.join(ROOT, "evidence/replay-report.json"),
    path.join(ROOT, "web/src/data/replay-report.json"),
  ];
  for (const outPath of outPaths) {
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + "\n");
    console.log(`[wrote] ${path.relative(ROOT, outPath)}`);
  }
}

main().catch((err) => {
  console.error("[FATAL]", err);
  process.exit(1);
});
