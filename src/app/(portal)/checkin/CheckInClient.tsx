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
import { CHECKIN_OPEN_MINUTES, CHECKIN_TIMING_ENFORCED, CHECKOUT_CUTOFF_MINUTES } from "@/lib/constants";
import { formatDay, minutesSinceMidnight } from "@/lib/dates";
import { cn } from "@/lib/utils";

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
  status: string;
  sessions: CheckInSessionRow[];
};

const WEEKDAYS = ["S", "M", "T", "W", "T", "F", "S"] as const;

export function CheckInClient({
  today,
  serverNow,
  initialRecords,
  initialQrToken,
  openScannerInitially = false,
}: {
  today: string;
  serverNow: number;
  initialRecords: CheckInRow[];
  initialQrToken: string | null;
  openScannerInitially?: boolean;
}) {
  const router = useRouter();
  const toast = useToast();

  const [records, setRecords] = useState<CheckInRow[]>(initialRecords);
  useEffect(() => {
    setRecords(initialRecords);
  }, [initialRecords]);

  const [nowMs, setNowMs] = useState<number>(serverNow);
  const [calMonth, setCalMonth] = useState(() => today.slice(0, 7));
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [logFilter, setLogFilter] = useState<"ALL" | "COMPLETED" | "ACTIVE" | "ALERT">("ALL");
  const [scannerOpen, setScannerOpen] = useState(openScannerInitially);
  const [manualToken, setManualToken] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [modalResult, setModalResult] = useState<QrScanResult | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [expandedDate, setExpandedDate] = useState<string | null>(today);
  const [scanFeedback, setScanFeedback] = useState<{
    tone: "green" | "red" | "amber" | "blue";
    title: string;
    detail: string;
  } | null>(null);

  const consumedInitialQrRef = useRef(false);

  // Live 15s clock tick for active session elapsed duration & deadline countdown
  useEffect(() => {
    const offset = Date.now() - serverNow;
    const tick = () => setNowMs(Date.now() - offset);
    const id = window.setInterval(tick, 15_000);
    return () => window.clearInterval(id);
  }, [serverNow]);

  const nowMins = useMemo(() => minutesSinceMidnight(new Date(nowMs)), [nowMs]);
  const beforeOpening = CHECKIN_TIMING_ENFORCED && nowMins < CHECKIN_OPEN_MINUTES;
  const afterDeadline = CHECKIN_TIMING_ENFORCED && nowMins > CHECKOUT_CUTOFF_MINUTES;
  const minsUntilDeadline = Math.max(0, CHECKOUT_CUTOFF_MINUTES - nowMins);
  const deadlineApproaching = CHECKIN_TIMING_ENFORCED && !beforeOpening && !afterDeadline && minsUntilDeadline <= 30;

  const recordByDate = useMemo(() => {
    const map = new Map<string, CheckInRow>();
    for (const r of records) map.set(r.date, r);
    return map;
  }, [records]);

  const todayRecord = recordByDate.get(today) ?? null;
  const todaySessions = useMemo(() => todayRecord?.sessions ?? [], [todayRecord]);
  const openSession = useMemo(
    () => todaySessions.find((s) => s.status === "OPEN" || !s.checkOutAt) ?? null,
    [todaySessions]
  );
  const completedCount = todayRecord?.completedSessionCount ?? 0;
  const totalMinutes = todayRecord?.totalMinutes ?? 0;
  const incompleteCount = todaySessions.filter((s) => s.status !== "COMPLETED" || !s.checkOutAt).length;

  const liveElapsedMins = useMemo(() => {
    if (!openSession) return null;
    const startMs = new Date(openSession.checkInAt).getTime();
    if (Number.isNaN(startMs)) return null;
    return Math.max(0, Math.round((nowMs - startMs) / 60000));
  }, [openSession, nowMs]);

  const submitQrToken = useCallback(
    async (rawToken: string, fromModal = false) => {
      const cleaned = rawToken.trim();
      if (!cleaned) {
        toast.warning("Invalid QR code", "Scan a valid QR or enter the 6-digit code.");
        return;
      }
      setSubmitting(true);
      try {
        const res = await fetch("/api/checkin", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token: cleaned }),
        });
        const payload = await res.json();
        if (!payload.ok) {
          const errMsg = payload.error ?? "Could not process QR scan.";
          setScanFeedback({
            tone: res.status === 403 ? "amber" : "red",
            title:
              res.status === 403
                ? "Action Restricted"
                : res.status === 409
                  ? "Already Recorded"
                  : "Scan Failed",
            detail: errMsg,
          });
          if (fromModal) {
            setModalResult({
              tone: res.status === 403 ? "amber" : "red",
              title:
                res.status === 403
                  ? "Action Restricted"
                  : res.status === 409
                    ? "Already Recorded"
                    : "Scan Rejected",
              detail: errMsg,
            });
          } else {
            toast.error("Scan rejected", errMsg);
          }
          return;
        }

        const updated: CheckInRow = payload.data.record;
        setRecords((prev) => {
          const withoutToday = prev.filter((r) => r.date !== updated.date);
          return [updated, ...withoutToday].sort((a, b) => b.date.localeCompare(a.date));
        });
        setManualToken("");
        setScanFeedback({
          tone: "green",
          title: payload.data.action === "CHECK_IN" ? "Checked In" : "Checked Out",
          detail: payload.data.message,
        });
        if (fromModal) {
          setModalResult({
            tone: "green",
            title: payload.data.action === "CHECK_IN" ? "Checked In" : "Checked Out",
            detail: payload.data.message,
          });
        } else {
          toast.success(
            payload.data.action === "CHECK_IN" ? "Checked In" : "Checked Out",
            payload.data.message
          );
        }
        router.refresh();
      } catch {
        const netMsg = "Network error — check your connection and try again.";
        setScanFeedback({ tone: "red", title: "Network Error", detail: netMsg });
        if (fromModal) {
          setModalResult({ tone: "red", title: "Network Error", detail: netMsg });
        } else {
          toast.error("Network error");
        }
      } finally {
        setSubmitting(false);
      }
    },
    [router, toast]
  );

  useEffect(() => {
    if (consumedInitialQrRef.current || !initialQrToken) return;
    consumedInitialQrRef.current = true;
    void submitQrToken(initialQrToken, false);
  }, [initialQrToken, submitQrToken]);

  // ── Dynamic Primary Action State (States 1–4) ─────────────────────────────
  const uiState: "DEADLINE_REACHED" | "BEFORE_OPEN" | "CHECKED_IN" | "CHECKED_OUT" | "NOT_CHECKED_IN" =
    afterDeadline
      ? "DEADLINE_REACHED"
      : openSession
        ? "CHECKED_IN"
        : completedCount > 0
          ? "CHECKED_OUT"
          : beforeOpening
            ? "BEFORE_OPEN"
            : "NOT_CHECKED_IN";

  const filteredRecords = useMemo(() => {
    return records.filter((r) => {
      if (selectedDate && r.date !== selectedDate) return false;
      if (logFilter === "COMPLETED") return !r.hasOpenSession && (r.completedSessionCount > 0 || r.status === "CHECKED_OUT");
      if (logFilter === "ACTIVE") return r.hasOpenSession || (Boolean(r.checkInAt) && !r.checkOutAt);
      if (logFilter === "ALERT") return r.hasOpenSession && r.date < today;
      return true;
    });
  }, [records, selectedDate, logFilter, today]);

  // ── Calendar grid for selected month ──────────────────────────────────────
  const calendarCells = useMemo(() => {
    const [y, m] = calMonth.split("-").map(Number);
    const first = new Date(y, m - 1, 1);
    const days = new Date(y, m, 0).getDate();
    const cells: Array<{ key: string; day: number } | null> = [];
    for (let i = 0; i < first.getDay(); i++) cells.push(null);
    for (let d = 1; d <= days; d++) {
      cells.push({ key: `${calMonth}-${String(d).padStart(2, "0")}`, day: d });
    }
    return cells;
  }, [calMonth]);

  return (
    <div className="space-y-5">
      {/* ── A. Daily Attendance Dashboard & Dynamic Primary Action ────────── */}
      <Card padded={false} thread className="overflow-hidden">
        <div className="p-5 sm:p-6 space-y-5">
          {/* Header Row: Date, Window Timings, Status */}
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-[11.5px] font-semibold uppercase tracking-wider text-[var(--text-faint)]">
                {formatDay(today, "long")}
              </p>
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                <h2 className="text-[20px] sm:text-[22px] font-bold tracking-tight text-[var(--text-strong)]">
                  {uiState === "CHECKED_IN"
                    ? `Session #${openSession?.sessionNumber} Active`
                    : uiState === "CHECKED_OUT"
                      ? `${completedCount} Session${completedCount === 1 ? "" : "s"} Completed`
                      : uiState === "DEADLINE_REACHED"
                        ? openSession
                          ? "Missed Final Check-Out"
                          : "Daily Window Closed"
                        : uiState === "BEFORE_OPEN"
                          ? "Opens at 8:40 AM IST"
                          : "Ready to Check In"}
                </h2>
                {uiState === "CHECKED_IN" ? (
                  <Badge tone="blue">Checked In</Badge>
                ) : uiState === "CHECKED_OUT" ? (
                  <Badge tone="green">Checked Out</Badge>
                ) : uiState === "DEADLINE_REACHED" && openSession ? (
                  <Badge tone="red">Incomplete Session</Badge>
                ) : uiState === "DEADLINE_REACHED" ? (
                  <Badge tone="slate">Closed (4:40 PM)</Badge>
                ) : (
                  <Badge tone="amber">Not Checked In</Badge>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[11.5px]">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--line-default)] bg-[var(--surface-sunken)] px-3 py-1 font-medium text-[var(--text-muted)]">
                <Icon name="clock" className="h-3.5 w-3.5 text-[#1a73e8]" />
                Opens: <strong className="text-[var(--text-strong)]">8:40 AM</strong>
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--line-default)] bg-[var(--surface-sunken)] px-3 py-1 font-medium text-[var(--text-muted)]">
                <Icon name="clock" className="h-3.5 w-3.5 text-[#ea4335]" />
                Deadline: <strong className="text-[var(--text-strong)]">4:40 PM</strong>
                {!beforeOpening && !afterDeadline ? (
                  <span className="text-[11px] text-[var(--text-faint)]">
                    ({formatDurationMinutes(minsUntilDeadline)} left)
                  </span>
                ) : null}
              </span>
              <button
                type="button"
                onClick={() => setHelpOpen(true)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[var(--line-default)] text-[var(--text-muted)] hover:bg-[var(--surface-inset)] cursor-pointer"
                aria-label="Attendance rules"
              >
                <Icon name="info" className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Approaching deadline reminder */}
          {deadlineApproaching && openSession ? (
            <div className="flex items-center gap-2.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-[12.5px] font-medium text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
              <Icon name="alert" className="h-4 w-4 shrink-0 text-amber-600" />
              <span>
                Final Check-Out deadline is in <strong>{formatDurationMinutes(minsUntilDeadline)}</strong> (4:40 PM IST). Scan Check-Out QR before 4:40 PM to avoid a missed Check-Out deduction.
              </span>
            </div>
          ) : null}

          {/* Missed Check-Out warning (State 4 with open session) */}
          {afterDeadline && openSession ? (
            <div className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-[12.5px] text-red-900 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-200">
              <Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <div>
                <p className="font-semibold">Final Check-Out Missed (4:40 PM Deadline Passed)</p>
                <p className="mt-0.5 text-[12px] opacity-90">
                  Session #{openSession.sessionNumber} (checked in at {formatIstTime(openSession.checkInAt)}) was not closed by 4:40 PM IST. Incomplete sessions do not count toward daily duration and trigger the configured missed Check-Out Reward Points rule.
                </p>
              </div>
            </div>
          ) : null}

          {/* Primary Action Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-[var(--line-soft)] bg-[var(--surface-sunken)] p-4">
            <div className="space-y-0.5">
              {uiState === "CHECKED_IN" && openSession ? (
                <>
                  <p className="text-[13.5px] font-semibold text-[var(--text-strong)]">
                    Checked in at {formatIstTime(openSession.checkInAt)} · Elapsed{" "}
                    <span className="text-[#1a73e8] tabular-nums">
                      {formatDurationMinutes(liveElapsedMins ?? 0)}
                    </span>
                  </p>
                  <p className="text-[12px] text-[var(--text-muted)]">
                    You must Check-Out before starting another Check-In session.
                  </p>
                </>
              ) : uiState === "CHECKED_OUT" ? (
                <>
                  <p className="text-[13.5px] font-semibold text-[var(--text-strong)]">
                    {completedCount} completed session{completedCount === 1 ? "" : "s"} ·{" "}
                    <span className="text-emerald-600 dark:text-emerald-400 tabular-nums">
                      {formatDurationMinutes(totalMinutes)}
                    </span>{" "}
                    accumulated today
                  </p>
                  <p className="text-[12px] text-[var(--text-muted)]">
                    Returning to campus? Scan Check-In QR to start Session #{todaySessions.length + 1}.
                  </p>
                </>
              ) : uiState === "BEFORE_OPEN" ? (
                <>
                  <p className="text-[13.5px] font-semibold text-[var(--text-strong)]">
                    Check-In opens at 8:40 AM IST
                  </p>
                  <p className="text-[12px] text-[var(--text-muted)]">
                    You can scan the Check-In QR once the daily window opens.
                  </p>
                </>
              ) : uiState === "DEADLINE_REACHED" ? (
                <>
                  <p className="text-[13.5px] font-semibold text-[var(--text-strong)]">
                    {openSession
                      ? "Attendance window closed with an open session"
                      : completedCount > 0
                        ? `Day completed — ${formatDurationMinutes(totalMinutes)} across ${completedCount} session${completedCount === 1 ? "" : "s"}`
                        : "Attendance window closed at 4:40 PM IST"}
                  </p>
                  <p className="text-[12px] text-[var(--text-muted)]">
                    Daily Check-In / Check-Out actions are closed for today.
                  </p>
                </>
              ) : (
                <>
                  <p className="text-[13.5px] font-semibold text-[var(--text-strong)]">
                    No sessions logged today yet
                  </p>
                  <p className="text-[12px] text-[var(--text-muted)]">
                    Scan the Check-In QR to start Session #1. Multiple entries/exits are supported until 4:40 PM.
                  </p>
                </>
              )}
            </div>

            <div className="shrink-0">
              {uiState === "DEADLINE_REACHED" || uiState === "BEFORE_OPEN" ? (
                <Button variant="secondary" disabled icon="qr" className="w-full sm:w-auto">
                  {uiState === "BEFORE_OPEN" ? "Opens 8:40 AM" : "Window Closed"}
                </Button>
              ) : (
                <Button
                  variant="primary"
                  icon="qr"
                  onClick={() => {
                    setModalResult(null);
                    setScannerOpen(true);
                  }}
                  className="w-full sm:w-auto"
                >
                  {uiState === "CHECKED_IN"
                    ? "Scan Check-Out QR"
                    : uiState === "CHECKED_OUT"
                      ? "Check-In Again (QR)"
                      : "Scan Check-In QR"}
                </Button>
              )}
            </div>
          </div>

          {/* Scan Feedback Banner */}
          {scanFeedback ? (
            <div
              className={cn(
                "flex items-start justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-[12.5px]",
                scanFeedback.tone === "green"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200"
                  : scanFeedback.tone === "amber"
                    ? "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200"
                    : "border-red-200 bg-red-50 text-red-900 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-200"
              )}
            >
              <div>
                <p className="font-semibold">{scanFeedback.title}</p>
                <p className="text-[12px] opacity-90">{scanFeedback.detail}</p>
              </div>
              <button
                type="button"
                onClick={() => setScanFeedback(null)}
                className="text-xs opacity-60 hover:opacity-100 cursor-pointer"
                aria-label="Dismiss"
              >
                ✕
              </button>
            </div>
          ) : null}

          {/* KPI Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            <div className="rounded-xl border border-[var(--line-soft)] bg-[var(--surface-raised)] p-3">
              <p className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--text-faint)]">
                Total Time
              </p>
              <p className="mt-1 text-[17px] font-bold tabular-nums text-[var(--text-strong)]">
                {completedCount > 0 ? formatDurationMinutes(totalMinutes) : "0m"}
              </p>
            </div>
            <div className="rounded-xl border border-[var(--line-soft)] bg-[var(--surface-raised)] p-3">
              <p className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--text-faint)]">
                Completed
              </p>
              <p className="mt-1 text-[17px] font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                {completedCount}
              </p>
            </div>
            <div className="rounded-xl border border-[var(--line-soft)] bg-[var(--surface-raised)] p-3">
              <p className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--text-faint)]">
                Incomplete
              </p>
              <p className={cn("mt-1 text-[17px] font-bold tabular-nums", incompleteCount > 0 ? "text-amber-600" : "text-[var(--text-strong)]")}>
                {incompleteCount}
              </p>
            </div>
            <div className="rounded-xl border border-[var(--line-soft)] bg-[var(--surface-raised)] p-3">
              <p className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--text-faint)]">
                First In
              </p>
              <p className="mt-1 text-[14px] font-semibold tabular-nums text-[var(--text-strong)]">
                {formatIstTime(todayRecord?.checkInAt)}
              </p>
            </div>
            <div className="col-span-2 sm:col-span-1 rounded-xl border border-[var(--line-soft)] bg-[var(--surface-raised)] p-3">
              <p className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--text-faint)]">
                Latest Out
              </p>
              <p className="mt-1 text-[14px] font-semibold tabular-nums text-[var(--text-strong)]">
                {formatIstTime(todayRecord?.checkOutAt)}
              </p>
            </div>
          </div>
        </div>
      </Card>

      {/* ── B. Today's Session Timeline ───────────────────────────────────── */}
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5">
          <div>
            <h3 className="text-[15px] font-bold text-[var(--text-strong)]">
              Today&apos;s Sessions ({todaySessions.length})
            </h3>
            <p className="text-[12px] text-[var(--text-muted)]">
              Only completed sessions count toward today&apos;s accumulated attendance duration.
            </p>
          </div>
          {completedCount > 0 ? (
            <Badge tone="green">Total: {formatDurationMinutes(totalMinutes)}</Badge>
          ) : null}
        </div>

        {todaySessions.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[var(--line-default)] p-6 text-center text-[12.5px] text-[var(--text-muted)]">
            No Check-In sessions recorded today yet.
          </div>
        ) : (
          <div className="space-y-2.5">
            {todaySessions.map((s) => {
              const isCompleted = s.status === "COMPLETED" && Boolean(s.checkOutAt);
              return (
                <div
                  key={s.id}
                  className={cn(
                    "flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-xl border p-3.5",
                    isCompleted
                      ? "border-[var(--line-soft)] bg-[var(--surface-raised)]"
                      : "border-amber-300 bg-amber-50/70 dark:border-amber-800 dark:bg-amber-950/20"
                  )}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={cn(
                        "grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[12px] font-bold tabular-nums",
                        isCompleted
                          ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                          : "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                      )}
                    >
                      #{s.sessionNumber}
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[13px] font-semibold text-[var(--text-strong)] tabular-nums">
                          {formatIstTime(s.checkInAt)} →{" "}
                          {s.checkOutAt ? formatIstTime(s.checkOutAt) : "Not checked out"}
                        </span>
                        <Badge tone={isCompleted ? "green" : afterDeadline ? "red" : "amber"}>
                          {isCompleted ? "Completed" : afterDeadline ? "Incomplete" : "Active"}
                        </Badge>
                        {s.source === "ADMIN" ? <Badge tone="blue">Admin</Badge> : null}
                      </div>
                      {s.correctionReason ? (
                        <p className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">
                          Note: {s.correctionReason}
                        </p>
                      ) : null}
                    </div>
                  </div>
                  <div className="text-left sm:text-right shrink-0">
                    <p className="text-[13.5px] font-bold tabular-nums text-[var(--text-strong)]">
                      {isCompleted
                        ? formatDurationMinutes(s.durationMinutes)
                        : formatDurationMinutes(liveElapsedMins ?? 0)}
                    </p>
                    <p className="text-[11px] text-[var(--text-faint)]">
                      {isCompleted ? "Counted" : "Live (not counted until out)"}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* ── C. Calendar + Historical Daily Summaries ──────────────────────── */}
      <div className="grid gap-5 lg:grid-cols-[320px_minmax(0,1fr)]">
        <Card>
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-[14px] font-bold text-[var(--text-strong)]">Monthly Calendar</h3>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  const [y, m] = calMonth.split("-").map(Number);
                  const d = new Date(y, m - 2, 1);
                  setCalMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
                }}
                className="h-7 w-7 rounded-lg border border-[var(--line-default)] text-xs cursor-pointer"
              >
                ‹
              </button>
              <span className="px-2 text-[12px] font-semibold tabular-nums">{calMonth}</span>
              <button
                type="button"
                onClick={() => {
                  const [y, m] = calMonth.split("-").map(Number);
                  const d = new Date(y, m, 1);
                  setCalMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
                }}
                className="h-7 w-7 rounded-lg border border-[var(--line-default)] text-xs cursor-pointer"
              >
                ›
              </button>
            </div>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-bold text-[var(--text-faint)] mb-1">
            {WEEKDAYS.map((w, i) => (
              <span key={i}>{w}</span>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {calendarCells.map((cell, idx) => {
              if (!cell) return <span key={`e-${idx}`} />;
              const rec = recordByDate.get(cell.key);
              const isSelected = selectedDate === cell.key;
              const isDone = rec && !rec.hasOpenSession && (rec.completedSessionCount > 0 || rec.status === "CHECKED_OUT");
              const isOpen = rec && (rec.hasOpenSession || (Boolean(rec.checkInAt) && !rec.checkOutAt));
              return (
                <button
                  key={cell.key}
                  type="button"
                  onClick={() => setSelectedDate(isSelected ? null : cell.key)}
                  className={cn(
                    "h-8 rounded-lg text-[11.5px] font-semibold tabular-nums transition-colors cursor-pointer",
                    isSelected
                      ? "bg-[#1a73e8] text-white"
                      : isDone
                        ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
                        : isOpen
                          ? "bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300"
                          : "hover:bg-[var(--surface-sunken)] text-[var(--text-muted)]"
                  )}
                >
                  {cell.day}
                </button>
              );
            })}
          </div>
        </Card>

        <Card>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5">
            <h3 className="text-[14px] font-bold text-[var(--text-strong)]">
              Attendance History ({filteredRecords.length})
            </h3>
            <div className="flex flex-wrap items-center gap-1.5">
              {(["ALL", "COMPLETED", "ACTIVE", "ALERT"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setLogFilter(f)}
                  className={cn(
                    "rounded-full px-2.5 py-1 text-[11px] font-semibold cursor-pointer",
                    logFilter === f
                      ? "bg-[#1a73e8] text-white"
                      : "bg-[var(--surface-sunken)] text-[var(--text-muted)]"
                  )}
                >
                  {f === "ALL" ? "All" : f === "COMPLETED" ? "Completed" : f === "ACTIVE" ? "Open" : "Missed Out"}
                </button>
              ))}
              {selectedDate ? (
                <button
                  type="button"
                  onClick={() => setSelectedDate(null)}
                  className="rounded-full border border-[var(--line-default)] px-2.5 py-1 text-[11px] font-medium cursor-pointer"
                >
                  Clear date
                </button>
              ) : null}
            </div>
          </div>

          {filteredRecords.length === 0 ? (
            <div className="py-8 text-center text-[12.5px] text-[var(--text-muted)]">
              No attendance records match this filter.
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredRecords.map((r) => {
                const isExpanded = expandedDate === r.date;
                const hasSessions = r.sessions && r.sessions.length > 0;
                return (
                  <div
                    key={r.id}
                    className="rounded-xl border border-[var(--line-soft)] bg-[var(--surface-raised)] p-3.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[13.5px] font-bold text-[var(--text-strong)]">
                            {formatDay(r.date, "medium")}
                          </span>
                          {r.hasOpenSession ? (
                            <Badge tone={r.date < today || afterDeadline ? "red" : "amber"}>
                              {r.date < today || afterDeadline ? "Missed Check-Out" : "Open Session"}
                            </Badge>
                          ) : r.status === "CHECKED_OUT" ? (
                            <Badge tone="green">Completed</Badge>
                          ) : (
                            <Badge tone="slate">{r.status}</Badge>
                          )}
                          {!r.isMultiSession ? <Badge tone="slate">Legacy</Badge> : null}
                        </div>
                        <p className="mt-1 text-[12px] text-[var(--text-muted)] tabular-nums">
                          First In: {formatIstTime(r.checkInAt)} · Latest Out: {formatIstTime(r.checkOutAt)} ·{" "}
                          {hasSessions ? `${r.completedSessionCount} completed session${r.completedSessionCount === 1 ? "" : "s"} · ` : ""}
                          Total: <strong>{formatDurationMinutes(r.totalMinutes)}</strong>
                        </p>
                      </div>
                      {hasSessions ? (
                        <button
                          type="button"
                          onClick={() => setExpandedDate(isExpanded ? null : r.date)}
                          className="rounded-lg border border-[var(--line-default)] px-2.5 py-1 text-[11.5px] font-semibold text-[var(--text-muted)] hover:bg-[var(--surface-sunken)] cursor-pointer"
                        >
                          {isExpanded ? "Hide sessions" : `View ${r.sessions.length} session${r.sessions.length === 1 ? "" : "s"}`}
                        </button>
                      ) : null}
                    </div>

                    {isExpanded && hasSessions ? (
                      <div className="mt-3 space-y-1.5 border-t border-[var(--line-soft)] pt-2.5">
                        {r.sessions.map((s) => (
                          <div
                            key={s.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--surface-sunken)] px-3 py-2 text-[12px]"
                          >
                            <span className="font-medium tabular-nums">
                              #{s.sessionNumber}: {formatIstTime(s.checkInAt)} →{" "}
                              {s.checkOutAt ? formatIstTime(s.checkOutAt) : "Incomplete"}
                            </span>
                            <span className="font-semibold tabular-nums">
                              {s.status === "COMPLETED" ? formatDurationMinutes(s.durationMinutes) : "—"}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      </div>

      {/* ── QR Scanner Modal ──────────────────────────────────────────────── */}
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
        onDetected={(token) => submitQrToken(token, true)}
      />

      {/* ── Rules Help Modal ──────────────────────────────────────────────── */}
      <Modal open={helpOpen} onClose={() => setHelpOpen(false)} title="Multi-Session Attendance Rules">
        <ul className="space-y-2 text-[13px] text-[var(--text-muted)] leading-relaxed">
          <li>• <strong>Daily Window:</strong> Check-In opens at <strong>8:40 AM IST</strong>; final Check-Out deadline is <strong>4:40 PM IST</strong> (inclusive).</li>
          <li>• <strong>Multiple Sessions:</strong> You may Check-In and Check-Out multiple times per day. Every Check-In must be closed by a Check-Out before starting a new session.</li>
          <li>• <strong>Accumulated Duration:</strong> Only completed sessions (with both Check-In and Check-Out) count toward your daily total.</li>
          <li>• <strong>No Extensions:</strong> Leaving an open session unclosed after 4:40 PM IST triggers the configured Missed Check-Out Reward Points rule.</li>
        </ul>
      </Modal>
    </div>
  );
}
