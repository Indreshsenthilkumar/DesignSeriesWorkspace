"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import jsQR from "jsqr";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Field, Input } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { TBody, TD, TH, THead, TR, Table, TableWrap } from "@/components/ui/Table";
import { useToast } from "@/components/ui/Toast";
import { formatDurationMinutes, formatIstTime } from "@/lib/checkin";
import { formatDay } from "@/lib/dates";
import { cn } from "@/lib/utils";

export type CheckInRow = {
  id: string;
  date: string;
  checkInAt: string | null;
  checkOutAt: string | null;
  totalMinutes: number | null;
  checkoutOverride: boolean;
  checkoutOverrideNote: string;
  blockedCheckoutAt: string | null;
  rewardPenalty: number | null;
  status: string;
};

const WEEKDAYS = ["S", "M", "T", "W", "T", "F", "S"] as const;

export function CheckInClient({
  today,
  initialRecords,
  initialQrToken,
}: {
  today: string;
  initialRecords: CheckInRow[];
  initialQrToken: string | null;
}) {
  const router = useRouter();
  const toast = useToast();

  const [records, setRecords] = useState<CheckInRow[]>(initialRecords);
  const [calMonth, setCalMonth] = useState(() => today.slice(0, 7));
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [manualToken, setManualToken] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [scanFeedback, setScanFeedback] = useState<{
    tone: "green" | "red" | "amber" | "blue";
    title: string;
    detail: string;
  } | null>(null);

  const consumedInitialQrRef = useRef(false);

  const recordByDate = useMemo(() => {
    const map = new Map<string, CheckInRow>();
    for (const r of records) map.set(r.date, r);
    return map;
  }, [records]);

  const todayRecord = recordByDate.get(today) ?? null;

  const submitScanToken = useCallback(
    async (rawToken: string) => {
      const clean = rawToken.trim();
      if (!clean || submitting) return;

      setSubmitting(true);
      try {
        const res = await fetch("/api/checkin", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token: clean }),
        });
        const payload = await res.json();

        if (!payload.ok) {
          const msg = payload.error || "Could not verify QR code.";
          const isBlocked = res.status === 403;
          setScanFeedback({
            tone: isBlocked ? "red" : "amber",
            title: isBlocked ? "Check-Out Blocked — Check-In Missing" : "QR Verification Issue",
            detail: msg,
          });
          toast.error(isBlocked ? "Check-Out Blocked" : "Scan failed", msg);
          if (isBlocked) {
            // Refresh records so blockedCheckoutAt status updates cleanly
            const rRes = await fetch("/api/checkin").then((r) => r.json()).catch(() => null);
            if (rRes?.ok) setRecords(rRes.data.records);
          }
          return;
        }

        const updated: CheckInRow = payload.data.record;
        setRecords((prev) => {
          const idx = prev.findIndex((r) => r.date === updated.date);
          if (idx >= 0) {
            const copy = [...prev];
            copy[idx] = updated;
            return copy;
          }
          return [updated, ...prev];
        });
        setScanFeedback({
          tone: "green",
          title: payload.data.action === "CHECK_IN" ? "Checked In" : "Checked Out",
          detail: payload.data.message,
        });
        toast.success(
          payload.data.action === "CHECK_IN" ? "Checked In" : "Checked Out",
          payload.data.message
        );
        setScannerOpen(false);
        setManualToken("");
        router.refresh();
      } catch {
        toast.error("Network problem", "Could not verify check-in QR.");
      } finally {
        setSubmitting(false);
      }
    },
    [submitting, toast, router]
  );

  // If opened from native camera URL `/checkin?qr=<token>`, auto-submit once cleanly.
  useEffect(() => {
    if (consumedInitialQrRef.current || !initialQrToken) return;
    consumedInitialQrRef.current = true;
    void submitScanToken(initialQrToken).finally(() => {
      if (typeof window !== "undefined") {
        window.history.replaceState({}, "", "/checkin");
      }
    });
  }, [initialQrToken, submitScanToken]);

  // Month summary stats
  const monthRecords = useMemo(
    () => records.filter((r) => r.date.startsWith(calMonth)),
    [records, calMonth]
  );

  const monthCheckIns = monthRecords.filter((r) => Boolean(r.checkInAt)).length;
  const monthCheckOuts = monthRecords.filter((r) => Boolean(r.checkOutAt)).length;
  const monthTotalMinutes = monthRecords.reduce((acc, r) => acc + (r.totalMinutes ?? 0), 0);

  // Google Calendar month grid builder
  const calendarMeta = useMemo(() => {
    const [yStr, mStr] = calMonth.split("-");
    const y = Number(yStr);
    const mIdx = Number(mStr) - 1;
    const first = new Date(y, mIdx, 1);
    const offset = first.getDay();
    const daysInMonth = new Date(y, mIdx + 1, 0).getDate();
    const label = first.toLocaleDateString("en-IN", { month: "long", year: "numeric" });
    const cells: Array<{ key: string; day: number } | null> = [];
    for (let i = 0; i < offset; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({
        key: `${calMonth}-${String(d).padStart(2, "0")}`,
        day: d,
      });
    }
    return { label, cells };
  }, [calMonth]);

  const shiftMonth = (delta: number) => {
    const [yStr, mStr] = calMonth.split("-");
    const d = new Date(Number(yStr), Number(mStr) - 1 + delta, 1);
    setCalMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
    setSelectedDate(null);
  };

  const visibleHistoryRows = useMemo(() => {
    if (selectedDate) {
      const rec = recordByDate.get(selectedDate);
      return rec ? [rec] : [];
    }
    return monthRecords;
  }, [selectedDate, recordByDate, monthRecords]);

  return (
    <div className="flex flex-col gap-4 sm:gap-5">
      {/* ------------------------------------------------------------------ */}
      {/* Top Hero / Today Status + Scan QR Trigger                          */}
      {/* ------------------------------------------------------------------ */}
      <Card padded={false} thread className="overflow-hidden">
        <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11.5px] font-bold uppercase tracking-wider text-[var(--text-faint)]">
                Today · {formatDay(today, "long")}
              </span>
              {todayRecord?.checkOutAt ? (
                <Badge tone="green" dot>
                  Checked Out · {formatDurationMinutes(todayRecord.totalMinutes)}
                </Badge>
              ) : todayRecord?.checkInAt ? (
                <Badge tone="blue" dot>
                  Checked In at {formatIstTime(todayRecord.checkInAt)}
                </Badge>
              ) : todayRecord?.checkoutOverride ? (
                <Badge tone="amber" dot>
                  Check-Out Unlocked by Admin
                </Badge>
              ) : todayRecord?.blockedCheckoutAt ? (
                <Badge tone="red" dot>
                  Check-Out Blocked (Check-In Missing)
                </Badge>
              ) : (
                <Badge tone="slate">Not Checked In Yet</Badge>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-1">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-faint)]">
                  Check-In Time
                </p>
                <p className="text-[17px] font-bold text-[var(--text-strong)] tabular-nums">
                  {formatIstTime(todayRecord?.checkInAt)}
                </p>
              </div>
              <div className="h-7 w-px bg-[var(--line-soft)] hidden sm:block" />
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-faint)]">
                  Check-Out Time
                </p>
                <p className="text-[17px] font-bold text-[var(--text-strong)] tabular-nums">
                  {formatIstTime(todayRecord?.checkOutAt)}
                </p>
              </div>
              <div className="h-7 w-px bg-[var(--line-soft)] hidden sm:block" />
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-faint)]">
                  Hours Today
                </p>
                <p className="text-[17px] font-bold text-[#1a73e8] tabular-nums">
                  {formatDurationMinutes(todayRecord?.totalMinutes)}
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <Button
              variant="primary"
              icon="qr"
              onClick={() => setScannerOpen(true)}
              disabled={Boolean(todayRecord?.checkOutAt)}
              className="w-full sm:w-auto rounded-full px-5"
            >
              {todayRecord?.checkOutAt
                ? "Completed Today"
                : todayRecord?.checkInAt || todayRecord?.checkoutOverride
                ? "Scan Check-Out QR"
                : "Scan Check-In QR"}
            </Button>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div
          className="grid grid-cols-3 divide-x border-t bg-[var(--surface-sunken)]/60"
          style={{ borderColor: "var(--line-soft)" }}
        >
          <div className="px-4 py-3 text-center sm:text-left sm:px-6">
            <p className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--text-faint)]">
              Month Check-Ins
            </p>
            <p className="mt-0.5 text-[16px] font-bold text-[var(--text-strong)] tabular-nums">
              {monthCheckIns}
            </p>
          </div>
          <div className="px-4 py-3 text-center sm:text-left sm:px-6" style={{ borderColor: "var(--line-soft)" }}>
            <p className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--text-faint)]">
              Completed Out
            </p>
            <p className="mt-0.5 text-[16px] font-bold text-[var(--text-strong)] tabular-nums">
              {monthCheckOuts}
            </p>
          </div>
          <div className="px-4 py-3 text-center sm:text-left sm:px-6" style={{ borderColor: "var(--line-soft)" }}>
            <p className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--text-faint)]">
              Total Hours
            </p>
            <p className="mt-0.5 text-[16px] font-bold text-[#1a73e8] tabular-nums">
              {formatDurationMinutes(monthTotalMinutes)}
            </p>
          </div>
        </div>
      </Card>

      {/* Optional inline feedback alert (e.g. blocked checkout explanation) */}
      {scanFeedback ? (
        <div
          className={cn(
            "flex items-start justify-between gap-3 rounded-2xl border px-4 py-3",
            scanFeedback.tone === "green"
              ? "border-emerald-300 bg-emerald-50/90 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
              : scanFeedback.tone === "red"
              ? "border-rose-300 bg-rose-50/90 text-rose-900 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200"
              : "border-amber-300 bg-amber-50/90 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
          )}
        >
          <div className="flex items-start gap-2.5">
            <Icon
              name={scanFeedback.tone === "green" ? "check-circle" : "alert"}
              className="mt-0.5 h-4 w-4 shrink-0"
            />
            <div>
              <p className="text-[13px] font-bold">{scanFeedback.title}</p>
              <p className="text-[12px] opacity-90">{scanFeedback.detail}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setScanFeedback(null)}
            className="grid h-7 w-7 place-items-center rounded-full hover:bg-black/5 cursor-pointer"
            aria-label="Dismiss alert"
          >
            <Icon name="close" className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}

      {/* ------------------------------------------------------------------ */}
      {/* Google-Style Simple Monthly Calendar + Daily Log Dashboard         */}
      {/* ------------------------------------------------------------------ */}
      <div className="grid gap-4 lg:grid-cols-[296px_minmax(0,1fr)] sm:gap-5 items-start">
        {/* Clean Google Calendar Card */}
        <Card className="p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2 pb-3 border-b" style={{ borderColor: "var(--line-soft)" }}>
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              aria-label="Previous month"
              className="grid h-8 w-8 place-items-center rounded-full text-[var(--text-muted)] hover:bg-[var(--surface-inset)] hover:text-[var(--text-strong)] cursor-pointer"
            >
              <Icon name="chevron-left" className="h-4 w-4" />
            </button>
            <h2 className="text-[14.5px] font-bold text-[var(--text-strong)]">
              {calendarMeta.label}
            </h2>
            <button
              type="button"
              onClick={() => shiftMonth(1)}
              aria-label="Next month"
              className="grid h-8 w-8 place-items-center rounded-full text-[var(--text-muted)] hover:bg-[var(--surface-inset)] hover:text-[var(--text-strong)] cursor-pointer"
            >
              <Icon name="chevron-right" className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-3 grid grid-cols-7 gap-1 text-center">
            {WEEKDAYS.map((wd, i) => (
              <div key={i} className="py-1 text-[10.5px] font-bold uppercase tracking-wider text-[var(--text-faint)]">
                {wd}
              </div>
            ))}
            {calendarMeta.cells.map((cell, idx) => {
              if (!cell) return <div key={`empty-${idx}`} className="h-9" />;
              const rec = recordByDate.get(cell.key);
              const isToday = cell.key === today;
              const isSelected = selectedDate === cell.key;
              const isCheckedOut = Boolean(rec?.checkOutAt);
              const isCheckedIn = Boolean(rec?.checkInAt && !rec?.checkOutAt);
              const isOverrideOrBlocked = Boolean(!rec?.checkInAt && (rec?.checkoutOverride || rec?.blockedCheckoutAt));

              return (
                <button
                  key={cell.key}
                  type="button"
                  onClick={() => setSelectedDate((cur) => (cur === cell.key ? null : cell.key))}
                  className={cn(
                    "relative mx-auto flex h-9 w-9 flex-col items-center justify-center rounded-full text-[12.5px] font-semibold transition-all cursor-pointer",
                    isSelected
                      ? "bg-[#1a73e8] text-white shadow-xs"
                      : isToday
                      ? "border border-[#1a73e8] text-[#1a73e8] font-bold hover:bg-[#1a73e8]/10"
                      : isCheckedOut
                      ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20"
                      : isCheckedIn
                      ? "bg-blue-500/12 text-blue-700 dark:text-blue-300 hover:bg-blue-500/20"
                      : isOverrideOrBlocked
                      ? "bg-amber-500/12 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20"
                      : "text-[var(--text-strong)] hover:bg-[var(--surface-inset)]"
                  )}
                  title={
                    rec
                      ? `${formatDay(cell.key, "medium")} · In: ${formatIstTime(rec.checkInAt)} · Out: ${formatIstTime(rec.checkOutAt)} (${formatDurationMinutes(rec.totalMinutes)})`
                      : formatDay(cell.key, "medium")
                  }
                >
                  <span>{cell.day}</span>
                  {rec && !isSelected ? (
                    <span
                      aria-hidden
                      className={cn(
                        "h-1 w-1 rounded-full -mt-0.5",
                        isCheckedOut
                          ? "bg-emerald-500"
                          : isCheckedIn
                          ? "bg-blue-500"
                          : "bg-amber-500"
                      )}
                    />
                  ) : null}
                </button>
              );
            })}
          </div>

          <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-[11px] text-[var(--text-faint)]" style={{ borderColor: "var(--line-soft)" }}>
            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-emerald-500" /> Checked out
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-blue-500" /> Checked in
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-amber-500" /> Override / Alert
              </span>
            </div>
            {selectedDate ? (
              <button
                type="button"
                onClick={() => setSelectedDate(null)}
                className="font-semibold text-[#1a73e8] hover:underline cursor-pointer"
              >
                Show full month
              </button>
            ) : null}
          </div>
        </Card>

        {/* Daily Check-In / Check-Out Table */}
        <Card className="p-4 sm:p-5">
          <CardHeader
            icon="clock"
            title={
              selectedDate
                ? `Log for ${formatDay(selectedDate, "long")}`
                : `${calendarMeta.label} — Daily Check-In Log`
            }
            subtitle="Check-in time, check-out time, total studio hours, and reward penalty status."
          />

          <TableWrap>
            <Table>
              <THead>
                <TR>
                  <TH className="px-3">Date</TH>
                  <TH className="px-3">Check-In</TH>
                  <TH className="px-3">Check-Out</TH>
                  <TH className="px-3">Hours</TH>
                  <TH className="px-3">Reward Points Penalty</TH>
                </TR>
              </THead>
              <TBody>
                {visibleHistoryRows.length === 0 ? (
                  <TR>
                    <TD colSpan={5} className="py-10 text-center text-[var(--text-faint)]">
                      {selectedDate
                        ? `No check-in activity recorded on ${formatDay(selectedDate, "medium")}.`
                        : `No check-in sessions recorded for ${calendarMeta.label} yet.`}
                    </TD>
                  </TR>
                ) : (
                  visibleHistoryRows.map((row) => (
                    <TR key={row.id}>
                      <TD className="px-3">
                        <div className="font-semibold text-[var(--text-strong)] whitespace-nowrap">
                          {formatDay(row.date, "medium")}
                        </div>
                        <div className="text-[11px] text-[var(--text-faint)]">
                          {row.checkOutAt
                            ? "Completed"
                            : row.checkInAt
                            ? "Active check-in"
                            : row.checkoutOverride
                            ? "Unlocked by admin"
                            : "Checkout blocked"}
                        </div>
                      </TD>
                      <TD className="px-3 font-mono text-[12.5px] font-semibold text-[var(--text-strong)] whitespace-nowrap">
                        {row.checkInAt ? (
                          formatIstTime(row.checkInAt)
                        ) : row.checkoutOverride ? (
                          <Badge tone="amber">Unlocked</Badge>
                        ) : (
                          "—"
                        )}
                      </TD>
                      <TD className="px-3 font-mono text-[12.5px] font-semibold text-[var(--text-strong)] whitespace-nowrap">
                        {formatIstTime(row.checkOutAt)}
                      </TD>
                      <TD className="px-3 font-mono text-[12.5px] font-bold text-[#1a73e8] whitespace-nowrap">
                        {formatDurationMinutes(row.totalMinutes)}
                      </TD>
                      <TD className="px-3 whitespace-nowrap">
                        {row.rewardPenalty !== null && row.rewardPenalty !== undefined ? (
                          <Badge tone={row.rewardPenalty > 0 ? "red" : "slate"}>
                            -{row.rewardPenalty} pts
                          </Badge>
                        ) : (
                          <span className="text-[12px] text-[var(--text-faint)]">—</span>
                        )}
                      </TD>
                    </TR>
                  ))
                )}
              </TBody>
            </Table>
          </TableWrap>
        </Card>
      </div>

      {/* ------------------------------------------------------------------ */}
      {/* QR Scanner Modal (Camera + Image + Token Fallback)                 */}
      {/* ------------------------------------------------------------------ */}
      <QrScanModal
        open={scannerOpen}
        submitting={submitting}
        manualToken={manualToken}
        onChangeManualToken={setManualToken}
        onClose={() => setScannerOpen(false)}
        onDetected={submitScanToken}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Live Camera + Image File + Manual Dynamic QR Scanner Modal
// ---------------------------------------------------------------------------

function QrScanModal({
  open,
  submitting,
  manualToken,
  onChangeManualToken,
  onClose,
  onDetected,
}: {
  open: boolean;
  submitting: boolean;
  manualToken: string;
  onChangeManualToken: (v: string) => void;
  onClose: () => void;
  onDetected: (token: string) => Promise<void>;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const detectedOnceRef = useRef(false);

  useEffect(() => {
    if (!open) {
      detectedOnceRef.current = false;
      setCameraError(null);
      setCameraReady(false);
      return;
    }

    let cancelled = false;
    let stream: MediaStream | null = null;
    let timerId: number | null = null;

    const startCamera = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError("Camera access is not available on this browser. Upload a QR photo or enter the dynamic code below.");
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();
        setCameraReady(true);

        const scanFrame = () => {
          if (cancelled || detectedOnceRef.current) return;
          const v = videoRef.current;
          const c = canvasRef.current;
          if (v && c && v.readyState >= 2 && v.videoWidth > 0 && v.videoHeight > 0) {
            c.width = v.videoWidth;
            c.height = v.videoHeight;
            const ctx = c.getContext("2d", { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(v, 0, 0, c.width, c.height);
              const imgData = ctx.getImageData(0, 0, c.width, c.height);
              const code = jsQR(imgData.data, imgData.width, imgData.height, {
                inversionAttempts: "dontInvert",
              });
              if (code?.data) {
                detectedOnceRef.current = true;
                void onDetected(code.data);
                return;
              }
            }
          }
          timerId = window.setTimeout(scanFrame, 220);
        };
        timerId = window.setTimeout(scanFrame, 300);
      } catch {
        if (!cancelled) {
          setCameraError(
            "Camera permission was blocked or unavailable. You can scan from a QR photo or enter the live code below."
          );
        }
      }
    };

    void startCamera();

    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
  }, [open, onDetected]);

  const handleImageUpload = async (file: File | null) => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error("Could not read image"));
        img.src = url;
      });
      const canvas = document.createElement("canvas");
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(img, 0, 0);
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const decoded = jsQR(data.data, data.width, data.height);
      if (!decoded?.data) {
        setCameraError("No QR code found in that image. Try capturing the full QR squarely.");
        return;
      }
      await onDetected(decoded.data);
    } catch {
      setCameraError("Could not decode QR from that image.");
    } finally {
      URL.revokeObjectURL(url);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Scan Dynamic Check-In / Check-Out QR"
      description="Point your camera at the live QR code displayed by your admin."
      size="md"
    >
      <div className="space-y-4">
        {/* Live Camera Feed */}
        <div className="relative overflow-hidden rounded-2xl border border-[var(--line-soft)] bg-black/90 aspect-video flex items-center justify-center">
          <video
            ref={videoRef}
            playsInline
            muted
            className={cn("h-full w-full object-cover", !cameraReady && "hidden")}
          />
          <canvas ref={canvasRef} className="hidden" />
          {!cameraReady ? (
            <div className="p-5 text-center text-white/80">
              <Icon name="qr" className="mx-auto h-9 w-9 opacity-70" />
              <p className="mt-2 text-[12.5px]">
                {cameraError || "Starting camera scanner…"}
              </p>
            </div>
          ) : (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="h-44 w-44 rounded-2xl border-2 border-[#1a73e8] shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" />
            </div>
          )}
        </div>

        {/* Upload QR Photo option */}
        <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--line-soft)] bg-[var(--surface-sunken)] px-3.5 py-2.5">
          <span className="text-[12px] text-[var(--text-muted)]">
            Scanning from a saved screenshot/photo?
          </span>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => void handleImageUpload(e.target.files?.[0] ?? null)}
          />
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => fileInputRef.current?.click()}
            disabled={submitting}
          >
            Upload QR photo
          </Button>
        </div>

        {/* Manual Code Fallback */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void onDetected(manualToken);
          }}
          className="space-y-2 border-t pt-3"
          style={{ borderColor: "var(--line-soft)" }}
        >
          <Field label="Or paste / enter live QR code manually" htmlFor="manual-qr-code">
            <div className="flex gap-2">
              <Input
                id="manual-qr-code"
                value={manualToken}
                onChange={(e) => onChangeManualToken(e.target.value)}
                placeholder="e.g. CI-xxxx or CO-xxxx"
              />
              <Button type="submit" variant="primary" loading={submitting} disabled={!manualToken.trim()}>
                Verify
              </Button>
            </div>
          </Field>
        </form>
      </div>
    </Modal>
  );
}
