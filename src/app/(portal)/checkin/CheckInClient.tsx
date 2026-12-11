"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import jsQR from "jsqr";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Field, Input, Textarea } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { TBody, TD, TH, THead, TR, Table, TableWrap } from "@/components/ui/Table";
import { useToast } from "@/components/ui/Toast";
import { formatDurationMinutes, formatIstTime } from "@/lib/checkin";
import { CHECKOUT_CUTOFF_MINUTES, formatRewardPercent } from "@/lib/constants";
import { formatDay, minutesSinceMidnight } from "@/lib/dates";
import { cn } from "@/lib/utils";

export type CheckInRow = {
  id: string;
  date: string;
  checkInAt: string | null;
  checkOutAt: string | null;
  totalMinutes: number | null;
  checkoutOverride: boolean;
  checkoutViaExtension?: boolean;
  checkoutOverrideNote: string;
  blockedCheckoutAt: string | null;
  rewardPenalty: number | null;
  status: string;
};

type CheckoutExtInfo = {
  status: string;
  remark: string;
};

const WEEKDAYS = ["S", "M", "T", "W", "T", "F", "S"] as const;

export function CheckInClient({
  today,
  initialRecords,
  initialQrToken,
  openScannerInitially = false,
  initialAfterCutoff = false,
  initialCheckoutExtensions = {},
}: {
  today: string;
  initialRecords: CheckInRow[];
  initialQrToken: string | null;
  openScannerInitially?: boolean;
  initialAfterCutoff?: boolean;
  initialCheckoutExtensions?: Record<string, CheckoutExtInfo>;
}) {
  const router = useRouter();
  const toast = useToast();

  const [records, setRecords] = useState<CheckInRow[]>(initialRecords);
  const [checkoutExts, setCheckoutExts] = useState<Record<string, CheckoutExtInfo>>(
    initialCheckoutExtensions
  );
  useEffect(() => {
    setRecords(initialRecords);
  }, [initialRecords]);
  useEffect(() => {
    setCheckoutExts(initialCheckoutExtensions);
  }, [initialCheckoutExtensions]);
  const [afterCutoff, setAfterCutoff] = useState<boolean>(initialAfterCutoff);
  const [extDialogDate, setExtDialogDate] = useState<string | null>(null);
  const [calMonth, setCalMonth] = useState(() => today.slice(0, 7));
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [logFilter, setLogFilter] = useState<"ALL" | "COMPLETED" | "ACTIVE" | "ALERT">("ALL");
  const [scannerOpen, setScannerOpen] = useState(openScannerInitially);
  const [manualToken, setManualToken] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [liveElapsedMins, setLiveElapsedMins] = useState<number | null>(null);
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

  // Live studio timer + 4:45 PM IST check-out cutoff watch
  useEffect(() => {
    const syncCutoff = () => {
      setAfterCutoff(minutesSinceMidnight() > CHECKOUT_CUTOFF_MINUTES);
    };
    syncCutoff();
    const id = window.setInterval(syncCutoff, 30_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!todayRecord?.checkInAt || todayRecord.checkOutAt) {
      setLiveElapsedMins(null);
      return;
    }
    const startMs = new Date(todayRecord.checkInAt).getTime();
    const update = () => {
      const diff = Math.max(0, Math.floor((Date.now() - startMs) / 60000));
      setLiveElapsedMins(diff);
    };
    update();
    const id = window.setInterval(update, 30_000);
    return () => window.clearInterval(id);
  }, [todayRecord?.checkInAt, todayRecord?.checkOutAt]);

  // Clean `?scan=1` from URL once scanner modal opened
  useEffect(() => {
    if (openScannerInitially && typeof window !== "undefined") {
      window.history.replaceState({}, "", "/checkin");
    }
  }, [openScannerInitially]);

  const submitScanToken = useCallback(
    async (rawToken: string) => {
      const clean = rawToken.replace(/\s+/g, "").trim();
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
            title: isBlocked ? "Check-Out Blocked — Check-In Required" : "Invalid or Expired Code",
            detail: msg,
          });
          toast.error(isBlocked ? "Check-Out Blocked" : "Verification failed", msg);
          if (isBlocked) {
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
          title: payload.data.action === "CHECK_IN" ? "Checked In Successfully" : "Checked Out Successfully",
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
        toast.error("Network error", "Could not verify check-in code.");
      } finally {
        setSubmitting(false);
      }
    },
    [submitting, toast, router]
  );

  // Auto-submit when opened via native camera `/checkin?qr=<code>`
  useEffect(() => {
    if (consumedInitialQrRef.current || !initialQrToken) return;
    consumedInitialQrRef.current = true;
    void submitScanToken(initialQrToken).finally(() => {
      if (typeof window !== "undefined") {
        window.history.replaceState({}, "", "/checkin");
      }
    });
  }, [initialQrToken, submitScanToken]);

  const monthRecords = useMemo(
    () => records.filter((r) => r.date.startsWith(calMonth)),
    [records, calMonth]
  );

  const monthCheckIns = monthRecords.filter((r) => Boolean(r.checkInAt || r.status === "CHECKED_OUT")).length;
  const monthCheckOuts = monthRecords.filter((r) => Boolean(r.checkOutAt || r.status === "CHECKED_OUT")).length;
  const monthTotalMinutes = monthRecords.reduce((acc, r) => acc + (r.totalMinutes ?? 0), 0);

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
    let base = selectedDate
      ? (() => {
          const rec = recordByDate.get(selectedDate);
          return rec ? [rec] : [];
        })()
      : monthRecords;

    if (!selectedDate && logFilter !== "ALL") {
      base = base.filter((r) => {
        if (logFilter === "COMPLETED") return Boolean(r.checkOutAt || r.status === "CHECKED_OUT");
        if (logFilter === "ACTIVE") return Boolean((r.checkInAt || r.checkoutOverride) && !r.checkOutAt && r.status !== "CHECKED_OUT");
        if (logFilter === "ALERT") return Boolean(!r.checkInAt && r.blockedCheckoutAt && !r.checkoutOverride);
        return true;
      });
    }
    return base;
  }, [selectedDate, recordByDate, monthRecords, logFilter]);

  // Stepper stage for Visibility of System Status
  const stepStage = todayRecord?.checkOutAt || todayRecord?.status === "CHECKED_OUT"
    ? 3
    : todayRecord?.checkInAt || todayRecord?.checkoutOverride
    ? 2
    : 1;

  return (
    <div className="flex flex-col gap-4 sm:gap-5">
      {/* ------------------------------------------------------------------ */}
      {/* 1. Google Material Hero: Today Status + 3-Step Journey + Scan CTA  */}
      {/* ------------------------------------------------------------------ */}
      <Card padded={false} thread className="overflow-hidden rounded-[20px]">
        <div className="flex flex-col gap-5 p-5 sm:p-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11.5px] font-bold uppercase tracking-wider text-[var(--text-faint)]">
                  Today · {formatDay(today, "long")}
                </span>
                {todayRecord?.checkOutAt || todayRecord?.status === "CHECKED_OUT" ? (
                  <Badge tone="green" dot>
                    Completed · {formatDurationMinutes(todayRecord.totalMinutes ?? 0)}
                  </Badge>
                ) : todayRecord?.checkInAt ? (
                  <Badge tone="blue" dot>
                    Checked In ({liveElapsedMins !== null ? `${formatDurationMinutes(liveElapsedMins)} active` : formatIstTime(todayRecord.checkInAt)})
                  </Badge>
                ) : todayRecord?.checkoutOverride ? (
                  <Badge tone="amber" dot>
                    Check-Out Unlocked by Admin
                  </Badge>
                ) : todayRecord?.blockedCheckoutAt ? (
                  <Badge tone="red" dot>
                    Check-Out Blocked — Check-In Missing
                  </Badge>
                ) : (
                  <Badge tone="slate">Awaiting Check-In</Badge>
                )}
              </div>

              {/* Clean 3-Metric Summary */}
              <div className="grid grid-cols-3 gap-3 sm:flex sm:items-center sm:gap-6 pt-1">
                <div>
                  <p className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--text-faint)]">
                    Check-In
                  </p>
                  <p className="mt-0.5 text-[16px] sm:text-[18px] font-bold text-[var(--text-strong)] tabular-nums">
                    {formatIstTime(todayRecord?.checkInAt)}
                  </p>
                </div>
                <div className="hidden sm:block h-7 w-px bg-[var(--line-soft)]" />
                <div>
                  <p className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--text-faint)]">
                    Check-Out
                  </p>
                  <p className="mt-0.5 text-[16px] sm:text-[18px] font-bold text-[var(--text-strong)] tabular-nums">
                    {formatIstTime(todayRecord?.checkOutAt)}
                  </p>
                </div>
                <div className="hidden sm:block h-7 w-px bg-[var(--line-soft)]" />
                <div>
                  <p className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--text-faint)]">
                    Session Hours
                  </p>
                  <p className="mt-0.5 text-[16px] sm:text-[18px] font-bold text-[#1a73e8] tabular-nums">
                    {todayRecord?.totalMinutes !== null && todayRecord?.totalMinutes !== undefined
                      ? formatDurationMinutes(todayRecord.totalMinutes)
                      : liveElapsedMins !== null
                      ? formatDurationMinutes(liveElapsedMins)
                      : "—"}
                  </p>
                </div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
              {Boolean(todayRecord?.checkInAt) &&
              !todayRecord?.checkOutAt &&
              !todayRecord?.checkoutOverride &&
              afterCutoff ? (
                checkoutExts[today]?.status === "PENDING" ? (
                  <Badge tone="amber" icon="clock" dot>
                    Check-Out Extension Pending
                  </Badge>
                ) : (
                  <Button
                    variant="primary"
                    icon="clock"
                    onClick={() => setExtDialogDate(today)}
                    className="rounded-full px-5"
                  >
                    {checkoutExts[today]?.status === "REJECTED"
                      ? "Resubmit Check-Out Extension"
                      : "Request Check-Out Extension"}
                  </Button>
                )
              ) : (
                <Button
                  variant="primary"
                  icon="qr"
                  onClick={() => setScannerOpen(true)}
                  disabled={Boolean(todayRecord?.checkOutAt)}
                  className="rounded-full px-5"
                >
                  {todayRecord?.checkOutAt
                    ? "Checked Out for Today"
                    : todayRecord?.checkInAt || todayRecord?.checkoutOverride
                    ? "Scan Check-Out QR"
                    : "Scan Check-In QR"}
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                icon="info"
                onClick={() => setHelpOpen((o) => !o)}
                aria-expanded={helpOpen}
              >
                How it works
              </Button>
            </div>
          </div>

          {Boolean(todayRecord?.checkInAt) &&
          !todayRecord?.checkOutAt &&
          !todayRecord?.checkoutOverride &&
          afterCutoff ? (
            <div className="rounded-2xl border border-amber-300 bg-amber-50/80 p-3.5 text-[12.5px] text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="space-y-0.5">
                <p className="font-bold">
                  {checkoutExts[today]?.status === "PENDING"
                    ? "Check-out QR closed at 4:45 PM IST — your extension request is under review"
                    : checkoutExts[today]?.status === "REJECTED"
                    ? "Previous check-out extension was rejected — you can resubmit below"
                    : "Missed the 4:45 PM IST Check-Out cutoff"}
                </p>
                <p className="text-[11.5px] opacity-85">
                  {checkoutExts[today]?.status === "PENDING"
                    ? "Once an admin approves it in Extensions Console, your check-out for today will be marked automatically."
                    : checkoutExts[today]?.remark
                    ? `Admin remark: ${checkoutExts[today].remark}`
                    : "Direct Check-Out QR scanning closes at 4:45 PM IST. Submit an extension request so an admin can mark you checked out."}
                </p>
              </div>
              {checkoutExts[today]?.status !== "PENDING" ? (
                <Button
                  size="sm"
                  variant="secondary"
                  icon="clock"
                  onClick={() => setExtDialogDate(today)}
                  className="shrink-0 rounded-full"
                >
                  Request Extension
                </Button>
              ) : null}
            </div>
          ) : null}

          {/* 2-Step Check-In / Check-Out Stepper (Heuristic #1 & #6) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 rounded-2xl border border-[var(--line-soft)] bg-[var(--surface-sunken)]/60 p-2 sm:p-2.5">
            {[
              {
                step: 1,
                title: "1. Check-In QR",
                sub: todayRecord?.checkInAt
                  ? formatIstTime(todayRecord.checkInAt)
                  : todayRecord?.checkoutOverride
                  ? "Unlocked by Admin"
                  : "Scan arrival QR",
                complete: stepStage >= 2,
                active: stepStage === 1,
              },
              {
                step: 2,
                title: "2. Check-Out QR",
                sub: todayRecord?.checkOutAt
                  ? formatIstTime(todayRecord.checkOutAt)
                  : stepStage >= 2
                  ? "Ready to scan"
                  : "Locked until Check-In",
                complete: Boolean(todayRecord?.checkOutAt),
                active: stepStage === 2,
              },
            ].map((item) => {
              const { active, complete } = item;
              return (
                <div
                  key={item.step}
                  className={cn(
                    "flex items-center gap-2.5 rounded-xl px-3 py-2 transition-colors",
                    complete
                      ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                      : active
                      ? "bg-[#1a73e8]/10 text-[#1a73e8]"
                      : "text-[var(--text-faint)]"
                  )}
                >
                  <span
                    className={cn(
                      "grid h-6 w-6 shrink-0 place-items-center rounded-full text-[11px] font-bold",
                      complete
                        ? "bg-emerald-500 text-white"
                        : active
                        ? "bg-[#1a73e8] text-white"
                        : "bg-[var(--surface-inset)] text-[var(--text-muted)]"
                    )}
                  >
                    {complete ? <Icon name="check" className="h-3.5 w-3.5" /> : item.step}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-[12px] font-bold leading-tight">{item.title}</p>
                    <p className="truncate text-[11px] opacity-80 tabular-nums">{item.sub}</p>
                  </div>
                </div>
              );
            })}
          </div>

          {helpOpen ? (
            <div className="rounded-2xl border border-[#1a73e8]/25 bg-[#1a73e8]/5 p-3.5 text-[12px] text-[var(--text-default)] space-y-1.5">
              <p className="font-bold text-[var(--text-strong)]">Daily QR Check-In Guide</p>
              <ul className="list-disc pl-4 space-y-1 text-[var(--text-muted)]">
                <li>Scan the live <strong>Check-In QR</strong> or enter its <strong>6-digit code</strong> when arriving.</li>
                <li>Before <strong>4:45 PM IST</strong>, scan the live <strong>Check-Out QR</strong> to log departure time and total hours.</li>
                <li>If you miss 4:45 PM, direct Check-Out QR closes — submit a <strong>Check-Out Extension Request</strong> so an admin can approve &amp; mark your Check-Out.</li>
                <li>If you forgot to Check In in the morning, Check-Out stays locked until an admin clicks <strong>Allow Check-Out</strong> in the console.</li>
                <li>This log is separate from Missed OTP Attendance.</li>
              </ul>
            </div>
          ) : null}
        </div>

        {/* Monthly Totals Footer */}
        <div
          className="grid grid-cols-3 divide-x border-t bg-[var(--surface-sunken)]/50"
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

      {/* Actionable Error Recovery / Success Feedback */}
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
      {/* 2. Google Calendar + Daily Check-In Log Split Workspace            */}
      {/* ------------------------------------------------------------------ */}
      <div className="grid gap-4 lg:grid-cols-[290px_minmax(0,1fr)] sm:gap-5 items-start">
        {/* Clean Google Calendar Card */}
        <Card className="p-4 sm:p-5 rounded-[20px]">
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
                <span className="h-2 w-2 rounded-full bg-amber-500" /> Override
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

        {/* Daily Check-In Log Card (Google Workspace Layout) */}
        <Card className="p-4 sm:p-5 rounded-[20px] space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b" style={{ borderColor: "var(--line-soft)" }}>
            <div className="flex items-center gap-3 min-w-0">
              <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#1a73e8]/10 text-[#1a73e8]">
                <Icon name="clock" className="h-4.5 w-4.5" />
              </div>
              <div className="min-w-0">
                <h2 className="truncate text-[15px] font-bold text-[var(--text-strong)]">
                  {selectedDate
                    ? formatDay(selectedDate, "long")
                    : `${calendarMeta.label} — Daily Check-In Log`}
                </h2>
                <p className="text-[12px] text-[var(--text-faint)]">
                  {selectedDate
                    ? "Selected day breakdown"
                    : `${visibleHistoryRows.length} session${visibleHistoryRows.length === 1 ? "" : "s"} recorded`}
                </p>
              </div>
            </div>

            {!selectedDate ? (
              <div className="flex items-center gap-1 rounded-full border border-[var(--line-default)] bg-[var(--surface-sunken)] p-0.5 overflow-x-auto max-w-full scrollbar-none">
                {(
                  [
                    { key: "ALL", label: "All" },
                    { key: "COMPLETED", label: "Completed" },
                    { key: "ACTIVE", label: "Active" },
                    { key: "ALERT", label: "Blocked" },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setLogFilter(item.key)}
                    className={cn(
                      "rounded-full px-3 py-1 text-[11.5px] font-semibold transition-colors whitespace-nowrap cursor-pointer",
                      logFilter === item.key
                        ? "bg-[var(--surface-raised)] text-[var(--text-strong)] shadow-xs"
                        : "text-[var(--text-muted)] hover:text-[var(--text-strong)]"
                    )}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            ) : (
              <Button size="sm" variant="secondary" onClick={() => setSelectedDate(null)}>
                All days
              </Button>
            )}
          </div>

          {/* Empty State */}
          {visibleHistoryRows.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[var(--line-default)] bg-[var(--surface-sunken)]/40 py-10 px-4 text-center">
              <Icon name="qr" className="mx-auto h-7 w-7 text-[var(--text-faint)] opacity-70" />
              <p className="mt-2.5 text-[13.5px] font-bold text-[var(--text-strong)]">
                {selectedDate
                  ? `No check-in activity on ${formatDay(selectedDate, "medium")}`
                  : `No matching logs in ${calendarMeta.label}`}
              </p>
              <p className="mt-1 text-[12px] text-[var(--text-faint)]">
                Scan the studio Check-In QR when arriving to record your daily hours.
              </p>
            </div>
          ) : (
            <>
              {/* Desktop Clean Table (sm+) */}
              <div className="hidden sm:block">
                <TableWrap>
                  <Table>
                    <THead>
                      <TR>
                        <TH className="px-3">Date</TH>
                        <TH className="px-3">Check-In</TH>
                        <TH className="px-3">Check-Out</TH>
                        <TH className="px-3">Hours</TH>
                        <TH className="px-3 text-right">Reward Points Penalty</TH>
                      </TR>
                    </THead>
                    <TBody>
                      {visibleHistoryRows.map((row) => {
                        const isCompleted = Boolean(row.checkOutAt);
                        const isActive = Boolean(row.checkInAt && !row.checkOutAt);
                        const isUnlocked = Boolean(!row.checkInAt && row.checkoutOverride);
                        return (
                          <TR key={row.id}>
                            <TD className="px-3 whitespace-nowrap">
                              <div className="font-semibold text-[var(--text-strong)]">
                                {formatDay(row.date, "medium")}
                              </div>
                              <div className="mt-0.5 flex items-center gap-1.5 text-[11px] font-medium">
                                <span
                                  className={cn(
                                    "h-1.5 w-1.5 rounded-full shrink-0",
                                    isCompleted
                                      ? "bg-emerald-500"
                                      : isActive
                                      ? "bg-blue-500"
                                      : isUnlocked
                                      ? "bg-amber-500"
                                      : "bg-rose-500"
                                  )}
                                />
                                <span
                                  className={cn(
                                    isCompleted
                                      ? "text-emerald-700 dark:text-emerald-300"
                                      : isActive
                                      ? "text-blue-700 dark:text-blue-300"
                                      : isUnlocked
                                      ? "text-amber-700 dark:text-amber-300"
                                      : "text-rose-700 dark:text-rose-300"
                                  )}
                                >
                                  {isCompleted
                                    ? row.checkoutViaExtension
                                      ? "Completed · Ext."
                                      : "Completed"
                                    : isActive
                                    ? "Checked In"
                                    : isUnlocked
                                    ? "Unlocked"
                                    : "Blocked"}
                                </span>
                              </div>
                            </TD>
                            <TD className="px-3 text-[12.5px] font-semibold text-[var(--text-strong)] whitespace-nowrap tabular-nums">
                              {formatIstTime(row.checkInAt)}
                            </TD>
                            <TD className="px-3 text-[12.5px] font-semibold text-[var(--text-strong)] whitespace-nowrap tabular-nums">
                              {row.checkOutAt ? (
                                formatIstTime(row.checkOutAt)
                              ) : isActive && (row.date < today || afterCutoff) ? (
                                checkoutExts[row.date]?.status === "PENDING" ? (
                                  <Badge tone="amber">Ext. Pending</Badge>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setExtDialogDate(row.date)}
                                    className="text-[11.5px] font-semibold text-[#1a73e8] hover:underline cursor-pointer"
                                  >
                                    Request Ext.
                                  </button>
                                )
                              ) : (
                                "—"
                              )}
                            </TD>
                            <TD className="px-3 whitespace-nowrap">
                              {row.totalMinutes !== null && row.totalMinutes !== undefined ? (
                                <span className="inline-flex items-center rounded-full bg-[#1a73e8]/10 px-2.5 py-0.5 text-[12px] font-bold text-[#1a73e8] tabular-nums">
                                  {formatDurationMinutes(row.totalMinutes)}
                                </span>
                              ) : (
                                <span className="text-[12px] text-[var(--text-faint)]">—</span>
                              )}
                            </TD>
                            <TD className="px-3 text-right whitespace-nowrap">
                              {row.rewardPenalty !== null && row.rewardPenalty !== undefined && row.rewardPenalty > 0 ? (
                                <Badge tone="red">
                                  -{formatRewardPercent(row.rewardPenalty)}
                                </Badge>
                              ) : (
                                <span className="text-[12px] text-[var(--text-faint)]">—</span>
                              )}
                            </TD>
                          </TR>
                        );
                      })}
                    </TBody>
                  </Table>
                </TableWrap>
              </div>

              {/* Android / Mobile Cards (< sm) */}
              <div className="sm:hidden space-y-2.5">
                {visibleHistoryRows.map((row) => {
                  const isCompleted = Boolean(row.checkOutAt);
                  const isActive = Boolean(row.checkInAt && !row.checkOutAt);
                  const isUnlocked = Boolean(!row.checkInAt && row.checkoutOverride);
                  return (
                    <div
                      key={row.id}
                      className="rounded-2xl border border-[var(--line-soft)] bg-[var(--surface-sunken)]/55 p-3.5 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13.5px] font-bold text-[var(--text-strong)]">
                          {formatDay(row.date, "medium")}
                        </span>
                        {isCompleted ? (
                          <Badge tone="green" dot>Completed</Badge>
                        ) : isActive ? (
                          <Badge tone="blue" dot>Checked In</Badge>
                        ) : isUnlocked ? (
                          <Badge tone="amber" dot>Unlocked</Badge>
                        ) : (
                          <Badge tone="red" dot>Blocked</Badge>
                        )}
                      </div>

                      <div className="grid grid-cols-3 gap-2 rounded-xl border border-[var(--line-soft)] bg-[var(--surface-raised)] p-2.5 text-center">
                        <div>
                          <p className="text-[9.5px] font-bold uppercase tracking-wider text-[var(--text-faint)]">
                            Check-In
                          </p>
                          <p className="mt-0.5 text-[12px] font-bold text-[var(--text-strong)] tabular-nums">
                            {formatIstTime(row.checkInAt)}
                          </p>
                        </div>
                        <div className="border-x border-[var(--line-soft)]">
                          <p className="text-[9.5px] font-bold uppercase tracking-wider text-[var(--text-faint)]">
                            Check-Out
                          </p>
                          <p className="mt-0.5 text-[12px] font-bold text-[var(--text-strong)] tabular-nums">
                            {formatIstTime(row.checkOutAt)}
                          </p>
                        </div>
                        <div>
                          <p className="text-[9.5px] font-bold uppercase tracking-wider text-[var(--text-faint)]">
                            Hours
                          </p>
                          <p className="mt-0.5 text-[12px] font-bold text-[#1a73e8] tabular-nums">
                            {formatDurationMinutes(row.totalMinutes)}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-[11px] text-[var(--text-faint)] pt-0.5">
                        <span>Reward Points Penalty</span>
                        <span className="font-semibold text-[var(--text-muted)]">
                          {row.rewardPenalty !== null && row.rewardPenalty !== undefined && row.rewardPenalty > 0
                            ? `-${formatRewardPercent(row.rewardPenalty)}`
                            : "—"}
                        </span>
                      </div>
                      {isActive && (row.date < today || afterCutoff) ? (
                        <div className="pt-1 flex justify-end">
                          {checkoutExts[row.date]?.status === "PENDING" ? (
                            <Badge tone="amber">Extension Pending</Badge>
                          ) : (
                            <Button
                              size="sm"
                              variant="secondary"
                              icon="clock"
                              onClick={() => setExtDialogDate(row.date)}
                              className="w-full rounded-full"
                            >
                              Request Check-Out Extension
                            </Button>
                          )}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </Card>
      </div>

      {/* ------------------------------------------------------------------ */}
      {/* QR Scanner Modal (Camera + 6-Digit Numeric Code)                    */}
      {/* ------------------------------------------------------------------ */}
      <QrScanModal
        open={scannerOpen}
        submitting={submitting}
        manualToken={manualToken}
        onChangeManualToken={setManualToken}
        onClose={() => setScannerOpen(false)}
        onDetected={submitScanToken}
      />

      {/* Check-Out Extension Request Modal (After 4:45 PM cutoff) */}
      {extDialogDate ? (
        <CheckOutExtensionModal
          date={extDialogDate}
          onClose={() => setExtDialogDate(null)}
          onSubmitted={(date, status) => {
            setCheckoutExts((prev) => ({
              ...prev,
              [date]: { status, remark: "" },
            }));
          }}
        />
      ) : null}
    </div>
  );
}

function CheckOutExtensionModal({
  date,
  onClose,
  onSubmitted,
}: {
  date: string;
  onClose: () => void;
  onSubmitted: (date: string, status: string) => void;
}) {
  const router = useRouter();
  const toast = useToast();
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    setSaving(true);
    try {
      const res = await fetch("/api/extensions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date, type: "CHECKOUT", reason: reason.trim() }),
      });
      const json = await res.json();
      if (!json.ok) {
        toast.error("Could not send request", json.error);
        return;
      }
      toast.success(
        "Check-Out Extension Requested",
        "Once approved by an admin, your Check-Out will be marked automatically."
      );
      onSubmitted(date, json.data.status || "PENDING");
      onClose();
      router.refresh();
    } catch {
      toast.error("Network error while sending request");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={`Check-Out Extension — ${formatDay(date, "medium")}`}
      description="Studio QR Check-Out closes at 4:45 PM IST. Explain why you missed checking out on time — an admin will mark you checked out upon approval."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            variant="primary"
            loading={saving}
            disabled={reason.trim().length < 15}
            onClick={() => void submit()}
          >
            Submit Request
          </Button>
        </>
      }
    >
      <Field
        label="Reason for Late Check-Out"
        htmlFor="checkout-ext-reason"
        required
        help="Minimum 15 characters."
      >
        <Textarea
          id="checkout-ext-reason"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={4}
          placeholder="e.g. Stayed late in design critique session after 4:45 PM and missed the live QR."
        />
      </Field>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Live Camera + 6-Digit Numeric Code Modal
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
  const [scanTab, setScanTab] = useState<"camera" | "code">("camera");
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const detectedOnceRef = useRef(false);

  useEffect(() => {
    if (!open || scanTab !== "camera") {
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
        setCameraError("Camera access is unavailable on this browser. Enter the 6-Digit Code below.");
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
          setCameraError("Camera blocked or unavailable. Enter the 6-Digit Code below.");
        }
      }
    };

    void startCamera();

    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
  }, [open, scanTab, onDetected]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Studio Check-In / Check-Out"
      description="Scan the live QR displayed on screen or enter the 6-digit numeric code."
      size="md"
    >
      <div className="space-y-4">
        {/* Clean 2-Mode Pill Switcher */}
        <div className="grid grid-cols-2 gap-1 rounded-full border border-[var(--line-default)] bg-[var(--surface-sunken)] p-1">
          <button
            type="button"
            onClick={() => setScanTab("camera")}
            className={cn(
              "rounded-full py-1.5 text-[12.5px] font-semibold transition-colors cursor-pointer",
              scanTab === "camera"
                ? "bg-[#1a73e8] text-white shadow-xs"
                : "text-[var(--text-muted)] hover:text-[var(--text-strong)]"
            )}
          >
            Camera Scan
          </button>
          <button
            type="button"
            onClick={() => setScanTab("code")}
            className={cn(
              "rounded-full py-1.5 text-[12.5px] font-semibold transition-colors cursor-pointer",
              scanTab === "code"
                ? "bg-[#1a73e8] text-white shadow-xs"
                : "text-[var(--text-muted)] hover:text-[var(--text-strong)]"
            )}
          >
            Enter 6-Digit Code
          </button>
        </div>

        {scanTab === "camera" ? (
          <div className="relative overflow-hidden rounded-2xl border border-[var(--line-soft)] bg-black/90 aspect-video flex items-center justify-center">
            <video
              ref={videoRef}
              playsInline
              muted
              className={cn("h-full w-full object-cover", !cameraReady && "hidden")}
            />
            <canvas ref={canvasRef} className="hidden" />
            {!cameraReady ? (
              <div className="p-5 text-center text-white/80 space-y-2">
                <Icon name="qr" className="mx-auto h-9 w-9 opacity-75" />
                <p className="text-[12.5px]">{cameraError || "Starting camera scanner…"}</p>
                {cameraError ? (
                  <Button size="sm" variant="secondary" onClick={() => setScanTab("code")}>
                    Enter 6-Digit Code instead
                  </Button>
                ) : null}
              </div>
            ) : (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="h-44 w-44 rounded-2xl border-2 border-[#1a73e8] shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" />
              </div>
            )}
          </div>
        ) : null}

        {/* Always-accessible 6-digit numeric entry */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void onDetected(manualToken);
          }}
          className={cn("space-y-3", scanTab === "camera" && "border-t pt-3")}
          style={{ borderColor: "var(--line-soft)" }}
        >
          <Field
            label="6-Digit Live Code"
            htmlFor="manual-qr-code"
            help="Numeric code shown directly below the admin QR (e.g. 482915)"
          >
            <div className="flex gap-2">
              <Input
                id="manual-qr-code"
                inputMode="numeric"
                maxLength={7}
                autoComplete="one-time-code"
                value={manualToken}
                onChange={(e) => {
                  const digits = e.target.value.replace(/\D/g, "").slice(0, 6);
                  onChangeManualToken(digits);
                }}
                placeholder="482915"
                className="text-center text-[17px] font-bold tracking-[0.25em] tabular-nums"
              />
              <Button
                type="submit"
                variant="primary"
                loading={submitting}
                disabled={manualToken.replace(/\D/g, "").length < 6}
              >
                Verify
              </Button>
            </div>
          </Field>
        </form>
      </div>
    </Modal>
  );
}
