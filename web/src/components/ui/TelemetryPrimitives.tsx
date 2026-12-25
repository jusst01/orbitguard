"use client";

import type { ComponentPropsWithoutRef } from "react";

type Decoration = { className?: string };
type Signal = Decoration & { tone?: "healthy" | "pruned" | "breach" };

export function SpotlightCard({ className = "", onPointerMove, ...props }: ComponentPropsWithoutRef<"div">) {
  return (
    <div
      {...props}
      className={`telemetry-card surface-card ${className}`}
      onPointerMove={(event) => {
        onPointerMove?.(event);
        if (event.defaultPrevented || event.pointerType === "touch") return;
        const card = event.currentTarget;
        const rect = card.getBoundingClientRect();
        card.style.setProperty("--mx", `${event.clientX - rect.left}px`);
        card.style.setProperty("--my", `${event.clientY - rect.top}px`);
      }}
    />
  );
}

export function BorderBeam({ tone = "healthy", className = "" }: Signal) {
  return <span aria-hidden="true" data-tone={tone} className={`telemetry-signal telemetry-rim ${className}`} />;
}

export function NumberTicker({ value, className = "" }: Decoration & { value: number | string }) {
  return (
    <span className={`tabular ${className}`}>
      <span key={value} className="telemetry-reading">{value}</span>
    </span>
  );
}

export function ArchitecturalGrid({ className = "" }: Decoration) {
  return (
    <svg aria-hidden="true" className={`telemetry-grid ${className}`} viewBox="0 0 800 400" preserveAspectRatio="xMidYMid slice">
      <g fill="none" stroke="currentColor" transform="rotate(-21 400 200)">
        <ellipse cx="400" cy="200" rx="355" ry="118" />
        <ellipse cx="400" cy="200" rx="375" ry="135" strokeDasharray="2 7" />
        <circle cx="755" cy="200" r="4" fill="currentColor" />
      </g>
    </svg>
  );
}

const feeds = ["Reflector", "RedStone", "Bellmark PQ"];

export function AnimatedBeamFlow({ tone = "healthy", className = "" }: Signal) {
  const blocked = tone === "breach";
  const pruned = tone === "pruned";
  const status = blocked
    ? "Blocked #5 / #15"
    : pruned
      ? "2/3 Pruned · Open"
      : "3/3 · Escrow open";
  const ys = [26, 72, 118];
  return (
    <svg
      role="img"
      aria-label={`Reflector, RedStone, and Bellmark PQ → oracle-guard ±200 bps → prediction-market escrow. ${status}`}
      className={`telemetry-signal telemetry-flow ${className}`}
      data-tone={tone}
      viewBox="0 0 600 144"
    >
      {feeds.map((feed, index) => {
        const y = ys[index];
        const route = `M132 ${y} C174 ${y} 164 72 212 72`;
        const isIsolated = pruned && index === 2;
        return (
          <g key={feed}>
            <rect x="4" y={y - 16} width="128" height="32" rx="8" />
            <text x="68" y={y + 4.5} style={{ fontSize: "13px" }}>
              {feed}
            </text>
            <path
              d={route}
              strokeDasharray={isIsolated ? "4 4" : undefined}
              style={isIsolated ? { opacity: 0.45 } : undefined}
            />
            {!isIsolated ? (
              <path d={route} className="telemetry-packet" pathLength="100" />
            ) : null}
          </g>
        );
      })}
      <rect className="telemetry-gate" x="212" y="36" width="144" height="72" rx="12" />
      <text x="284" y="66">oracle-guard</text>
      <text className="telemetry-state" x="284" y="89">±200 bps</text>
      {blocked ? (
        <g>
          <path d="M356 72H382 M414 72H430" strokeDasharray="4 4" />
          <circle cx="398" cy="72" r="12" fill="currentColor" />
          <path d="M391 72h14" style={{ stroke: "var(--color-bg-surface)" }} />
        </g>
      ) : (
        <g>
          <path d="M356 72H430" />
          <path d="M356 72H430" className="telemetry-packet" pathLength="100" />
          <path d="M422 66l8 6-8 6" className="telemetry-arrow" />
        </g>
      )}
      <rect x="430" y="36" width="166" height="72" rx="12" />
      <text x="513" y="66">prediction-market</text>
      <text className="telemetry-state" x="513" y="89" style={{ fontSize: "13.5px" }}>
        {status}
      </text>
    </svg>
  );
}
