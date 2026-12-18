"use client";

import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Info,
  X,
} from "lucide-react";
import { explorerTxUrl } from "@/lib/contracts";

export interface ToastMessage {
  id: string;
  tone: "success" | "danger" | "info" | "warning";
  title: string;
  detail?: string;
  txHash?: string;
  actionLabel?: string;
  onAction?: () => void;
}

interface ToastStackProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

export function ToastStack({ toasts, onDismiss }: ToastStackProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      aria-label="Transaction notifications"
      className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2.5"
    >
      {toasts.map((toast) => {
        const iconClass =
          toast.tone === "success"
            ? "text-success-solid"
            : toast.tone === "danger"
              ? "text-danger-solid"
              : toast.tone === "warning"
                ? "text-warning-solid"
                : "text-accent-solid";

        const Icon =
          toast.tone === "success"
            ? CheckCircle2
            : toast.tone === "danger" || toast.tone === "warning"
              ? AlertTriangle
              : Info;

        return (
          <div
            key={toast.id}
            className="toast-item pointer-events-auto rounded-xl border border-border-default bg-bg-surface p-3.5 shadow-[var(--shadow-raised)]"
          >
            <div className="flex items-start gap-3">
              <Icon
                size={18}
                strokeWidth={2}
                absoluteStrokeWidth
                className={`mt-0.5 shrink-0 ${iconClass}`}
              />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold leading-snug text-text-primary">
                  {toast.title}
                </p>
                {toast.detail ? (
                  <p className="mt-1 break-words text-[0.8125rem] leading-[1.4] text-text-secondary">
                    {toast.detail}
                  </p>
                ) : null}
                <div className="mt-2 flex flex-wrap items-center gap-3">
                  {toast.txHash ? (
                    <a
                      href={explorerTxUrl(toast.txHash)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 font-mono text-xs font-medium text-accent-text underline underline-offset-2 hover:text-accent-solid"
                    >
                      <span>Verify on stellar.expert</span>
                      <ExternalLink
                        size={12}
                        strokeWidth={2}
                        absoluteStrokeWidth
                      />
                    </a>
                  ) : null}
                  {toast.actionLabel && toast.onAction ? (
                    <button
                      type="button"
                      onClick={() => {
                        toast.onAction?.();
                        onDismiss(toast.id);
                      }}
                      className="pressable rounded-md bg-accent-solid px-2.5 py-1 text-xs font-semibold text-text-on-accent hover:bg-accent-solid-hover"
                    >
                      {toast.actionLabel}
                    </button>
                  ) : null}
                </div>
              </div>
              <button
                type="button"
                onClick={() => onDismiss(toast.id)}
                aria-label="Dismiss notification"
                className="pressable rounded-md p-1 text-text-muted hover:bg-bg-sunken hover:text-text-primary"
              >
                <X size={15} strokeWidth={2} absoluteStrokeWidth />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
