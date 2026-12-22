"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/Field";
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
    case "CANCELLED":
      return "Cancelled";
    default:
      return status;
  }
}

function statusTone(status: string) {
  switch (status) {
    case "COMPLETED":
      return "green" as const;
    case "IN_PROGRESS":
      return "blue" as const;
    case "NOT_STARTED":
    case "PENDING_LEAVE":
      return "amber" as const;
    case "APPROVED_LEAVE":
      return "green" as const;
    case "MISSED":
    case "CANCELLED":
      return "red" as const;
    default:
      return "slate" as const;
  }
}

function calendarPillClass(status: string): string {
  switch (status) {
    case "COMPLETED":
      return "bg-[#1e8e3e] text-white";
    case "IN_PROGRESS":
      return "bg-[#1a73e8] text-white";
    case "NOT_STARTED":
      return "bg-[#f9ab00] text-[#202124]";
    case "PENDING_LEAVE":
      return "bg-[#e37400] text-white";
    case "APPROVED_LEAVE":
      return "bg-[#8430ce] text-white";
    case "MISSED":
    case "CANCELLED":
      return "bg-[#d93025] text-white";
    default:
      return "bg-[#5f6368] text-white";
  }
}

function formatTotalDuration(act: StudentActivityItem): string {
  if (act.attendance?.startAt && act.attendance?.endAt) {
    return act.attendance.durationLabel || `${act.attendance.durationMinutes}m`;
  }
  if (act.attendance?.startAt && !act.attendance?.endAt) {
    return "In Progress (waiting for End OTP)";
  }
  return "Not recorded";
}

function buildCalendarDays(year: number, monthIndex: number) {
  const firstDay = new Date(Date.UTC(year, monthIndex, 1));
  const startWeekday = firstDay.getUTCDay(); // 0 = Sun
  const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const prevMonthDays = new Date(Date.UTC(year, monthIndex, 0)).getUTCDate();

  const cells: Array<{
    dateKey: string;
    dayNum: number;
    inMonth: boolean;
  }> = [];

  for (let i = startWeekday - 1; i >= 0; i--) {
    const d = prevMonthDays - i;
    const prevDate = new Date(Date.UTC(year, monthIndex - 1, d));
    cells.push({
      dateKey: prevDate.toISOString().slice(0, 10),
      dayNum: d,
      inMonth: false,
    });
  }

  for (let d = 1; d <= daysInMonth; d++) {
    const cur = new Date(Date.UTC(year, monthIndex, d));
    cells.push({
      dateKey: cur.toISOString().slice(0, 10),
      dayNum: d,
      inMonth: true,
    });
  }

  const remaining = (7 - (cells.length % 7)) % 7;
  for (let d = 1; d <= remaining; d++) {
    const nextDate = new Date(Date.UTC(year, monthIndex + 1, d));
    cells.push({
      dateKey: nextDate.toISOString().slice(0, 10),
      dayNum: d,
      inMonth: false,
    });
  }

  return cells;
}

export function StudentActivitiesTab() {
  const { push } = useToast();
  const [loading, setLoading] = useState(true);
  const [migrationPending, setMigrationPending] = useState(false);
  const [summary, setSummary] = useState({
    assigned: 0,
    completed: 0,
    inProgress: 0,
    pending: 0,
  });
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
      setSummary(payload.summary ?? { assigned: 0, completed: 0, inProgress: 0, pending: 0 });
      setActivities(payload.activities ?? []);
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

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activities.filter((a) => {
      if (statusFilter !== "ALL" && a.participationStatus !== statusFilter) return false;
      if (q) {
        const hay = `${a.title} ${a.location} ${a.activityType}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [activities, search, statusFilter]);

  const activitiesByDate = useMemo(() => {
    const map = new Map<string, StudentActivityItem[]>();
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
    <div className="space-y-5">
      <StatGrid>
        <StatTile label="Assigned" value={summary.assigned} tone="blue" />
        <StatTile label="Completed" value={summary.completed} tone="green" />
        <StatTile label="Active" value={summary.inProgress} tone="blue" />
        <StatTile label="Upcoming" value={summary.pending} tone="amber" />
      </StatGrid>

      {/* Filter Bar + Pill Buttons */}
      <Card className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Input
            className="sm:max-w-xs"
            placeholder="Search assigned activities..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <div className="inline-flex rounded-lg border border-[#dadce0] bg-[#f8f9fa] p-0.5">
            <button
              type="button"
              onClick={() => setViewMode("calendar")}
              className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                viewMode === "calendar"
                  ? "bg-white text-[#1a73e8] shadow-xs"
                  : "text-[#5f6368] hover:text-[#202124]"
              }`}
            >
              Calendar
            </button>
            <button
              type="button"
              onClick={() => setViewMode("cards")}
              className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                viewMode === "cards"
                  ? "bg-white text-[#1a73e8] shadow-xs"
                  : "text-[#5f6368] hover:text-[#202124]"
              }`}
            >
              Cards
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {STATUS_PILLS.map((pill) => {
            const active = statusFilter === pill.key;
            return (
              <button
                key={pill.key}
                type="button"
                onClick={() => setStatusFilter(pill.key)}
                className={`rounded-full px-3 py-1 text-xs font-medium border transition-colors ${
                  active
                    ? "border-[#1a73e8] bg-[#e8f0fe] text-[#1a73e8]"
                    : "border-[#dadce0] bg-white text-[#5f6368] hover:bg-[#f8f9fa]"
                }`}
              >
                {pill.label}
              </button>
            );
          })}
        </div>
      </Card>

      {loading ? (
        <Card>
          <div className="py-10 text-center text-sm text-[#5f6368]">
            Loading your assigned activities...
          </div>
        </Card>
      ) : viewMode === "calendar" ? (
        /* GOOGLE CALENDAR MONTHLY UI */
        <Card className="p-0 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#dadce0] bg-white px-4 py-3">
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
              <Button size="sm" variant="ghost" onClick={goPrevMonth}>
                ‹
              </Button>
              <Button size="sm" variant="ghost" onClick={goNextMonth}>
                ›
              </Button>
              <h3 className="ml-1 text-base font-semibold text-[#202124]">
                {monthTitle}
              </h3>
            </div>
            <div className="text-xs text-[#5f6368]">
              Click any activity to view details & duration
            </div>
          </div>

          <div className="overflow-x-auto">
            <div className="min-w-[640px]">
              <div className="grid grid-cols-7 border-b border-[#dadce0] bg-[#f8f9fa]">
                {["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"].map((day) => (
                  <div
                    key={day}
                    className="border-r border-[#dadce0] last:border-r-0 px-2 py-2 text-center text-[11px] font-semibold tracking-wider text-[#5f6368]"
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
                      className={`min-h-[104px] border-b border-r border-[#dadce0] last:border-r-0 p-1.5 ${
                        cell.inMonth ? "bg-white" : "bg-[#f8f9fa]/70"
                      }`}
                    >
                      <div className="mb-1 flex items-center justify-center">
                        <span
                          className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-medium ${
                            isToday
                              ? "bg-[#1a73e8] text-white"
                              : cell.inMonth
                              ? "text-[#202124]"
                              : "text-[#9aa0a6]"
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
                            className={`w-full truncate rounded px-1.5 py-0.5 text-left text-[11px] font-medium transition-opacity hover:opacity-90 ${calendarPillClass(
                              act.participationStatus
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
        </Card>
      ) : filtered.length === 0 ? (
        <Card>
          <EmptyState
            title="No activities match"
            description="Try selecting a different status filter."
          />
        </Card>
      ) : (
        /* CLEAN CARD LIST (NO ACTION BUTTONS INSIDE CARD) */
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {filtered.map((act) => (
            <button
              key={act.id}
              type="button"
              onClick={() => setSelectedActivity(act)}
              className="w-full text-left"
            >
              <Card className="cursor-pointer transition-shadow hover:shadow-sm">
              <div className="space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-medium text-[#1a73e8]">
                      {ACTIVITY_TYPE_LABELS[act.activityType as ActivityType] ??
                        act.activityType}{" "}
                      · {act.mode}
                    </div>
                    <h3 className="mt-0.5 text-base font-semibold text-[#202124]">
                      {act.title}
                    </h3>
                  </div>
                  <Badge tone={statusTone(act.participationStatus)} dot>
                    {statusLabel(act.participationStatus)}
                  </Badge>
                </div>

                <div className="text-sm text-[#5f6368]">
                  {act.date} · {act.startTime} – {act.endTime} IST
                  {act.location ? ` · ${act.location}` : ""}
                </div>

                <div className="rounded-xl border border-[#dadce0] bg-[#f8f9fa] px-3.5 py-2.5 text-xs text-[#3c4043] grid grid-cols-3 gap-2">
                  <div>
                    <div className="text-[11px] text-[#5f6368]">Started</div>
                    <div className="font-semibold text-[#202124]">
                      {act.attendance?.startAt
                        ? new Date(act.attendance.startAt).toLocaleTimeString("en-IN", {
                            hour: "2-digit",
                            minute: "2-digit",
                          })
                        : "—"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#5f6368]">Ended</div>
                    <div className="font-semibold text-[#202124]">
                      {act.attendance?.endAt
                        ? new Date(act.attendance.endAt).toLocaleTimeString("en-IN", {
                            hour: "2-digit",
                            minute: "2-digit",
                          })
                        : "—"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#5f6368]">Total Duration</div>
                    <div className="font-semibold text-[#1a73e8]">
                      {act.attendance?.startAt && act.attendance?.endAt
                        ? act.attendance.durationLabel
                        : act.attendance?.startAt
                        ? "In Progress"
                        : "—"}
                    </div>
                  </div>
                </div>

                {act.leave && (
                  <div className="rounded-lg border border-[#dadce0] bg-[#fef7e0] px-3 py-2 text-xs text-[#3c4043]">
                    <strong>Activity Leave ({act.leave.status}):</strong> {act.leave.reason}
                  </div>
                )}
              </div>
            </Card>
            </button>
          ))}
        </div>
      )}

      {/* Activity Details Card Modal (when clicking an activity in Calendar or Cards) */}
      <Modal
        open={Boolean(selectedActivity)}
        onClose={() => setSelectedActivity(null)}
        title={selectedActivity?.title ?? "Activity Details"}
      >
        {selectedActivity && (
          <div className="space-y-4 text-sm text-[#3c4043]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#1a73e8]">
                {ACTIVITY_TYPE_LABELS[selectedActivity.activityType as ActivityType] ??
                  selectedActivity.activityType}{" "}
                · {selectedActivity.mode}
              </span>
              <Badge tone={statusTone(selectedActivity.participationStatus)} dot>
                {statusLabel(selectedActivity.participationStatus)}
              </Badge>
            </div>

            <div className="space-y-1 text-sm">
              <div>
                <strong>Schedule:</strong> {selectedActivity.date} ·{" "}
                {selectedActivity.startTime} – {selectedActivity.endTime} IST
              </div>
              {selectedActivity.location && (
                <div>
                  <strong>Location:</strong> {selectedActivity.location}
                </div>
              )}
            </div>

            {selectedActivity.description && (
              <div className="rounded-lg bg-[#f8f9fa] p-3 text-xs text-[#3c4043]">
                {selectedActivity.description}
              </div>
            )}

            <div className="rounded-xl border border-[#dadce0] bg-[#f8f9fa] p-3.5 grid grid-cols-3 gap-3 text-xs">
              <div>
                <div className="text-[#5f6368]">Start Time</div>
                <div className="mt-0.5 font-semibold text-[#202124]">
                  {selectedActivity.attendance?.startAt
                    ? new Date(selectedActivity.attendance.startAt).toLocaleTimeString(
                        "en-IN",
                        { hour: "2-digit", minute: "2-digit" }
                      )
                    : "—"}
                </div>
              </div>
              <div>
                <div className="text-[#5f6368]">End Time</div>
                <div className="mt-0.5 font-semibold text-[#202124]">
                  {selectedActivity.attendance?.endAt
                    ? new Date(selectedActivity.attendance.endAt).toLocaleTimeString(
                        "en-IN",
                        { hour: "2-digit", minute: "2-digit" }
                      )
                    : "—"}
                </div>
              </div>
              <div>
                <div className="text-[#5f6368]">Total Duration</div>
                <div className="mt-0.5 font-semibold text-[#1a73e8]">
                  {formatTotalDuration(selectedActivity)}
                </div>
              </div>
            </div>

            {selectedActivity.leave && (
              <div className="rounded-lg border border-[#dadce0] bg-[#fef7e0] p-3 text-xs">
                <strong>Leave ({selectedActivity.leave.status}):</strong>{" "}
                {selectedActivity.leave.reason}
                {selectedActivity.leave.reviewNote
                  ? ` · Note: ${selectedActivity.leave.reviewNote}`
                  : ""}
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
