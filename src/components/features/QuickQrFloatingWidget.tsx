"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { formatSixDigitCode } from "@/lib/checkin";
import { cn } from "@/lib/utils";

type QuickQrSession = {
  id: string;
  date: string;
  type: "CHECK_IN" | "CHECK_OUT";
  token: string;
  isActive: boolean;
  autoRotateSec: number;
  rotatingSecret: string | null;
};

export function QuickQrFloatingWidget({
  hasSupportWidget,
}: {
  hasSupportWidget: boolean;
}) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [qrMode, setQrMode] = useState<"CHECK_IN" | "CHECK_OUT">("CHECK_IN");
  const [sessions, setSessions] = useState<QuickQrSession[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [qrSvgUrl, setQrSvgUrl] = useState("");
  const [qrExpiresAtMs, setQrExpiresAtMs] = useState<number>(0);
  const [countdown, setCountdown] = useState<number>(0);

  const loadTodaySessions = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/console/checkin/qr", { cache: "no-store" });
      const json = await res.json();
      if (json.ok) {
        setSessions(json.data.sessions ?? []);
      }
    } catch {
      toast.error("Could not load QR sessions");
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    if (open) {
      void loadTodaySessions();
    }
  }, [open, loadTodaySessions]);

  const activeSession = useMemo(
    () => sessions.find((s) => s.type === qrMode && s.isActive) ?? null,
    [sessions, qrMode]
  );

  const deactivateActiveQrs = useCallback((currentSessions: QuickQrSession[]) => {
    const activeIds = currentSessions.filter((s) => s.isActive).map((s) => s.id);
    if (activeIds.length === 0) return;

    setSessions((prev) => prev.map((s) => (s.isActive ? { ...s, isActive: false } : s)));
    setQrExpiresAtMs(0);
    setCountdown(0);
    for (const id of activeIds) {
      try {
        void fetch("/api/console/checkin/qr", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id, action: "TOGGLE_ACTIVE", isActive: false }),
          keepalive: true,
        });
      } catch {
        /* ignore */
      }
    }
  }, []);

  useEffect(() => {
    if (!open || !activeSession || qrExpiresAtMs <= 0) {
      setCountdown(0);
      return;
    }
    const tick = () => {
      const secs = Math.max(0, Math.ceil((qrExpiresAtMs - Date.now()) / 1000));
      setCountdown(secs);
      if (secs <= 0) {
        deactivateActiveQrs(sessions);
      }
    };
    tick();
    const id = window.setInterval(tick, 500);
    return () => window.clearInterval(id);
  }, [open, activeSession, qrExpiresAtMs, sessions, deactivateActiveQrs]);

  const displayCode = activeSession && countdown > 0 ? activeSession.token : "";

  useEffect(() => {
    if (!open || !activeSession || !displayCode) {
      setQrSvgUrl("");
      return;
    }
    let cancelled = false;
    const url = `${window.location.origin}/checkin?qr=${encodeURIComponent(displayCode)}`;
    import("qrcode")
      .then((mod) => {
        const QRCode = mod.default ?? mod;
        return QRCode.toDataURL(url, {
          width: 280,
          margin: 2,
          color: { dark: "#0f172a", light: "#ffffff" },
        });
      })
      .then((dataUrl) => {
        if (!cancelled) setQrSvgUrl(dataUrl);
      })
      .catch(() => {
        if (!cancelled) setQrSvgUrl("");
      });
    return () => {
      cancelled = true;
    };
  }, [open, activeSession, displayCode]);

  const handleGenerate = async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/console/checkin/qr", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: qrMode, autoRotateSec: 0 }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        toast.error("Could not generate QR", json.error);
        return;
      }
      const created = json.data.session as QuickQrSession;
      setSessions((prev) => [
        created,
        ...prev.map((s) => (s.type === created.type ? { ...s, isActive: false } : s)),
      ]);
      setQrExpiresAtMs(Date.now() + 20_000);
      setCountdown(20);
    } catch {
      toast.error("Network error");
    } finally {
      setBusy(false);
    }
  };

  const handleAction = async (action: "ROTATE" | "TOGGLE_ACTIVE", isActive?: boolean) => {
    if (!activeSession) return;
    setBusy(true);
    try {
      const res = await fetch("/api/console/checkin/qr", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: activeSession.id, action, isActive }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        toast.error("Action failed", json.error);
        return;
      }
      const updated = json.data.session as QuickQrSession;
      setSessions((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
      if (action === "ROTATE") {
        setQrExpiresAtMs(Date.now() + 20_000);
        setCountdown(20);
      } else if (isActive === false) {
        setQrExpiresAtMs(0);
        setCountdown(0);
      }
    } catch {
      toast.error("Network error");
    } finally {
      setBusy(false);
    }
  };

  const handleClose = useCallback(() => {
    deactivateActiveQrs(sessions);
    setOpen(false);
  }, [deactivateActiveQrs, sessions]);

  useEffect(() => {
    if (!open) return;
    const onPageHide = () => deactivateActiveQrs(sessions);
    window.addEventListener("pagehide", onPageHide);
    return () => window.removeEventListener("pagehide", onPageHide);
  }, [open, sessions, deactivateActiveQrs]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Quick Check-In / Out QR Generator"
        title="Quick Check-In / Out QR"
        className={cn(
          "mobile-hide-on-type fixed left-3.5 z-[70] flex h-11 w-11 items-center justify-center rounded-full bg-[var(--color-brand-blue)] text-white shadow-[0_6px_18px_rgba(26,115,232,0.32)] hover:scale-105 active:scale-95 transition-all duration-150 md:hidden cursor-pointer",
          hasSupportWidget
            ? "bottom-[calc(env(safe-area-inset-bottom)+126px)]"
            : "bottom-[calc(env(safe-area-inset-bottom)+72px)]"
        )}
      >
        <Icon name="qr" className="h-5 w-5" />
      </button>

      <Modal
        open={open}
        onClose={handleClose}
        title="Quick Check-In / Out QR"
        size="md"
      >
        <div className="space-y-4">
          {/* Mode Toggle */}
          <div className="grid grid-cols-2 gap-1.5 rounded-full bg-[var(--surface-inset)] p-1">
            {(["CHECK_IN", "CHECK_OUT"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setQrMode(mode)}
                className={cn(
                  "h-9 rounded-full text-[12.5px] font-semibold transition cursor-pointer",
                  qrMode === mode
                    ? mode === "CHECK_IN"
                      ? "bg-[var(--color-brand-blue)] text-white shadow-xs"
                      : "bg-[var(--color-brand-green)] text-white shadow-xs"
                    : "text-[var(--text-muted)] hover:text-[var(--text-strong)]"
                )}
              >
                {mode === "CHECK_IN" ? "Check-In QR" : "Check-Out QR"}
              </button>
            ))}
          </div>

          {/* Active QR Display or Empty State */}
          {loading ? (
            <div className="py-10 text-center text-[13px] text-[var(--text-muted)]">
              Loading QR session…
            </div>
          ) : activeSession && qrSvgUrl ? (
            <div className="flex flex-col items-center space-y-3 text-center">
              <div className="flex items-center gap-2">
                <Badge tone={qrMode === "CHECK_IN" ? "blue" : "green"} dot>
                  {qrMode === "CHECK_IN" ? "LIVE CHECK-IN" : "LIVE CHECK-OUT"}
                </Badge>
                {countdown > 0 ? <Badge tone="amber">Expires in {countdown}s</Badge> : null}
              </div>

              <div className="rounded-2xl border border-[var(--line-default)] bg-white p-3.5 shadow-sm">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={qrSvgUrl} alt="Live Check-In/Out QR" className="h-52 w-52" />
              </div>

              <p className="text-[24px] font-extrabold tracking-[0.2em] text-[var(--text-strong)] tabular-nums">
                {formatSixDigitCode(displayCode)}
              </p>

              <div className="flex flex-wrap items-center justify-center gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  loading={busy}
                  onClick={() => void handleAction("ROTATE")}
                >
                  Rotate Now
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  loading={busy}
                  onClick={() => void handleAction("TOGGLE_ACTIVE", false)}
                >
                  Pause QR
                </Button>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-[var(--line-default)] bg-[var(--surface-inset)] p-5 text-center space-y-3">
              <p className="text-[13px] font-semibold text-[var(--text-strong)]">
                No active {qrMode === "CHECK_IN" ? "Check-In" : "Check-Out"} QR right now
              </p>
              <Button
                size="md"
                variant={qrMode === "CHECK_IN" ? "primary" : "success"}
                icon="qr"
                loading={busy}
                onClick={() => void handleGenerate()}
                className="w-full"
              >
                Generate 20s {qrMode === "CHECK_IN" ? "Check-In" : "Check-Out"} QR
              </Button>
            </div>
          )}

          <div className="flex items-center justify-between border-t border-[var(--line-soft)] pt-3 text-[12px]">
            <Link
              href="/console/checkin"
              onClick={handleClose}
              className="font-semibold text-[var(--color-brand-blue)] hover:underline"
            >
              Open Full Roster &amp; Logs →
            </Link>
            <Button size="sm" variant="ghost" onClick={handleClose}>
              Close
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
