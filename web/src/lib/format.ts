const PRICE_SCALE = 100_000_000n; // 10^8
const XLM_SCALE = 10_000_000n; // 10^7 stroops

export function formatPrice8(price8: bigint, asset?: string): string {
  if (price8 <= 0n) return "$0.00";
  const value = Number(price8) / Number(PRICE_SCALE);
  const digits =
    asset === "BTC" || value >= 1000
      ? 2
      : asset === "ETH" || value >= 10
        ? 2
        : 4;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

export function parsePriceTo8(input: string): bigint {
  const cleaned = input.trim().replace(/[$,\s]/g, "");
  if (!cleaned || !/^\d+(\.\d+)?$/.test(cleaned)) return 0n;
  const [whole, frac = ""] = cleaned.split(".");
  const paddedFrac = (frac + "00000000").slice(0, 8);
  return BigInt(whole) * PRICE_SCALE + BigInt(paddedFrac);
}

export function formatXlm(stroops: bigint, decimals = 2): string {
  const value = Number(stroops) / Number(XLM_SCALE);
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: value === 0 ? 0 : decimals,
    maximumFractionDigits: decimals,
  }).format(value);
}

export function parseXlmToStroops(input: string): bigint {
  const cleaned = input.trim().replace(/[,\s]/g, "");
  if (!cleaned || !/^\d+(\.\d+)?$/.test(cleaned)) return 0n;
  const [whole, frac = ""] = cleaned.split(".");
  const paddedFrac = (frac + "0000000").slice(0, 7);
  return BigInt(whole) * XLM_SCALE + BigInt(paddedFrac);
}

export function formatBps(bps: number): string {
  const pct = (bps / 100).toFixed(2);
  return `${bps.toLocaleString("en-US")} bps (${pct}%)`;
}

export function formatDuration(seconds: number): string {
  if (seconds <= 0) return "0s";
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

export function formatAge(ageSecs: number): string {
  if (ageSecs < 60) return `${ageSecs}s ago`;
  if (ageSecs < 3600) return `${Math.floor(ageSecs / 60)}m ${ageSecs % 60}s ago`;
  const hrs = Math.floor(ageSecs / 3600);
  const mins = Math.floor((ageSecs % 3600) / 60);
  return `${hrs}h ${mins}m ago`;
}

export function formatUtcTimestamp(unixSecs: number): string {
  if (!unixSecs) return "—";
  const date = new Date(unixSecs * 1000);
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    timeZone: "UTC",
  }).format(date) + " UTC";
}

export function truncateAddress(addr: string, start = 6, end = 5): string {
  if (!addr || addr.length <= start + end + 2) return addr;
  return `${addr.slice(0, start)}…${addr.slice(-end)}`;
}

export function calcEstimatedPayout(
  stakeStroops: bigint,
  side: "Yes" | "No",
  yesPool: bigint,
  noPool: bigint
): { payoutStroops: bigint; multiplier: number } {
  if (stakeStroops <= 0n) return { payoutStroops: 0n, multiplier: 1 };
  const newYes = side === "Yes" ? yesPool + stakeStroops : yesPool;
  const newNo = side === "No" ? noPool + stakeStroops : noPool;
  const total = newYes + newNo;
  const sidePool = side === "Yes" ? newYes : newNo;
  if (sidePool <= 0n) return { payoutStroops: stakeStroops, multiplier: 1 };
  const payout = (stakeStroops * total) / sidePool;
  const multiplier = Number(total) / Number(sidePool);
  return { payoutStroops: payout, multiplier };
}
