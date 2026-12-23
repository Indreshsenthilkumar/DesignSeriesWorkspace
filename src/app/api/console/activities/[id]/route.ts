import { NextRequest } from "next/server";
import { z } from "zod";

import { audit, fail, handler, ok } from "@/lib/api";
import {
  ACTIVITY_MODES,
  ACTIVITY_STATUSES,
  ACTIVITY_TYPES,
  formatActivityDuration,
  parseStringArrayJson,
  resolveActivityParticipationStatus,
} from "@/lib/activities";
import { requireApiPermission } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const patchActivitySchema = z.object({
  title: z.string().trim().min(2).max(160).optional(),
  description: z.string().trim().max(4000).optional(),
  activityType: z.enum(ACTIVITY_TYPES).optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  startTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  endTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  mode: z.enum(ACTIVITY_MODES).optional(),
  location: z.string().trim().max(240).optional(),
  status: z.enum(ACTIVITY_STATUSES).optional(),
  startOtpGraceMinutes: z.number().int().min(0).max(180).optional(),
  endOtpGraceMinutes: z.number().int().min(0).max(180).optional(),
  requireBothOtps: z.boolean().optional(),
  allowLateStart: z.boolean().optional(),
  rewardDeductionEnabled: z.boolean().optional(),
  rewardDeductionPoints: z.number().min(0).max(500).optional(),
  addUserIds: z.array(z.string().trim().min(1)).optional(),
  removeUserIds: z.array(z.string().trim().min(1)).optional(),
});

export const GET = handler(
  async (_req: NextRequest, context: { params: Promise<{ id: string }> }) => {
    await requireApiPermission("permCheckIn");
    const { id } = await context.params;

    const activity = await prisma.activity.findUnique({
      where: { id },
      include: {
        createdBy: { select: { id: true, name: true, email: true } },
        assignments: {
          include: {
            user: {
              select: {
                id: true,
                name: true,
                rollNo: true,
                email: true,
                year: true,
                department: true,
                domain: true,
                gender: true,
                scholarMode: true,
              },
            },
          },
          orderBy: { assignedAt: "asc" },
        },
        attendances: true,
        leaves: {
          include: {
            reviewedBy: { select: { id: true, name: true } },
          },
        },
        otps: {
          orderBy: { createdAt: "desc" },
          take: 20,
        },
        rewardTransactions: {
          include: {
            user: { select: { id: true, name: true, rollNo: true } },
          },
          orderBy: { createdAt: "desc" },
        },
      },
    });

    if (!activity) {
      return fail("Activity not found.", 404);
    }

    const now = new Date();
    const attendanceMap = new Map(activity.attendances.map((a) => [a.userId, a]));
    const leaveMap = new Map(activity.leaves.map((l) => [l.userId, l]));
    const rewardMap = new Map(activity.rewardTransactions.map((r) => [r.userId, r]));

    const summary = {
      assigned: activity.assignments.length,
      completed: 0,
      inProgress: 0,
      notStarted: 0,
      approvedLeave: 0,
      pendingLeave: 0,
      missed: 0,
      cancelled: 0,
    };

    const participants = activity.assignments.map((assign) => {
      const attendance = attendanceMap.get(assign.userId) ?? null;
      const leave = leaveMap.get(assign.userId) ?? null;
      const rewardTxn = rewardMap.get(assign.userId) ?? null;
      const participationStatus = resolveActivityParticipationStatus({
        activity,
        attendance,
        leave,
        now,
      });

      if (participationStatus === "COMPLETED") summary.completed += 1;
      else if (participationStatus === "IN_PROGRESS") summary.inProgress += 1;
      else if (participationStatus === "APPROVED_LEAVE") summary.approvedLeave += 1;
      else if (participationStatus === "PENDING_LEAVE") {
        summary.pendingLeave += 1;
        summary.notStarted += 1;
      } else if (participationStatus === "MISSED") summary.missed += 1;
      else if (participationStatus === "CANCELLED") summary.cancelled += 1;
      else summary.notStarted += 1;

      return {
        userId: assign.user.id,
        name: assign.user.name,
        rollNo: assign.user.rollNo,
        email: assign.user.email,
        year: assign.user.year,
        department: assign.user.department,
        domain: assign.user.domain,
        gender: assign.user.gender || "",
        scholarMode: assign.user.scholarMode || "",
        participationStatus,
        startAt: attendance?.startAt ?? null,
        endAt: attendance?.endAt ?? null,
        durationMinutes: attendance?.durationMinutes ?? 0,
        durationLabel: formatActivityDuration(attendance?.durationMinutes ?? 0),
        isLateStart: attendance?.isLateStart ?? false,
        leave: leave
          ? {
              id: leave.id,
              status: leave.status,
              reason: leave.reason,
              reviewNote: leave.reviewNote,
              reviewedByName: leave.reviewedBy?.name ?? null,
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
      activity: {
        ...activity,
        targetYears: parseStringArrayJson(activity.targetYearsJson),
        targetDepartments: parseStringArrayJson(activity.targetDepartmentsJson),
      },
      summary,
      participants,
    });
  }
);

export const PATCH = handler(
  async (req: NextRequest, context: { params: Promise<{ id: string }> }) => {
    const actor = await requireApiPermission("permCheckIn");
    const { id } = await context.params;
    const body = await req.json();
    const parsed = patchActivitySchema.safeParse(body);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message ?? "Invalid update payload", 400);
    }

    const existing = await prisma.activity.findUnique({ where: { id } });
    if (!existing) return fail("Activity not found.", 404);

    const data = parsed.data;
    const nextStart = data.startTime ?? existing.startTime;
    const nextEnd = data.endTime ?? existing.endTime;
    if (nextEnd <= nextStart) {
      return fail("End time must be after start time.", 400);
    }

    const updated = await prisma.$transaction(async (tx) => {
      const act = await tx.activity.update({
        where: { id },
        data: {
          title: data.title,
          description: data.description,
          activityType: data.activityType,
          date: data.date,
          startTime: data.startTime,
          endTime: data.endTime,
          mode: data.mode,
          location: data.location,
          status: data.status,
          startOtpGraceMinutes: data.startOtpGraceMinutes,
          endOtpGraceMinutes: data.endOtpGraceMinutes,
          requireBothOtps: data.requireBothOtps,
          allowLateStart: data.allowLateStart,
          rewardDeductionEnabled: data.rewardDeductionEnabled,
          rewardDeductionPoints:
            data.rewardDeductionEnabled === false
              ? 0
              : data.rewardDeductionPoints,
        },
      });

      if (data.addUserIds?.length) {
        await tx.activityAssignment.createMany({
          data: data.addUserIds.map((userId) => ({
            activityId: id,
            userId,
            assignedById: actor.id,
          })),
          skipDuplicates: true,
        });
      }

      if (data.removeUserIds?.length) {
        // Only remove assignments for students who haven't recorded attendance
        const attended = await tx.activityAttendance.findMany({
          where: {
            activityId: id,
            userId: { in: data.removeUserIds },
            OR: [{ startAt: { not: null } }, { endAt: { not: null } }],
          },
          select: { userId: true },
        });
        const attendedSet = new Set(attended.map((a) => a.userId));
        const removable = data.removeUserIds.filter((uid) => !attendedSet.has(uid));
        if (removable.length > 0) {
          await tx.activityAssignment.deleteMany({
            where: { activityId: id, userId: { in: removable } },
          });
        }
      }

      return act;
    });

    await audit(actor.id, "ACTIVITY_UPDATED", "Activity", id, {
      fields: Object.keys(data),
    });

    return ok({ activity: updated });
  }
);

export const DELETE = handler(
  async (req: NextRequest, context: { params: Promise<{ id: string }> }) => {
    const actor = await requireApiPermission("permCheckIn");
    const { id } = await context.params;

    const url = new URL(req.url);
    let permanent = url.searchParams.get("permanent") === "true";
    let reason = "Cancelled by admin";
    try {
      const body = await req.json();
      if (body?.permanent === true) permanent = true;
      if (typeof body?.reason === "string" && body.reason.trim()) {
        reason = body.reason.trim().slice(0, 300);
      }
    } catch {
      // Optional body
    }

    const existing = await prisma.activity.findUnique({ where: { id } });
    if (!existing) return fail("Activity not found.", 404);

    if (permanent) {
      await prisma.activity.delete({ where: { id } });

      await audit(actor.id, "ACTIVITY_DELETED", "Activity", id, {
        title: existing.title,
        date: existing.date,
      });

      return ok({ deleted: true, id });
    }

    const now = new Date();
    const cancelled = await prisma.$transaction(async (tx) => {
      await tx.activityOtp.updateMany({
        where: { activityId: id, isActive: true },
        data: { isActive: false, expiredAt: now },
      });
      return tx.activity.update({
        where: { id },
        data: {
          status: "CANCELLED",
          cancelledReason: reason,
          cancelledAt: now,
        },
      });
    });

    await audit(actor.id, "ACTIVITY_CANCELLED", "Activity", id, { reason });

    return ok({ activity: cancelled });
  }
);
