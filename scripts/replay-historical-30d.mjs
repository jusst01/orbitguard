#!/usr/bin/env node
/**
 * BM-2612-001 Slice B — 30-day historical replay of the oracle-guard
 * 4-invariant logic against public OHLCV candles (no paid API key).
 *
 * Venues (primary): Kraken + Coinbase + Bitstamp, hourly candles, 30 days,
 * XLM/BTC/ETH vs USD. Fallbacks (only if a primary venue fails outright):
 * Binance (USDT) then CryptoCompare (USD); the venue actually used and the
 * exact error of every failed attempt are recorded in the report.
 *
 * Guard logic is a faithful off-chain replica of
 * contracts/oracle-guard/src/lib.rs `evaluate()` (V2 @ 23f9e1d, the code in
 * this repo; Slice A V3 not yet landed):
 *   - freshness: valid price, ts <= ledger + 60s future-skew,
 *     age <= max_staleness_secs (900s)                -> else not fresh
 *   - quorum: fresh_count >= min_quorum (2)           -> else error #4
 *   - outlier pruning (>=3 fresh): inliers within max_deviation_bps (200)
 *     of the raw median; if inliers >= quorum, median/min/max/spread are
 *     recomputed over inliers only (outliers pruned); else error #5
 *   - spread: (max-min)*10000/median <= 200 bps       -> else error #5
 *   - jump: if last accepted price is within the staleness window,
 *     |median-last|*10000/last <= max_jump_bps (1000) -> else error #6
 *   - calc_bps floors (integer division); even-count median is a+(b-a)/2;
 *     prices normalized to 8 decimals (TARGET_DECIMALS) as BigInt.
 * Replay models the get_guarded_price path: LastAccepted updates only on a
 * healthy tick. (inspect_feeds does not update it on-chain.)
 *
 * Candle convention: a venue feed reading for hour bucket B carries the
 * candle close price with timestamp B+3600 (close time); the guard is
 * evaluated at ledger time B+3600. A missing candle leaves the venue's last
 * close in place, so its age grows past 900s and it goes stale — exactly
 * how a silent feed behaves on-chain. Hourly granularity is the finest at
 * which all three venues serve a full 30 days (Kraken OHLC caps at 720
 * candles). Consequence, reported honestly: at hourly cadence the jump
 * guard never arms in the main replay (last accepted is 3600s old, outside
 * the 900s window — by contract design). The deterministic fault suite
 * therefore re-evaluates real base prices at 60s cadence to exercise the
 * jump/stale/quorum paths.
 *
 * Reproduce: node scripts/replay-historical-30d.mjs
 * Output:    evidence/replay-report.json
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const OUT_PATH = path.join(ROOT, "evidence", "replay-report.json");

const ASSETS = ["XLM", "BTC", "ETH"];
const DAYS = 30;
const BUCKET_SECS = 3600;
const SEED = 2612001; // deterministic fault injection

// Guard config: deployments/testnet.json oracleGuard (V2 live) + lib.rs consts.
export const GUARD = {
  minQuorum: 2,
  maxStalenessSecs: 900,
  maxDeviationBps: 200,
  maxJumpBps: 1000,
  maxFutureSkewSecs: 60, // MAX_FUTURE_SKEW_SECS in lib.rs
  targetDecimals: 8, // TARGET_DECIMALS in lib.rs
};

// ---------- deterministic RNG (mulberry32) ----------
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- price parsing: decimal string -> BigInt at 8dp (round half up) ----------
export function toPrice8(value) {
  const s = typeof value === "number" ? String(value) : value;
  if (typeof s !== "string" || !/^\d+(?:\.\d+)?$/.test(s)) return null;
  const [whole, fraction = ""] = s.split(".");
  const digits = fraction.padEnd(9, "0");
  const v = BigInt(whole + digits.slice(0, 8)) + (digits[8] >= "5" ? 1n : 0n);
  return v > 0n ? v : null;
}

// ---------- faithful replica of oracle-guard evaluate() ----------
export function calcBps(diff, base) {
  // lib.rs calc_bps: floor(diff * 10000 / base); overflow -> u32::MAX
  if (diff <= 0n) return 0;
  if (base <= 0n) return 4294967295;
  const v = (diff * 10000n) / base;
  return v > 4294967295n ? 4294967295 : Number(v);
}

function sortedMedian(sorted) {
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  const a = sorted[mid - 1], b = sorted[mid];
  return a + (b - a) / 2n; // lib.rs sorted_median (BigInt div truncates; b>=a)
}

/**
 * feeds: [{venue, price8: BigInt|null, ts: number|null}]
 * lastAccepted: {price8, ts} | null
 * Returns snapshot mirroring GuardSnapshot + pruned venue names (V2 contract
 * does not expose is_outlier; the replica derives it from the inlier set).
 */
export function evaluateGuard(feeds, ledgerTs, lastAccepted, cfg = GUARD) {
  const readings = feeds.map((f) => {
    const valid = typeof f.price8 === "bigint" && f.price8 > 0n && Number.isSafeInteger(f.ts);
    const notFarFuture = valid && f.ts <= ledgerTs + cfg.maxFutureSkewSecs;
    const ageSecs = valid ? Math.max(0, ledgerTs - f.ts) : ledgerTs;
    const isFresh = valid && notFarFuture && ageSecs <= cfg.maxStalenessSecs;
    return { venue: f.venue, price8: valid ? f.price8 : 0n, ts: valid ? f.ts : 0, ageSecs, isFresh, isValid: valid };
  });
  const fresh = readings.filter((r) => r.isFresh);
  const freshCount = fresh.length;
  const base = { freshCount, totalFeeds: feeds.length, readings, pruned: [] };
  if (freshCount < cfg.minQuorum || freshCount === 0) {
    return { ...base, healthy: false, errorCode: 4, medianPrice8: 0n, spreadBps: 0, rawSpreadBps: null, effectiveCount: freshCount };
  }
  const sorted = fresh.map((r) => r.price8).sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));
  const rawMin = sorted[0], rawMax = sorted[sorted.length - 1];
  const rawMedian = sortedMedian(sorted);
  const rawSpreadBps = calcBps(rawMax - rawMin, rawMedian);

  let median, min, max, spreadBps, effectiveCount, pruned = [];
  if (freshCount >= 3) {
    const inliers = fresh.filter((r) => {
      const dist = r.price8 >= rawMedian ? r.price8 - rawMedian : rawMedian - r.price8;
      return calcBps(dist, rawMedian) <= cfg.maxDeviationBps;
    });
    if (inliers.length >= cfg.minQuorum) {
      const inSorted = inliers.map((r) => r.price8).sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));
      min = inSorted[0]; max = inSorted[inSorted.length - 1];
      median = sortedMedian(inSorted);
      spreadBps = calcBps(max - min, median);
      effectiveCount = inliers.length;
      const inlierVenues = new Set(inliers.map((r) => r.venue));
      pruned = fresh.filter((r) => !inlierVenues.has(r.venue)).map((r) => r.venue);
    } else {
      return { ...base, healthy: false, errorCode: 5, medianPrice8: rawMedian, spreadBps: rawSpreadBps, rawSpreadBps, effectiveCount: freshCount };
    }
  } else {
    median = rawMedian; min = rawMin; max = rawMax;
    spreadBps = rawSpreadBps; effectiveCount = freshCount;
  }
  if (spreadBps > cfg.maxDeviationBps) {
    return { ...base, healthy: false, errorCode: 5, medianPrice8: median, spreadBps, rawSpreadBps, effectiveCount, pruned };
  }
  if (cfg.maxJumpBps > 0 && lastAccepted && lastAccepted.price8 > 0n) {
    const sinceLast = Math.max(0, ledgerTs - lastAccepted.ts);
    if (sinceLast <= cfg.maxStalenessSecs) {
      const diff = median >= lastAccepted.price8 ? median - lastAccepted.price8 : lastAccepted.price8 - median;
      const jumpBps = calcBps(diff, lastAccepted.price8);
      if (jumpBps > cfg.maxJumpBps) {
        return { ...base, healthy: false, errorCode: 6, medianPrice8: median, spreadBps, rawSpreadBps, effectiveCount, pruned, jumpBps };
      }
    }
  }
  return { ...base, healthy: true, errorCode: 0, medianPrice8: median, spreadBps, rawSpreadBps, effectiveCount, pruned };
}

// ---------- venue fetching (public endpoints, no API key) ----------
const KRAKEN_PAIR = { XLM: "XXLMZUSD", BTC: "XXBTZUSD", ETH: "XETHZUSD" };
const BITSTAMP_PAIR = { XLM: "xlmusd", BTC: "btcusd", ETH: "ethusd" };

async function fetchJson(url, timeoutMs = 20000) {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: { Accept: "application/json", "User-Agent": "Bellmark-Replay/1.0 (BM-2612-001)" },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText} for ${url}`);
  return res.json();
}

async function withRetry(label, fn, attempts = 3) {
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    try { return await fn(); } catch (err) {
      lastErr = err;
      if (i < attempts - 1) await new Promise((r) => setTimeout(r, 1000 * (i + 1)));
    }
  }
  throw new Error(`${label}: ${lastErr?.message ?? lastErr}`);
}

// Each fetcher returns Map<bucketStartSec, {open,high,low,close} price8 BigInt>
async function fetchKraken(asset) {
  const pair = KRAKEN_PAIR[asset];
  const data = await withRetry(`kraken ${asset}`, () =>
    fetchJson(`https://api.kraken.com/0/public/OHLC?pair=${pair}&interval=60`));
  if (data.error?.length) throw new Error(`kraken ${asset}: API error ${JSON.stringify(data.error)}`);
  const rows = data.result?.[pair];
  if (!Array.isArray(rows) || rows.length === 0) throw new Error(`kraken ${asset}: empty OHLC result`);
  const map = new Map();
  for (const [t, o, h, l, c] of rows) {
    const close = toPrice8(c);
    if (close) map.set(t, { open: toPrice8(o), high: toPrice8(h), low: toPrice8(l), close });
  }
  return map;
}

async function fetchCoinbase(asset, startSec, endSec) {
  const map = new Map();
  const chunkSecs = 240 * BUCKET_SECS; // <=300 candles per request
  for (let s = startSec; s < endSec; s += chunkSecs) {
    const e = Math.min(s + chunkSecs, endSec);
    const url = `https://api.exchange.coinbase.com/products/${asset}-USD/candles?granularity=3600` +
      `&start=${new Date(s * 1000).toISOString()}&end=${new Date(e * 1000).toISOString()}`;
    const rows = await withRetry(`coinbase ${asset}`, () => fetchJson(url));
    if (!Array.isArray(rows)) throw new Error(`coinbase ${asset}: unexpected payload ${JSON.stringify(rows).slice(0, 200)}`);
    for (const [t, low, high, open, close] of rows) {
      const c = toPrice8(close);
      if (c) map.set(t, { open: toPrice8(open), high: toPrice8(high), low: toPrice8(low), close: c });
    }
  }
  if (map.size === 0) throw new Error(`coinbase ${asset}: empty candles result`);
  return map;
}

async function fetchBitstamp(asset) {
  const pair = BITSTAMP_PAIR[asset];
  const data = await withRetry(`bitstamp ${asset}`, () =>
    fetchJson(`https://www.bitstamp.net/api/v2/ohlc/${pair}/?step=3600&limit=1000`));
  const rows = data?.data?.ohlc;
  if (!Array.isArray(rows) || rows.length === 0) throw new Error(`bitstamp ${asset}: empty ohlc result`);
  const map = new Map();
  for (const r of rows) {
    const close = toPrice8(r.close);
    if (close) map.set(Number(r.timestamp), { open: toPrice8(r.open), high: toPrice8(r.high), low: toPrice8(r.low), close });
  }
  return map;
}

// Fallbacks — only used if a primary venue fails outright for an asset.
async function fetchBinance(asset) {
  const rows = await withRetry(`binance ${asset}`, () =>
    fetchJson(`https://api.binance.com/api/v3/klines?symbol=${asset}USDT&interval=1h&limit=720`));
  if (!Array.isArray(rows) || rows.length === 0) throw new Error(`binance ${asset}: empty klines`);
  const map = new Map();
  for (const [tMs, o, h, l, c] of rows) {
    const close = toPrice8(c);
    if (close) map.set(Math.floor(tMs / 1000), { open: toPrice8(o), high: toPrice8(h), low: toPrice8(l), close });
  }
  return map;
}

async function fetchCryptoCompare(asset) {
  const data = await withRetry(`cryptocompare ${asset}`, () =>
    fetchJson(`https://min-api.cryptocompare.com/data/v2/histohour?fsym=${asset}&tsym=USD&limit=720`));
  const rows = data?.Data?.Data;
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new Error(`cryptocompare ${asset}: ${data?.Message ?? "empty histohour result"}`);
  }
  const map = new Map();
  for (const r of rows) {
    const close = toPrice8(r.close);
    if (close) map.set(r.time, { open: toPrice8(r.open), high: toPrice8(r.high), low: toPrice8(r.low), close });
  }
  return map;
}

const PRIMARY = [
  { venue: "kraken", quote: "USD", fetch: (a) => fetchKraken(a) },
  { venue: "coinbase", quote: "USD", fetch: (a, s, e) => fetchCoinbase(a, s, e) },
  { venue: "bitstamp", quote: "USD", fetch: (a) => fetchBitstamp(a) },
];
const FALLBACKS = [
  { venue: "binance", quote: "USDT", fetch: (a) => fetchBinance(a) },
  { venue: "cryptocompare", quote: "USD", fetch: (a) => fetchCryptoCompare(a) },
];

// ---------- stats helpers ----------
function percentile(sortedNums, p) {
  if (sortedNums.length === 0) return null;
  const idx = Math.min(sortedNums.length - 1, Math.ceil((p / 100) * sortedNums.length) - 1);
  return sortedNums[Math.max(0, idx)];
}
function distribution(nums) {
  if (nums.length === 0) return { count: 0, median: null, p95: null, p99: null, max: null };
  const s = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  const median = s.length % 2 === 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  return { count: s.length, median, p95: percentile(s, 95), p99: percentile(s, 99), max: s[s.length - 1] };
}

// ---------- replay ----------
function buildTicks(venueCandles, startSec, endSec) {
  // venueCandles: [{venue, candles: Map}] -> per-bucket feed readings with
  // last-known close carried forward (age grows when a candle is missing).
  const last = new Map(); // venue -> {price8, ts, candle}
  const ticks = [];
  for (let b = startSec; b < endSec; b += BUCKET_SECS) {
    const feeds = venueCandles.map(({ venue, candles }) => {
      const candle = candles.get(b);
      if (candle) last.set(venue, { price8: candle.close, ts: b + BUCKET_SECS, candle });
      const l = last.get(venue);
      return { venue, price8: l?.price8 ?? null, ts: l?.ts ?? null, candle: candle ?? null };
    });
    ticks.push({ bucketStart: b, ledgerTs: b + BUCKET_SECS, feeds });
  }
  return ticks;
}

function runReplay(ticks, transformFeeds = null) {
  let lastAccepted = null;
  const out = {
    ticksEvaluated: 0, healthyTicks: 0, haltedTicks: 0,
    haltedByError: { "4": 0, "5": 0, "6": 0 },
    ticksWithPruning: 0, prunedFeedCount: 0,
    rawSpreadsBps: [], effectiveSpreadsBps: [],
    healthyMedians: [], // {bucketStart, medianPrice8} for fault-suite bases
  };
  for (const tick of ticks) {
    const feeds = transformFeeds ? transformFeeds(tick) : tick.feeds;
    const snap = evaluateGuard(feeds, tick.ledgerTs, lastAccepted);
    out.ticksEvaluated++;
    if (snap.rawSpreadBps !== null) out.rawSpreadsBps.push(snap.rawSpreadBps);
    if (snap.pruned.length > 0) { out.ticksWithPruning++; out.prunedFeedCount += snap.pruned.length; }
    if (snap.healthy) {
      out.healthyTicks++;
      out.effectiveSpreadsBps.push(snap.spreadBps);
      out.healthyMedians.push({ bucketStart: tick.bucketStart, medianPrice8: snap.medianPrice8 });
      lastAccepted = { price8: snap.medianPrice8, ts: tick.ledgerTs };
    } else {
      out.haltedTicks++;
      out.haltedByError[String(snap.errorCode)] = (out.haltedByError[String(snap.errorCode)] ?? 0) + 1;
    }
  }
  return out;
}

// Seeded single-venue fault + real-wick injection over the same ticks.
function runInjectedReplay(ticks, rng) {
  const stats = { faultInjected: 0, faultPrunedHealthy: 0, faultHalted: 0, faultPassedUnpruned: 0,
    wickInjected: 0, wickPrunedHealthy: 0, wickHalted: 0, wickPassedUnpruned: 0 };
  let lastAccepted = null;
  for (const tick of ticks) {
    const freshFeeds = tick.feeds.filter((f) => f.candle);
    let feeds = tick.feeds;
    let kind = null;
    if (freshFeeds.length === 3) {
      const roll = rng();
      if (roll < 0.03) {
        // single-venue fault: +/-500..1200 bps on one venue's close
        const idx = Math.floor(rng() * 3);
        const bps = 500 + Math.floor(rng() * 701);
        const sign = rng() < 0.5 ? -1n : 1n;
        feeds = tick.feeds.map((f, i) => i === idx
          ? { ...f, price8: f.price8 + sign * (f.price8 * BigInt(bps)) / 10000n }
          : f);
        kind = "fault"; stats.faultInjected++;
      } else if (roll < 0.05) {
        // wick: replace one venue's close with its real candle high or low
        const idx = Math.floor(rng() * 3);
        const useHigh = rng() < 0.5;
        const wickPrice = useHigh ? tick.feeds[idx].candle.high : tick.feeds[idx].candle.low;
        if (wickPrice) {
          feeds = tick.feeds.map((f, i) => i === idx ? { ...f, price8: wickPrice } : f);
          kind = "wick"; stats.wickInjected++;
        }
      }
    }
    const snap = evaluateGuard(feeds, tick.ledgerTs, lastAccepted);
    if (kind) {
      const pruned = snap.pruned.length > 0;
      if (snap.healthy && pruned) stats[`${kind}PrunedHealthy`]++;
      else if (snap.healthy) stats[`${kind}PassedUnpruned`]++;
      else stats[`${kind}Halted`]++;
    }
    if (snap.healthy) lastAccepted = { price8: snap.medianPrice8, ts: tick.ledgerTs };
  }
  return stats;
}

// Deterministic fault suite at 60s cadence on real base prices — exercises
// jump (#6), stale/quorum (#4), 2-feed spread (#5) paths that hourly
// cadence cannot arm. Outcomes are measured, expectations recorded.
function runFaultSuite(asset, healthyMedians) {
  const bases = healthyMedians.filter((_, i) => i % 72 === 0).slice(0, 10);
  const T = 1_800_000_000; // fixed synthetic ledger time
  const shift = (p, bps) => p + (p * BigInt(bps)) / 10000n;
  const scenarios = [
    { name: "flash-divergence-all-venues +1500bps (jump)", expected: "halt #6",
      make: (p) => ({ feeds: ["kraken", "coinbase", "bitstamp"].map((v) => ({ venue: v, price8: shift(p, 1500), ts: T })),
                      last: { price8: p, ts: T - 60 } }) },
    { name: "flash-divergence-all-venues -1500bps (jump)", expected: "halt #6",
      make: (p) => ({ feeds: ["kraken", "coinbase", "bitstamp"].map((v) => ({ venue: v, price8: shift(p, -1500), ts: T })),
                      last: { price8: p, ts: T - 60 } }) },
    { name: "single-venue spoof +800bps (prune)", expected: "healthy, 1 pruned",
      make: (p) => ({ feeds: [{ venue: "kraken", price8: shift(p, 800), ts: T },
                              { venue: "coinbase", price8: p, ts: T },
                              { venue: "bitstamp", price8: p, ts: T }],
                      last: { price8: p, ts: T - 60 } }) },
    { name: "two-venue collusion +800bps (within jump cap)", expected: "measured (see note)",
      make: (p) => ({ feeds: [{ venue: "kraken", price8: shift(p, 800), ts: T },
                              { venue: "coinbase", price8: shift(p, 800), ts: T },
                              { venue: "bitstamp", price8: p, ts: T }],
                      last: { price8: p, ts: T - 60 } }) },
    { name: "two-venue collusion +1500bps (jump cap)", expected: "halt #6",
      make: (p) => ({ feeds: [{ venue: "kraken", price8: shift(p, 1500), ts: T },
                              { venue: "coinbase", price8: shift(p, 1500), ts: T },
                              { venue: "bitstamp", price8: p, ts: T }],
                      last: { price8: p, ts: T - 60 } }) },
    { name: "one venue stale 3600s, two fresh", expected: "healthy (quorum 2/3)",
      make: (p) => ({ feeds: [{ venue: "kraken", price8: p, ts: T - 3600 },
                              { venue: "coinbase", price8: p, ts: T },
                              { venue: "bitstamp", price8: p, ts: T }],
                      last: { price8: p, ts: T - 60 } }) },
    { name: "two venues stale 3600s (quorum break)", expected: "halt #4",
      make: (p) => ({ feeds: [{ venue: "kraken", price8: p, ts: T - 3600 },
                              { venue: "coinbase", price8: p, ts: T - 3600 },
                              { venue: "bitstamp", price8: p, ts: T }],
                      last: { price8: p, ts: T - 60 } }) },
    { name: "one venue future-skew +3600s, two fresh", expected: "healthy (skewed feed not fresh)",
      make: (p) => ({ feeds: [{ venue: "kraken", price8: p, ts: T + 3600 },
                              { venue: "coinbase", price8: p, ts: T },
                              { venue: "bitstamp", price8: p, ts: T }],
                      last: { price8: p, ts: T - 60 } }) },
    { name: "two-feed spread blowout +/-300bps (no pruning at 2 feeds)", expected: "halt #5",
      make: (p) => ({ feeds: [{ venue: "kraken", price8: shift(p, 300), ts: T },
                              { venue: "coinbase", price8: shift(p, -300), ts: T }],
                      last: { price8: p, ts: T - 60 } }) },
    { name: "staleness boundary: age exactly 900s fresh, 901s stale (2 feeds)",
      expected: "900s healthy / 901s halt #4",
      make: (p) => ({ feeds: [{ venue: "kraken", price8: p, ts: T - 900 },
                              { venue: "coinbase", price8: p, ts: T - 900 }],
                      last: { price8: p, ts: T - 60 },
                      extra: () => evaluateGuard(
                        [{ venue: "kraken", price8: p, ts: T - 901 },
                         { venue: "coinbase", price8: p, ts: T - 901 }], T, { price8: p, ts: T - 60 }) }) },
  ];
  return scenarios.map((sc) => {
    const outcomes = {};
    for (const base of bases) {
      const { feeds, last, extra } = sc.make(base.medianPrice8);
      const snap = evaluateGuard(feeds, T, last);
      let key = snap.healthy
        ? `healthy(pruned=${snap.pruned.length},fresh=${snap.freshCount})`
        : `halt#${snap.errorCode}`;
      if (extra) {
        const s2 = extra();
        key += ` | 901s:${s2.healthy ? "healthy" : `halt#${s2.errorCode}`}`;
      }
      outcomes[key] = (outcomes[key] ?? 0) + 1;
    }
    return { asset, scenario: sc.name, expected: sc.expected, basesUsed: bases.length, outcomes };
  });
}

async function main() {
  const nowSec = Math.floor(Date.now() / 1000);
  const endSec = Math.floor(nowSec / BUCKET_SECS) * BUCKET_SECS; // last complete hour boundary
  const startSec = endSec - DAYS * 86400;
  const iso = (s) => new Date(s * 1000).toISOString();
  console.log(`[replay] window ${iso(startSec)} .. ${iso(endSec)} (${DAYS}d, hourly, ${DAYS * 24} buckets/asset)`);

  const report = {
    mandate: "BM-2612-001 Slice B",
    generatedAt: new Date().toISOString(),
    reproduce: "node scripts/replay-historical-30d.mjs",
    logicSource: "contracts/oracle-guard/src/lib.rs evaluate() @ 23f9e1d (V2 in-repo; Slice A V3 not yet landed) + deployments/testnet.json oracleGuard config",
    guardConfig: { ...GUARD },
    window: { startUtc: iso(startSec), endUtc: iso(endSec), days: DAYS, bucketSecs: BUCKET_SECS, bucketsPerAsset: DAYS * 24 },
    candleConvention: "feed reading = candle close @ bucketStart+3600; guard evaluated at bucketStart+3600; missing candle carries last close forward so age grows past 900s staleness",
    injectionSeed: SEED,
    assets: {},
    totals: {},
    notes: [],
  };

  const rng = mulberry32(SEED);
  const agg = { ticksEvaluated: 0, healthyTicks: 0, haltedTicks: 0, ticksWithPruning: 0, prunedFeedCount: 0,
    haltedByError: { "4": 0, "5": 0, "6": 0 }, rawSpreadsBps: [], effectiveSpreadsBps: [] };
  const faultSuiteAll = [];

  for (const asset of ASSETS) {
    const attempts = [];
    const venueCandles = [];
    for (const primary of PRIMARY) {
      try {
        const candles = await primary.fetch(asset, startSec, endSec);
        const inWindow = new Map([...candles].filter(([b]) => b >= startSec && b < endSec));
        attempts.push({ venue: primary.venue, quote: primary.quote, ok: true, candlesReturned: candles.size, candlesInWindow: inWindow.size });
        venueCandles.push({ venue: primary.venue, quote: primary.quote, candles: inWindow });
        console.log(`[replay] ${asset} ${primary.venue}: ${inWindow.size} candles in window`);
      } catch (err) {
        attempts.push({ venue: primary.venue, quote: primary.quote, ok: false, error: String(err?.message ?? err) });
        console.error(`[replay] ${asset} ${primary.venue} FAILED: ${err?.message ?? err}`);
      }
    }
    // Fallback only to restore 3-venue cross-check if a primary failed.
    for (const fb of FALLBACKS) {
      if (venueCandles.length >= 3) break;
      try {
        const candles = await fb.fetch(asset, startSec, endSec);
        const inWindow = new Map([...candles].filter(([b]) => b >= startSec && b < endSec));
        attempts.push({ venue: fb.venue, quote: fb.quote, ok: true, fallback: true, candlesReturned: candles.size, candlesInWindow: inWindow.size });
        venueCandles.push({ venue: fb.venue, quote: fb.quote, candles: inWindow });
        console.log(`[replay] ${asset} fallback ${fb.venue}: ${inWindow.size} candles in window`);
      } catch (err) {
        attempts.push({ venue: fb.venue, quote: fb.quote, ok: false, fallback: true, error: String(err?.message ?? err) });
        console.error(`[replay] ${asset} fallback ${fb.venue} FAILED: ${err?.message ?? err}`);
      }
    }
    if (venueCandles.length < 2) {
      throw new Error(`${asset}: fewer than 2 venues available (${venueCandles.length}); cannot replay quorum logic honestly`);
    }

    const ticks = buildTicks(venueCandles, startSec, endSec);
    const clean = runReplay(ticks);
    const injected = runInjectedReplay(ticks, rng);
    const faultSuite = runFaultSuite(asset, clean.healthyMedians);
    faultSuiteAll.push(...faultSuite);

    const coverage = {};
    for (const { venue, quote, candles } of venueCandles) {
      const buckets = [...candles.keys()].sort((a, b) => a - b);
      coverage[venue] = {
        quote, candlesInWindow: candles.size, expectedBuckets: DAYS * 24,
        missingBuckets: DAYS * 24 - candles.size,
        firstBucketUtc: buckets.length ? iso(buckets[0]) : null,
        lastBucketUtc: buckets.length ? iso(buckets[buckets.length - 1]) : null,
      };
    }
    report.assets[asset] = {
      venueAttempts: attempts,
      venuesUsed: venueCandles.map((v) => v.venue),
      coverage,
      cleanReplay: {
        ticksEvaluated: clean.ticksEvaluated,
        healthyTicks: clean.healthyTicks,
        haltedTicks: clean.haltedTicks,
        haltedByError: clean.haltedByError,
        ticksWithPruning: clean.ticksWithPruning,
        prunedFeedCount: clean.prunedFeedCount,
        anomalyTicks: clean.ticksWithPruning + clean.haltedTicks,
        rawSpreadBps: distribution(clean.rawSpreadsBps),
        effectiveSpreadBps: distribution(clean.effectiveSpreadsBps),
      },
      injectedReplay: injected,
    };
    agg.ticksEvaluated += clean.ticksEvaluated;
    agg.healthyTicks += clean.healthyTicks;
    agg.haltedTicks += clean.haltedTicks;
    agg.ticksWithPruning += clean.ticksWithPruning;
    agg.prunedFeedCount += clean.prunedFeedCount;
    for (const k of Object.keys(agg.haltedByError)) agg.haltedByError[k] += clean.haltedByError[k] ?? 0;
    agg.rawSpreadsBps.push(...clean.rawSpreadsBps);
    agg.effectiveSpreadsBps.push(...clean.effectiveSpreadsBps);
    console.log(`[replay] ${asset}: healthy=${clean.healthyTicks}/${clean.ticksEvaluated} halted=${clean.haltedTicks} prunedTicks=${clean.ticksWithPruning} rawSpread median/p95/p99/max=${JSON.stringify(distribution(clean.rawSpreadsBps))}`);
    console.log(`[replay] ${asset} injected: ${JSON.stringify(injected)}`);
  }

  report.totals = {
    ticksEvaluated: agg.ticksEvaluated,
    healthyTicks: agg.healthyTicks,
    haltedTicks: agg.haltedTicks,
    haltedByError: agg.haltedByError,
    ticksWithPruning: agg.ticksWithPruning,
    prunedFeedCount: agg.prunedFeedCount,
    anomalyTicks: agg.ticksWithPruning + agg.haltedTicks,
    rawSpreadBps: distribution(agg.rawSpreadsBps),
    effectiveSpreadBps: distribution(agg.effectiveSpreadsBps),
  };
  report.faultSuite = faultSuiteAll;
  report.notes = [
    "Hourly cadence: jump guard (#6) cannot arm in the main replay because last-accepted is 3600s old, outside the 900s staleness window (lib.rs evaluate jump block) — by contract design, measured not assumed. Jump paths are exercised in faultSuite at 60s cadence on real base prices.",
    "Two-venue collusion within the 1000bps jump cap: the honest feed is pruned as the outlier and the colluded median passes (see faultSuite) — inherent to 2-of-3 median+pruning; the jump cap bounds a single-step move to <=1000bps per accepted tick.",
    "Prices are venue candle closes normalized to 8 decimals (TARGET_DECIMALS); Coinbase returns JSON numbers, parsed via String(number) then exact decimal-string conversion.",
    "No paid API key used; all endpoints are public. Venue coverage shortfalls, if any, are reported per asset under coverage.missingBuckets — figures are as measured, not padded to 30 days.",
  ];

  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  fs.writeFileSync(OUT_PATH, JSON.stringify(report, null, 2) + "\n");
  console.log(`[replay] wrote ${path.relative(ROOT, OUT_PATH)}`);
  console.log(`[replay] totals: ${JSON.stringify(report.totals)}`);
}

const isDirectRun = Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  main().catch((err) => { console.error(`[replay] FATAL: ${err?.message ?? err}`); process.exit(1); });
}
