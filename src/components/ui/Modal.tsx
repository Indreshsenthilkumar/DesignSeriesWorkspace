"use client";

import { useEffect, useRef, type ReactNode } from "react";

import { cn } from "@/lib/utils";
import { Icon } from "./Icon";

/**
 * One component, two shapes: a centred dialog from `sm` up, a bottom sheet on
 * phones. Both share the same focus trap, Escape handling and scroll lock, so
 * every flow in the portal behaves identically on either form factor.
 */
export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = "md",
  dismissible = true,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg" | "xl";
  dismissible?: boolean;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const pushedHistoryRef = useRef(false);
  const pushedUrlRef = useRef("");
  const backTimerRef = useRef<number | null>(null);

  // Mobile hardware / browser back button closes an open dismissible modal instead of navigating away.
  useEffect(() => {
    if (!open || !dismissible) return;
    if (backTimerRef.current !== null) {
      window.clearTimeout(backTimerRef.current);
      backTimerRef.current = null;
    } else {
      pushedUrlRef.current = window.location.href;
      window.history.pushState({ dsModal: true }, "");
      pushedHistoryRef.current = true;
    }
    const onPopState = () => {
      pushedHistoryRef.current = false;
      onCloseRef.current();
    };
    window.addEventListener("popstate", onPopState);
    return () => {
      window.removeEventListener("popstate", onPopState);
      if (pushedHistoryRef.current) {
        const expectedUrl = pushedUrlRef.current;
        backTimerRef.current = window.setTimeout(() => {
          backTimerRef.current = null;
          if (pushedHistoryRef.current) {
            pushedHistoryRef.current = false;
            // Only pop the modal history entry if we are still on the same URL;
            // never call history.back() if the user navigated to a new page/section!
            if (
              window.location.href === expectedUrl &&
              (window.history.state as { dsModal?: boolean } | null)?.dsModal
            ) {
              window.history.back();
            }
          }
        }, 50);
      }
    };
  }, [open, dismissible]);

  // Escape to close + focus trap. Keep onClose in a ref so parent state updates
  // (e.g. typing into form inputs with inline onClose={() => ...}) never steal focus.
  useEffect(() => {
    if (!open) return;

    const previouslyFocused = document.activeElement as HTMLElement | null;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && dismissible) {
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab" || !panelRef.current) return;

      const focusable = panelRef.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), textarea, input, select, [tabindex]:not([tabindex="-1"])'
      );
      if (focusable.length === 0) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown, true);

    const prevOverflow = document.body.style.overflow;
    if (prevOverflow !== "hidden") {
      document.body.style.overflow = "hidden";
    }

    // Focus the first text control once the panel is mounted — skip date/time pickers
    // and never override if focus is already inside the dialog.
    const focusTimer = window.setTimeout(() => {
      if (panelRef.current?.contains(document.activeElement)) return;
      const target = panelRef.current?.querySelector<HTMLElement>(
        '[data-autofocus], input:not([type="hidden"]):not([type="date"]):not([type="time"]), textarea, select'
      );
      target?.focus();
    }, 60);

    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      document.body.style.overflow = prevOverflow === "hidden" ? "" : prevOverflow;
      window.clearTimeout(focusTimer);
      previouslyFocused?.focus?.();
    };
  }, [open, dismissible]);

  if (!open) return null;

  const widths = {
    sm: "sm:max-w-md",
    md: "sm:max-w-xl",
    lg: "sm:max-w-3xl",
    xl: "sm:max-w-5xl",
  }[size];

  return (
    <div
      className="fixed inset-0 z-[80] flex items-end justify-center sm:items-center sm:p-4 cursor-pointer"
      onClick={dismissible ? onClose : undefined}
    >
      <div
        className="animate-fade absolute inset-0"
        style={{ background: "var(--surface-overlay)", backdropFilter: "blur(3px)" }}
        aria-hidden
      />

      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title"
        onClick={(e) => e.stopPropagation()}
        className={cn(
          "animate-sheet relative flex max-h-[92dvh] w-full flex-col overflow-hidden cursor-default",
          "rounded-t-[20px] sm:animate-scale-in sm:rounded-[16px]",
          widths
        )}
        style={{ background: "var(--surface-raised)", boxShadow: "var(--shadow-pop)" }}
      >
        <span aria-hidden className="brand-thread-bar block h-[3px] w-full shrink-0" />

        {/* Drag affordance — phones only. */}
        <div className="flex justify-center pt-2.5 sm:hidden" aria-hidden>
          <span className="h-1 w-9 rounded-full" style={{ background: "var(--line-strong)" }} />
        </div>

        <header className="flex shrink-0 items-start justify-between gap-3 px-5 pb-3 pt-4">
          <div className="min-w-0">
            <h2 id="modal-title" className="text-[16px] font-semibold leading-tight">
              {title}
            </h2>
          </div>
          {dismissible ? (
            <button
              onClick={onClose}
              aria-label="Close dialog"
              className="-mr-1.5 grid h-8 w-8 shrink-0 place-items-center rounded-full transition-colors hover:bg-[var(--surface-inset)]"
              style={{ color: "var(--text-muted)" }}
            >
              <Icon name="close" className="h-4 w-4" />
            </button>
          ) : null}
        </header>

        <div className={cn("min-h-0 flex-1 overflow-y-auto overscroll-contain px-5", footer ? "pb-5" : "pb-[calc(env(safe-area-inset-bottom)+20px)] sm:pb-5")}>{children}</div>

        {footer ? (
          <footer
            className="flex shrink-0 items-center justify-end gap-2 border-t px-5 py-3.5 pb-[calc(env(safe-area-inset-bottom)+14px)] sm:pb-3.5"
            style={{ borderColor: "var(--line-soft)", background: "var(--surface-inset)" }}
          >
            {footer}
          </footer>
        ) : null}
      </div>
    </div>
  );
}

/** Destructive-action confirmation, so no flow reaches for window.confirm(). */
export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel = "Confirm",
  destructive = false,
  loading = false,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: string;
  confirmLabel?: string;
  destructive?: boolean;
  loading?: boolean;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      footer={
        <>
          <button
            onClick={onClose}
            disabled={loading}
            className="h-10 rounded-[10px] border px-4 text-[13.5px] font-semibold disabled:opacity-50"
            style={{ borderColor: "var(--line-default)", color: "var(--text-strong)" }}
          >
            Cancel
          </button>
          <button
            data-autofocus
            onClick={onConfirm}
            disabled={loading}
            className="inline-flex h-10 items-center gap-2 rounded-[10px] px-4 text-[13.5px] font-semibold text-white disabled:opacity-50"
            style={{
              background: destructive ? "var(--color-brand-red)" : "var(--color-brand-blue)",
            }}
          >
            {loading ? <Icon name="spinner" className="h-4 w-4 animate-spin" /> : null}
            {confirmLabel}
          </button>
        </>
      }
    >
      <p className="text-[13.5px] leading-relaxed" style={{ color: "var(--text-default)" }}>
        {message}
      </p>
    </Modal>
  );
}
