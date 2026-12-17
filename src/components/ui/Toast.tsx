"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import { Icon, type IconName } from "./Icon";
import type { Tone } from "./Badge";

type ToastKind = "success" | "error" | "info" | "warning";

type Toast = {
  id: number;
  kind: ToastKind;
  title: string;
  description?: string;
};

const KIND_META: Record<ToastKind, { tone: Tone; icon: IconName }> = {
  success: { tone: "green", icon: "check-circle" },
  error: { tone: "red", icon: "alert" },
  warning: { tone: "amber", icon: "alert" },
  info: { tone: "blue", icon: "info" },
};

type ToastApi = {
  push: (toast: Omit<Toast, "id">) => void;
  success: (title: string, description?: string) => void;
  error: (title: string, description?: string) => void;
  info: (title: string, description?: string) => void;
  warning: (title: string, description?: string) => void;
};

const ToastContext = createContext<ToastApi | null>(null);

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used inside <ToastProvider>.");
  return ctx;
}

let nextId = 1;

const DURATION_MS: Record<ToastKind, number> = {
  success: 2500,
  info: 3200,
  warning: 4500,
  error: 7000,
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const dismiss = useCallback((id: number) => {
    setToasts((current) => current.filter((t) => t.id !== id));
  }, []);

  const push = useCallback((toast: Omit<Toast, "id">) => {
    const id = nextId++;
    setToasts((current) => {
      const deduped = current.filter(
        (t) => !(t.kind === toast.kind && t.title === toast.title && t.description === toast.description)
      );
      return [...deduped.slice(-1), { ...toast, id }];
    });
  }, []);

  const api = useMemo<ToastApi>(
    () => ({
      push,
      success: (title, description) => push({ kind: "success", title, description }),
      error: (title, description) => push({ kind: "error", title, description }),
      info: (title, description) => push({ kind: "info", title, description }),
      warning: (title, description) => push({ kind: "warning", title, description }),
    }),
    [push]
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        className="pointer-events-none fixed inset-x-0 top-0 z-[90] flex flex-col items-center gap-2 px-3 pt-[calc(env(safe-area-inset-top)+12px)]"
        role="region"
        aria-label="Notifications"
      >
        {toasts.map((toast) => (
          <ToastCard key={toast.id} toast={toast} onDismiss={() => dismiss(toast.id)} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

function ToastCard({ toast, onDismiss }: { toast: Toast; onDismiss: () => void }) {
  const meta = KIND_META[toast.kind];
  const hasDescription = Boolean(toast.description);

  useEffect(() => {
    const timer = setTimeout(onDismiss, DURATION_MS[toast.kind]);
    return () => clearTimeout(timer);
  }, [onDismiss, toast.kind]);

  return (
    <div
      data-accent={meta.tone}
      role="status"
      aria-live="polite"
      className={
        hasDescription
          ? "animate-scale-in pointer-events-auto flex w-full max-w-[400px] items-start gap-2.5 rounded-[14px] border px-3.5 py-2.5 shadow-[var(--shadow-pop)]"
          : "animate-scale-in pointer-events-auto flex w-auto max-w-[92vw] sm:max-w-[420px] items-center gap-2.5 rounded-full border py-1.5 pl-2 pr-2.5 shadow-[var(--shadow-pop)]"
      }
      style={{ background: "var(--surface-raised)", borderColor: "var(--line-default)" }}
    >
      <span
        className="grid h-6 w-6 shrink-0 place-items-center rounded-full"
        style={{ background: "var(--tone-soft)", color: "var(--tone)" }}
      >
        <Icon name={meta.icon} className="h-3.5 w-3.5" />
      </span>
      <div className={hasDescription ? "min-w-0 flex-1 pt-0.5" : "min-w-0"}>
        <p className="truncate text-[13px] font-semibold leading-snug" style={{ color: "var(--text-strong)" }}>
          {toast.title}
        </p>
        {toast.description ? (
          <p className="mt-0.5 text-[12px] leading-snug" style={{ color: "var(--text-muted)" }}>
            {toast.description}
          </p>
        ) : null}
      </div>
      <button
        onClick={onDismiss}
        aria-label="Dismiss notification"
        className={
          hasDescription
            ? "-mr-1 -mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full transition-colors hover:bg-[var(--surface-inset)]"
            : "grid h-6 w-6 shrink-0 place-items-center rounded-full transition-colors hover:bg-[var(--surface-inset)]"
        }
        style={{ color: "var(--text-faint)" }}
      >
        <Icon name="close" className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
