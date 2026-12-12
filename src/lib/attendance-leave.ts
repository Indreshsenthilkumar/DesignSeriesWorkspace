import { ATTENDANCE_HOURS, HOUR_WINDOW } from "./constants";
import { formatDay } from "./dates";

export type LeaveWindowInput = {
  id: string;
  leaveType: string;
  fromDate: string;
  toDate: string;
  status: string;
  reason?: string | null;
  duration?: string | null;
};

export type ParsedDateTime = {
  day: string;
  minutes: number;
  hasTime: boolean;
};

export function parseDateTimeBoundary(raw: string, fallbackEndOfDay: boolean): ParsedDateTime | null {
  const s = (raw || "").trim();
  if (!s) return null;

  const dayMatch = s.match(/^(\d{4}-\d{2}-\d{2})/);
  if (!dayMatch) {
    const d = new Date(s);
    if (isNaN(d.getTime())) return null;
    const ist = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(d);
    const get = (t: string) => ist.find((p) => p.type === t)?.value ?? "00";
    const day = `${get("year")}-${get("month")}-${get("day")}`;
    const hh = Number(get("hour")) % 24;
    const mm = Number(get("minute"));
    return { day, minutes: hh * 60 + mm, hasTime: true };
  }

  const day = dayMatch[1];
  const timeMatch = s.match(/[T\s](\d{1,2}):(\d{2})/);
  if (timeMatch) {
    const hh = Math.min(23, Math.max(0, Number(timeMatch[1])));
    const mm = Math.min(59, Math.max(0, Number(timeMatch[2])));
    return { day, minutes: hh * 60 + mm, hasTime: true };
  }

  return {
    day,
    minutes: fallbackEndOfDay ? 24 * 60 : 0,
    hasTime: false,
  };
}

function parseHourBounds(hour: number): [number, number] | null {
  const win = HOUR_WINDOW[hour];
  if (!win) return null;
  const m = win.match(/(\d{1,2}):(\d{2})\s*[–-]\s*(\d{1,2}):(\d{2})/);
  if (!m) return null;
  const start = Number(m[1]) * 60 + Number(m[2]);
  const end = Number(m[3]) * 60 + Number(m[4]);
  return [start, end];
}

/**
 * Computes the [startMinutes, endMinutes] window (0..1440) of `leave` on `targetDay`.
 * Returns `null` if `targetDay` falls outside the leave's active range or has zero span on that day.
 */
export function getLeaveMinutesOnDay(
  targetDay: string,
  leave: Pick<LeaveWindowInput, "fromDate" | "toDate">
): [number, number] | null {
  const from = parseDateTimeBoundary(leave.fromDate, false);
  const to = parseDateTimeBoundary(leave.toDate, true);
  if (!from || !to) return null;
  if (targetDay < from.day || targetDay > to.day) return null;

  const dayStart = targetDay === from.day ? from.minutes : 0;
  const dayEnd = targetDay === to.day ? to.minutes : 24 * 60;
  if (dayEnd <= dayStart) return null;
  return [dayStart, dayEnd];
}

/**
 * Returns every approved leave whose date span covers `targetDay` AND has >0 minutes on `targetDay`.
 */
export function getLeavesCoveringDate<T extends LeaveWindowInput>(
  targetDay: string,
  leaves: T[]
): T[] {
  return leaves.filter((leave) => getLeaveMinutesOnDay(targetDay, leave) !== null);
}

/**
 * Calculates which attendance hours (1..7) are blocked by approved leaves on `targetDay`.
 *
 * An hour is considered covered by leave when the leave overlaps at least half of
 * that studio slot (`overlap * 2 >= slotDuration`). This cleanly preserves edge slots
 * such as Hour 1 (08:45-09:35) or Hour 7 (15:25-16:25) when a student takes leave
 * starting at 09:30 or ending at 14:20/15:30.
 */
export function getBlockedHoursForDate<T extends LeaveWindowInput>(
  targetDay: string,
  leaves: T[]
): Map<number, T> {
  const blocked = new Map<number, T>();

  for (const leave of leaves) {
    const span = getLeaveMinutesOnDay(targetDay, leave);
    if (!span) continue;
    const [leaveStart, leaveEnd] = span;

    for (const hour of ATTENDANCE_HOURS) {
      if (blocked.has(hour)) continue;
      const bounds = parseHourBounds(hour);
      if (!bounds) continue;
      const [slotStart, slotEnd] = bounds;
      const overlap = Math.max(0, Math.min(slotEnd, leaveEnd) - Math.max(slotStart, leaveStart));
      const slotDuration = slotEnd - slotStart;
      if (slotDuration > 0 && overlap * 2 >= slotDuration) {
        blocked.set(hour, leave);
      }
    }
  }

  return blocked;
}

function format12Hour(minutes: number): string {
  const clamped = Math.max(0, Math.min(24 * 60, minutes));
  const totalMins = clamped === 24 * 60 ? 23 * 60 + 59 : clamped;
  const h24 = Math.floor(totalMins / 60);
  const m = totalMins % 60;
  const suffix = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 || 12;
  return `${h12}:${String(m).padStart(2, "0")} ${suffix}`;
}

export function formatLeaveWindowSummary(leave: Pick<LeaveWindowInput, "fromDate" | "toDate">): string {
  const from = parseDateTimeBoundary(leave.fromDate, false);
  const to = parseDateTimeBoundary(leave.toDate, true);
  if (!from || !to) return `${leave.fromDate} – ${leave.toDate}`;

  if (from.day === to.day) {
    if (!from.hasTime && !to.hasTime) return formatDay(from.day, "medium");
    return `${formatDay(from.day, "short")}, ${format12Hour(from.minutes)} – ${format12Hour(to.minutes)}`;
  }

  const fromLabel = from.hasTime
    ? `${formatDay(from.day, "short")} ${format12Hour(from.minutes)}`
    : formatDay(from.day, "short");
  const toLabel = to.hasTime
    ? `${formatDay(to.day, "short")} ${format12Hour(to.minutes)}`
    : formatDay(to.day, "short");
  return `${fromLabel} – ${toLabel}`;
}
