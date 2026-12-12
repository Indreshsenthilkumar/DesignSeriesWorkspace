"use client";

import { formatDay } from "@/lib/dates";
import {
  calculateAcademicLeaveBreakdown,
  formatLeaveDaysCount,
  type HolidayWithDate,
} from "@/lib/leave-allowance";

export function AcademicLeaveBreakdownCard({
  leaveType,
  fromDate,
  toDate,
  user,
  scheduledHolidays = [],
  nonWorkingWeekdays = [0],
  title = "Academic Hours Breakdown (8:45 AM – 4:30 PM)",
}: {
  leaveType: string;
  fromDate: string;
  toDate: string;
  user?: { id: string; year?: string | null; domain?: string | null };
  scheduledHolidays?: HolidayWithDate[];
  nonWorkingWeekdays?: number[];
  title?: string;
}) {
  const breakdown = calculateAcademicLeaveBreakdown({
    leaveType,
    fromDate,
    toDate,
    user,
    scheduledHolidays,
    nonWorkingWeekdays,
  });

  if (!breakdown.isAcademicCategory || breakdown.dailyBreakdown.length === 0) {
    return null;
  }

  return (
    <div className="rounded-lg border border-[var(--line-default)] bg-[var(--surface-sunken)] p-3 space-y-2.5 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-[var(--text-strong)]">{title}</span>
        <span className="inline-flex items-center rounded-md bg-[var(--color-brand-blue)]/10 px-2 py-0.5 font-bold text-[var(--color-brand-blue)] tabular-nums">
          {breakdown.formattedDuration}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2 text-[11px]">
        <div className="rounded-md bg-[var(--surface-raised)] border border-[var(--line-soft)] px-2.5 py-1.5">
          <p className="text-[var(--text-muted)]">Morning (8:45 AM – 12:30 PM)</p>
          <p className="font-semibold text-[var(--text-strong)] tabular-nums">
            {formatLeaveDaysCount(breakdown.morningSessionTotal)}
          </p>
        </div>
        <div className="rounded-md bg-[var(--surface-raised)] border border-[var(--line-soft)] px-2.5 py-1.5">
          <p className="text-[var(--text-muted)]">Afternoon (12:31 PM – 4:30 PM)</p>
          <p className="font-semibold text-[var(--text-strong)] tabular-nums">
            {formatLeaveDaysCount(breakdown.afternoonSessionTotal)}
          </p>
        </div>
      </div>

      <div className="space-y-1 text-[11px] text-[var(--text-muted)]">
        <p>
          <span className="font-semibold text-[var(--text-strong)]">Eligible working dates:</span>{" "}
          {breakdown.eligibleWorkingDates.length > 0
            ? breakdown.eligibleWorkingDates.map((d) => formatDay(d, "short")).join(", ")
            : "None (0 days)"}
        </p>
        {breakdown.excludedWeeklyDates.length > 0 && (
          <p>
            <span className="font-semibold text-[var(--text-strong)]">Excluded weekly off:</span>{" "}
            {breakdown.excludedWeeklyDates.map((d) => formatDay(d, "short")).join(", ")}
          </p>
        )}
        {breakdown.excludedHolidayDates.length > 0 && (
          <p>
            <span className="font-semibold text-[var(--text-strong)]">Excluded scheduled holidays:</span>{" "}
            {breakdown.excludedHolidayDates.map((d) => formatDay(d, "short")).join(", ")}
          </p>
        )}
      </div>
    </div>
  );
}
