"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { WorklogEditor, type WorklogDraft } from "@/components/features/WorklogEditor";
import { Field, Textarea } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { Badge, StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { MobileFAB } from "@/components/ui/MobileFAB";
import { Card, CardHeader } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon } from "@/components/ui/Icon";
import { WORKLOG_SLOTS } from "@/lib/constants";
import { addDays, formatDay, toDayKey } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { findUnsentDraftDates } from "@/lib/worklog-drafts";

export type WorklogRow = {
  id: string;
  date: string;
  s1: string;
  s2: string;
  s3: string;
  s4: string;
  s5: string;
  status: string;
  mentorRemark: string;
  taskId: string | null;
  task: { id: string; title: string } | null;
};

export type ExtensionRequestItem = {
  date: string;
  status: string;
  reason: string;
  remark: string;
};

const WEEKDAY_HEADERS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"] as const;

function buildMonthGrid(monthKey: string) {
  const [yStr, mStr] = monthKey.split("-");
  const year = Number(yStr);
  const monthIdx = Number(mStr) - 1;
  const firstDay = new Date(year, monthIdx, 1);
  const startOffset = firstDay.getDay();
  const daysInMonth = new Date(year, monthIdx + 1, 0).getDate();
  const label = firstDay.toLocaleDateString("en-IN", { month: "long", year: "numeric" });

  const cells: Array<{ key: string; day: number } | null> = [];
  for (let i = 0; i < startOffset; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({
      key: `${monthKey}-${String(d).padStart(2, "0")}`,
      day: d,
    });
  }
  return { label, cells };
}

function shiftMonth(monthKey: string, delta: number): string {
  const [yStr, mStr] = monthKey.split("-");
  const d = new Date(Number(yStr), Number(mStr) - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

/**
 * The worklog history list plus interactive workflow calendar & editor.
 */
export function WorklogClient({
  logs,
  tasks,
  todayLog,
  extensions,
  extensionRequests = [],
  todayClosed = false,
  initialAction,
}: {
  logs: WorklogRow[];
  tasks: Array<{ id: string; title: string }>;
  todayLog: WorklogRow | null;
  /** date -> extension status, for the locked-row affordance. */
  extensions: Record<string, string>;
  extensionRequests?: ExtensionRequestItem[];
  todayClosed?: boolean;
  initialAction?: { write: boolean; taskId: string | null; date: string | null };
}) {
  const [editorOpen, setEditorOpen] = useState(false);
  const [draft, setDraft] = useState<Partial<WorklogDraft> | undefined>(undefined);
  const [editingMeta, setEditingMeta] = useState<{ isRevision: boolean; mentorRemark: string }>({
    isRevision: false,
    mentorRemark: "",
  });
  const [expanded, setExpanded] = useState<string | null>(null);
  const [extensionFor, setExtensionFor] = useState<string | null>(null);

  const today = toDayKey();
  const minExtDate = useMemo(() => addDays(today, -30), [today]);
  const consumedInitialRef = useRef(false);

  // ── Search + Filter + Calendar state ──────────────────────────────────
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [monthFilter, setMonthFilter] = useState("ALL");
  const [showCalendar, setShowCalendar] = useState(true);
  const [calendarMonth, setCalendarMonth] = useState(() => today.slice(0, 7));
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  const flaggedLogs = logs.filter((l) => l.status === "FLAGGED");
  const logByDate = useMemo(() => {
    const map = new Map<string, WorklogRow>();
    for (const row of logs) map.set(row.date, row);
    return map;
  }, [logs]);

  // Only show Pending / Approved extension cards if worklog for that date has NOT been logged yet.
  const activeExtensionCards = useMemo(
    () =>
      extensionRequests.filter(
        (ext) =>
          !logByDate.has(ext.date) &&
          (ext.status === "PENDING" || ext.status === "APPROVED")
      ),
    [extensionRequests, logByDate]
  );

  // Text typed on this device that never reached the server. Rechecked when the editor closes.
  const [unsentDates, setUnsentDates] = useState<string[]>([]);
  useEffect(() => {
    if (editorOpen) return;
    try {
      setUnsentDates(findUnsentDraftDates(window.localStorage, new Set(logByDate.keys()), today));
    } catch {
      /* storage may be blocked — there is nothing to recover then */
    }
  }, [editorOpen, logByDate, today]);

  const todayExtStatus = extensions[today];
  const canWriteToday = !todayClosed || todayExtStatus === "APPROVED" || todayLog?.status === "FLAGGED";

  const openFor = (log: WorklogRow | null, date = today) => {
    setDraft(
      log
        ? { date: log.date, s1: log.s1, s2: log.s2, s3: log.s3, s4: log.s4, s5: log.s5, taskId: log.taskId }
        : { date }
    );
    setEditingMeta({
      isRevision: log?.status === "FLAGGED",
      mentorRemark: log?.mentorRemark ?? "",
    });
    setEditorOpen(true);
  };

  // Unique months from logs for the month dropdown (YYYY-MM)
  const months = Array.from(new Set(logs.map((l) => l.date.slice(0, 7)))).sort().reverse();
  const { label: calendarLabel, cells: calendarCells } = useMemo(
    () => buildMonthGrid(calendarMonth),
    [calendarMonth]
  );

  const selectedLog = selectedDate ? logByDate.get(selectedDate) ?? null : null;
  const selectedExtStatus = selectedDate ? extensions[selectedDate] : undefined;
  const selectedIsLockedDay = Boolean(
    selectedDate &&
      selectedDate <= today &&
      !selectedLog &&
      (selectedDate < today || todayClosed)
  );
  const selectedWithinExtWindow = Boolean(selectedDate && selectedDate === today && todayClosed);

  useEffect(() => {
    if (consumedInitialRef.current || !initialAction?.write) return;
    consumedInitialRef.current = true;
    const targetDate =
      initialAction.date && initialAction.date <= today ? initialAction.date : today;
    const existing = logByDate.get(targetDate) ?? null;
    setCalendarMonth(targetDate.slice(0, 7));
    setSelectedDate(targetDate);

    if (existing) {
      if (existing.status === "FLAGGED") {
        setDraft({
          date: existing.date,
          s1: existing.s1,
          s2: existing.s2,
          s3: existing.s3,
          s4: existing.s4,
          s5: existing.s5,
          taskId: initialAction.taskId ?? existing.taskId,
        });
        setEditingMeta({
          isRevision: true,
          mentorRemark: existing.mentorRemark ?? "",
        });
        setEditorOpen(true);
      }
      return;
    }

    const canWriteTarget =
      (targetDate === today && !todayClosed) || extensions[targetDate] === "APPROVED";
    if (canWriteTarget) {
      setDraft({ date: targetDate, taskId: initialAction.taskId });
      setEditingMeta({ isRevision: false, mentorRemark: "" });
      setEditorOpen(true);
    } else if (targetDate === today && todayClosed && extensions[targetDate] !== "PENDING") {
      setExtensionFor(targetDate);
    }
  }, [initialAction, today, todayClosed, extensions, logByDate]);

  const filteredLogs = logs.filter((log) => {
    if (selectedDate && log.date !== selectedDate) return false;
    if (statusFilter !== "ALL" && log.status !== statusFilter) return false;
    if (monthFilter !== "ALL" && !log.date.startsWith(monthFilter)) return false;
    if (query.trim()) {
      const q = query.trim().toLowerCase();
      const haystack = [log.date, log.s1, log.s2, log.s3, log.s4, log.s5, log.task?.title ?? ""]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });

  return (
    <>
      {flaggedLogs.length > 0 ? (
        <div
          data-accent="red"
          role="alert"
          className="mb-4 sm:mb-5 rounded-[16px] border p-4 sm:p-4.5"
          style={{
            borderColor: "color-mix(in srgb, var(--tone) 38%, transparent)",
            background: "color-mix(in srgb, var(--tone) 7%, var(--surface-raised))",
          }}
        >
          <div className="flex items-start gap-3">
            <span
              className="grid h-10 w-10 shrink-0 place-items-center rounded-[12px]"
              style={{ background: "var(--tone)", color: "#fff" }}
            >
              <Icon name="flag" className="h-4.5 w-4.5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-[14.5px] font-bold" style={{ color: "var(--text-strong)" }}>
                  {flaggedLogs.length === 1
                    ? "You have to revise your worklog"
                    : `You have ${flaggedLogs.length} worklogs to revise`}
                </h2>
                <Badge tone="red">Revision requested</Badge>
              </div>
              <p className="mt-0.5 text-[12.5px]" style={{ color: "var(--text-muted)" }}>
                Your mentor flagged {flaggedLogs.length === 1 ? "this entry" : "these entries"} for revision. Edit your response and resubmit it for review.
              </p>

              <ul className="mt-3 flex flex-col gap-2">
                {flaggedLogs.map((fl) => (
                  <li
                    key={fl.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5"
                    style={{
                      borderColor: "var(--line-default)",
                      background: "var(--surface-raised)",
                    }}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] font-semibold" style={{ color: "var(--text-strong)" }}>
                        {formatDay(fl.date, "long")}
                      </p>
                      <p className="mt-0.5 text-[12px]" style={{ color: "var(--text-muted)" }}>
                        {fl.mentorRemark ? `Remark: ${fl.mentorRemark}` : "Please update your worklog details and resubmit."}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="primary"
                      icon="edit"
                      onClick={() => openFor(fl)}
                      className="shrink-0"
                    >
                      Revise &amp; resubmit
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      ) : null}

      {unsentDates.length > 0 ? (
        <div className="mb-4 sm:mb-5 flex flex-col gap-2.5">
          {unsentDates.map((date) => {
            const canSubmit = (date === today && !todayClosed) || extensions[date] === "APPROVED";
            return (
              <div
                key={date}
                data-accent="red"
                role="alert"
                className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] border p-4"
                style={{
                  borderColor: "color-mix(in srgb, var(--tone) 38%, transparent)",
                  background: "color-mix(in srgb, var(--tone) 7%, var(--surface-raised))",
                }}
              >
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] font-bold" style={{ color: "var(--text-strong)" }}>
                    Not submitted — {formatDay(date, "long")}
                  </p>
                  <p className="mt-0.5 text-[12.5px]" style={{ color: "var(--text-muted)" }}>
                    {canSubmit
                      ? "You wrote this worklog but it was not sent. Open it and press Submit."
                      : "You wrote this worklog but it was not sent, and the date is now locked. Your text is still on this device."}
                  </p>
                </div>
                <Button size="sm" variant="primary" icon="edit" onClick={() => openFor(null, date)} className="shrink-0">
                  {canSubmit ? "Finish and submit" : "Open draft"}
                </Button>
              </div>
            );
          })}
        </div>
      ) : null}

      {activeExtensionCards.length > 0 ? (
        <div className="mb-4 sm:mb-5 flex flex-col gap-2.5" data-testid="extension-status-cards">
          {activeExtensionCards.map((ext) => {
            const isApproved = ext.status === "APPROVED";
            return (
              <div
                key={ext.date}
                data-accent={isApproved ? "green" : "amber"}
                className="rounded-[16px] border p-4"
                style={{
                  borderColor: "color-mix(in srgb, var(--tone) 38%, transparent)",
                  background: "color-mix(in srgb, var(--tone) 7%, var(--surface-raised))",
                }}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <span
                      className="grid h-10 w-10 shrink-0 place-items-center rounded-[12px]"
                      style={{ background: "var(--tone)", color: "#fff" }}
                    >
                      <Icon name={isApproved ? "check-circle" : "clock"} className="h-4.5 w-4.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-[14px] font-bold" style={{ color: "var(--text-strong)" }}>
                          {isApproved
                            ? `Extension approved — ${formatDay(ext.date, "long")}`
                            : `Extension requested — ${formatDay(ext.date, "long")}`}
                        </p>
                        <Badge tone={isApproved ? "green" : "amber"}>
                          {isApproved ? "Approved" : "Pending approval"}
                        </Badge>
                      </div>
                      <p className="mt-0.5 text-[12.5px] line-clamp-2" style={{ color: "var(--text-muted)" }}>
                        {isApproved
                          ? ext.remark
                            ? `Mentor note: ${ext.remark} — submit your worklog to clear this card.`
                            : "Your worklog window is unlocked. Log your work for this date to clear this notice."
                          : `Reason: ${ext.reason}`}
                      </p>
                    </div>
                  </div>
                  {isApproved ? (
                    <Button
                      size="sm"
                      variant="primary"
                      icon="edit"
                      onClick={() => openFor(null, ext.date)}
                      className="shrink-0"
                    >
                      Log work
                    </Button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      ) : null}

      <Card thread className="mb-4 sm:mb-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <span
              data-accent={todayLog ? "green" : todayClosed && todayExtStatus !== "APPROVED" ? "red" : "amber"}
              className="grid h-11 w-11 shrink-0 place-items-center rounded-[12px]"
              style={{ background: "var(--tone-soft)", color: "var(--tone)" }}
            >
              <Icon
                name={todayLog ? "check-circle" : todayClosed && todayExtStatus !== "APPROVED" ? "clock" : "clipboard"}
                className="h-5 w-5"
              />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-[15px] font-semibold" style={{ color: "var(--text-strong)" }}>
                  {todayLog
                    ? "Today's worklog is in"
                    : todayClosed && todayExtStatus === "APPROVED"
                      ? "Today's extension is approved"
                      : todayClosed && todayExtStatus === "PENDING"
                        ? "Today's extension is pending approval"
                        : todayClosed
                          ? "Today's 8:00 PM worklog window closed"
                          : "Today's worklog is not written yet"}
                </p>
                {!todayLog && todayClosed && todayExtStatus === "PENDING" ? (
                  <Badge tone="amber">Pending approval</Badge>
                ) : !todayLog && todayClosed && todayExtStatus !== "APPROVED" ? (
                  <Badge tone="red">Closed at 8:00 PM</Badge>
                ) : null}
              </div>
              <p className="mt-0.5 text-[12.5px]" style={{ color: "var(--text-muted)" }}>
                {todayLog
                  ? todayClosed && todayExtStatus !== "APPROVED" && todayLog.status !== "FLAGGED"
                    ? `Submitted for ${formatDay(today, "long")}. Same-day edits closed at 8:00 PM.`
                    : `Submitted for ${formatDay(today, "long")}. You can edit it until 8:00 PM today.`
                  : todayClosed && todayExtStatus === "APPROVED"
                    ? "Your extension for today was approved — submit your worklog now."
                    : todayClosed && todayExtStatus === "PENDING"
                      ? "You raised an extension request for today. You can log once a mentor approves it."
                      : todayClosed
                        ? "Worklogs must be logged by 8:00 PM. Raise an extension request below to reopen today."
                        : "Four required slots, plus an optional extra. Must be submitted by 8:00 PM today."}
              </p>
            </div>
          </div>
          {canWriteToday ? (
            <Button
              onClick={() => openFor(todayLog)}
              icon={todayLog ? "edit" : "plus"}
              variant={todayLog ? "secondary" : "primary"}
              className="hidden md:inline-flex shrink-0"
            >
              {todayLog ? "Edit today's log" : "Write today's log"}
            </Button>
          ) : !todayLog && todayExtStatus !== "PENDING" ? (
            <Button
              onClick={() => setExtensionFor(today)}
              icon="clock"
              variant="primary"
              className="hidden md:inline-flex shrink-0"
            >
              Request extension
            </Button>
          ) : null}
        </div>
      </Card>

      <Card>
        <CardHeader
          icon="clipboard"
          title="Your worklog history"
          subtitle={`${filteredLogs.length} of ${logs.length} ${logs.length === 1 ? "entry" : "entries"} — newest first. Tap a row to read it back.`}
        />

        {/* Search + filter bar + interactive workflow calendar */}
        <div className="mb-4 space-y-3">
          <div className="grid gap-2 sm:grid-cols-4">
            {/* Search */}
            <div className="relative sm:col-span-2">
              <span
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2"
                style={{ color: "var(--text-faint)" }}
              >
                <Icon name="search" className="h-3.5 w-3.5" />
              </span>
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search logs…"
                className="h-9 w-full rounded-[8px] border pl-8 pr-3 text-[12.5px] transition-colors focus:outline-none focus:ring-2"
                style={{
                  borderColor: "var(--line-default)",
                  background: "var(--surface-raised)",
                  color: "var(--text-default)",
                }}
                aria-label="Search worklog history"
              />
            </div>

            {/* Status filter */}
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-9 w-full rounded-[8px] border px-3 text-[12.5px] focus:outline-none focus:ring-2"
              style={{
                borderColor: "var(--line-default)",
                background: "var(--surface-raised)",
                color: "var(--text-default)",
              }}
              aria-label="Filter by status"
            >
              <option value="ALL">All statuses</option>
              <option value="SUBMITTED">Logged (Submitted)</option>
              <option value="REVIEWED">Reviewed</option>
              <option value="FLAGGED">Flagged for revision</option>
            </select>

            {/* Calendar toggle & month filter */}
            <div className="flex items-center gap-1.5">
              <select
                value={monthFilter}
                onChange={(e) => {
                  const val = e.target.value;
                  setMonthFilter(val);
                  if (val !== "ALL") setCalendarMonth(val);
                }}
                className="h-9 min-w-0 flex-1 rounded-[8px] border px-2.5 text-[12.5px] focus:outline-none focus:ring-2"
                style={{
                  borderColor: "var(--line-default)",
                  background: "var(--surface-raised)",
                  color: "var(--text-default)",
                }}
                aria-label="Filter by month"
              >
                <option value="ALL">All months</option>
                {months.map((m) => {
                  const [y, mo] = m.split("-");
                  const label = new Date(Number(y), Number(mo) - 1, 1).toLocaleString("default", {
                    month: "short",
                    year: "numeric",
                  });
                  return (
                    <option key={m} value={m}>
                      {label}
                    </option>
                  );
                })}
              </select>
              <button
                type="button"
                onClick={() => setShowCalendar((v) => !v)}
                className={cn(
                  "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[8px] border px-2.5 text-[12px] font-medium transition-colors cursor-pointer",
                  showCalendar
                    ? "border-[var(--accent)] bg-[color-mix(in_srgb,var(--accent)_10%,transparent)] text-[var(--accent)]"
                    : "border-[var(--line-default)] bg-[var(--surface-raised)] text-[var(--text-default)]"
                )}
                aria-expanded={showCalendar}
                aria-label="Toggle workflow calendar"
              >
                <Icon name="calendar" className="h-3.5 w-3.5" />
                <span>Calendar</span>
              </button>
            </div>
          </div>

          {showCalendar ? (
            <div
              className="rounded-[12px] border p-3 sm:p-4"
              style={{ borderColor: "var(--line-soft)", background: "var(--surface-sunken)" }}
            >
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCalendarMonth((m) => shiftMonth(m, -1))}
                    className="grid h-7 w-7 place-items-center rounded-[7px] border border-[var(--line-default)] bg-[var(--surface-raised)] text-[var(--text-muted)] hover:text-[var(--text-strong)] cursor-pointer"
                    aria-label="Previous month"
                  >
                    <Icon name="chevron-left" className="h-3.5 w-3.5" />
                  </button>
                  <span className="min-w-[126px] text-center text-[13px] font-bold" style={{ color: "var(--text-strong)" }}>
                    {calendarLabel}
                  </span>
                  <button
                    type="button"
                    onClick={() => setCalendarMonth((m) => shiftMonth(m, 1))}
                    className="grid h-7 w-7 place-items-center rounded-[7px] border border-[var(--line-default)] bg-[var(--surface-raised)] text-[var(--text-muted)] hover:text-[var(--text-strong)] cursor-pointer"
                    aria-label="Next month"
                  >
                    <Icon name="chevron-right" className="h-3.5 w-3.5" />
                  </button>
                </div>

                {/* Color legend */}
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-medium" style={{ color: "var(--text-muted)" }}>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-blue-500" /> Logged
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> Reviewed
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-rose-500" /> Flagged for revision
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-amber-500" /> Extension pending
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-teal-500" /> Extension approved
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full border border-dashed border-slate-400" /> Not logged
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-7 gap-1 sm:gap-1.5 text-center">
                {WEEKDAY_HEADERS.map((d) => (
                  <div
                    key={d}
                    className="py-1 text-[10px] font-bold uppercase tracking-wider"
                    style={{ color: "var(--text-faint)" }}
                  >
                    {d}
                  </div>
                ))}

                {calendarCells.map((cell, idx) => {
                  if (!cell) {
                    return <div key={`pad-${idx}`} className="h-9 sm:h-10" />;
                  }
                  const log = logByDate.get(cell.key);
                  const ext = extensions[cell.key];
                  const isFuture = cell.key > today;
                  const isTodayCell = cell.key === today;
                  const isSelected = selectedDate === cell.key;
                  const isClosedUnlogged = !log && !isFuture && (cell.key < today || todayClosed);

                  let toneClasses =
                    "border-[var(--line-soft)] bg-[var(--surface-raised)] text-[var(--text-default)] hover:border-[var(--line-strong)]";
                  let dotColor = "";

                  if (isFuture) {
                    toneClasses = "border-transparent bg-transparent text-[var(--text-faint)] opacity-45 cursor-default";
                  } else if (log?.status === "REVIEWED") {
                    toneClasses =
                      "border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-700/70 dark:bg-emerald-950/40 dark:text-emerald-200";
                    dotColor = "bg-emerald-500";
                  } else if (log?.status === "FLAGGED") {
                    toneClasses =
                      "border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-700/70 dark:bg-rose-950/40 dark:text-rose-200";
                    dotColor = "bg-rose-500";
                  } else if (log?.status === "SUBMITTED") {
                    toneClasses =
                      "border-blue-300 bg-blue-50 text-blue-900 dark:border-blue-700/70 dark:bg-blue-950/40 dark:text-blue-200";
                    dotColor = "bg-blue-500";
                  } else if (ext === "APPROVED") {
                    toneClasses =
                      "border-teal-300 bg-teal-50 text-teal-900 dark:border-teal-700/70 dark:bg-teal-950/40 dark:text-teal-200";
                    dotColor = "bg-teal-500";
                  } else if (ext === "PENDING") {
                    toneClasses =
                      "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-700/70 dark:bg-amber-950/40 dark:text-amber-200";
                    dotColor = "bg-amber-500";
                  } else if (isClosedUnlogged) {
                    toneClasses =
                      "border-dashed border-slate-300 bg-[var(--surface-raised)]/60 text-[var(--text-muted)] hover:border-[var(--accent)] dark:border-slate-700";
                  }

                  return (
                    <button
                      key={cell.key}
                      type="button"
                      disabled={isFuture}
                      onClick={() => {
                        if (isSelected) {
                          setSelectedDate(null);
                          return;
                        }
                        setSelectedDate(cell.key);
                        if (log) setExpanded(log.id);
                      }}
                      title={formatDay(cell.key, "long")}
                      className={cn(
                        "relative flex h-9 sm:h-10 flex-col items-center justify-center rounded-[8px] border text-[12px] font-semibold transition-all",
                        !isFuture && "cursor-pointer",
                        toneClasses,
                        isSelected && "ring-2 ring-[var(--accent)] ring-offset-1",
                        isTodayCell && !isSelected && "font-extrabold underline decoration-2 underline-offset-2"
                      )}
                    >
                      <span className="tabular-nums leading-none">{cell.day}</span>
                      {dotColor ? (
                        <span className={cn("mt-1 h-1.5 w-1.5 rounded-full", dotColor)} />
                      ) : isClosedUnlogged ? (
                        <span className="mt-1 h-1 w-1 rounded-full bg-slate-400/70" />
                      ) : null}
                    </button>
                  );
                })}
              </div>

              {selectedDate ? (
                <div
                  className="mt-3 flex flex-wrap items-center justify-between gap-2.5 rounded-[10px] border px-3 py-2.5"
                  style={{ borderColor: "var(--line-default)", background: "var(--surface-raised)" }}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[12.5px] font-bold" style={{ color: "var(--text-strong)" }}>
                        {formatDay(selectedDate, "long")}
                      </span>
                      {selectedLog ? (
                        <StatusBadge status={selectedLog.status} />
                      ) : selectedExtStatus === "APPROVED" ? (
                        <Badge tone="green">Extension approved</Badge>
                      ) : selectedExtStatus === "PENDING" ? (
                        <Badge tone="amber">Extension pending approval</Badge>
                      ) : selectedDate === today && !todayClosed ? (
                        <Badge tone="blue">Open until 8:00 PM</Badge>
                      ) : (
                        <Badge tone="slate">Not logged (Locked)</Badge>
                      )}
                    </div>
                    <p className="mt-0.5 text-[11.5px]" style={{ color: "var(--text-muted)" }}>
                      {selectedLog
                        ? "Showing worklog entry for this date below."
                        : selectedExtStatus === "APPROVED"
                          ? "Extension approved — submit within 12 hours of approval."
                          : selectedExtStatus === "EXPIRED"
                            ? "Your 12-hour worklog extension window from approval has expired — this date is permanently locked."
                            : selectedExtStatus === "PENDING"
                              ? "Your extension request for this date is awaiting mentor approval."
                              : selectedDate === today && !todayClosed
                                ? "Today's window is open until 8:00 PM."
                                : selectedWithinExtWindow
                                  ? "Window closed at 8:00 PM — raise an extension request before 12:00 AM tonight."
                                  : "Extension window closed after 12:00 AM midnight — this date can no longer be reopened."}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {!selectedLog && (selectedDate === today && !todayClosed || selectedExtStatus === "APPROVED") ? (
                      <Button size="sm" variant="primary" icon="edit" onClick={() => openFor(null, selectedDate)}>
                        Log work
                      </Button>
                    ) : null}
                    {selectedIsLockedDay && selectedWithinExtWindow && selectedExtStatus !== "APPROVED" && selectedExtStatus !== "PENDING" && selectedExtStatus !== "EXPIRED" ? (
                      <Button
                        size="sm"
                        variant="primary"
                        icon="clock"
                        onClick={() => setExtensionFor(selectedDate)}
                      >
                        Request extension
                      </Button>
                    ) : null}
                    <Button size="sm" variant="ghost" onClick={() => setSelectedDate(null)}>
                      Show all dates
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        {filteredLogs.length === 0 ? (
          logs.length === 0 && !selectedDate ? (
            <EmptyState
              title="No worklogs yet"
              description="Your worklog is the record of what you actually built each day. It is what your mentor reads before a review."
              action={
                canWriteToday ? (
                  <Button onClick={() => openFor(null)} icon="plus">
                    Write your first log
                  </Button>
                ) : (
                  <Button onClick={() => setExtensionFor(today)} icon="clock">
                    Request extension for today
                  </Button>
                )
              }
            />
          ) : (
            <EmptyState
              title="No matching logs"
              description={
                selectedDate
                  ? `No worklog logged on ${formatDay(selectedDate, "long")}.`
                  : "Try adjusting the search query, status filter, or month."
              }
              action={
                <Button
                  variant="secondary"
                  onClick={() => {
                    setQuery("");
                    setStatusFilter("ALL");
                    setMonthFilter("ALL");
                    setSelectedDate(null);
                  }}
                >
                  Clear filters
                </Button>
              }
            />
          )
        ) : (
          <ul className="flex flex-col gap-2">
            {filteredLogs.map((log) => {
              const isOpen = expanded === log.id;
              const isFlagged = log.status === "FLAGGED";
              const editable = (log.date === today && !todayClosed) || isFlagged || extensions[log.date] === "APPROVED";

              return (
                <li
                  key={log.id}
                  className="overflow-hidden rounded-[12px] border transition-colors"
                  style={{
                    borderColor: isOpen ? "var(--accent)" : "var(--line-soft)",
                    background: "var(--surface-raised)",
                  }}
                >
                  <button
                    onClick={() => setExpanded(isOpen ? null : log.id)}
                    aria-expanded={isOpen}
                    className="flex w-full items-center gap-3 p-3 text-left"
                  >
                    <span
                      data-accent={log.status === "FLAGGED" ? "red" : log.status === "REVIEWED" ? "green" : "blue"}
                      className="flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-[10px] leading-none"
                      style={{ background: "var(--tone-soft)", color: "var(--tone)" }}
                    >
                      <span className="text-[15px] font-bold tabular-nums">{Number(log.date.slice(8))}</span>
                      <span className="mt-0.5 text-[9px] font-bold uppercase tracking-[0.06em]">
                        {formatDay(log.date, "short").split(" ")[1]}
                      </span>
                    </span>

                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[13px] font-semibold" style={{ color: "var(--text-strong)" }}>
                          {formatDay(log.date, "long")}
                        </span>
                        <StatusBadge status={log.status} />
                        {log.task ? (
                          <Badge tone="slate" icon="target">
                            {log.task.title}
                          </Badge>
                        ) : null}
                      </span>
                      <span className="mt-1 block truncate text-[12px]" style={{ color: "var(--text-muted)" }}>
                        {log.s1 || "—"}
                      </span>
                    </span>

                    <Icon
                      name="chevron-down"
                      className="h-4 w-4 shrink-0 transition-transform"
                      style={{
                        color: "var(--text-faint)",
                        transform: isOpen ? "rotate(180deg)" : "none",
                      }}
                    />
                  </button>

                  {isOpen ? (
                    <div className="animate-fade border-t px-3 pb-3.5 pt-3" style={{ borderColor: "var(--line-soft)" }}>
                      <dl className="flex flex-col gap-2.5">
                        {WORKLOG_SLOTS.map((slot) => {
                          const value = log[slot.key as keyof WorklogRow] as string;
                          if (!value) return null;
                          return (
                            <div key={slot.key} className="flex flex-col gap-1 sm:flex-row sm:gap-4">
                              <dt
                                className="shrink-0 text-[10.5px] font-bold uppercase tracking-[0.08em] sm:w-28 sm:pt-0.5"
                                style={{ color: "var(--text-faint)" }}
                              >
                                {slot.label}
                                <span className="ml-1.5 hidden font-mono font-normal tracking-normal sm:inline">
                                  {slot.window}
                                </span>
                              </dt>
                              <dd className="text-[12.5px] leading-relaxed" style={{ color: "var(--text-default)" }}>
                                {value}
                              </dd>
                            </div>
                          );
                        })}
                      </dl>

                      {log.mentorRemark ? (
                        <div
                          data-accent={log.status === "FLAGGED" ? "red" : "green"}
                          className="mt-3.5 flex items-start gap-2.5 rounded-[10px] p-3"
                          style={{ background: "var(--tone-soft)" }}
                        >
                          <Icon name="user" className="mt-px h-4 w-4 shrink-0" style={{ color: "var(--tone)" }} />
                          <div>
                            <p className="text-[11px] font-bold uppercase tracking-[0.07em]" style={{ color: "var(--tone)" }}>
                              Mentor remark
                            </p>
                            <p className="mt-1 text-[12.5px] leading-relaxed" style={{ color: "var(--tone)" }}>
                              {log.mentorRemark}
                            </p>
                          </div>
                        </div>
                      ) : null}

                      <div className="mt-3.5 flex justify-end">
                        {isFlagged ? (
                          <Button size="sm" variant="primary" icon="edit" onClick={() => openFor(log)}>
                            Revise &amp; resubmit
                          </Button>
                        ) : editable ? (
                          <Button size="sm" variant="secondary" icon="edit" onClick={() => openFor(log)}>
                            Edit this log
                          </Button>
                        ) : extensions[log.date] === "APPROVED" ? (
                          <Button size="sm" variant="secondary" icon="edit" onClick={() => openFor(log)}>
                            Edit (extension granted)
                          </Button>
                        ) : extensions[log.date] === "PENDING" ? (
                          <span className="text-[11.5px]" style={{ color: "var(--color-brand-amber-600)" }}>
                            Locked — extension request awaiting a decision.
                          </span>
                        ) : log.date === today && todayClosed ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            icon="clock"
                            onClick={() => setExtensionFor(log.date)}
                          >
                            Request an extension
                          </Button>
                        ) : (
                          <span className="text-[11.5px]" style={{ color: "var(--text-faint)" }}>
                            Locked — same-day extension window closed at 12:00 AM.
                          </span>
                        )}
                      </div>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <WorklogEditor
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        initial={draft}
        tasks={tasks}
        isRevision={editingMeta.isRevision}
        mentorRemark={editingMeta.mentorRemark}
      />

      {extensionFor ? (
        <ExtensionDialog date={extensionFor} onClose={() => setExtensionFor(null)} />
      ) : null}

      {/* Floating Action Button (FAB) for mobile view — sits above the bottom navigation bar */}
      {canWriteToday ? (
        <MobileFAB onClick={() => openFor(todayLog)} label={todayLog ? "Edit today's log" : "Write today's log"} />
      ) : !todayLog && todayExtStatus !== "PENDING" ? (
        <MobileFAB onClick={() => setExtensionFor(today)} label="Request extension" />
      ) : null}
    </>
  );
}

// ---------------------------------------------------------------------------

/** Ask for one locked date to be reopened. */
function ExtensionDialog({ date, onClose }: { date: string; onClose: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    setSaving(true);
    try {
      const response = await fetch("/api/extensions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date, reason: reason.trim() }),
      });
      const payload = await response.json();
      if (!payload.ok) {
        toast.error("Could not send the request", payload.error);
        return;
      }
      toast.success("Extension requested", "Your mentor will decide, and you will see the outcome here.");
      onClose();
      router.refresh();
    } catch {
      toast.error("Network problem");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={`Reopen ${formatDay(date, "long")}?`}
      description="Worklogs close at 8:00 PM on their date. Explain why you could not log this one in time — your mentor decides."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={submit} loading={saving} disabled={reason.trim().length < 15}>
            Send request
          </Button>
        </>
      }
    >
      <Field
        label="What happened?"
        htmlFor="ext-reason"
        required
        help="Be specific. A vague request is the most common reason one gets rejected."
      >
        <Textarea
          id="ext-reason"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={4}
          placeholder="e.g. I was at the inter-college event all day and the wifi was down when I got back after 8:00 PM."
        />
      </Field>
    </Modal>
  );
}
