import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { PageHeader } from "@/components/shell/PageHeader";
import { StatGrid, StatTile } from "@/components/ui/StatTile";
import { requireUser } from "@/lib/auth";
import { DEFAULT_MONTHLY_FREE_LEAVE_ALLOWANCE } from "@/lib/constants";
import { toDayKey, toDayKeyFromAny } from "@/lib/dates";
import { prisma } from "@/lib/prisma";
import { isAdminLike, type PermissionSubject } from "@/lib/permissions";
import {
  getAllowanceUsageByMonth,
  getMonthAllowanceSummary,
  parseNonWorkingWeekdays,
  type AllowanceDayEntry,
} from "@/lib/leave-allowance";
import { matchesMentor } from "@/lib/leaves";
import { ensureDefaultPolicyAndRules, resolvePolicyForYear } from "@/lib/rewards-engine";
import { markSectionViewed } from "@/lib/badge-tracking";
import { ConsoleLeavesClient } from "./ConsoleLeavesClient";

export const metadata: Metadata = { title: "Leave Request" };
export const dynamic = "force-dynamic";

export default async function ConsoleLeavesPage() {
  const user = await requireUser();

  const isStaff =
    user.role === "ADMIN" ||
    user.role === "SUPER_ADMIN" ||
    user.role === "MENTOR" ||
    user.role === "STUDENT_ADMIN" ||
    user.permLeaveRequests ||
    user.permActivityApproval;

  if (!isStaff) {
    redirect("/dashboard?denied=1");
  }

  await markSectionViewed(user.id, "console_leaves");

  const isGlobalAdmin = isAdminLike(user as PermissionSubject);

  const [rawLeaves, scheduledHolidays, rewardPolicy] = await Promise.all([
    prisma.leaveRequest.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            rollNo: true,
            department: true,
            year: true,
            domain: true,
            mentorName: true,
            mobile: true,
            gender: true,
            scholarMode: true,
          },
        },
        reviewer: {
          select: { id: true, name: true, role: true },
        },
      },
      take: 500,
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

  // If the user is a mentor (not a Super Admin / Admin / Student+ Admin),
  // they only see leave requests for students whose assigned mentor matches them.
  const leaves = isGlobalAdmin
    ? rawLeaves
    : rawLeaves.filter((l) => matchesMentor(l.user?.mentorName, user.name));

  // Build per-user approved allowance maps (using Leave / Sick Leave / Emergency Leave excluding Scheduled Holidays)
  const leavesByUser = new Map<string, typeof rawLeaves>();
  for (const l of rawLeaves) {
    const arr = leavesByUser.get(l.userId) ?? [];
    arr.push(l);
    leavesByUser.set(l.userId, arr);
  }
  const allowanceByUser = new Map<
    string,
    { byMonth: Map<string, AllowanceDayEntry[]>; limit: number }
  >();
  const currentMonth = toDayKey().slice(0, 7);
  const allowanceByLeaveId: Record<
    string,
    { used: number; limit: number; excess: number; monthKey: string }
  > = {};

  for (const l of leaves) {
    let cached = allowanceByUser.get(l.userId);
    if (!cached) {
      const effectivePolicy = resolvePolicyForYear(rewardPolicy, l.user?.year || l.year);
      const excessRule = effectivePolicy.rules.find(
        (r) => r.code === "EXCESS_LEAVE_DEDUCTION"
      );
      const limit =
        excessRule?.gracePeriodDays ?? DEFAULT_MONTHLY_FREE_LEAVE_ALLOWANCE;
      const nonWorkingWeekdays = parseNonWorkingWeekdays(excessRule?.configJson);
      const byMonth = getAllowanceUsageByMonth({
        user: {
          id: l.userId,
          year: l.user?.year || l.year,
          domain: l.user?.domain || "",
        },
        leaves: leavesByUser.get(l.userId) ?? [],
        scheduledHolidays,
        statuses: ["APPROVED"],
        nonWorkingWeekdays,
      });
      cached = { byMonth, limit };
      allowanceByUser.set(l.userId, cached);
    }
    const reqMonth = toDayKeyFromAny(l.fromDate).slice(0, 7) || currentMonth;
    const summary = getMonthAllowanceSummary(reqMonth, cached.byMonth, cached.limit);
    allowanceByLeaveId[l.id] = {
      used: summary.used,
      limit: summary.limit,
      excess: summary.excess,
      monthKey: summary.monthKey,
    };
  }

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

  const pending = formatted.filter((l) => l.status === "PENDING").length;
  const approved = formatted.filter((l) => l.status === "APPROVED").length;
  const rejected = formatted.filter((l) => l.status === "REJECTED").length;
  const total = formatted.length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Leave Request"
        description={
          !isGlobalAdmin
            ? `Viewing leave and on-duty requests for mentees assigned to ${user.name}.`
            : "Review student leave and on-duty applications, verify event and venue details, and grant gate release approvals."
        }
      />

      <StatGrid>
        <StatTile
          label="Pending Approvals"
          value={pending}
          icon="clock"
          tone={pending > 0 ? "amber" : "slate"}
          caption={isGlobalAdmin ? "Action required" : "Under review"}
        />
        <StatTile
          label="Approved Leaves"
          value={approved}
          icon="check-circle"
          tone={approved > 0 ? "green" : "slate"}
          caption="Active & passed"
        />
        <StatTile
          label="Rejected"
          value={rejected}
          icon="alert"
          tone={rejected > 0 ? "red" : "slate"}
          caption={rejected > 0 ? "Declined requests" : "None"}
        />
        <StatTile
          label="Total History"
          value={total}
          icon="calendar"
          tone="blue"
          caption={isGlobalAdmin ? "All cohort submissions" : "All mentee requests"}
        />
      </StatGrid>

      <ConsoleLeavesClient
        initialLeaves={formatted}
        allowanceByLeaveId={allowanceByLeaveId}
        scheduledHolidays={scheduledHolidays}
        isStaff={isStaff}
        isGlobalAdmin={isGlobalAdmin}
        canApprove={isGlobalAdmin}
        mentorName={user.name}
      />
    </div>
  );
}
