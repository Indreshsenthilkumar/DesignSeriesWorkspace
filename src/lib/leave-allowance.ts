import { parseDateTimeBoundary, type LeaveWindowInput } from "@/lib/attendance-leave";
import { DEFAULT_MONTHLY_FREE_LEAVE_ALLOWANCE } from "@/lib/constants";
import { addDays, weekdayShort } from "@/lib/dates";
import { doesHolidayApplyToUser, type ScheduledHolidayScopeInput } from "@/lib/holidays";

export const ACADEMIC_MORNING_START_MIN = 8 * 60 + 45; // 8:45 AM (525)
export const ACADEMIC_MORNING_END_MIN = 12 * 60 + 30; // 12:30 PM (750)
export const ACADEMIC_AFTERNOON_START_MIN = 12 * 60 + 31; // 12:31 PM (751)
export const ACADEMIC_AFTERNOON_END_MIN = 16 * 60 + 30; // 4:30 PM (990)
export const ACADEMIC_SESSION_MIN_OVERLAP_MIN = 30;
export const ACADEMIC_SESSION_LEAVE_UNITS = 0.5;

export type HolidayWithDate = ScheduledHolidayScopeInput & {
  date: string;
  title?: string | null;
};

export type DailyLeaveBreakdown = {
  date: string;
  weekday: string;
  status: "WORKING" | "WEEKLY_OFF" | "HOLIDAY";
  morningOverlapMinutes: number;
  afternoonOverlapMinutes: number;
  morningCount: number;
  afternoonCount: number;
  totalCount: number;
};

export type AcademicLeaveBreakdown = {
  isAcademicCategory: boolean;
  fromDay: string;
  toDay: string;
  totalDays: number;
  morningSessionTotal: number;
  afternoonSessionTotal: number;
  eligibleWorkingDates: string[];
  excludedWeeklyDates: string[];
  excludedHolidayDates: string[];
  dailyBreakdown: DailyLeaveBreakdown[];
  formattedDuration: string;
};

export type AllowanceDayEntry = {
  date: string;
  units: number;
  morning: boolean;
  afternoon: boolean;
};

export function roundLeaveDays(value: number): number {
  return Math.round((value + Number.EPSILON) * 2) / 2;
}

export function formatLeaveDaysCount(days: number): string {
  const rounded = roundLeaveDays(Math.max(0, days));
  const label = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  return `${label} ${rounded === 1 ? "day" : "days"}`;
}

function getUtcWeekday(dayKey: string): number {
  const [y, m, d] = dayKey.split("-").map(Number);
  if (!y || !m || !d) return -1;
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/**
 * Reads optional `nonWorkingWeekdays` (array of 0..6, Sun=0..Sat=6) from a RewardRule's
 * `configJson`. Defaults strictly to `[0]` (Sunday) when unconfigured.
 */
export function parseNonWorkingWeekdays(configJson?: string | null): number[] {
  if (!configJson) return [0];
  try {
    const parsed = JSON.parse(configJson);
    if (Array.isArray(parsed?.nonWorkingWeekdays)) {
      const valid = Array.from(
        new Set(
          parsed.nonWorkingWeekdays
            .map((n: unknown) => Number(n))
            .filter((n: number) => Number.isInteger(n) && n >= 0 && n <= 6)
        )
      ) as number[];
      if (valid.length > 0) return valid;
    }
  } catch {
    /* ignore malformed configJson */
  }
  return [0];
}

/**
 * Only these 3 personal leave categories use academic-hours session calculation
 * and consume the monthly free allowance (excluding Scheduled Holidays & weekly non-working days).
 * OnDuty (OD), GP, and other categories retain existing behavior.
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

function buildHolidayDateSet(
  scheduledHolidays: HolidayWithDate[],
  user?: { id: string; year?: string | null; domain?: string | null }
): Set<string> {
  if (!user) {
    return new Set(scheduledHolidays.map((h) => h.date));
  }
  return new Set(
    scheduledHolidays.filter((h) => doesHolidayApplyToUser(h, user)).map((h) => h.date)
  );
}

/**
 * Authoritative academic-hours leave calculation:
 * - Official academic hours: 8:45 AM – 4:30 PM
 * - Morning session: 8:45 AM – 12:30 PM (0.5 day if overlap >= 30 min)
 * - Afternoon session: 12:31 PM – 4:30 PM (0.5 day if overlap >= 30 min)
 * - Evaluates each date independently; excludes weekly non-working days and scheduled holidays.
 */
export function calculateAcademicLeaveBreakdown(params: {
  leaveType: string;
  fromDate: string;
  toDate: string;
  user?: { id: string; year?: string | null; domain?: string | null };
  scheduledHolidays?: HolidayWithDate[];
  nonWorkingWeekdays?: number[];
}): AcademicLeaveBreakdown {
  const {
    leaveType,
    fromDate,
    toDate,
    user,
    scheduledHolidays = [],
    nonWorkingWeekdays = [0],
  } = params;

  const isAcademicCategory = isFreeAllowanceLeaveType(leaveType);
  const from = parseDateTimeBoundary(fromDate, false);
  const to = parseDateTimeBoundary(toDate, true);

  if (!from || !to || to.day < from.day || (to.day === from.day && to.minutes <= from.minutes)) {
    return {
      isAcademicCategory,
      fromDay: from?.day ?? "",
      toDay: to?.day ?? "",
      totalDays: 0,
      morningSessionTotal: 0,
      afternoonSessionTotal: 0,
      eligibleWorkingDates: [],
      excludedWeeklyDates: [],
      excludedHolidayDates: [],
      dailyBreakdown: [],
      formattedDuration: "0 days",
    };
  }

  const holidayDateSet = buildHolidayDateSet(scheduledHolidays, user);
  const weeklyOffSet = new Set(nonWorkingWeekdays);

  const dailyBreakdown: DailyLeaveBreakdown[] = [];
  const eligibleWorkingDates: string[] = [];
  const excludedWeeklyDates: string[] = [];
  const excludedHolidayDates: string[] = [];

  let morningSessionTotal = 0;
  let afternoonSessionTotal = 0;
  let totalDays = 0;

  let cursor = from.day;
  let guard = 0;
  while (cursor <= to.day && guard < 180) {
    guard++;
    const dow = getUtcWeekday(cursor);
    const isWeeklyOff = weeklyOffSet.has(dow);
    const isHoliday = !isWeeklyOff && holidayDateSet.has(cursor);

    if (isWeeklyOff) {
      excludedWeeklyDates.push(cursor);
      dailyBreakdown.push({
        date: cursor,
        weekday: weekdayShort(cursor),
        status: "WEEKLY_OFF",
        morningOverlapMinutes: 0,
        afternoonOverlapMinutes: 0,
        morningCount: 0,
        afternoonCount: 0,
        totalCount: 0,
      });
    } else if (isHoliday) {
      excludedHolidayDates.push(cursor);
      dailyBreakdown.push({
        date: cursor,
        weekday: weekdayShort(cursor),
        status: "HOLIDAY",
        morningOverlapMinutes: 0,
        afternoonOverlapMinutes: 0,
        morningCount: 0,
        afternoonCount: 0,
        totalCount: 0,
      });
    } else {
      const dayStart = cursor === from.day ? from.minutes : 0;
      const dayEnd = cursor === to.day ? to.minutes : 24 * 60;

      const morningOverlapMinutes = Math.max(
        0,
        Math.min(ACADEMIC_MORNING_END_MIN, dayEnd) -
          Math.max(ACADEMIC_MORNING_START_MIN, dayStart)
      );
      const afternoonOverlapMinutes = Math.max(
        0,
        Math.min(ACADEMIC_AFTERNOON_END_MIN, dayEnd) -
          Math.max(ACADEMIC_AFTERNOON_START_MIN, dayStart)
      );

      const morningCount =
        morningOverlapMinutes >= ACADEMIC_SESSION_MIN_OVERLAP_MIN
          ? ACADEMIC_SESSION_LEAVE_UNITS
          : 0;
      const afternoonCount =
        afternoonOverlapMinutes >= ACADEMIC_SESSION_MIN_OVERLAP_MIN
          ? ACADEMIC_SESSION_LEAVE_UNITS
          : 0;
      const totalCount = roundLeaveDays(morningCount + afternoonCount);

      if (totalCount > 0) {
        eligibleWorkingDates.push(cursor);
      }
      morningSessionTotal = roundLeaveDays(morningSessionTotal + morningCount);
      afternoonSessionTotal = roundLeaveDays(afternoonSessionTotal + afternoonCount);
      totalDays = roundLeaveDays(totalDays + totalCount);

      dailyBreakdown.push({
        date: cursor,
        weekday: weekdayShort(cursor),
        status: "WORKING",
        morningOverlapMinutes,
        afternoonOverlapMinutes,
        morningCount,
        afternoonCount,
        totalCount,
      });
    }

    cursor = addDays(cursor, 1);
  }

  return {
    isAcademicCategory,
    fromDay: from.day,
    toDay: to.day,
    totalDays,
    morningSessionTotal,
    afternoonSessionTotal,
    eligibleWorkingDates,
    excludedWeeklyDates,
    excludedHolidayDates,
    dailyBreakdown,
    formattedDuration: formatLeaveDaysCount(totalDays),
  };
}

/**
 * Computes deduplicated session-level chargeable leave usage grouped by month ("YYYY-MM")
 * for approved Leave / Sick Leave / Emergency Leave, excluding weekly non-working days and
 * user-applicable Scheduled Holidays.
 * Overlapping requests on the same calendar date cannot exceed 1.0 day (0.5 morning + 0.5 afternoon).
 */
export function getAllowanceUsageByMonth(params: {
  user: { id: string; year?: string | null; domain?: string | null };
  leaves: LeaveWindowInput[];
  scheduledHolidays: HolidayWithDate[];
  statuses?: string[];
  nonWorkingWeekdays?: number[];
}): Map<string, AllowanceDayEntry[]> {
  const {
    user,
    leaves,
    scheduledHolidays,
    statuses = ["APPROVED"],
    nonWorkingWeekdays = [0],
  } = params;
  const statusSet = new Set(statuses.map((s) => s.toUpperCase()));
  const daySessions = new Map<string, { morning: boolean; afternoon: boolean }>();

  for (const leave of leaves) {
    if (!statusSet.has((leave.status || "").toUpperCase())) continue;
    if (!isFreeAllowanceLeaveType(leave.leaveType)) continue;

    const breakdown = calculateAcademicLeaveBreakdown({
      leaveType: leave.leaveType,
      fromDate: leave.fromDate,
      toDate: leave.toDate,
      user,
      scheduledHolidays,
      nonWorkingWeekdays,
    });

    for (const day of breakdown.dailyBreakdown) {
      if (day.totalCount <= 0) continue;
      const prev = daySessions.get(day.date) ?? { morning: false, afternoon: false };
      if (day.morningCount > 0) prev.morning = true;
      if (day.afternoonCount > 0) prev.afternoon = true;
      daySessions.set(day.date, prev);
    }
  }

  const byMonth = new Map<string, AllowanceDayEntry[]>();
  for (const day of Array.from(daySessions.keys()).sort()) {
    const s = daySessions.get(day)!;
    const units = roundLeaveDays((s.morning ? 0.5 : 0) + (s.afternoon ? 0.5 : 0));
    if (units <= 0) continue;
    const monthKey = day.slice(0, 7);
    const arr = byMonth.get(monthKey) ?? [];
    arr.push({ date: day, units, morning: s.morning, afternoon: s.afternoon });
    byMonth.set(monthKey, arr);
  }
  return byMonth;
}

/**
 * Backward-compatible helper returning sorted chargeable dates grouped by month ("YYYY-MM").
 */
export function getAllowanceDaysByMonth(params: {
  user: { id: string; year?: string | null; domain?: string | null };
  leaves: LeaveWindowInput[];
  scheduledHolidays: HolidayWithDate[];
  statuses?: string[];
  nonWorkingWeekdays?: number[];
}): Map<string, string[]> {
  const usageByMonth = getAllowanceUsageByMonth(params);
  const byMonth = new Map<string, string[]>();
  for (const [monthKey, entries] of usageByMonth.entries()) {
    byMonth.set(
      monthKey,
      entries.map((e) => e.date)
    );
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
  daysByMonth: Map<string, string[]> | Map<string, AllowanceDayEntry[]>,
  limit: number = DEFAULT_MONTHLY_FREE_LEAVE_ALLOWANCE
): MonthAllowanceSummary {
  const safeLimit = Math.max(0, Math.round(limit));
  const raw = daysByMonth.get(monthKey) ?? [];
  let used = 0;
  const dates: string[] = [];

  for (const item of raw) {
    if (typeof item === "string") {
      used = roundLeaveDays(used + 1);
      dates.push(item);
    } else {
      used = roundLeaveDays(used + item.units);
      dates.push(item.date);
    }
  }

  return {
    monthKey,
    used,
    limit: safeLimit,
    remaining: Math.max(0, roundLeaveDays(safeLimit - used)),
    excess: Math.max(0, roundLeaveDays(used - safeLimit)),
    dates,
  };
}
