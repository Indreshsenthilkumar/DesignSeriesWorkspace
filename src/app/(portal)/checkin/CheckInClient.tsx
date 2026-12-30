"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { QrReaderModal, type QrScanResult } from "@/components/features/QrReaderModal";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { formatDurationMinutes, formatIstTime } from "@/lib/checkin";
import { CHECKIN_OPEN_MINUTES, CHECKOUT_CUTOFF_MINUTES } from "@/lib/constants";
import { addDays, formatDay, minutesSinceMidnight } from "@/lib/dates";

export type CheckInSessionRow = {
  id: string;
  sessionNumber: number;
  checkInAt: string;
  checkOutAt: string | null;
  durationMinutes: number | null;
  status: string;
  source: string;
  correctionReason: string;
  correctedBy: string | null;
  correctedAt: string | null;
};

export type CheckInRow = {
  id: string;
  date: string;
  checkInAt: string | null;
  checkOutAt: string | null;
  totalMinutes: number | null;
  completedSessionCount: number;
  hasOpenSession: boolean;
  isMultiSession: boolean;
  checkoutOverride: boolean;
  checkoutViaExtension?: boolean;
  checkoutOverrideNote: string;
  blockedCheckoutAt: string | null;
  rewardPenalty: number | null;
  deductedPoints?: number | null;
  deductionReason?: string | null;
  status: string;
  sessions: CheckInSessionRow[];
};

export type AttendanceSummary = {
  percentage: number;
  presentMinutes: number;
  expectedMinutes: number;
  workingDays: number;
};

export function CheckInClient({
  today,
  serverNow,
  initialRecords,
  initialQrToken,
  openScannerInitially = false,
  scannerOnly = false,
  attendanceSummary,
}: {
  today: string;
  serverNow: number;
  initialRecords: CheckInRow[];
  initialQrToken: string | null;
  openScannerInitially?: boolean;
  scannerOnly?: boolean;
  attendanceSummary: AttendanceSummary;
}) {
  const router = useRouter();
  const toast = useToast();

  const [recordsOverlay, setRecordsOverlay] = useState<{
    base: CheckInRow[];
    rows: CheckInRow[];
  } | null>(null);
  const records =
    recordsOverlay?.base === initialRecords ? recordsOverlay.rows : initialRecords;
  const setRecords = useCallback(
    (updater: (prev: CheckInRow[]) => CheckInRow[]) => {
      setRecordsOverlay((cur) => ({
        base: initialRecords,
        rows: updater(cur?.base === initialRecords ? cur.rows : initialRecords),
      }));
    },
    [initialRecords]
  );

  const [nowMs, setNowMs] = useState<number>(serverNow);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [scannerOpen, setScannerOpen] = useState(openScannerInitially);
  const [manualToken, setManualToken] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [modalResult, setModalResult] = useState<QrScanResult | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [scanFeedback, setScanFeedback] = useState<{
    tone: "green" | "red" | "amber" | "blue";
    title: string;
    detail: string;
  } | null>(null);

  const consumedInitialQrRef = useRef(false);

  // Live 30s clock tick for active session elapsed duration & deadline countdown (paused when hidden)
  useEffect(() => {
    const offset = Date.now() - serverNow;
    const tick = () => {
      if (document.hidden) return;
      setNowMs(Date.now() - offset);
    };
    const id = window.setInterval(tick, 30_000);
    return () => window.clearInterval(id);
  }, [serverNow]);

  const nowMins = useMemo(() => minutesSinceMidnight(new Date(nowMs)), [nowMs]);
  const beforeOpening = nowMins < CHECKIN_OPEN_MINUTES;
  const afterDeadline = nowMins > CHECKOUT_CUTOFF_MINUTES;

  const recordByDate = useMemo(() => {
    const map = new Map<string, CheckInRow>();
    for (const r of records) map.set(r.date, r);
    return map;
  }, [records]);

  const todayRecord = recordByDate.get(today) ?? null;

  const dailyDate = selectedDate ?? today;
  const dailyRecord = recordByDate.get(dailyDate) ?? null;
  const dailySessions = useMemo(() => {
    if (!dailyRecord) return [];
    if (dailyRecord.sessions && dailyRecord.sessions.length > 0) {
      return dailyRecord.sessions;
    }
    if (dailyRecord.checkInAt) {
      return [
        {
          id: `legacy-${dailyRecord.id}`,
          sessionNumber: 1,
          checkInAt: dailyRecord.checkInAt,
          checkOutAt: dailyRecord.checkOutAt,
          durationMinutes: dailyRecord.totalMinutes,
          status: dailyRecord.checkOutAt ? "COMPLETED" : "OPEN",
          source: "LEGACY",
          correctionReason: "",
          correctedBy: null,
          correctedAt: null,
        },
      ];
    }
    return [];
  }, [dailyRecord]);

  const dailyTotalMinutes = useMemo(() => {
    if (dailyDate === today) {
      if (!dailyRecord) return 0;
      if (dailyRecord.sessions && dailyRecord.sessions.length > 0) {
        return dailyRecord.sessions.reduce((sum, s) => {
          if (s.status === "OPEN" || !s.checkOutAt) {
            const ms = Math.max(0, nowMs - new Date(s.checkInAt).getTime());
            return sum + Math.floor(ms / 60_000);
          }
          return sum + (s.durationMinutes ?? 0);
        }, 0);
      }
      return dailyRecord.totalMinutes ?? 0;
    }
    return dailyRecord?.totalMinutes ?? 0;
  }, [dailyDate, dailyRecord, today, nowMs]);

  const shiftDailyDate = (delta: number) => {
    const next = addDays(dailyDate, delta);
    setSelectedDate(next === today ? null : next);
  };

  const todaySessions = useMemo(() => todayRecord?.sessions ?? [], [todayRecord]);
  const openSession = useMemo(
    () => todaySessions.find((s) => s.status === "OPEN" || !s.checkOutAt) ?? null,
    [todaySessions]
  );
  const legacyOpenToday = Boolean(
    todayRecord && todaySessions.length === 0 && todayRecord.checkInAt && !todayRecord.checkOutAt
  );
  const isCurrentlyCheckedIn = Boolean(openSession || legacyOpenToday);

  const submitQrToken = useCallback(
    async (rawToken: string, fromModal = false) => {
      const cleaned = rawToken.trim();
      if (!cleaned || submitting) return;
      setSubmitting(true);
      if (fromModal) setModalResult(null);
      try {
        const res = await fetch("/api/checkin", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token: cleaned }),
        });
        const json = await res.json();
        if (!res.ok || !json.ok) {
          const msg = json.error || "Check-in/out failed.";
          setScanFeedback({ tone: "red", title: "Scan rejected", detail: msg });
          if (fromModal) {
            setModalResult({ tone: "red", title: "Scan Rejected", detail: msg });
          } else {
            toast.error("Check-In / Out failed", msg);
          }
          return;
        }
        if (json.data?.activityAccepted) {
          setManualToken("");
          const title = "Activity OTP Accepted";
          setScanFeedback({
            tone: "green",
            title,
            detail: json.data.message,
          });
          if (fromModal) {
            setModalResult({ tone: "green", title, detail: json.data.message });
          } else {
            toast.success(title, json.data.message);
          }
          router.refresh();
          return;
        }
        const updatedRecord = json.data.record as CheckInRow;
        setRecords((prev) => {
          const without = prev.filter((r) => r.date !== updatedRecord.date);
          return [updatedRecord, ...without].sort((a, b) => b.date.localeCompare(a.date));
        });
        setManualToken("");
        const title = json.data.action === "CHECK_IN" ? "Checked In" : "Checked Out";
        setScanFeedback({
          tone: "green",
          title: `${title} · Session #${json.data.sessionNumber ?? 1}`,
          detail: json.data.message,
        });
        if (fromModal) {
          setModalResult({ tone: "green", title, detail: json.data.message });
        } else {
          toast.success(title, json.data.message);
        }
        router.refresh();
      } catch {
        const msg = "Network problem while reaching server.";
        setScanFeedback({ tone: "red", title: "Connection error", detail: msg });
        if (fromModal) {
          setModalResult({ tone: "red", title: "Network Error", detail: msg });
        } else {
          toast.error("Network error", "Check your connection and retry.");
        }
      } finally {
        setSubmitting(false);
      }
    },
    [router, setRecords, submitting, toast]
  );

  useEffect(() => {
    if (!initialQrToken || consumedInitialQrRef.current) return;
    consumedInitialQrRef.current = true;
    void submitQrToken(initialQrToken, false);
  }, [initialQrToken, submitQrToken]);

  if (scannerOnly) {
    return (
      <div
        className="space-y-4"
        style={{ fontFamily: "'Google Sans', 'Google Sans Text', sans-serif" }}
      >
        <Card thread>
          <div className="flex flex-col items-center justify-center gap-4 py-8 text-center">
            <span
              className="grid h-14 w-14 place-items-center rounded-full"
              style={{ background: "var(--accent-soft)", color: "#1a73e8" }}
            >
              <Icon name="qr" className="h-7 w-7" />
            </span>
            <div className="space-y-1 max-w-sm">
              <h2 className="text-[17px] font-bold text-[var(--text-strong)]">
                QR &amp; OTP Scanner
              </h2>
              <p className="text-[13px] text-[var(--text-muted)]">
                Scan the Check-In / Check-Out or Activity QR code, or enter the 6-digit OTP.
              </p>
            </div>
            <Button
              size="lg"
              variant="primary"
              icon="qr"
              disabled={submitting}
              onClick={() => setScannerOpen(true)}
              className="rounded-full"
            >
              Open QR Scanner
            </Button>

            {scanFeedback ? (
              <div
                data-accent={scanFeedback.tone}
                className="w-full max-w-md flex items-start justify-between gap-3 rounded-[12px] border px-3.5 py-2.5 text-left"
                style={{
                  background: "var(--tone-soft)",
                  borderColor: "var(--line-soft)",
                  color: "var(--tone)",
                }}
              >
                <div className="min-w-0">
                  <p className="text-[12.5px] font-bold">{scanFeedback.title}</p>
                  <p className="text-[12px] opacity-90">{scanFeedback.detail}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setScanFeedback(null)}
                  className="text-[11.5px] font-semibold opacity-75 hover:opacity-100 cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            ) : null}
          </div>
        </Card>

        <QrReaderModal
          open={scannerOpen}
          submitting={submitting}
          manualToken={manualToken}
          result={modalResult}
          onChangeManualToken={setManualToken}
          onClearResult={() => setModalResult(null)}
          onClose={() => {
            setScannerOpen(false);
            setModalResult(null);
          }}
          onDetected={(code) => submitQrToken(code, true)}
        />
      </div>
    );
  }

  return (
    <div
      className="space-y-4"
      style={{ fontFamily: "'Google Sans', 'Google Sans Text', sans-serif" }}
    >
      {/* Unified Daily Session View */}
      <Card thread>
        <div className="space-y-4">
          {/* Top Header: Window + Rules + Single Scan/OTP Button */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-[12px] font-semibold text-[var(--text-muted)] truncate">
                  {formatDay(today, "medium")} · 8:45 AM – 4:30 PM
                </span>
                <button
                  type="button"
                  onClick={() => setHelpOpen(true)}
                  aria-label="Check-In rules"
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[var(--text-faint)] transition hover:bg-[var(--surface-inset)] hover:text-[#1a73e8] cursor-pointer"
                >
                  <Icon name="info" className="h-3.5 w-3.5" />
                </button>
              </div>
              <p className="text-[14px] font-semibold text-[var(--text-strong)]">
                {isCurrentlyCheckedIn
                  ? `Session #${openSession?.sessionNumber ?? 1} Active`
                  : beforeOpening
                    ? "Check-In opens at 8:45 AM"
                    : afterDeadline
                      ? "Window Closed"
                      : "Ready to Check In"}
              </p>
            </div>

            <Button
              size="md"
              variant={isCurrentlyCheckedIn ? "danger" : "primary"}
              icon="qr"
              disabled={submitting}
              onClick={() => setScannerOpen(true)}
              className="w-full sm:w-auto rounded-full shrink-0"
            >
              {isCurrentlyCheckedIn ? "Scan Check-Out QR" : "Scan QR / Enter OTP"}
            </Button>
          </div>

          {/* Immediate Scan Feedback */}
          {scanFeedback ? (
            <div
              data-accent={scanFeedback.tone}
              className="flex items-start justify-between gap-3 rounded-[12px] border px-3.5 py-2.5"
              style={{
                background: "var(--tone-soft)",
                borderColor: "var(--line-soft)",
                color: "var(--tone)",
              }}
            >
              <div className="min-w-0">
                <p className="text-[12.5px] font-bold">{scanFeedback.title}</p>
                <p className="text-[12px] opacity-90">{scanFeedback.detail}</p>
              </div>
              <button
                type="button"
                onClick={() => setScanFeedback(null)}
                className="text-[11.5px] font-semibold opacity-75 hover:opacity-100 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          ) : null}

          {/* 3 Clean Summary Tiles */}
          <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
            <div className="rounded-[12px] border border-[var(--line-soft)] bg-[var(--surface-sunken)] p-3 text-center">
              <div className="text-[18px] sm:text-[22px] font-bold text-[#1a73e8] tabular-nums">
                {attendanceSummary.percentage.toFixed(1)}%
              </div>
              <div className="mt-0.5 text-[11px] font-medium text-[var(--text-muted)]">
                Attendance
              </div>
            </div>
            <div className="rounded-[12px] border border-[var(--line-soft)] bg-[var(--surface-sunken)] p-3 text-center">
              <div className="text-[18px] sm:text-[22px] font-bold text-[var(--text-strong)] tabular-nums">
                {dailyTotalMinutes > 0 ? formatDurationMinutes(dailyTotalMinutes) : "0m"}
              </div>
              <div className="mt-0.5 text-[11px] font-medium text-[var(--text-muted)]">
                {dailyDate === today ? "Today Total" : "Day Total"}
              </div>
            </div>
            <div className="rounded-[12px] border border-[var(--line-soft)] bg-[var(--surface-sunken)] p-3 text-center">
              <div className="text-[18px] sm:text-[22px] font-bold text-[var(--text-strong)] tabular-nums">
                {dailySessions.length}
              </div>
              <div className="mt-0.5 text-[11px] font-medium text-[var(--text-muted)]">
                Sessions
              </div>
            </div>
          </div>

          {/* Date Bar — single clean aligned row */}
          <div className="flex items-center justify-between gap-2 rounded-[12px] border border-[var(--line-soft)] bg-[var(--surface-raised)] px-2.5 py-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <button
                type="button"
                onClick={() => shiftDailyDate(-1)}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--line-default)] bg-[var(--surface-raised)] text-[var(--text-strong)] hover:bg-[var(--surface-sunken)] cursor-pointer"
                aria-label="Previous day"
              >
                ‹
              </button>
              <span className="text-[13.5px] font-semibold text-[var(--text-strong)] whitespace-nowrap truncate">
                {formatDay(dailyDate, "medium")}
              </span>
              {dailyDate === today && (
                <span className="shrink-0 rounded-full bg-[#e8f0fe] px-2 py-0.5 text-[10.5px] font-medium text-[#1967d2]">
                  Today
                </span>
              )}
              <button
                type="button"
                onClick={() => shiftDailyDate(1)}
                disabled={dailyDate >= today}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--line-default)] bg-[var(--surface-raised)] text-[var(--text-strong)] hover:bg-[var(--surface-sunken)] disabled:opacity-40 cursor-pointer"
                aria-label="Next day"
              >
                ›
              </button>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {dailyDate !== today && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setSelectedDate(null)}
                  className="rounded-full h-8 px-2.5 text-[11.5px]"
                >
                  Today
                </Button>
              )}
              <label
                className="relative inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--line-default)] bg-[var(--surface-inset)] text-[var(--text-muted)] hover:text-[#1a73e8] cursor-pointer"
                title="Pick date"
              >
                <Icon name="calendar" className="h-3.5 w-3.5" />
                <input
                  type="date"
                  max={today}
                  value={dailyDate}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val) setSelectedDate(val === today ? null : val);
                  }}
                  aria-label="Jump to date"
                  className="absolute inset-0 opacity-0 cursor-pointer"
                />
              </label>
            </div>
          </div>

          {/* Session Cards */}
          {dailySessions.length === 0 ? (
            <div className="rounded-[12px] border border-dashed border-[var(--line-default)] bg-[var(--surface-sunken)]/50 px-4 py-6 text-center">
              <p className="text-[13px] font-medium text-[var(--text-muted)]">
                {dailyRecord?.checkoutOverride
                  ? dailyRecord.checkoutOverrideNote || "Marked by Admin override"
                  : dailyRecord?.deductionReason
                  ? dailyRecord.deductionReason
                  : "No check-in sessions recorded on this day."}
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {dailySessions.map((s) => {
                const isOpen = s.status === "OPEN" || !s.checkOutAt;
                const liveMins = isOpen
                  ? Math.max(0, Math.floor((nowMs - new Date(s.checkInAt).getTime()) / 60_000))
                  : (s.durationMinutes ?? 0);
                const isMissed = isOpen && (dailyDate < today || afterDeadline);

                return (
                  <div
                    key={s.id}
                    className="rounded-[14px] border border-[var(--line-soft)] bg-[var(--surface-raised)] p-3.5 shadow-xs space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <span
                          className="grid h-9 w-9 shrink-0 place-items-center rounded-full"
                          style={{ background: "var(--surface-sunken)", color: "#1a73e8" }}
                        >
                          <Icon name="clock" className="h-4 w-4" />
                        </span>
                        <div>
                          <div className="text-[14px] font-semibold text-[var(--text-strong)]">
                            Session {s.sessionNumber}
                          </div>
                          <div className="text-[11.5px] text-[var(--text-muted)]">
                            {s.source === "ADMIN_CORRECTION"
                              ? `Admin edited${s.correctionReason ? ` · ${s.correctionReason}` : ""}`
                              : "QR Attendance"}
                          </div>
                        </div>
                      </div>
                      <Badge tone={isMissed ? "red" : isOpen ? "amber" : "green"} dot>
                        {isMissed ? "Missed" : isOpen ? "Live" : "Completed"}
                      </Badge>
                    </div>

                    <div className="grid grid-cols-3 gap-2 rounded-[10px] border border-[var(--line-soft)] bg-[var(--surface-sunken)] px-3 py-2 text-xs">
                      <div>
                        <div className="text-[10.5px] text-[var(--text-faint)]">Started at</div>
                        <div className="mt-0.5 font-semibold text-[var(--text-strong)] tabular-nums">
                          {formatIstTime(s.checkInAt)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10.5px] text-[var(--text-faint)]">Ended at</div>
                        <div className="mt-0.5 font-semibold text-[var(--text-strong)] tabular-nums">
                          {s.checkOutAt ? formatIstTime(s.checkOutAt) : isMissed ? "Not checked out" : "Active"}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10.5px] text-[var(--text-faint)]">Duration</div>
                        <div className="mt-0.5 font-semibold text-[#1a73e8] tabular-nums">
                          {formatDurationMinutes(liveMins)}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </Card>

      {/* Live QR Scanner Modal (includes camera + 6-digit keypad inside modal) */}
      <QrReaderModal
        open={scannerOpen}
        submitting={submitting}
        manualToken={manualToken}
        result={modalResult}
        onChangeManualToken={setManualToken}
        onClearResult={() => setModalResult(null)}
        onClose={() => {
          setScannerOpen(false);
          setModalResult(null);
        }}
        onDetected={(code) => submitQrToken(code, true)}
      />

      {/* Attendance Rules Modal */}
      <Modal
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        title="Multi-Session Check-In / Out Rules"
        size="md"
      >
        <div className="space-y-2.5 text-[13px] text-[var(--text-muted)]">
          <p>
            <strong className="text-[var(--text-strong)]">1. Attendance Window:</strong> Daily Check-In opens at{" "}
            <strong className="text-[var(--text-strong)]">8:45 AM IST</strong> and Check-Out closes at{" "}
            <strong className="text-[var(--text-strong)]">4:30 PM IST</strong>.
          </p>
          <p>
            <strong className="text-[var(--text-strong)]">2. Unlimited Daily Sessions:</strong> You can check in and
            out multiple times a day. Each Check-In must be checked out before starting the next session.
          </p>
          <p>
            <strong className="text-[var(--text-strong)]">3. Total Time Calculation:</strong> Every completed
            session&apos;s exact duration is summed into Today&apos;s Total Time and Total Studio Hours.
          </p>
          <p>
            <strong className="text-[var(--text-strong)]">4. Reward Cutoff (4:35 PM IST):</strong> If you forget to
            check out or have no active approved leave by 4:35 PM IST, year-wise reward deduction applies. No
            Check-In/Out extensions are available.
          </p>
        </div>
      </Modal>
    </div>
  );
}
