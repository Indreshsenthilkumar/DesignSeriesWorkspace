"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { StatGrid, StatTile } from "@/components/ui/StatTile";
import { useToast } from "@/components/ui/Toast";
import { ACTIVITY_TYPE_LABELS, type ActivityType } from "@/lib/activities";

type StudentActivityItem = {
  id: string;
  title: string;
  description: string;
  activityType: string;
  date: string;
  startTime: string;
  endTime: string;
  mode: string;
  location: string;
  status: string;
  participationStatus: string;
  attendance: {
    startAt: string | null;
    endAt: string | null;
    durationMinutes: number;
    durationLabel: string;
  } | null;
  leave: {
    id: string;
    status: string;
    reason: string;
    reviewNote: string;
  } | null;
};

const STATUS_PILLS = [
  { key: "ALL", label: "All" },
  { key: "NOT_STARTED", label: "Upcoming" },
  { key: "IN_PROGRESS", label: "Active" },
  { key: "COMPLETED", label: "Completed" },
  { key: "PENDING_LEAVE", label: "Leave Pending Approval" },
  { key: "APPROVED_LEAVE", label: "Leave Approved" },
  { key: "MISSED", label: "Missed" },
] as const;

function resolveDisplayStatus(act: StudentActivityItem): string {
  if (act.participationStatus === "NOT_STARTED") {
    const startMs = new Date(`${act.date}T${act.startTime}:00+05:30`).getTime();
    const endMs = new Date(`${act.date}T${act.endTime}:00+05:30`).getTime();
    const nowMs = Date.now();
    if (
      act.status === "ACTIVE" ||
      (!Number.isNaN(startMs) && !Number.isNaN(endMs) && nowMs >= startMs && nowMs <= endMs)
    ) {
      return "IN_PROGRESS";
    }
  }
  return act.participationStatus;
}

function statusLabel(status: string): string {
  switch (status) {
    case "NOT_STARTED":
      return "Upcoming";
    case "IN_PROGRESS":
      return "Active";
    case "COMPLETED":
      return "Completed";
    case "PENDING_LEAVE":
      return "Leave Pending Approval";
    case "APPROVED_LEAVE":
      return "Leave Approved";
    case "MISSED":
      return "Missed";
    default:
      return status;
  }
}

function statusTone(status: string) {
  switch (status) {
    case "COMPLETED":
    case "APPROVED_LEAVE":
      return "green" as const;
    case "IN_PROGRESS":
      return "blue" as const;
    case "NOT_STARTED":
    case "PENDING_LEAVE":
      return "amber" as const;
    case "MISSED":
      return "red" as const;
    default:
      return "slate" as const;
  }
}

function calendarChipStyle(status: string): string {
  switch (status) {
    case "COMPLETED":
      return "border-l-2 border-[#1e8e3e] bg-[#e6f4ea] text-[#137333]";
    case "IN_PROGRESS":
      return "border-l-2 border-[#1a73e8] bg-[#e8f0fe] text-[#1967d2]";
    case "NOT_STARTED":
      return "border-l-2 border-[#f9ab00] bg-[#fef7e0] text-[#b06000]";
    case "PENDING_LEAVE":
      return "border-l-2 border-[#e37400] bg-[#feefe3] text-[#b06000]";
    case "APPROVED_LEAVE":
      return "border-l-2 border-[#8430ce] bg-[#f3e8fd] text-[#7627bb]";
    case "MISSED":
      return "border-l-2 border-[#d93025] bg-[#fce8e6] text-[#c5221f]";
    default:
      return "border-l-2 border-[#5f6368] bg-[#f1f3f4] text-[#3c4043]";
  }
}

function formatTotalDuration(act: StudentActivityItem): string {
  if (act.attendance?.startAt && act.attendance?.endAt) {
    return act.attendance.durationLabel || `${act.attendance.durationMinutes}m`;
  }
  if (act.participationStatus === "MISSED" && act.attendance?.startAt) {
    return "Incomplete";
  }
  if (act.attendance?.startAt && !act.attendance?.endAt) {
    return "In Progress";
  }
  return "—";
}

function buildCalendarDays(year: number, monthIndex: number) {
  const firstDay = new Date(Date.UTC(year, monthIndex, 1));
  const startWeekday = firstDay.getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const prevMonthDays = new Date(Date.UTC(year, monthIndex, 0)).getUTCDate();

  const cells: Array<{
    dateKey: string;
    dayNum: number;
    inMonth: boolean;
    isWeekend: boolean;
  }> = [];

  for (let i = startWeekday - 1; i >= 0; i--) {
    const d = prevMonthDays - i;
    const prevDate = new Date(Date.UTC(year, monthIndex - 1, d));
    const wd = prevDate.getUTCDay();
    cells.push({
      dateKey: prevDate.toISOString().slice(0, 10),
      dayNum: d,
      inMonth: false,
      isWeekend: wd === 0 || wd === 6,
    });
  }

  for (let d = 1; d <= daysInMonth; d++) {
    const cur = new Date(Date.UTC(year, monthIndex, d));
    const wd = cur.getUTCDay();
    cells.push({
      dateKey: cur.toISOString().slice(0, 10),
      dayNum: d,
      inMonth: true,
      isWeekend: wd === 0 || wd === 6,
    });
  }

  const remaining = (7 - (cells.length % 7)) % 7;
  for (let d = 1; d <= remaining; d++) {
    const nextDate = new Date(Date.UTC(year, monthIndex + 1, d));
    const wd = nextDate.getUTCDay();
    cells.push({
      dateKey: nextDate.toISOString().slice(0, 10),
      dayNum: d,
      inMonth: false,
      isWeekend: wd === 0 || wd === 6,
    });
  }

  return cells;
}

export function StudentActivitiesTab() {
  const { push } = useToast();
  const [loading, setLoading] = useState(true);
  const [migrationPending, setMigrationPending] = useState(false);
  const [activities, setActivities] = useState<StudentActivityItem[]>([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [viewMode, setViewMode] = useState<"calendar" | "cards">("calendar");

  const nowIst = useMemo(() => {
    const d = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
    return {
      year: d.getUTCFullYear(),
      month: d.getUTCMonth(),
      todayKey: d.toISOString().slice(0, 10),
    };
  }, []);

  const [calYear, setCalYear] = useState(nowIst.year);
  const [calMonth, setCalMonth] = useState(nowIst.month);
  const [selectedActivity, setSelectedActivity] = useState<StudentActivityItem | null>(null);

  const loadActivities = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/activities");
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed to load activities");
      const payload = json.data ?? json;
      setMigrationPending(Boolean(payload.migrationPending));
      setActivities(
        (payload.activities ?? []).filter(
          (a: StudentActivityItem) => a.status !== "CANCELLED"
        )
      );
    } catch (err) {
      push({
        kind: "error",
        title: "Failed to load activities",
        description: err instanceof Error ? err.message : "Unknown error",
      });
    } finally {
      setLoading(false);
    }
  }, [push]);

  useEffect(() => {
    loadActivities();
  }, [loadActivities]);

  const enriched = useMemo(
    () =>
      activities.map((a) => ({
        ...a,
        displayStatus: resolveDisplayStatus(a),
      })),
    [activities]
  );

  const summary = useMemo(() => {
    let completed = 0;
    let active = 0;
    let upcoming = 0;
    for (const a of enriched) {
      if (a.displayStatus === "COMPLETED") completed += 1;
      else if (a.displayStatus === "IN_PROGRESS") active += 1;
      else if (a.displayStatus === "NOT_STARTED" || a.displayStatus === "PENDING_LEAVE") {
        upcoming += 1;
      }
    }
    return { assigned: enriched.length, completed, active, upcoming };
  }, [enriched]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enriched.filter((a) => {
      if (a.status === "CANCELLED") return false;
      if (statusFilter !== "ALL" && a.displayStatus !== statusFilter) return false;
      if (q) {
        const hay = `${a.title} ${a.location} ${a.activityType}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [enriched, search, statusFilter]);

  const activitiesByDate = useMemo(() => {
    const map = new Map<string, (StudentActivityItem & { displayStatus: string })[]>();
    for (const act of filtered) {
      const list = map.get(act.date) ?? [];
      list.push(act);
      map.set(act.date, list);
    }
    return map;
  }, [filtered]);

  const calendarCells = useMemo(
    () => buildCalendarDays(calYear, calMonth),
    [calYear, calMonth]
  );

  const monthPrefix = `${calYear}-${String(calMonth + 1).padStart(2, "0")}`;
  const monthAgenda = useMemo(
    () =>
      filtered
        .filter((a) => a.date.startsWith(monthPrefix))
        .sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime)),
    [filtered, monthPrefix]
  );

  const monthTitle = useMemo(() => {
    return new Date(Date.UTC(calYear, calMonth, 1)).toLocaleDateString("en-US", {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    });
  }, [calYear, calMonth]);

  const goPrevMonth = () => {
    if (calMonth === 0) {
      setCalYear((y) => y - 1);
      setCalMonth(11);
    } else {
      setCalMonth((m) => m - 1);
    }
  };

  const goNextMonth = () => {
    if (calMonth === 11) {
      setCalYear((y) => y + 1);
      setCalMonth(0);
    } else {
      setCalMonth((m) => m + 1);
    }
  };

  if (migrationPending) {
    return (
      <Card>
        <EmptyState
          title="Activities Coming Soon"
          description="The Activity Attendance module is awaiting database setup."
        />
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <StatGrid>
        <StatTile label="Assigned" value={summary.assigned} tone="blue" />
        <StatTile label="Completed" value={summary.completed} tone="green" />
        <StatTile label="Active" value={summary.active} tone="blue" />
        <StatTile label="Upcoming" value={summary.upcoming} tone="amber" />
      </StatGrid>

      {/* Unified Website-Theme Search & Filter Bar */}
      <div className="surface rounded-[14px] p-3.5 sm:p-4 space-y-3 shadow-xs">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 sm:max-w-xs">
            <Icon
              name="search"
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-faint)]"
            />
            <input
              type="text"
              placeholder="Search assigned activities…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full rounded-[8px] border border-[var(--line-default)] bg-[var(--surface-inset)] py-1.5 pl-8 pr-3 text-[12.5px] text-[var(--text-strong)] placeholder-[var(--text-faint)] transition-colors focus:border-[var(--accent)] focus:bg-[var(--surface-raised)] focus:outline-none"
            />
          </div>

          <div className="inline-flex self-start sm:self-auto rounded-[8px] border border-[var(--line-default)] bg-[var(--surface-inset)] p-0.5">
            <button
              type="button"
              onClick={() => setViewMode("calendar")}
              className={`rounded-[6px] px-3 py-1 text-[12px] font-semibold transition-colors cursor-pointer ${
                viewMode === "calendar"
                  ? "bg-[var(--surface-raised)] text-[var(--accent)] shadow-xs"
                  : "text-[var(--text-muted)] hover:text-[var(--text-strong)]"
              }`}
            >
              Calendar
            </button>
            <button
              type="button"
              onClick={() => setViewMode("cards")}
              className={`rounded-[6px] px-3 py-1 text-[12px] font-semibold transition-colors cursor-pointer ${
                viewMode === "cards"
                  ? "bg-[var(--surface-raised)] text-[var(--accent)] shadow-xs"
                  : "text-[var(--text-muted)] hover:text-[var(--text-strong)]"
              }`}
            >
              Cards
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--line-soft)] pt-2.5">
          {STATUS_PILLS.map((pill) => {
            const active = statusFilter === pill.key;
            return (
              <button
                key={pill.key}
                type="button"
                onClick={() => setStatusFilter(pill.key)}
                className={`rounded-full px-3 py-1 text-[11.5px] font-medium border transition-colors cursor-pointer ${
                  active
                    ? "border-[#1a73e8]/40 bg-[#e8f0fe] text-[#1a73e8]"
                    : "border-[var(--line-soft)] bg-[var(--surface-sunken)] text-[var(--text-muted)] hover:text-[var(--text-strong)]"
                }`}
              >
                {pill.label}
              </button>
            );
          })}
        </div>
      </div>

      {loading ? (
        <Card>
          <div className="py-10 text-center text-sm text-[var(--text-muted)]">
            Loading your assigned activities…
          </div>
        </Card>
      ) : viewMode === "calendar" ? (
        <div className="space-y-4">
          <div className="surface rounded-[16px] overflow-hidden shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line-soft)] bg-[var(--surface-raised)] px-4 py-3">
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setCalYear(nowIst.year);
                    setCalMonth(nowIst.month);
                  }}
                >
                  Today
                </Button>
                <div className="inline-flex items-center rounded-[8px] border border-[var(--line-soft)] bg-[var(--surface-sunken)]">
                  <button
                    type="button"
                    onClick={goPrevMonth}
                    className="px-2.5 py-1 text-sm font-medium text-[var(--text-muted)] hover:text-[var(--text-strong)] cursor-pointer"
                    aria-label="Previous month"
                  >
                    ‹
                  </button>
                  <button
                    type="button"
                    onClick={goNextMonth}
                    className="px-2.5 py-1 text-sm font-medium text-[var(--text-muted)] hover:text-[var(--text-strong)] cursor-pointer"
                    aria-label="Next month"
                  >
                    ›
                  </button>
                </div>
                <h3 className="ml-1 text-[15px] font-semibold tracking-tight text-[var(--text-strong)]">
                  {monthTitle}
                </h3>
              </div>
              <div className="text-[11.5px] text-[var(--text-faint)]">
                Click any activity to view timestamps &amp; total duration
              </div>
            </div>

            <div className="overflow-x-auto">
              <div className="min-w-[660px]">
                <div className="grid grid-cols-7 border-b border-[var(--line-soft)] bg-[var(--surface-sunken)]">
                  {["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"].map((day) => (
                    <div
                      key={day}
                      className="border-r border-[var(--line-soft)] last:border-r-0 px-2 py-2 text-center text-[11px] font-semibold tracking-wider text-[var(--text-muted)]"
                    >
                      {day}
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-7">
                  {calendarCells.map((cell) => {
                    const dayActs = activitiesByDate.get(cell.dateKey) ?? [];
                    const isToday = cell.dateKey === nowIst.todayKey;
                    return (
                      <div
                        key={cell.dateKey}
                        className={`min-h-[102px] border-b border-r border-[var(--line-soft)] last:border-r-0 p-1.5 transition-colors ${
                          !cell.inMonth
                            ? "bg-[var(--surface-sunken)]/60"
                            : cell.isWeekend
                            ? "bg-[var(--surface-sunken)]/30"
                            : "bg-[var(--surface-raised)]"
                        }`}
                      >
                        <div className="mb-1 flex items-center justify-center">
                          <span
                            className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-[11.5px] font-semibold ${
                              isToday
                                ? "bg-[#1a73e8] text-white shadow-xs"
                                : cell.inMonth
                                ? "text-[var(--text-strong)]"
                                : "text-[var(--text-faint)]"
                            }`}
                          >
                            {cell.dayNum}
                          </span>
                        </div>
                        <div className="space-y-1">
                          {dayActs.map((act) => (
                            <button
                              key={act.id}
                              type="button"
                              onClick={() => setSelectedActivity(act)}
                              className={`w-full truncate rounded-[5px] px-1.5 py-0.5 text-left text-[11px] font-medium transition-opacity hover:opacity-85 cursor-pointer ${calendarChipStyle(
                                act.displayStatus
                              )}`}
                              title={`${act.startTime} ${act.title}`}
                            >
                              {act.startTime} {act.title}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {monthAgenda.length > 0 && (
            <div className="surface rounded-[14px] p-4 space-y-2.5 shadow-xs">
              <div className="text-[12.5px] font-semibold text-[var(--text-strong)]">
                {monthTitle} Schedule ({monthAgenda.length})
              </div>
              <div className="divide-y divide-[var(--line-soft)]">
                {monthAgenda.map((act) => (
                  <button
                    key={act.id}
                    type="button"
                    onClick={() => setSelectedActivity(act)}
                    className="flex w-full flex-wrap items-center justify-between gap-2 py-2.5 text-left hover:bg-[var(--surface-sunken)]/60 px-2 rounded-lg transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-[13px] font-semibold text-[var(--text-strong)] truncate">
                        {act.title}
                      </div>
                      <div className="text-[11.5px] text-[var(--text-muted)]">
                        {act.date} · {act.startTime}–{act.endTime} IST
                        {act.attendance?.startAt && act.attendance?.endAt
                          ? ` · Total: ${act.attendance.durationLabel}`
                          : ""}
                      </div>
                    </div>
                    <Badge tone={statusTone(act.displayStatus)} dot>
                      {statusLabel(act.displayStatus)}
                    </Badge>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : filtered.length === 0 ? (
        <Card>
          <EmptyState
            title="No activities match"
            description="Try selecting a different status filter."
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
          {filtered.map((act) => (
            <button
              key={act.id}
              type="button"
              onClick={() => setSelectedActivity(act)}
              className="w-full text-left cursor-pointer"
            >
              <div className="surface rounded-[14px] p-4 space-y-3 transition-shadow hover:shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11.5px] font-semibold text-[#1a73e8]">
                      {ACTIVITY_TYPE_LABELS[act.activityType as ActivityType] ??
                        act.activityType}{" "}
                      · {act.mode}
                    </div>
                    <h3 className="mt-0.5 text-[15px] font-semibold text-[var(--text-strong)] truncate">
                      {act.title}
                    </h3>
                  </div>
                  <Badge tone={statusTone(act.displayStatus)} dot>
                    {statusLabel(act.displayStatus)}
                  </Badge>
                </div>

                <div className="text-[12.5px] text-[var(--text-muted)]">
                  {act.date} · {act.startTime} – {act.endTime} IST
                  {act.location ? ` · ${act.location}` : ""}
                </div>

                <div className="rounded-[10px] border border-[var(--line-soft)] bg-[var(--surface-sunken)] px-3.5 py-2.5 text-xs grid grid-cols-3 gap-2">
                  <div>
                    <div className="text-[11px] text-[var(--text-faint)]">Started</div>
                    <div className="font-semibold text-[var(--text-strong)]">
                      {act.attendance?.startAt
                        ? new Date(act.attendance.startAt).toLocaleTimeString("en-IN", {
                            hour: "2-digit",
                            minute: "2-digit",
                          })
                        : "—"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[var(--text-faint)]">Ended</div>
                    <div className="font-semibold text-[var(--text-strong)]">
                      {act.attendance?.endAt
                        ? new Date(act.attendance.endAt).toLocaleTimeString("en-IN", {
                            hour: "2-digit",
                            minute: "2-digit",
                          })
                        : "—"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[var(--text-faint)]">Total Duration</div>
                    <div
                      className={`font-semibold ${
                        act.displayStatus === "MISSED"
                          ? "text-[#c5221f]"
                          : act.displayStatus === "COMPLETED"
                          ? "text-[#137333]"
                          : "text-[#1a73e8]"
                      }`}
                    >
                      {formatTotalDuration(act)}
                    </div>
                  </div>
                </div>

                {act.leave && (
                  <div className="rounded-[8px] border border-[var(--line-soft)] bg-[#fef7e0] px-3 py-2 text-[11.5px] text-[#3c4043]">
                    <strong>Activity Leave ({act.leave.status}):</strong> {act.leave.reason}
                  </div>
                )}
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Redesigned Activity Details Modal */}
      <Modal
        open={Boolean(selectedActivity)}
        onClose={() => setSelectedActivity(null)}
        title={selectedActivity?.title ?? "Activity Details"}
      >
        {selectedActivity && (() => {
          const dispStatus = resolveDisplayStatus(selectedActivity);
          return (
            <div className="space-y-4">
              {/* Header Banner */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[var(--line-soft)] bg-[var(--surface-sunken)] px-3.5 py-2.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#1a73e8]">
                  <Icon name="calendar" className="h-3.5 w-3.5" />
                  <span>
                    {ACTIVITY_TYPE_LABELS[selectedActivity.activityType as ActivityType] ??
                      selectedActivity.activityType}{" "}
                    · {selectedActivity.mode}
                  </span>
                </div>
                <Badge tone={statusTone(dispStatus)} dot>
                  {statusLabel(dispStatus)}
                </Badge>
              </div>

              {/* Schedule & Location Grid */}
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div className="rounded-[10px] border border-[var(--line-soft)] bg-[var(--surface-raised)] p-3">
                  <div className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-faint)]">
                    Scheduled Date &amp; Time
                  </div>
                  <div className="mt-1 text-[13px] font-semibold text-[var(--text-strong)]">
                    {selectedActivity.date}
                  </div>
                  <div className="text-[12px] text-[var(--text-muted)]">
                    {selectedActivity.startTime} – {selectedActivity.endTime} IST
                  </div>
                </div>

                <div className="rounded-[10px] border border-[var(--line-soft)] bg-[var(--surface-raised)] p-3">
                  <div className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-faint)]">
                    Location / Mode
                  </div>
                  <div className="mt-1 text-[13px] font-semibold text-[var(--text-strong)]">
                    {selectedActivity.location || selectedActivity.mode}
                  </div>
                  <div className="text-[12px] text-[var(--text-muted)]">
                    {selectedActivity.mode} Session
                  </div>
                </div>
              </div>

              {selectedActivity.description && (
                <div className="rounded-[10px] border border-[var(--line-soft)] bg-[var(--surface-sunken)] p-3 text-[12.5px] text-[var(--text-default)]">
                  {selectedActivity.description}
                </div>
              )}

              {/* Participation Timeline & Total Duration */}
              <div className="rounded-[12px] border border-[var(--line-soft)] bg-[var(--surface-sunken)] p-3.5">
                <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-faint)]">
                  Your Attendance Summary
                </div>
                <div className="grid grid-cols-3 gap-3 text-xs">
                  <div className="rounded-[8px] bg-[var(--surface-raised)] p-2.5 border border-[var(--line-soft)]">
                    <div className="text-[11px] text-[var(--text-faint)]">Start Time</div>
                    <div className="mt-0.5 text-[13px] font-semibold text-[var(--text-strong)]">
                      {selectedActivity.attendance?.startAt
                        ? new Date(selectedActivity.attendance.startAt).toLocaleTimeString(
                            "en-IN",
                            { hour: "2-digit", minute: "2-digit" }
                          )
                        : "—"}
                    </div>
                  </div>
                  <div className="rounded-[8px] bg-[var(--surface-raised)] p-2.5 border border-[var(--line-soft)]">
                    <div className="text-[11px] text-[var(--text-faint)]">End Time</div>
                    <div className="mt-0.5 text-[13px] font-semibold text-[var(--text-strong)]">
                      {selectedActivity.attendance?.endAt
                        ? new Date(selectedActivity.attendance.endAt).toLocaleTimeString(
                            "en-IN",
                            { hour: "2-digit", minute: "2-digit" }
                          )
                        : "—"}
                    </div>
                  </div>
                  <div className="rounded-[8px] bg-[var(--surface-raised)] p-2.5 border border-[var(--line-soft)]">
                    <div className="text-[11px] text-[var(--text-faint)]">Total Duration</div>
                    <div
                      className={`mt-0.5 text-[13px] font-semibold ${
                        dispStatus === "MISSED"
                          ? "text-[#c5221f]"
                          : dispStatus === "COMPLETED"
                          ? "text-[#137333]"
                          : "text-[#1a73e8]"
                      }`}
                    >
                      {formatTotalDuration(selectedActivity)}
                    </div>
                  </div>
                </div>
              </div>

              {selectedActivity.leave && (
                <div className="rounded-[10px] border border-[var(--line-soft)] bg-[#fef7e0] p-3 text-xs text-[#3c4043]">
                  <strong>Activity Leave ({selectedActivity.leave.status}):</strong>{" "}
                  {selectedActivity.leave.reason}
                  {selectedActivity.leave.reviewNote
                    ? ` · Note: ${selectedActivity.leave.reviewNote}`
                    : ""}
                </div>
              )}
            </div>
          );
        })()}
      </Modal>
    </div>
  );
}
