import { getLeaveMinutesOnDay, type LeaveWindowInput } from "@/lib/attendance-leave";
import { DEFAULT_MONTHLY_FREE_LEAVE_ALLOWANCE } from "@/lib/constants";
import { addDays, fromDayKey, toDayKeyFromAny } from "@/lib/dates";
import { doesHolidayApplyToUser, type ScheduledHolidayScopeInput } from "@/lib/holidays";

export type HolidayWithDate = ScheduledHolidayScopeInput & {
  date: string;
};

/**
 * Only these 3 personal leave categories consume the monthly free allowance
 * (3 days/month excluding Scheduled Holidays & Sundays).
 * OnDuty (OD), GP, and Scheduled Holidays do NOT consume this allowance.
 */
export function isFreeAllowanceLeaveType(leaveType: string | null | undefined): boolean {
  const norm = (leaveType || "").trim().toLowerCase().replace(/\s+/g, " ");
  return (
    norm === "leave" ||
    norm === "sick leave" ||
    norm === "sickleave" ||
    norm === "emergency leave"
  );
}

/**
 * Computes deduplicated chargeable leave dates grouped by month ("YYYY-MM")
 * for approved Leave / Sick Leave / Emergency Leave, excluding Sundays and
 * user-applicable Scheduled Holidays.
 */
export function getAllowanceDaysByMonth(params: {
  user: { id: string; year?: string | null; domain?: string | null };
  leaves: LeaveWindowInput[];
  scheduledHolidays: HolidayWithDate[];
  statuses?: string[];
}): Map<string, string[]> {
  const { user, leaves, scheduledHolidays, statuses = ["APPROVED"] } = params;
  const statusSet = new Set(statuses.map((s) => s.toUpperCase()));

  const holidayDateSet = new Set(
    scheduledHolidays
      .filter((h) => doesHolidayApplyToUser(h, user))
      .map((h) => h.date)
  );

  const uniqueDates = new Set<string>();

  for (const leave of leaves) {
    if (!statusSet.has((leave.status || "").toUpperCase())) continue;
    if (!isFreeAllowanceLeaveType(leave.leaveType)) continue;

    const startDay = toDayKeyFromAny(leave.fromDate);
    const endDay = toDayKeyFromAny(leave.toDate);
    if (!startDay || !endDay || endDay < startDay) continue;

    let cursor = startDay;
    let guard = 0;
    while (cursor <= endDay && guard < 90) {
      guard++;
      const dayOfWeek = fromDayKey(cursor).getDay();
      if (
        dayOfWeek !== 0 &&
        !holidayDateSet.has(cursor) &&
        getLeaveMinutesOnDay(cursor, leave) !== null
      ) {
        uniqueDates.add(cursor);
      }
      cursor = addDays(cursor, 1);
    }
  }

  const byMonth = new Map<string, string[]>();
  for (const day of Array.from(uniqueDates).sort()) {
    const monthKey = day.slice(0, 7);
    const arr = byMonth.get(monthKey) ?? [];
    arr.push(day);
    byMonth.set(monthKey, arr);
  }
  return byMonth;
}

export type MonthAllowanceSummary = {
  monthKey: string;
  used: number;
  limit: number;
  remaining: number;
  excess: number;
  dates: string[];
};

export function getMonthAllowanceSummary(
  monthKey: string,
  daysByMonth: Map<string, string[]>,
  limit: number = DEFAULT_MONTHLY_FREE_LEAVE_ALLOWANCE
): MonthAllowanceSummary {
  const safeLimit = Math.max(0, Math.round(limit));
  const dates = daysByMonth.get(monthKey) ?? [];
  const used = dates.length;
  return {
    monthKey,
    used,
    limit: safeLimit,
    remaining: Math.max(0, safeLimit - used),
    excess: Math.max(0, used - safeLimit),
    dates,
  };
}
