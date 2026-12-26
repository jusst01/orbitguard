#!/usr/bin/env node
/**
 * BM-2612-004 — extreme stress-replay for the oracle-guard 4-invariant logic.
 *
 * Deterministic synthetic crash/depeg-style price paths at 60s cadence,
 * evaluated with the exact evaluateGuard replica from
 * scripts/replay-historical-30d.mjs (spread <=200bps, jump <=1000bps,
 * staleness <=900s, quorum >=2, outlier pruning). No network, no TX.
 * LastAccepted updates only on healthy ticks (get_guarded_price path).
 *
 * Reproduce: node scripts/stress-replay-extreme.mjs
 * Output:    evidence/stress-replay-report.json
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { evaluateGuard, GUARD, calcBps } from "./replay-historical-30d.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT, "evidence", "stress-replay-report.json");
const T0 = 1_800_000_000;
const VENUES = ["reflector", "redstone", "secondary"];
// small honest venue offsets (bps) so spreads are non-zero but in-bounds
const OFFSETS = { reflector: 0, redstone: 15, secondary: -15 };
const ASSETS = { XLM: 25000000n, BTC: 9700000000000n, ETH: 340000000000n }; // 8dp

const scale = (p, mult) => BigInt(Math.round(Number(p) * mult));
const shiftBps = (p, bps) => p + (p * BigInt(bps)) / 10000n;

// Each scenario: ticks = [{mult (true market multiplier), venueMult:{v:mult},
// staleVenues:[v...] (ts frozen at scenario start), trueMult}]
function mkPath(ticks, fn) {
  return Array.from({ length: ticks }, (_, i) => fn(i));
}
const lin = (from, to, n) => (i) => from + (to - from) * Math.min(1, (i + 1) / n);

const SCENARIOS = [
  { name: "crash-30pct-over-6h", desc: "All venues -30% linearly over 360 ticks (6h)",
    ticks: mkPath(360, (i) => ({ mult: lin(1, 0.70, 360)(i) })) },
  { name: "crash-50pct-over-2h", desc: "All venues -50% linearly over 120 ticks (2h)",
    ticks: mkPath(120, (i) => ({ mult: lin(1, 0.50, 120)(i) })) },
  { name: "crash-50pct-over-10min", desc: "All venues -50% linearly over 10 ticks, then flat 30 ticks",
    ticks: mkPath(40, (i) => ({ mult: lin(1, 0.50, 10)(i) })) },
  { name: "crash-90pct-over-1h", desc: "All venues -90% linearly over 60 ticks (1h), then flat 30",
    ticks: mkPath(90, (i) => ({ mult: lin(1, 0.10, 60)(i) })) },
  { name: "flash-crash-20pct-1tick-recover-60min", desc: "Instant -20% in 1 tick, linear recovery to par over 60 ticks",
    ticks: mkPath(90, (i) => ({ mult: i === 0 ? 0.80 : lin(0.80, 1.0, 60)(i - 1) })) },
  { name: "flash-crash-20pct-1tick-no-recovery", desc: "Instant -20% in 1 tick, stays there 60 ticks",
    ticks: mkPath(60, () => ({ mult: 0.80 })) },
  { name: "depeg-one-venue-minus5pct-persistent", desc: "Secondary venue -5% vs market for 180 ticks, market flat",
    ticks: mkPath(180, () => ({ mult: 1, venueMult: { secondary: 0.95 } })) },
  { name: "depeg-one-venue-minus10pct-persistent", desc: "Secondary venue -10% vs market for 180 ticks, market flat",
    ticks: mkPath(180, () => ({ mult: 1, venueMult: { secondary: 0.90 } })) },
  { name: "depeg-one-venue-minus1.5pct-persistent", desc: "Secondary venue -1.5% (inside 200bps deviation) for 180 ticks",
    ticks: mkPath(180, () => ({ mult: 1, venueMult: { secondary: 0.985 } })) },
  { name: "spread-blowout-plusminus3pct", desc: "Venues diverge: reflector par, redstone +3%, secondary -3%, 60 ticks",
    ticks: mkPath(60, () => ({ mult: 1, venueMult: { redstone: 1.03, secondary: 0.97 } })) },
  { name: "spread-blowout-plusminus1pct", desc: "Venues diverge +/-1% plus honest offsets = 230bps spread (>200 cap), 60 ticks",
    ticks: mkPath(60, () => ({ mult: 1, venueMult: { redstone: 1.01, secondary: 0.99 } })) },
  { name: "spread-blowout-plusminus0.8pct", desc: "Venues diverge +/-0.8% plus offsets = 190bps spread (inside 200 cap), 60 ticks",
    ticks: mkPath(60, () => ({ mult: 1, venueMult: { redstone: 1.008, secondary: 0.992 } })) },
  { name: "stale-one-venue-during-crash-30pct-2h", desc: "Secondary frozen at pre-crash price/ts while market -30% over 120 ticks",
    ticks: mkPath(150, (i) => ({ mult: lin(1, 0.70, 120)(i), staleVenues: ["secondary"] })) },
  { name: "stale-two-venues-during-crash-30pct-2h", desc: "RedStone+secondary frozen while market -30% over 120 ticks (quorum break)",
    ticks: mkPath(150, (i) => ({ mult: lin(1, 0.70, 120)(i), staleVenues: ["redstone", "secondary"] })) },
  { name: "collusion-2of3-minus8pct-instant", desc: "Reflector+redstone instantly -8%, honest secondary at par, 60 ticks",
    ticks: mkPath(60, () => ({ mult: 1, venueMult: { reflector: 0.92, redstone: 0.92 } })) },
  { name: "collusion-2of3-minus15pct-instant", desc: "Reflector+redstone instantly -15%, honest secondary at par, 60 ticks",
    ticks: mkPath(60, () => ({ mult: 1, venueMult: { reflector: 0.85, redstone: 0.85 } })) },
  { name: "collusion-2of3-slow-drift-minus20pct-2h", desc: "Reflector+redstone drift -20% over 120 ticks, honest secondary at par",
    ticks: mkPath(150, (i) => { const m = lin(1, 0.80, 120)(i);
      return { mult: 1, venueMult: { reflector: m, redstone: m } }; }) },
  { name: "crash-30pct-2h-plus-depeg-secondary-minus10pct", desc: "Market -30%/2h and secondary additional -10% offset throughout",
    ticks: mkPath(150, (i) => ({ mult: lin(1, 0.70, 120)(i), venueMult: { secondary: 0.90 } })) },
];

function runScenario(basePrice, sc) {
  let lastAccepted = { price8: basePrice, ts: T0 - 60 };
  const r = { ticks: sc.ticks.length, healthy: 0, halted: 0,
    haltedByError: { "4": 0, "5": 0, "6": 0 }, ticksWithPruning: 0,
    prunedFeedCount: 0, maxServedDeviationBps: 0, firstHealthyTick: null,
    longestHaltStreak: 0, finalServedMult: null };
  let haltStreak = 0;
  sc.ticks.forEach((tick, i) => {
    const ledgerTs = T0 + i * 60;
    const truePrice = scale(basePrice, tick.mult);
    const feeds = VENUES.map((v) => {
      const stale = tick.staleVenues?.includes(v);
      const vm = tick.venueMult?.[v] ?? 1;
      const price = stale ? shiftBps(basePrice, OFFSETS[v])
                          : shiftBps(scale(truePrice, vm), OFFSETS[v]);
      return { venue: v, price8: price, ts: stale ? T0 - 60 : ledgerTs };
    });
    const snap = evaluateGuard(feeds, ledgerTs, lastAccepted);
    if (snap.pruned.length) { r.ticksWithPruning++; r.prunedFeedCount += snap.pruned.length; }
    if (snap.healthy) {
      r.healthy++; haltStreak = 0;
      if (r.firstHealthyTick === null) r.firstHealthyTick = i;
      const dev = calcBps(
        snap.medianPrice8 >= truePrice ? snap.medianPrice8 - truePrice : truePrice - snap.medianPrice8,
        truePrice);
      r.maxServedDeviationBps = Math.max(r.maxServedDeviationBps, dev);
      r.finalServedMult = Number(snap.medianPrice8) / Number(basePrice);
      lastAccepted = { price8: snap.medianPrice8, ts: ledgerTs };
    } else {
      r.halted++; haltStreak++;
      r.longestHaltStreak = Math.max(r.longestHaltStreak, haltStreak);
      r.haltedByError[String(snap.errorCode)]++;
    }
  });
  r.servedThroughout = r.halted === 0;
  r.finalServedMult = r.finalServedMult === null ? null : +r.finalServedMult.toFixed(4);
  return r;
}

const report = {
  mandate: "BM-2612-004 stress-replay ekstrem",
  generatedAt: new Date().toISOString(),
  reproduce: "node scripts/stress-replay-extreme.mjs",
  logicSource: "evaluateGuard replica imported from scripts/replay-historical-30d.mjs (oracle-guard evaluate())",
  guardConfig: { ...GUARD },
  cadenceSecs: 60,
  venueOffsetsBps: OFFSETS,
  assets: Object.keys(ASSETS),
  scenarios: [],
  notes: [
    "Synthetic deterministic paths (no network/TX); true price = scenario market multiplier, maxServedDeviationBps measures served median vs true price.",
    "Jump guard compares vs last ACCEPTED price and only arms within 900s of it: a >1000bps instant move halts (#6) until 900s after last accepted, then the new level is served (jump disarmed) — see flash-crash/collusion-15pct longestHaltStreak.",
    "Gradual crashes serve throughout even at -50%/10min because per-tick move vs last accepted stays under the 1000bps jump cap; the guard bounds step size, not cumulative move.",
    "2-of-3 collusion within jump cap (instant -8%, slow drift -20%) prunes the honest feed and serves the colluded price — inherent median limitation, quantified by maxServedDeviationBps.",
  ],
};
for (const sc of SCENARIOS) {
  const perAsset = {};
  for (const [asset, base] of Object.entries(ASSETS)) perAsset[asset] = runScenario(base, sc);
  const identical = JSON.stringify(perAsset.XLM) === JSON.stringify(perAsset.BTC) &&
                    JSON.stringify(perAsset.XLM) === JSON.stringify(perAsset.ETH);
  report.scenarios.push({ name: sc.name, description: sc.desc,
    identicalAcrossAssets: identical, result: perAsset.XLM,
    ...(identical ? {} : { perAsset }) });
  const r = perAsset.XLM;
  console.log(`[stress] ${sc.name}: healthy=${r.healthy}/${r.ticks} halted=${r.halted} ` +
    `(byError ${JSON.stringify(r.haltedByError)}) prunedTicks=${r.ticksWithPruning} ` +
    `maxServedDev=${r.maxServedDeviationBps}bps longestHalt=${r.longestHaltStreak} finalMult=${r.finalServedMult}`);
}
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(report, null, 2) + "\n");
console.log(`[stress] wrote ${path.relative(ROOT, OUT)}`);
