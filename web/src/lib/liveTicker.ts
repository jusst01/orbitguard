"use client";

import { useEffect, useState } from "react";
import type { SupportedAsset } from "./contracts";

export type LiveTickerVenue = "Coinbase" | "Kraken";
export type LiveTickerStatus = "connecting" | "live" | "fallback";

export interface LiveTick {
  asset: SupportedAsset;
  price: number;
  price8: bigint;
  timestampMs: number;
  prevPrice: number | null;
  direction: "up" | "down" | "flat";
  venue: LiveTickerVenue;
}

export interface LiveTickerSnapshot {
  ticks: Partial<Record<SupportedAsset, LiveTick>>;
  status: LiveTickerStatus;
  venue: LiveTickerVenue | null;
}

type Subscriber = (snap: LiveTickerSnapshot) => void;

const COINBASE_WS_URL = "wss://ws-feed.exchange.coinbase.com";
const KRAKEN_WS_URL = "wss://ws.kraken.com/v2";

const COINBASE_SYMBOL_MAP: Record<string, SupportedAsset> = {
  "XLM-USD": "XLM",
  "BTC-USD": "BTC",
  "ETH-USD": "ETH",
};

const KRAKEN_SYMBOL_MAP: Record<string, SupportedAsset> = {
  "XLM/USD": "XLM",
  "BTC/USD": "BTC",
  "ETH/USD": "ETH",
};

const THROTTLE_MS = 400;
const FIRST_TICK_TIMEOUT_MS = 6000;
const BASE_RECONNECT_MS = 2000;
const MAX_RECONNECT_MS = 30000;

class SharedLiveTickerManager {
  private subscribers = new Set<Subscriber>();
  private ws: WebSocket | null = null;
  private venueOrder: LiveTickerVenue[] = ["Coinbase", "Kraken"];
  private venueIdx = 0;
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private firstTickTimer: ReturnType<typeof setTimeout> | null = null;
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private dirty = false;
  private receivedTickOnCurrentSocket = false;
  private intentionallyClosed = false;

  private snapshot: LiveTickerSnapshot = {
    ticks: {},
    status: "connecting",
    venue: null,
  };

  subscribe(cb: Subscriber): () => void {
    this.subscribers.add(cb);
    cb(this.snapshot);

    if (this.subscribers.size === 1 && typeof window !== "undefined") {
      this.intentionallyClosed = false;
      this.connect();
    }

    return () => {
      this.subscribers.delete(cb);
      if (this.subscribers.size === 0) {
        this.teardown();
      }
    };
  }

  private emitNow() {
    this.dirty = false;
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    const copy: LiveTickerSnapshot = {
      ticks: { ...this.snapshot.ticks },
      status: this.snapshot.status,
      venue: this.snapshot.venue,
    };
    for (const cb of this.subscribers) {
      cb(copy);
    }
  }

  private scheduleFlush() {
    this.dirty = true;
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      if (this.dirty) this.emitNow();
    }, THROTTLE_MS);
  }

  private clearTimers() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.firstTickTimer) {
      clearTimeout(this.firstTickTimer);
      this.firstTickTimer = null;
    }
  }

  private teardown() {
    this.intentionallyClosed = true;
    this.clearTimers();
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // Ignore socket close errors
      }
      this.ws = null;
    }
    this.dirty = false;
    this.receivedTickOnCurrentSocket = false;
    this.reconnectAttempt = 0;
  }

  private recordTick(asset: SupportedAsset, price: number, venue: LiveTickerVenue) {
    if (!Number.isFinite(price) || price <= 0) return;

    this.receivedTickOnCurrentSocket = true;
    this.reconnectAttempt = 0;
    if (this.firstTickTimer) {
      clearTimeout(this.firstTickTimer);
      this.firstTickTimer = null;
    }

    const prev = this.snapshot.ticks[asset] ?? null;
    const prevPrice = prev ? prev.price : null;
    const direction: LiveTick["direction"] =
      prevPrice === null || price === prevPrice
        ? prev?.direction ?? "flat"
        : price > prevPrice
          ? "up"
          : "down";

    this.snapshot.ticks[asset] = {
      asset,
      price,
      price8: BigInt(Math.round(price * 1e8)),
      timestampMs: Date.now(),
      prevPrice,
      direction,
      venue,
    };

    const wasLive = this.snapshot.status === "live" && this.snapshot.venue === venue;
    this.snapshot.status = "live";
    this.snapshot.venue = venue;

    if (!wasLive) {
      this.emitNow();
    } else {
      this.scheduleFlush();
    }
  }

  private scheduleReconnect(switchVenue: boolean) {
    if (this.intentionallyClosed || this.subscribers.size === 0) return;
    this.clearTimers();

    if (switchVenue) {
      this.venueIdx = (this.venueIdx + 1) % this.venueOrder.length;
    }

    const hasAnyTick = Object.keys(this.snapshot.ticks).length > 0;
    this.snapshot.status = hasAnyTick ? "fallback" : "fallback";
    this.snapshot.venue = null;
    this.emitNow();

    const delay = Math.min(
      MAX_RECONNECT_MS,
      BASE_RECONNECT_MS * Math.pow(2, this.reconnectAttempt)
    );
    this.reconnectAttempt += 1;

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  private connect() {
    if (
      this.intentionallyClosed ||
      this.subscribers.size === 0 ||
      typeof WebSocket === "undefined"
    ) {
      return;
    }

    this.clearTimers();
    this.receivedTickOnCurrentSocket = false;
    const venue = this.venueOrder[this.venueIdx];
    const url = venue === "Coinbase" ? COINBASE_WS_URL : KRAKEN_WS_URL;

    let socket: WebSocket;
    try {
      socket = new WebSocket(url);
    } catch {
      this.scheduleReconnect(true);
      return;
    }
    this.ws = socket;

    this.firstTickTimer = setTimeout(() => {
      this.firstTickTimer = null;
      if (this.ws === socket && !this.receivedTickOnCurrentSocket) {
        try {
          socket.close();
        } catch {
          // Ignore close error
        }
      }
    }, FIRST_TICK_TIMEOUT_MS);

    socket.onopen = () => {
      if (this.ws !== socket) return;
      try {
        if (venue === "Coinbase") {
          socket.send(
            JSON.stringify({
              type: "subscribe",
              product_ids: ["XLM-USD", "BTC-USD", "ETH-USD"],
              channels: ["ticker"],
            })
          );
        } else {
          socket.send(
            JSON.stringify({
              method: "subscribe",
              params: {
                channel: "ticker",
                symbol: ["XLM/USD", "BTC/USD", "ETH/USD"],
              },
            })
          );
        }
      } catch {
        socket.close();
      }
    };

    socket.onmessage = (event) => {
      if (this.ws !== socket || typeof event.data !== "string") return;
      try {
        const msg = JSON.parse(event.data) as Record<string, unknown>;
        if (venue === "Coinbase") {
          if (msg.type === "ticker" && typeof msg.product_id === "string") {
            const asset = COINBASE_SYMBOL_MAP[msg.product_id];
            if (asset) {
              this.recordTick(asset, Number(msg.price), "Coinbase");
            }
          }
        } else {
          if (msg.channel === "ticker" && Array.isArray(msg.data)) {
            for (const item of msg.data) {
              if (!item || typeof item !== "object") continue;
              const rec = item as Record<string, unknown>;
              if (typeof rec.symbol === "string") {
                const asset = KRAKEN_SYMBOL_MAP[rec.symbol];
                if (asset) {
                  this.recordTick(asset, Number(rec.last), "Kraken");
                }
              }
            }
          }
        }
      } catch {
        // Ignore malformed tick frames
      }
    };

    socket.onerror = () => {
      // onclose fires next and triggers reconnect/fallback
    };

    socket.onclose = () => {
      if (this.ws !== socket) return;
      this.ws = null;
      this.scheduleReconnect(true);
    };
  }
}

const manager = new SharedLiveTickerManager();

export function useLiveMarketTicker(asset: SupportedAsset): {
  tick: LiveTick | null;
  status: LiveTickerStatus;
  venue: LiveTickerVenue | null;
} {
  const [snap, setSnap] = useState<LiveTickerSnapshot>({
    ticks: {},
    status: "connecting",
    venue: null,
  });

  useEffect(() => {
    return manager.subscribe(setSnap);
  }, []);

  return {
    tick: snap.ticks[asset] ?? null,
    status: snap.status,
    venue: snap.venue,
  };
}
