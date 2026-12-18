"use client";

import { useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  Copy,
  Droplets,
  ExternalLink,
  LogOut,
  Moon,
  ShieldAlert,
  Sparkles,
  Sun,
  Wallet,
} from "lucide-react";
import { STELLAR_CONFIG, explorerAccountUrl } from "@/lib/contracts";
import { formatXlm, truncateAddress } from "@/lib/format";
import type { ConnectedWallet } from "@/lib/wallet";
import { BrandMark } from "./BrandMark";

export type WorkspaceTab = "overview" | "markets" | "chaos" | "proofs" | "docs";

interface HeaderProps {
  activeTab: WorkspaceTab;
  onChangeTab: (tab: WorkspaceTab) => void;
  ledgerSequence: number | null;
  wallet: ConnectedWallet | null;
  xlmBalance: bigint | null;
  walletBusy: boolean;
  theme: "light" | "dark";
  onToggleTheme: () => void;
  onConnectFreighter: () => Promise<void>;
  onConnectJudgeWallet: () => Promise<void>;
  onRefillFriendbot: () => Promise<void>;
  onDisconnectWallet: () => void;
  circuitHealthy: boolean | null;
}

const NAV_TABS: Array<{ id: WorkspaceTab; label: string }> = [
  { id: "overview", label: "Overview" },
  { id: "markets", label: "Markets" },
  { id: "chaos", label: "Chaos Lab" },
  { id: "proofs", label: "Proofs" },
  { id: "docs", label: "Docs" },
];

export function Header({
  activeTab,
  onChangeTab,
  ledgerSequence,
  wallet,
  xlmBalance,
  walletBusy,
  theme,
  onToggleTheme,
  onConnectFreighter,
  onConnectJudgeWallet,
  onRefillFriendbot,
  onDisconnectWallet,
  circuitHealthy,
}: HeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [copiedAddr, setCopiedAddr] = useState(false);
  const [confirmBurnerDisconnect, setConfirmBurnerDisconnect] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleOutside(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
        setConfirmBurnerDisconnect(false);
      }
    }
    if (menuOpen) {
      document.addEventListener("mousedown", handleOutside);
    }
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [menuOpen]);

  const activeIdx = Math.max(
    0,
    NAV_TABS.findIndex((t) => t.id === activeTab)
  );
  const tabWidthPct = 100 / NAV_TABS.length;
  const clipLeft = activeIdx * tabWidthPct;
  const clipRight = 100 - (activeIdx + 1) * tabWidthPct;

  function handleCopyAddress() {
    if (!wallet) return;
    navigator.clipboard.writeText(wallet.publicKey);
    setCopiedAddr(true);
    setTimeout(() => setCopiedAddr(false), 1500);
  }

  return (
    <header className="sticky top-0 z-40 border-b border-white/10 bg-bg-rail text-text-inverse">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        {/* Brand + Protocol 30 live ledger indicator */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => onChangeTab("overview")}
            className="pressable flex items-center gap-2.5 text-left"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-bg-rail-well text-text-inverse ring-1 ring-white/15">
              <BrandMark className="h-6 w-6" />
            </span>
            <div>
              <div className="font-display text-base font-semibold leading-none tracking-[-0.02em] text-text-inverse">
                OrbitGuard
              </div>
              <div className="mt-1 flex items-center gap-1.5 font-mono text-[11px] leading-none text-text-inverse-muted tabular">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    circuitHealthy === false
                      ? "bg-danger-solid"
                      : "bg-success-solid"
                  }`}
                />
                <span>
                  Protocol {STELLAR_CONFIG.protocolVersion} · Testnet
                  {ledgerSequence
                    ? ` #${ledgerSequence.toLocaleString("en-US")}`
                    : ""}
                </span>
              </div>
            </div>
          </button>
        </div>

        {/* Clip-path synchronized 5-tab workspace switcher */}
        <nav
          aria-label="Primary workspace navigation"
          className="order-3 w-full lg:order-2 lg:w-auto"
        >
          <div className="relative grid grid-cols-5 rounded-xl bg-bg-rail-well p-1 ring-1 ring-white/10">
            {/* Base layer (inactive labels) */}
            {NAV_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => onChangeTab(tab.id)}
                className="pressable relative z-10 flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-text-inverse-muted whitespace-nowrap hover:text-text-inverse sm:px-3.5 sm:text-[0.8125rem]"
              >
                {tab.id === "chaos" ? (
                  <ShieldAlert
                    size={13}
                    strokeWidth={2}
                    absoluteStrokeWidth
                    className="hidden sm:inline"
                  />
                ) : null}
                <span>{tab.label}</span>
              </button>
            ))}

            {/* Duplicated active layer revealed via clip-path */}
            <div
              aria-hidden="true"
              className="clip-tabs-active-layer pointer-events-none absolute inset-1 z-20 grid grid-cols-5 rounded-lg bg-rail-active-bg text-rail-active-text shadow-sm"
              style={{
                clipPath: `inset(0 ${clipRight}% 0 ${clipLeft}% round 8px)`,
              }}
            >
              {NAV_TABS.map((tab) => (
                <div
                  key={tab.id}
                  className="flex items-center justify-center gap-1 px-2 py-1.5 text-xs font-semibold whitespace-nowrap sm:px-3.5 sm:text-[0.8125rem]"
                >
                  {tab.id === "chaos" ? (
                    <ShieldAlert
                      size={13}
                      strokeWidth={2}
                      absoluteStrokeWidth
                      className="hidden text-danger-solid sm:inline"
                    />
                  ) : null}
                  <span>{tab.label}</span>
                </div>
              ))}
            </div>
          </div>
        </nav>

        {/* Right Controls: Theme Toggle + Wallet Control */}
        <div className="order-2 flex items-center gap-2 lg:order-3">
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={
              theme === "dark" ? "Switch to light mode" : "Switch to dark mode"
            }
            title={
              theme === "dark" ? "Switch to light mode" : "Switch to dark mode"
            }
            className="pressable inline-flex h-9 w-9 items-center justify-center rounded-xl bg-bg-rail-well text-text-inverse-muted ring-1 ring-white/15 hover:text-text-inverse hover:ring-white/30"
          >
            {theme === "dark" ? (
              <Sun size={16} strokeWidth={2} absoluteStrokeWidth />
            ) : (
              <Moon size={16} strokeWidth={2} absoluteStrokeWidth />
            )}
          </button>

          <div ref={menuRef} className="relative">
            {wallet ? (
              <button
                type="button"
                onClick={() => setMenuOpen((v) => !v)}
                aria-expanded={menuOpen}
                className="pressable inline-flex items-center gap-2 rounded-xl bg-bg-rail-well ps-3 pe-2.5 py-2 text-xs font-medium text-text-inverse ring-1 ring-white/15 hover:ring-white/30"
              >
                <span className="h-2 w-2 rounded-full bg-success-solid" />
                <span className="font-mono tabular">
                  {xlmBalance !== null ? `${formatXlm(xlmBalance, 1)} XLM` : "…"}
                </span>
                <span className="hidden h-3.5 w-px bg-white/15 sm:inline" />
                <span className="hidden font-mono text-text-inverse-muted sm:inline">
                  {truncateAddress(wallet.publicKey, 4, 4)}
                </span>
                <ChevronDown size={14} strokeWidth={2} absoluteStrokeWidth />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setMenuOpen((v) => !v)}
                aria-expanded={menuOpen}
                disabled={walletBusy}
                className="pressable inline-flex items-center gap-2 rounded-xl bg-accent-solid ps-3.5 pe-3 py-2 text-xs font-semibold text-text-on-accent hover:bg-accent-solid-hover disabled:opacity-50"
              >
                <Wallet size={14} strokeWidth={2} absoluteStrokeWidth />
                <span>{walletBusy ? "Connecting…" : "Connect Wallet"}</span>
                <ChevronDown size={14} strokeWidth={2} absoluteStrokeWidth />
              </button>
            )}

            {menuOpen ? (
              <div className="popover-surface absolute right-0 mt-2 w-80 rounded-2xl border border-border-subtle bg-bg-surface p-3.5 text-text-primary shadow-[var(--shadow-raised)]">
                {wallet ? (
                  <div className="space-y-3">
                    <div className="rounded-xl border border-border-subtle bg-bg-sunken p-3">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-text-primary">
                          {wallet.label}
                        </span>
                        <span className="rounded-md bg-success-subtle px-1.5 py-0.5 font-mono text-[11px] font-medium text-success-text">
                          Testnet
                        </span>
                      </div>
                      <div className="mt-1.5 font-mono text-xs text-text-secondary break-all">
                        {wallet.publicKey}
                      </div>
                      <div className="mt-2 flex items-center justify-between border-t border-separator pt-2">
                        <span className="text-xs text-text-muted">Balance</span>
                        <span className="font-mono text-sm font-semibold text-text-primary tabular">
                          {xlmBalance !== null
                            ? `${formatXlm(xlmBalance, 2)} XLM`
                            : "Loading…"}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={handleCopyAddress}
                        className="pressable inline-flex items-center justify-center gap-1.5 rounded-lg border border-border-default bg-bg-surface px-2.5 py-2 text-xs font-medium text-text-primary hover:bg-bg-sunken"
                      >
                        {copiedAddr ? (
                          <Check
                            size={13}
                            strokeWidth={2}
                            absoluteStrokeWidth
                            className="text-success-solid"
                          />
                        ) : (
                          <Copy
                            size={13}
                            strokeWidth={1.75}
                            absoluteStrokeWidth
                          />
                        )}
                        <span>{copiedAddr ? "Copied" : "Copy Address"}</span>
                      </button>

                      <a
                        href={explorerAccountUrl(wallet.publicKey)}
                        target="_blank"
                        rel="noreferrer"
                        className="pressable inline-flex items-center justify-center gap-1.5 rounded-lg border border-border-default bg-bg-surface px-2.5 py-2 text-xs font-medium text-text-primary hover:bg-bg-sunken"
                      >
                        <span>Explorer</span>
                        <ExternalLink
                          size={12}
                          strokeWidth={2}
                          absoluteStrokeWidth
                        />
                      </a>
                    </div>

                    <button
                      type="button"
                      onClick={async () => {
                        await onRefillFriendbot();
                      }}
                      disabled={walletBusy}
                      className="pressable inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-accent-border bg-accent-subtle px-3 py-2 text-xs font-semibold text-accent-text hover:bg-accent-subtle-hover disabled:opacity-50"
                    >
                      <Droplets size={14} strokeWidth={2} absoluteStrokeWidth />
                      <span>
                        {walletBusy
                          ? "Requesting Friendbot…"
                          : "Fund / Verify via Friendbot"}
                      </span>
                    </button>

                    {wallet.kind === "testnet-burner" &&
                    confirmBurnerDisconnect ? (
                      <div className="rounded-lg border border-danger-border bg-danger-subtle p-2.5 text-xs text-danger-text">
                        <p className="leading-[1.4]">
                          Disconnecting permanently clears this ephemeral Judge
                          Wallet keypair from this browser tab.
                        </p>
                        <div className="mt-2 flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setConfirmBurnerDisconnect(false)}
                            className="pressable flex-1 rounded-md border border-border-default bg-bg-surface px-2.5 py-1.5 text-xs font-medium text-text-primary"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmBurnerDisconnect(false);
                              onDisconnectWallet();
                              setMenuOpen(false);
                            }}
                            className="pressable flex-1 rounded-md bg-danger-solid px-2.5 py-1.5 text-xs font-semibold text-text-on-accent"
                          >
                            Clear Keypair
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          if (wallet.kind === "testnet-burner") {
                            setConfirmBurnerDisconnect(true);
                          } else {
                            onDisconnectWallet();
                            setMenuOpen(false);
                          }
                        }}
                        className="pressable inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-border-default bg-bg-surface px-3 py-2 text-xs font-medium text-danger-text hover:border-danger-border hover:bg-danger-subtle"
                      >
                        <LogOut
                          size={14}
                          strokeWidth={1.75}
                          absoluteStrokeWidth
                        />
                        <span>Disconnect</span>
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <div className="px-1">
                      <div className="text-sm font-semibold text-text-primary">
                        Connect Stellar Testnet
                      </div>
                      <p className="mt-0.5 text-xs leading-[1.45] text-text-secondary">
                        Sign real Protocol 30 Soroban transactions with
                        Freighter or an instant funded Testnet session key.
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={async () => {
                        setMenuOpen(false);
                        await onConnectJudgeWallet();
                      }}
                      disabled={walletBusy}
                      className="pressable flex w-full items-start gap-3 rounded-xl border border-accent-border bg-accent-subtle p-3 text-left hover:bg-accent-subtle-hover disabled:opacity-50"
                    >
                      <Sparkles
                        size={18}
                        strokeWidth={2}
                        absoluteStrokeWidth
                        className="mt-0.5 shrink-0 text-accent-solid"
                      />
                      <div>
                        <div className="text-xs font-semibold text-accent-text">
                          1-Click Testnet Judge Wallet
                        </div>
                        <div className="mt-0.5 text-[11px] leading-[1.4] text-text-secondary">
                          Generates an ephemeral browser keypair &amp;
                          auto-funds 10,000 Testnet XLM via Friendbot. Zero
                          install.
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={async () => {
                        setMenuOpen(false);
                        await onConnectFreighter();
                      }}
                      disabled={walletBusy}
                      className="pressable flex w-full items-start gap-3 rounded-xl border border-border-default bg-bg-surface p-3 text-left hover:border-border-strong hover:bg-bg-sunken disabled:opacity-50"
                    >
                      <Wallet
                        size={18}
                        strokeWidth={1.75}
                        absoluteStrokeWidth
                        className="mt-0.5 shrink-0 text-text-primary"
                      />
                      <div>
                        <div className="text-xs font-semibold text-text-primary">
                          Freighter Extension
                        </div>
                        <div className="mt-0.5 text-[11px] leading-[1.4] text-text-secondary">
                          Connect your Stellar Testnet browser wallet via
                          Freighter API.
                        </div>
                      </div>
                    </button>
                  </div>
                )}
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </header>
  );
}
