import { handler, ok } from "@/lib/api";
import {
  canEndActivity,
  canStartActivity,
  formatActivityDuration,
  resolveActivityParticipationStatus,
} from "@/lib/activities";
import { requireApiUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export const GET = handler(async () => {
  const user = await requireApiUser();

  if (!("activityAssignment" in prisma) || !(prisma as { activityAssignment?: unknown }).activityAssignment) {
    return ok({
      migrationPending: true,
      summary: { assigned: 0, completed: 0, inProgress: 0, pending: 0 },
      activities: [],
      rewardTransactions: [],
    });
  }

  const assignments = await prisma.activityAssignment.findMany({
    where: {
      userId: user.id,
      activity: { status: { notIn: ["DRAFT", "CANCELLED"] } },
    },
    include: {
      activity: {
        include: {
          attendances: {
            where: { userId: user.id },
          },
          leaves: {
            where: { userId: user.id },
          },
          rewardTransactions: {
            where: { userId: user.id },
          },
          otps: {
            where: { isActive: true, expiresAt: { gt: new Date() } },
            select: { kind: true, expiresAt: true },
          },
        },
      },
    },
    orderBy: [
      { activity: { date: "desc" } },
      { activity: { startTime: "desc" } },
    ],
    take: 100,
  });

  const now = new Date();
  const summary = {
    assigned: assignments.length,
    completed: 0,
    inProgress: 0,
    pending: 0,
  };

  const activities = assignments.map((a) => {
    const act = a.activity;
    const attendance = act.attendances[0] ?? null;
    const leave = act.leaves[0] ?? null;
    const rewardTxn = act.rewardTransactions[0] ?? null;
    const participationStatus = resolveActivityParticipationStatus({
      activity: act,
      attendance,
      leave,
      now,
    });

    if (participationStatus === "COMPLETED") summary.completed += 1;
    else if (participationStatus === "IN_PROGRESS") summary.inProgress += 1;
    else if (
      participationStatus === "NOT_STARTED" ||
      participationStatus === "PENDING_LEAVE"
    ) {
      summary.pending += 1;
    }

    const startCheck = canStartActivity({ activity: act, attendance, leave, now });
    const endCheck = canEndActivity({ activity: act, attendance, leave, now });

    return {
      id: act.id,
      title: act.title,
      description: act.description,
      activityType: act.activityType,
      date: act.date,
      startTime: act.startTime,
      endTime: act.endTime,
      mode: act.mode,
      location: act.location,
      status: act.status,
      startOtpGraceMinutes: act.startOtpGraceMinutes,
      endOtpGraceMinutes: act.endOtpGraceMinutes,
      requireBothOtps: act.requireBothOtps,
      allowLateStart: act.allowLateStart,
      rewardDeductionEnabled: act.rewardDeductionEnabled,
      rewardDeductionPoints: act.rewardDeductionPoints,
      participationStatus,
      hasActiveStartOtp: act.otps.some((o) => o.kind === "START"),
      hasActiveEndOtp: act.otps.some((o) => o.kind === "END"),
      canStart: startCheck.allowed,
      startBlockedReason: startCheck.reason ?? null,
      canEnd: endCheck.allowed,
      endBlockedReason: endCheck.reason ?? null,
      attendance: attendance
        ? {
            startAt: attendance.startAt,
            endAt: attendance.endAt,
            durationMinutes: attendance.durationMinutes,
            durationLabel: formatActivityDuration(attendance.durationMinutes),
            isLateStart: attendance.isLateStart,
          }
        : null,
      leave: leave
        ? {
            id: leave.id,
            leaveType: leave.leaveType,
            reason: leave.reason,
            status: leave.status,
            reviewNote: leave.reviewNote,
            createdAt: leave.createdAt,
          }
        : null,
      rewardTransaction: rewardTxn
        ? {
            id: rewardTxn.id,
            pointsDelta: rewardTxn.pointsDelta,
            status: rewardTxn.status,
            reason: rewardTxn.reason,
          }
        : null,
    };
  });

  return ok({
    migrationPending: false,
    summary,
    activities,
  });
});
