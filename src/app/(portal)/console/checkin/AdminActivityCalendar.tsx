"use client";

import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { ACTIVITY_TYPE_LABELS, type ActivityType } from "@/lib/activities";

export type CalendarActivityRow = {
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
  assignedCount: number;
  completedCount: number;
  inProgressCount: number;
  approvedLeaveCount: number;
  missedCount: number;
  hasStartOtp?: boolean;
};

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function format12h(time24: string): string {
  const [hStr, mStr] = time24.split(":");
  const h = Number(hStr);
  if (Number.isNaN(h)) return time24;
  const suffix = h >= 12 ? "pm" : "am";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return mStr === "00" ? `${h12}${suffix}` : `${h12}:${mStr}${suffix}`;
}

function eventPillStyle(status: string, activityType: string): string {
  if (status === "CANCELLED") {
    return "bg-[#fce8e6] text-[#c5221f] line-through border-[#f6aea9]";
  }
  if (status === "COMPLETED") {
    return "bg-[#e6f4ea] text-[#137333] border-[#a8dab5]";
  }
  if (status === "ACTIVE") {
    return "bg-[#1a73e8] text-white border-[#1a73e8]";
  }
  switch (activityType) {
    case "WORKSHOP":
      return "bg-[#f3e8fd] text-[#7627bb] border-[#d7aefb]";
    case "TRAINING":
      return "bg-[#fef7e0] text-[#b06000] border-[#fde293]";
    case "SPECIAL_CLASS":
      return "bg-[#e4f7fb] text-[#007b83] border-[#a1e4f2]";
    default:
      return "bg-[#e8f0fe] text-[#1967d2] border-[#aecbfa]";
  }
}

export function AdminActivityCalendar({
  activities,
  todayKey,
  isWithinWindow,
  onCreateForDate,
  onOpenDetail,
  onEdit,
  onQuickOtp,
  onDeleteActivity,
}: {
  activities: CalendarActivityRow[];
  todayKey: string;
  isWithinWindow: (act: CalendarActivityRow) => boolean;
  onCreateForDate: (dateKey: string) => void;
  onOpenDetail: (activityId: string) => void;
  onEdit: (act: CalendarActivityRow) => void;
  onQuickOtp: (act: CalendarActivityRow, kind: "START" | "END") => void;
  onDeleteActivity: (act: CalendarActivityRow) => void;
}) {
  const initialDate = useMemo(() => {
    const [y, m] = todayKey.split("-").map(Number);
    return { year: y || 2026, month: (m || 1) - 1 };
  }, [todayKey]);

  const [cursor, setCursor] = useState(initialDate);
  const [selectedEvent, setSelectedEvent] = useState<CalendarActivityRow | null>(null);
  const [busyAction, setBusyAction] = useState(false);

  const byDate = useMemo(() => {
    const map = new Map<string, CalendarActivityRow[]>();
    for (const act of activities) {
      const list = map.get(act.date) ?? [];
      list.push(act);
      map.set(act.date, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.startTime.localeCompare(b.startTime));
    }
    return map;
  }, [activities]);

  const monthLabel = useMemo(() => {
    const d = new Date(Date.UTC(cursor.year, cursor.month, 1));
    return d.toLocaleDateString("en-US", {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    });
  }, [cursor]);

  const cells = useMemo(() => {
    const firstDayOfMonth = new Date(Date.UTC(cursor.year, cursor.month, 1));
    const startWeekday = firstDayOfMonth.getUTCDay();
    const gridStart = new Date(Date.UTC(cursor.year, cursor.month, 1 - startWeekday));
    const result: Array<{ dateKey: string; dayNum: number; inMonth: boolean }> = [];
    for (let i = 0; i < 42; i++) {
      const d = new Date(gridStart);
      d.setUTCDate(gridStart.getUTCDate() + i);
      result.push({
        dateKey: d.toISOString().slice(0, 10),
        dayNum: d.getUTCDate(),
        inMonth: d.getUTCMonth() === cursor.month,
      });
    }
    return result;
  }, [cursor]);

  const shiftMonth = (delta: number) => {
    setCursor((prev) => {
      const d = new Date(Date.UTC(prev.year, prev.month + delta, 1));
      return { year: d.getUTCFullYear(), month: d.getUTCMonth() };
    });
  };

  const jumpToday = () => {
    const [y, m] = todayKey.split("-").map(Number);
    setCursor({ year: y || 2026, month: (m || 1) - 1 });
  };

  return (
    <div className="rounded-[20px] border border-[var(--line-default)] bg-[var(--surface-raised)] shadow-card overflow-hidden">
      {/* Calendar View Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line-default)] px-4 sm:px-5 py-3.5 bg-[var(--surface-raised)]">
        <div className="flex items-center gap-2 sm:gap-3">
          <button
            type="button"
            onClick={jumpToday}
            className="rounded-full border border-[var(--line-default)] bg-[var(--surface-raised)] px-3.5 py-1.5 text-xs font-semibold text-[var(--text-strong)] hover:bg-[var(--surface-inset)] transition-colors cursor-pointer"
          >
            Today
          </button>
          <div className="flex items-center gap-0.5 rounded-full border border-[var(--line-default)] bg-[var(--surface-sunken)] p-0.5">
            <button
              type="button"
              aria-label="Previous month"
              onClick={() => shiftMonth(-1)}
              className="grid h-7 w-7 place-items-center rounded-full text-[var(--text-muted)] hover:bg-[var(--surface-raised)] hover:text-[var(--text-strong)] transition-colors cursor-pointer"
            >
              ‹
            </button>
            <button
              type="button"
              aria-label="Next month"
              onClick={() => shiftMonth(1)}
              className="grid h-7 w-7 place-items-center rounded-full text-[var(--text-muted)] hover:bg-[var(--surface-raised)] hover:text-[var(--text-strong)] transition-colors cursor-pointer"
            >
              ›
            </button>
          </div>
          <h3 className="text-[16px] sm:text-[18px] font-bold tracking-tight text-[var(--text-strong)]">
            {monthLabel}
          </h3>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium text-[var(--text-muted)]">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#e8f0fe] px-2.5 py-0.5 text-[#1a73e8]">
            <span className="h-2 w-2 rounded-full bg-[#1a73e8]" /> Active
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--surface-sunken)] px-2.5 py-0.5 text-[var(--text-muted)]">
            <span className="h-2 w-2 rounded-full bg-[#aecbfa]" /> Scheduled
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#e6f4ea] px-2.5 py-0.5 text-[#137333]">
            <span className="h-2 w-2 rounded-full bg-[#34a853]" /> Completed
          </span>
          <span className="hidden lg:inline text-[var(--text-faint)]">· Click any date to schedule</span>
        </div>
      </div>

      {/* Desktop / Tablet 7-column Calendar View Grid */}
      <div className="hidden md:block">
        <div className="grid grid-cols-7 border-b border-[var(--line-default)] bg-[var(--surface-sunken)]/70">
          {WEEKDAYS.map((day) => (
            <div
              key={day}
              className="py-2.5 text-center text-[11px] font-semibold uppercase tracking-wider text-[var(--text-faint)] border-r last:border-r-0 border-[var(--line-soft)]"
            >
              {day}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7">
          {cells.map((cell, idx) => {
            const dayEvents = byDate.get(cell.dateKey) ?? [];
            const isToday = cell.dateKey === todayKey;
            const isLastRow = idx >= 35;
            return (
              <div
                key={cell.dateKey}
                onClick={() => onCreateForDate(cell.dateKey)}
                className={`min-h-[122px] p-2 border-r border-b border-[var(--line-soft)] ${
                  (idx + 1) % 7 === 0 ? "border-r-0" : ""
                } ${isLastRow ? "border-b-0" : ""} ${
                  isToday
                    ? "bg-[#e8f0fe]/35"
                    : cell.inMonth
                    ? "bg-[var(--surface-raised)]"
                    : "bg-[var(--surface-sunken)]/45"
                } hover:bg-[var(--surface-inset)]/70 transition-colors cursor-pointer group`}
              >
                <div className="flex items-center justify-between px-0.5 mb-1.5">
                  <span
                    className={`inline-flex h-6.5 w-6.5 items-center justify-center rounded-full text-[12px] font-semibold ${
                      isToday
                        ? "bg-[#1a73e8] text-white shadow-xs"
                        : cell.inMonth
                        ? "text-[var(--text-strong)]"
                        : "text-[var(--text-faint)]"
                    }`}
                  >
                    {cell.dayNum}
                  </span>
                  <span className="opacity-0 group-hover:opacity-100 rounded-full bg-[#e8f0fe] px-2 py-0.5 text-[10.5px] font-semibold text-[#1a73e8] transition-opacity">
                    + Add
                  </span>
                </div>

                <div className="space-y-1">
                  {dayEvents.slice(0, 3).map((ev) => (
                    <button
                      key={ev.id}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedEvent(ev);
                      }}
                      className={`w-full truncate rounded-full px-2 py-0.5 text-left text-[11px] font-medium border cursor-pointer hover:opacity-90 transition-opacity ${eventPillStyle(
                        ev.status,
                        ev.activityType
                      )}`}
                      title={`${format12h(ev.startTime)} ${ev.title}`}
                    >
                      <span className="mr-1 font-normal opacity-80">{format12h(ev.startTime)}</span>
                      {ev.title}
                    </button>
                  ))}
                  {dayEvents.length > 3 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedEvent(dayEvents[3]);
                      }}
                      className="w-full px-1 text-left text-[11px] font-medium text-[#5f6368] hover:text-[#1a73e8]"
                    >
                      +{dayEvents.length - 3} more
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Mobile Agenda View */}
      <div className="md:hidden divide-y divide-[#dadce0]">
        {cells
          .filter((c) => c.inMonth && (byDate.get(c.dateKey)?.length ?? 0) > 0)
          .map((c) => {
            const list = byDate.get(c.dateKey) ?? [];
            return (
              <div key={c.dateKey} className="p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#3c4043]">
                    {c.dateKey} {c.dateKey === todayKey ? "(Today)" : ""}
                  </span>
                  <button
                    type="button"
                    onClick={() => onCreateForDate(c.dateKey)}
                    className="text-xs font-medium text-[#1a73e8]"
                  >
                    + Add
                  </button>
                </div>
                <div className="space-y-1.5">
                  {list.map((ev) => (
                    <button
                      key={ev.id}
                      type="button"
                      onClick={() => setSelectedEvent(ev)}
                      className={`w-full rounded-lg border px-3 py-2 text-left text-xs font-medium ${eventPillStyle(
                        ev.status,
                        ev.activityType
                      )}`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-semibold">{ev.title}</span>
                        <span className="shrink-0">
                          {format12h(ev.startTime)}–{format12h(ev.endTime)}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        {cells.filter((c) => c.inMonth && (byDate.get(c.dateKey)?.length ?? 0) > 0).length ===
          0 && (
          <div className="p-6 text-center text-xs text-[#5f6368]">
            No activities scheduled in {monthLabel}.
          </div>
        )}
      </div>

      {/* Calendar View Event Action Modal */}
      <Modal
        open={Boolean(selectedEvent)}
        onClose={() => setSelectedEvent(null)}
        title={selectedEvent?.title ?? "Activity"}
        description={
          selectedEvent
            ? `${ACTIVITY_TYPE_LABELS[selectedEvent.activityType as ActivityType] ?? selectedEvent.activityType} · ${selectedEvent.date} · ${format12h(selectedEvent.startTime)}–${format12h(selectedEvent.endTime)} IST`
            : undefined
        }
      >
        {selectedEvent && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                tone={
                  selectedEvent.status === "COMPLETED"
                    ? "green"
                    : selectedEvent.status === "CANCELLED"
                    ? "red"
                    : "blue"
                }
                dot
              >
                {selectedEvent.status}
              </Badge>
              <span className="text-xs text-[#5f6368]">
                {selectedEvent.mode}
                {selectedEvent.location ? ` · ${selectedEvent.location}` : ""}
              </span>
            </div>

            {selectedEvent.description && (
              <p className="text-xs text-[#3c4043] rounded-lg bg-[#f8f9fa] p-3 border border-[#dadce0]">
                {selectedEvent.description}
              </p>
            )}

            <div className="grid grid-cols-3 gap-2 text-center rounded-lg border border-[#dadce0] p-2.5 bg-[#f8f9fa]">
              <div>
                <div className="text-[11px] text-[#5f6368]">Assigned</div>
                <div className="text-sm font-semibold text-[#202124]">
                  {selectedEvent.assignedCount}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[#5f6368]">Completed</div>
                <div className="text-sm font-semibold text-[#137333]">
                  {selectedEvent.completedCount}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[#5f6368]">Live</div>
                <div className="text-sm font-semibold text-[#1a73e8]">
                  {selectedEvent.inProgressCount}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              {isWithinWindow(selectedEvent) && (
                <>
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => {
                      const ev = selectedEvent;
                      setSelectedEvent(null);
                      onQuickOtp(ev, "START");
                    }}
                  >
                    Start OTP &amp; QR
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={!selectedEvent.hasStartOtp}
                    onClick={() => {
                      const ev = selectedEvent;
                      setSelectedEvent(null);
                      onQuickOtp(ev, "END");
                    }}
                  >
                    End OTP &amp; QR
                  </Button>
                </>
              )}
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  const id = selectedEvent.id;
                  setSelectedEvent(null);
                  onOpenDetail(id);
                }}
              >
                Manage Participants
              </Button>
              {selectedEvent.status !== "CANCELLED" &&
                selectedEvent.status !== "COMPLETED" && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      const ev = selectedEvent;
                      setSelectedEvent(null);
                      onEdit(ev);
                    }}
                  >
                    Edit
                  </Button>
                )}
              <Button
                size="sm"
                variant="danger"
                onClick={() => {
                  const ev = selectedEvent;
                  setSelectedEvent(null);
                  onDeleteActivity(ev);
                }}
              >
                Delete
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
