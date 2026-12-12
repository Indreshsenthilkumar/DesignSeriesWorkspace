import type { Metadata } from "next";

import { PageHeader } from "@/components/shell/PageHeader";
import { StatGrid, StatTile } from "@/components/ui/StatTile";
import { requirePortalModule } from "@/lib/auth";
import {
  DEFAULT_EXCESS_LEAVE_DEDUCTION,
  DEFAULT_MONTHLY_FREE_LEAVE_ALLOWANCE,
  formatRewardPercent,
} from "@/lib/constants";
import { monthLabel, toDayKey } from "@/lib/dates";
import {
  getAllowanceUsageByMonth,
  getMonthAllowanceSummary,
  parseNonWorkingWeekdays,
} from "@/lib/leave-allowance";
import { prisma } from "@/lib/prisma";
import { ensureDefaultPolicyAndRules, resolvePolicyForYear } from "@/lib/rewards-engine";
import { markSectionViewed } from "@/lib/badge-tracking";
import { LeavesClient } from "./LeavesClient";

export const metadata: Metadata = { title: "My Leave" };
export const dynamic = "force-dynamic";

export default async function LeavesPage() {
  const user = await requirePortalModule("/leaves");
  await markSectionViewed(user.id, "leaves");

  const today = toDayKey();
  const currentMonthKey = today.slice(0, 7);

  const [leaves, scheduledHolidays, rewardPolicy] = await Promise.all([
    prisma.leaveRequest.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      include: {
        user: {
          select: { id: true, name: true, rollNo: true, department: true, year: true, mentorName: true, mobile: true },
        },
        reviewer: {
          select: { id: true, name: true, role: true },
        },
      },
    }),
    prisma.scheduledHoliday.findMany({
      select: {
        date: true,
        targetType: true,
        targetYears: true,
        targetDomains: true,
        targetUserIds: true,
      },
    }),
    ensureDefaultPolicyAndRules(),
  ]);

  const effectivePolicy = resolvePolicyForYear(rewardPolicy, user.year);
  const excessRule = effectivePolicy.rules.find(
    (r) => r.code === "EXCESS_LEAVE_DEDUCTION"
  );
  const allowanceLimit =
    excessRule?.gracePeriodDays ?? DEFAULT_MONTHLY_FREE_LEAVE_ALLOWANCE;
  const excessPenaltyPct =
    excessRule?.points ?? DEFAULT_EXCESS_LEAVE_DEDUCTION;

  const nonWorkingWeekdays = parseNonWorkingWeekdays(excessRule?.configJson);

  const daysByMonth = getAllowanceUsageByMonth({
    user: { id: user.id, year: user.year, domain: user.domain },
    leaves,
    scheduledHolidays,
    statuses: ["APPROVED"],
    nonWorkingWeekdays,
  });
  const monthAllowance = getMonthAllowanceSummary(
    currentMonthKey,
    daysByMonth,
    allowanceLimit
  );
  const allowanceMonthText = monthLabel(`${currentMonthKey}-01`);
  const pctUsed =
    allowanceLimit > 0
      ? Math.min(100, Math.round((monthAllowance.used / allowanceLimit) * 100))
      : monthAllowance.used > 0
      ? 100
      : 0;

  const formatted = leaves.map((l) => ({
    id: l.id,
    userId: l.userId,
    rollNo: l.rollNo,
    email: l.email,
    name: l.name,
    department: l.department,
    year: l.year,
    leaveType: l.leaveType,
    fromDate: l.fromDate,
    toDate: l.toDate,
    gateOut: l.gateOut,
    gateIn: l.gateIn,
    duration: l.duration,
    reason: l.reason,
    remarks: l.remarks,
    venueDetails: l.venueDetails,
    companyDetails: l.companyDetails,
    status: l.status,
    reviewerId: l.reviewerId,
    reviewedAt: l.reviewedAt?.toISOString() ?? null,
    reviewerRemark: l.reviewerRemark,
    createdAt: l.createdAt.toISOString(),
    user: l.user,
    reviewer: l.reviewer,
  }));

  const total = formatted.length;
  const pending = formatted.filter((l) => l.status === "PENDING").length;
  const approved = formatted.filter((l) => l.status === "APPROVED").length;
  const rejected = formatted.filter((l) => l.status === "REJECTED").length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="My Leave"
        description="Apply for Leave or OnDuty (OD) permissions, track mentor approval status, and view detailed gate slips."
      />

      {/* Desktop StatGrid */}
      <div className="hidden md:block">
        <StatGrid>
          <StatTile
            label="Total Requests"
            value={total}
            icon="calendar"
            tone="blue"
            caption="All time submitted"
          />
          <StatTile
            label="Awaiting Approval"
            value={pending}
            icon="clock"
            tone={pending > 0 ? "amber" : "slate"}
            caption="In mentor review queue"
          />
          <StatTile
            label="Approved"
            value={approved}
            icon="check-circle"
            tone={approved > 0 ? "green" : "slate"}
            caption="Granted leave permissions"
          />
          <StatTile
            label="Rejected"
            value={rejected}
            icon="alert"
            tone={rejected > 0 ? "red" : "slate"}
            caption={rejected > 0 ? "Check remarks" : "None"}
          />
        </StatGrid>
      </div>

      {/* Mobile-Only Android-Style Compact Metric Bar */}
      <div className="md:hidden grid grid-cols-4 gap-1 rounded-2xl bg-[var(--surface-raised)] border border-[var(--line-default)] p-2.5 shadow-xs mb-4">
        <div className="flex flex-col items-center justify-center text-center">
          <span className="text-[10px] font-bold uppercase tracking-wider text-blue-500 truncate w-full">Total</span>
          <span className="text-[17px] font-extrabold text-[var(--text-strong)] tabular-nums leading-snug py-0.5">{total}</span>
          <span className="text-[9.5px] font-medium text-[var(--text-faint)] truncate w-full">Requests</span>
        </div>
        <div className="flex flex-col items-center justify-center text-center border-l border-[var(--line-soft)]">
          <span className="text-[10px] font-bold uppercase tracking-wider text-amber-500 truncate w-full">Pending</span>
          <span className="text-[17px] font-extrabold text-[var(--text-strong)] tabular-nums leading-snug py-0.5">{pending}</span>
          <span className="text-[9.5px] font-medium text-[var(--text-faint)] truncate w-full">Review</span>
        </div>
        <div className="flex flex-col items-center justify-center text-center border-l border-[var(--line-soft)]">
          <span className="text-[10px] font-bold uppercase tracking-wider text-green-500 truncate w-full">Approved</span>
          <span className="text-[17px] font-extrabold text-[var(--text-strong)] tabular-nums leading-snug py-0.5">{approved}</span>
          <span className="text-[9.5px] font-medium text-[var(--text-faint)] truncate w-full">Granted</span>
        </div>
        <div className="flex flex-col items-center justify-center text-center border-l border-[var(--line-soft)]">
          <span className="text-[10px] font-bold uppercase tracking-wider text-rose-500 truncate w-full">Rejected</span>
          <span className="text-[17px] font-extrabold text-[var(--text-strong)] tabular-nums leading-snug py-0.5">{rejected}</span>
          <span className="text-[9.5px] font-medium text-[var(--text-faint)] truncate w-full">Declined</span>
        </div>
      </div>

      {/* Monthly Free Leave Allowance Strip (Desktop & Android Mobile) */}
      <div
        data-testid="free-leave-allowance-card"
        className="rounded-2xl border border-[var(--line-default)] bg-[var(--surface-raised)] p-4 sm:px-5 sm:py-4 shadow-xs"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-faint)]">
                {allowanceMonthText} Free Leave Allowance
              </span>
              <span
                className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold tabular-nums ${
                  monthAllowance.excess > 0
                    ? "bg-rose-500/15 text-rose-600 dark:text-rose-400"
                    : monthAllowance.used >= monthAllowance.limit
                    ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                    : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                }`}
              >
                {monthAllowance.used} / {monthAllowance.limit} used
              </span>
              {monthAllowance.excess > 0 ? (
                <span className="text-[11.5px] font-semibold text-rose-600 dark:text-rose-400 tabular-nums">
                  {monthAllowance.excess} excess day{monthAllowance.excess === 1 ? "" : "s"} (-{formatRewardPercent(excessPenaltyPct)}/day)
                </span>
              ) : (
                <span className="text-[11.5px] font-medium text-[var(--text-muted)] tabular-nums">
                  {monthAllowance.remaining} free day{monthAllowance.remaining === 1 ? "" : "s"} remaining
                </span>
              )}
            </div>
            <p className="text-[12px] text-[var(--text-muted)]">
              Applies to approved Leave, Sick Leave &amp; Emergency Leave (excluding Scheduled Holidays &amp; Sundays). Days above {monthAllowance.limit}/month deduct {formatRewardPercent(excessPenaltyPct)} per day.
            </p>
          </div>

          <div className="w-full sm:w-44 shrink-0">
            <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--surface-sunken)]">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${pctUsed}%`,
                  background:
                    monthAllowance.excess > 0
                      ? "#e11d48"
                      : monthAllowance.used >= monthAllowance.limit
                      ? "#d97706"
                      : "#1e8e3e",
                }}
              />
            </div>
          </div>
        </div>
      </div>

      <LeavesClient
        initialLeaves={formatted}
        scheduledHolidays={scheduledHolidays}
        nonWorkingWeekdays={nonWorkingWeekdays}
        currentUser={{
          id: user.id,
          name: user.name,
          rollNo: user.rollNo,
          department: user.department,
          year: user.year,
          domain: user.domain,
          mentorName: user.mentorName,
        }}
      />
    </div>
  );
}
