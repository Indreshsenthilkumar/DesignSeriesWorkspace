"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { QrReaderModal, type QrScanResult } from "@/components/features/QrReaderModal";
import { Badge, StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { formatDurationMinutes, formatIstTime } from "@/lib/checkin";
import { CHECKIN_OPEN_MINUTES, CHECKOUT_CUTOFF_MINUTES, formatRewardPercent } from "@/lib/constants";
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

const WEEKDAYS = ["S", "M", "T", "W", "T", "F", "S"] as const;

export function CheckInClient({
  today,
  serverNow,
  initialRecords,
  initialQrToken,
  openScannerInitially = false,
  attendanceSummary,
}: {
  today: string;
  serverNow: number;
  initialRecords: CheckInRow[];
  initialQrToken: string | null;
  openScannerInitially?: boolean;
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
  const [calMonth, setCalMonth] = useState(() => today.slice(0, 7));
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [logFilter, setLogFilter] = useState<"ALL" | "COMPLETED" | "ACTIVE" | "ALERT">("ALL");
  const [scannerOpen, setScannerOpen] = useState(openScannerInitially);
  const [manualToken, setManualToken] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [modalResult, setModalResult] = useState<QrScanResult | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [todaySessionsOpen, setTodaySessionsOpen] = useState(false);
  const [expandedDate, setExpandedDate] = useState<string | null>(null);
  const [showAllHistory, setShowAllHistory] = useState(false);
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
  const beforeOpening = nowMins < CHECKIN_OPEN_MINUTES;
  const afterDeadline = nowMins > CHECKOUT_CUTOFF_MINUTES;
  const minsUntilDeadline = Math.max(0, CHECKOUT_CUTOFF_MINUTES - nowMins);
  const deadlineApproaching = !beforeOpening && !afterDeadline && minsUntilDeadline <= 30;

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
  const completedTodaySessions = useMemo(
    () => todaySessions.filter((s) => s.status === "COMPLETED" && s.checkOutAt !== null),
    [todaySessions]
  );

  // Support legacy today records that have checkInAt without CheckInSession rows
  const legacyOpenToday = Boolean(
    todayRecord && todaySessions.length === 0 && todayRecord.checkInAt && !todayRecord.checkOutAt
  );
  const isCurrentlyCheckedIn = Boolean(openSession || legacyOpenToday);
  const completedCount =
    todaySessions.length > 0
      ? completedTodaySessions.length
      : todayRecord?.checkOutAt
        ? 1
        : 0;
  const totalMinutesToday =
    todaySessions.length > 0
      ? completedTodaySessions.reduce((sum, s) => sum + (s.durationMinutes ?? 0), 0)
      : todayRecord?.totalMinutes ?? 0;

  const firstInToday = todaySessions[0]?.checkInAt ?? todayRecord?.checkInAt ?? null;
  void firstInToday;

  // Cumulative hours across all logged days & current calendar month
  const { totalMinutesAllDays, totalDaysLogged, totalMinutesMonth } = useMemo(() => {
    let allMins = 0;
    let monthMins = 0;
    let daysWithHours = 0;
    for (const r of records) {
      const m = typeof r.totalMinutes === "number" && r.totalMinutes > 0 ? r.totalMinutes : 0;
      if (m > 0) {
        allMins += m;
        daysWithHours += 1;
        if (r.date.startsWith(calMonth)) monthMins += m;
      }
    }
    return {
      totalMinutesAllDays: allMins,
      totalDaysLogged: daysWithHours,
      totalMinutesMonth: monthMins,
    };
  }, [records, calMonth]);

  const activeElapsedMins = useMemo(() => {
    const startIso = openSession?.checkInAt ?? (legacyOpenToday ? todayRecord?.checkInAt : null);
    if (!startIso) return 0;
    return Math.max(0, Math.round((nowMs - new Date(startIso).getTime()) / 60_000));
  }, [openSession, legacyOpenToday, todayRecord, nowMs]);

  const uiState:
    | "DEADLINE_REACHED"
    | "BEFORE_OPEN"
    | "CHECKED_IN"
    | "CHECKED_OUT"
    | "NOT_CHECKED_IN" = afterDeadline
    ? "DEADLINE_REACHED"
    : isCurrentlyCheckedIn
      ? "CHECKED_IN"
      : completedCount > 0
        ? "CHECKED_OUT"
        : beforeOpening
          ? "BEFORE_OPEN"
          : "NOT_CHECKED_IN";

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
        setTodaySessionsOpen(true);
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
    [router, submitting, toast]
  );

  useEffect(() => {
    if (!initialQrToken || consumedInitialQrRef.current) return;
    consumedInitialQrRef.current = true;
    void submitQrToken(initialQrToken, false);
  }, [initialQrToken, submitQrToken]);

  const calendarDays = useMemo(() => {
    const [yStr, mStr] = calMonth.split("-");
    const year = Number(yStr);
    const month = Number(mStr);
    const first = new Date(Date.UTC(year, month - 1, 1));
    const startPad = first.getUTCDay();
    const totalDays = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const cells: Array<{ date: string | null; day: number | null }> = [];
    for (let i = 0; i < startPad; i++) cells.push({ date: null, day: null });
    for (let d = 1; d <= totalDays; d++) {
      const dd = String(d).padStart(2, "0");
      cells.push({ date: `${calMonth}-${dd}`, day: d });
    }
    return cells;
  }, [calMonth]);

  const shiftMonth = (delta: number) => {
    const [y, m] = calMonth.split("-").map(Number);
    const d = new Date(Date.UTC(y, m - 1 + delta, 1));
    setCalMonth(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`);
    setSelectedDate(null);
  };

  const filteredRecords = useMemo(() => {
    return records.filter((r) => {
      if (selectedDate && r.date !== selectedDate) return false;
      if (logFilter === "COMPLETED") {
        return !r.hasOpenSession && (r.completedSessionCount > 0 || r.status === "CHECKED_OUT");
      }
      if (logFilter === "ACTIVE") {
        return r.hasOpenSession || r.status === "CHECKED_IN";
      }
      if (logFilter === "ALERT") {
        return Boolean(r.blockedCheckoutAt || r.hasOpenSession || (r.checkInAt && !r.checkOutAt));
      }
      return true;
    });
  }, [records, selectedDate, logFilter]);

  const showAll = showAllHistory || logFilter !== "ALL" || Boolean(selectedDate);
  const displayedRecords = useMemo(
    () => (showAll ? filteredRecords : filteredRecords.slice(0, 5)),
    [filteredRecords, showAll]
  );

  return (
    <div className="space-y-3.5 sm:space-y-4">
      {/* 1. Compact 4-Column Summary Strip */}
      <section className="surface rounded-[20px] border border-[var(--line-default)] shadow-card px-2 py-3.5 sm:px-4 sm:py-4">
        <div className="grid grid-cols-4 divide-x divide-[var(--line-soft)] text-center">
          <div className="px-2 sm:px-3">
            <p className="text-[9.5px] sm:text-[11px] font-bold uppercase tracking-[0.06em] text-[#1a73e8]">
              Total
            </p>
            <p className="mt-1 text-[14px] sm:text-[19px] font-bold text-[var(--text-strong)] tabular-nums leading-tight whitespace-nowrap">
              {totalMinutesAllDays > 0 ? formatDurationMinutes(totalMinutesAllDays) : "0m"}
            </p>
            <p className="mt-0.5 text-[10px] sm:text-[11.5px] text-[var(--text-muted)]">
              {totalDaysLogged}d
            </p>
          </div>

          <div className="px-2 sm:px-3">
            <p className="text-[9.5px] sm:text-[11px] font-bold uppercase tracking-[0.06em] text-[#1e8e3e]">
              Month
            </p>
            <p className="mt-1 text-[14px] sm:text-[19px] font-bold text-[var(--text-strong)] tabular-nums leading-tight whitespace-nowrap">
              {totalMinutesMonth > 0 ? formatDurationMinutes(totalMinutesMonth) : "0m"}
            </p>
            <p className="mt-0.5 text-[10px] sm:text-[11.5px] text-[var(--text-muted)] tabular-nums">
              {calMonth.slice(5)}/{calMonth.slice(2, 4)}
            </p>
          </div>

          <div className="px-2 sm:px-3">
            <p className="text-[9.5px] sm:text-[11px] font-bold uppercase tracking-[0.06em] text-[#e37400]">
              Today
            </p>
            <p className="mt-1 text-[14px] sm:text-[19px] font-bold text-[var(--text-strong)] tabular-nums leading-tight whitespace-nowrap">
              {totalMinutesToday > 0 ? formatDurationMinutes(totalMinutesToday) : "0m"}
            </p>
            <p className="mt-0.5 text-[10px] sm:text-[11.5px] text-[var(--text-muted)]">
              {completedCount} sess
            </p>
          </div>

          <div className="px-2 sm:px-3">
            <p
              className={cn(
                "text-[9.5px] sm:text-[11px] font-bold uppercase tracking-[0.06em]",
                attendanceSummary.percentage >= 75 ? "text-[#1e8e3e]" : "text-[#d93025]"
              )}
            >
              Attend %
            </p>
            <p className="mt-1 text-[14px] sm:text-[19px] font-bold text-[var(--text-strong)] tabular-nums leading-tight whitespace-nowrap">
              {attendanceSummary.percentage}%
            </p>
            <p className="mt-0.5 text-[10px] sm:text-[11.5px] text-[var(--text-muted)]">
              {attendanceSummary.workingDays}d
            </p>
          </div>
        </div>
      </section>

      {/* 2. Hero Action Card with Brand 4-Color Thread */}
      <Card thread>
        <div className="flex flex-col gap-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11.5px] font-semibold text-[var(--text-muted)] whitespace-nowrap truncate">
                {formatDay(today, "medium")} ·{" "}
                <span className="sm:hidden">8:45–4:30</span>
                <span className="hidden sm:inline">8:45 AM – 4:30 PM</span>
                {!beforeOpening && !afterDeadline ? (
                  <span
                    className={cn(
                      "ml-1.5 font-semibold",
                      deadlineApproaching ? "text-[#b06000] dark:text-amber-300" : "text-[var(--color-brand-blue)]"
                    )}
                  >
                    · {Math.floor(minsUntilDeadline / 60)}h {minsUntilDeadline % 60}m left
                  </span>
                ) : null}
              </p>
              <button
                type="button"
                onClick={() => setHelpOpen(true)}
                aria-label="Check-In rules"
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--text-faint)] transition hover:bg-[var(--surface-inset)] hover:text-[var(--color-brand-blue)] cursor-pointer"
              >
                <Icon name="info" className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <h2 className="text-[18px] sm:text-[19px] font-bold tracking-tight text-[var(--text-strong)]">
                {uiState === "CHECKED_IN"
                  ? `Session #${openSession?.sessionNumber ?? 1} Active`
                  : uiState === "CHECKED_OUT"
                    ? `${completedCount} ${completedCount === 1 ? "Session" : "Sessions"} Completed`
                    : uiState === "DEADLINE_REACHED"
                      ? isCurrentlyCheckedIn
                        ? "Missed 4:30 PM Check-Out"
                        : completedCount > 0
                          ? `Day Closed · ${completedCount} Done`
                          : "Window Closed"
                      : uiState === "BEFORE_OPEN"
                        ? "Opens at 8:45 AM"
                        : "Ready to Check In"}
              </h2>
              {uiState === "CHECKED_IN" ? (
                <StatusBadge status="IN_PROGRESS" label="Checked In" />
              ) : uiState === "CHECKED_OUT" ? (
                <StatusBadge status="DONE" label="Checked Out" />
              ) : uiState === "DEADLINE_REACHED" && isCurrentlyCheckedIn ? (
                <StatusBadge status="OVERDUE" label="Incomplete" />
              ) : (
                <Badge tone="slate">{uiState === "BEFORE_OPEN" ? "Waiting" : "Not Checked In"}</Badge>
              )}
            </div>

            {uiState === "CHECKED_IN" ? (
              <p className="mt-1 text-[12.5px] text-[var(--text-muted)] tabular-nums">
                In at {formatIstTime(openSession?.checkInAt ?? todayRecord?.checkInAt)} ·{" "}
                {formatDurationMinutes(activeElapsedMins)} elapsed
              </p>
            ) : uiState === "DEADLINE_REACHED" && isCurrentlyCheckedIn ? (
              <p className="mt-1 text-[12.5px] text-[#c5221f] dark:text-rose-300">
                Unclosed session past 4:35 PM triggers reward deduction.
              </p>
            ) : null}
          </div>

          <div className="shrink-0">
            <Button
              size="lg"
              variant={uiState === "CHECKED_IN" ? "danger" : "primary"}
              icon="qr"
              disabled={submitting}
              onClick={() => setScannerOpen(true)}
              className="w-full sm:w-auto"
            >
              {beforeOpening || afterDeadline
                ? "Scan QR / Enter OTP"
                : uiState === "CHECKED_IN"
                  ? "Scan Check-Out QR"
                  : uiState === "CHECKED_OUT"
                    ? `Check In (Session #${completedCount + 1})`
                    : "Scan Check-In QR"}
            </Button>
          </div>
        </div>

        {/* Immediate Scan Feedback */}
        {scanFeedback ? (
          <div
            data-accent={scanFeedback.tone}
            className="mt-4 flex items-start justify-between gap-3 rounded-[12px] border px-3.5 py-2.5"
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

        {/* Expandable Dropdown for Today's Multi-Session Breakdown */}
        <div className="mt-4 border-t pt-3" style={{ borderColor: "var(--line-soft)" }}>
          <button
            type="button"
            onClick={() => setTodaySessionsOpen((v) => !v)}
            className="flex w-full items-center justify-between gap-2 rounded-[10px] px-2 py-1.5 text-left transition-colors hover:bg-[var(--surface-inset)] cursor-pointer"
          >
            <div className="flex items-center gap-2 min-w-0">
              <Icon name="clock" className="h-4 w-4 text-[var(--color-brand-blue)] shrink-0" />
              <span className="text-[13px] font-semibold text-[var(--text-strong)] whitespace-nowrap">
                Today&apos;s Sessions ({todaySessions.length})
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-[12px] font-semibold text-[var(--text-muted)] tabular-nums whitespace-nowrap">
                {totalMinutesToday > 0 ? formatDurationMinutes(totalMinutesToday) : "0m"}
              </span>
              <Icon
                name="chevron-down"
                className={cn(
                  "h-4 w-4 text-[var(--text-muted)] transition-transform shrink-0",
                  todaySessionsOpen && "rotate-180"
                )}
              />
            </div>
          </button>

          {todaySessionsOpen ? (
            <div className="mt-2.5 space-y-2">
              {todaySessions.length === 0 ? (
                legacyOpenToday || (todayRecord && todayRecord.checkInAt) ? (
                  <div className="surface-flat flex items-center justify-between gap-2 px-3 py-2.5">
                    <span className="text-[12px] sm:text-[12.5px] font-semibold text-[var(--text-strong)] tabular-nums whitespace-nowrap truncate">
                      #1 · {formatIstTime(todayRecord?.checkInAt)} –{" "}
                      {todayRecord?.checkOutAt ? formatIstTime(todayRecord.checkOutAt) : "Active"}
                    </span>
                    <Badge tone={todayRecord?.checkOutAt ? "green" : "amber"}>
                      {todayRecord?.checkOutAt
                        ? formatDurationMinutes(todayRecord.totalMinutes ?? 0)
                        : `${formatDurationMinutes(activeElapsedMins)}`}
                    </Badge>
                  </div>
                ) : (
                  <p className="py-2 text-center text-[12px] text-[var(--text-faint)]">
                    No sessions recorded today yet.
                  </p>
                )
              ) : (
                todaySessions.map((s) => {
                  const isOpen = s.status === "OPEN" || !s.checkOutAt;
                  return (
                    <div
                      key={s.id}
                      className="surface-flat flex items-center justify-between gap-2 px-3 py-2.5"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Badge tone={isOpen ? (afterDeadline ? "red" : "amber") : "green"}>
                          #{s.sessionNumber}
                        </Badge>
                        <div className="min-w-0">
                          <p className="text-[12px] sm:text-[12.5px] font-semibold text-[var(--text-strong)] tabular-nums whitespace-nowrap truncate">
                            {formatIstTime(s.checkInAt)} –{" "}
                            {s.checkOutAt ? formatIstTime(s.checkOutAt) : "Active"}
                          </p>
                          {s.source === "ADMIN_CORRECTION" ? (
                            <p className="text-[10.5px] text-[var(--text-muted)] truncate">
                              Edited{s.correctionReason ? ` · ${s.correctionReason}` : ""}
                            </p>
                          ) : null}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-[12px] font-bold text-[var(--text-strong)] tabular-nums whitespace-nowrap">
                          {isOpen
                            ? `${formatDurationMinutes(activeElapsedMins)}`
                            : formatDurationMinutes(s.durationMinutes ?? 0)}
                        </span>
                        <Badge tone={isOpen ? (afterDeadline ? "red" : "amber") : "green"}>
                          {isOpen ? (afterDeadline ? "Missed" : "Live") : "Done"}
                        </Badge>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          ) : null}
        </div>
      </Card>

      {/* 3. Monthly Calendar + Expandable Attendance History */}
      <div className="grid items-start gap-4 lg:grid-cols-12">
        <Card className="lg:col-span-5">
          <CardHeader
            title="Calendar"
            icon="calendar"
            action={
              <div className="flex items-center gap-1">
                <Button size="sm" variant="ghost" onClick={() => shiftMonth(-1)} aria-label="Previous month">
                  ‹
                </Button>
                <span className="px-1.5 text-[12px] font-semibold text-[var(--text-strong)] tabular-nums whitespace-nowrap">
                  {calMonth}
                </span>
                <Button size="sm" variant="ghost" onClick={() => shiftMonth(1)} aria-label="Next month">
                  ›
                </Button>
              </div>
            }
          />

          <div className="grid grid-cols-7 gap-1 text-center text-[10.5px] font-bold text-[var(--text-faint)] mb-1.5">
            {WEEKDAYS.map((w, idx) => (
              <span key={`${w}-${idx}`}>{w}</span>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1">
            {calendarDays.map((cell, idx) => {
              if (!cell.date || !cell.day) {
                return <span key={`pad-${idx}`} className="h-9" />;
              }
              const rec = recordByDate.get(cell.date);
              const isSelected = selectedDate === cell.date;
              const isToday = cell.date === today;
              const hasDone = Boolean(
                rec && !rec.hasOpenSession && (rec.completedSessionCount > 0 || rec.checkOutAt)
              );
              const hasOpen = Boolean(rec && (rec.hasOpenSession || (rec.checkInAt && !rec.checkOutAt)));

              return (
                <button
                  key={cell.date}
                  type="button"
                  onClick={() => setSelectedDate(isSelected ? null : cell.date)}
                  className={cn(
                    "h-9 rounded-[10px] text-[12px] font-semibold transition flex items-center justify-center cursor-pointer",
                    isSelected
                      ? "bg-[var(--color-brand-blue)] text-white"
                      : hasDone
                        ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                        : hasOpen
                          ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                          : "hover:bg-[var(--surface-inset)] text-[var(--text-muted)]",
                    isToday && !isSelected && "ring-1 ring-[var(--color-brand-blue)]"
                  )}
                >
                  {cell.day}
                </button>
              );
            })}
          </div>
        </Card>

        <Card className="lg:col-span-7">
          <div className="mb-3.5 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2.5">
              <span
                className="grid h-8 w-8 shrink-0 place-items-center rounded-[9px]"
                style={{ background: "var(--surface-inset)", color: "var(--text-muted)" }}
              >
                <Icon name="clipboard" className="h-4 w-4" />
              </span>
              <h2 className="text-[15px] font-semibold text-[var(--text-strong)]">
                Attendance History ({filteredRecords.length})
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-1">
              {(["ALL", "COMPLETED", "ACTIVE", "ALERT"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setLogFilter(f)}
                  className={cn(
                    "rounded-full px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer",
                    logFilter === f
                      ? "bg-[var(--color-brand-blue)] text-white"
                      : "bg-[var(--surface-inset)] text-[var(--text-muted)] hover:text-[var(--text-strong)]"
                  )}
                >
                  {f === "ALL" ? "Recent 5" : f === "COMPLETED" ? "Completed" : f === "ACTIVE" ? "Open" : "Alerts"}
                </button>
              ))}
              {selectedDate ? (
                <button
                  type="button"
                  onClick={() => setSelectedDate(null)}
                  className="rounded-full bg-[var(--surface-inset)] px-2.5 py-1 text-[11px] font-semibold text-[var(--color-brand-blue)] cursor-pointer"
                >
                  Clear {selectedDate}
                </button>
              ) : null}
            </div>
          </div>

          {displayedRecords.length === 0 ? (
            <EmptyState
              icon="calendar"
              title="No attendance records found"
              description="Try another filter or date."
            />
          ) : (
            <>
              <div className="space-y-2">
                {displayedRecords.map((row) => {
                  const isExpanded = expandedDate === row.date;
                  const hasSessions = row.sessions && row.sessions.length > 0;
                  const doneCount = hasSessions
                    ? row.sessions.filter((s) => s.status === "COMPLETED" && s.checkOutAt).length
                    : row.checkOutAt
                      ? 1
                      : 0;
                  const rowOpen = Boolean(row.hasOpenSession || (row.checkInAt && !row.checkOutAt && !hasSessions));

                  return (
                    <div key={row.id} className="surface-flat overflow-hidden">
                      <button
                        type="button"
                        onClick={() => setExpandedDate(isExpanded ? null : row.date)}
                        className="flex w-full items-center justify-between gap-2.5 px-3.5 py-2.5 text-left transition hover:bg-[var(--surface-inset)] cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                            <span className="text-[13px] font-semibold text-[var(--text-strong)]">
                              {formatDay(row.date, "medium")}
                            </span>
                            <Badge tone={rowOpen ? "amber" : doneCount > 0 ? "green" : row.status === "MISSED" ? "red" : "slate"}>
                              {rowOpen ? "Open" : doneCount > 0 ? `${doneCount} ${doneCount === 1 ? "Session" : "Sessions"}` : row.status === "MISSED" ? "Missed" : row.status}
                            </Badge>
                            {row.deductedPoints && row.deductedPoints > 0 ? (
                              <Badge tone="red">-{formatRewardPercent(row.deductedPoints)}</Badge>
                            ) : null}
                          </div>
                          <p className="mt-0.5 text-[11.5px] text-[var(--text-muted)] tabular-nums truncate">
                            {row.checkInAt ? formatIstTime(row.checkInAt) : "—"} →{" "}
                            {row.checkOutAt ? formatIstTime(row.checkOutAt) : "—"}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-[12.5px] font-bold text-[var(--text-strong)] tabular-nums">
                            {typeof row.totalMinutes === "number" && row.totalMinutes > 0
                              ? formatDurationMinutes(row.totalMinutes)
                              : "—"}
                          </span>
                          <Icon
                            name="chevron-down"
                            className={cn(
                              "h-4 w-4 text-[var(--text-muted)] transition-transform",
                              isExpanded && "rotate-180"
                            )}
                          />
                        </div>
                      </button>

                      {isExpanded ? (
                        <div
                          className="border-t px-3.5 py-2.5 space-y-1.5"
                          style={{ borderColor: "var(--line-soft)", background: "var(--surface-inset)" }}
                        >
                          {hasSessions ? (
                            row.sessions.map((s) => (
                              <div
                                key={s.id}
                                className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] tabular-nums"
                              >
                                <span className="font-medium text-[var(--text-strong)]">
                                  Session #{s.sessionNumber}: {formatIstTime(s.checkInAt)} →{" "}
                                  {s.checkOutAt ? formatIstTime(s.checkOutAt) : "Open"}
                                </span>
                                <span className="font-semibold text-[var(--text-muted)]">
                                  {s.durationMinutes != null ? formatDurationMinutes(s.durationMinutes) : "Incomplete"}
                                </span>
                              </div>
                            ))
                          ) : row.checkInAt || row.checkOutAt ? (
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] tabular-nums">
                              <span className="font-medium text-[var(--text-strong)]">
                                Session #1: {row.checkInAt ? formatIstTime(row.checkInAt) : "—"} →{" "}
                                {row.checkOutAt ? formatIstTime(row.checkOutAt) : "Open"}
                              </span>
                              <span className="font-semibold text-[var(--text-muted)]">
                                {typeof row.totalMinutes === "number" && row.totalMinutes > 0
                                  ? formatDurationMinutes(row.totalMinutes)
                                  : row.checkOutAt
                                    ? "0m"
                                    : "Incomplete"}
                              </span>
                            </div>
                          ) : (
                            <p className="text-[11.5px] text-[var(--text-muted)]">
                              {row.deductionReason || row.checkoutOverrideNote || "Marked Check-In & Check-Out by admin (0m)"}
                            </p>
                          )}
                          {row.deductedPoints && row.deductedPoints > 0 && (hasSessions || row.checkInAt || row.checkOutAt) ? (
                            <p className="text-[11.5px] font-medium text-[#c5221f] dark:text-rose-300">
                              Reward deducted (-{formatRewardPercent(row.deductedPoints)}): {row.deductionReason || "Missed Check-In / Check-Out"}
                            </p>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>

              {filteredRecords.length > 5 && logFilter === "ALL" && !selectedDate ? (
                <div className="mt-3 flex justify-center">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setShowAllHistory((v) => !v)}
                  >
                    {showAllHistory ? "Show recent 5" : `Show all (${filteredRecords.length})`}
                  </Button>
                </div>
              ) : null}
            </>
          )}
        </Card>
      </div>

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
