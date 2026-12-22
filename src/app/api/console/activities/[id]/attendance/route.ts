import { NextRequest } from "next/server";
import { z } from "zod";

import { audit, fail, handler, ok } from "@/lib/api";
import {
  calculateActivityDurationMinutes,
  formatActivityDuration,
  parseActivityDateTimeIST,
} from "@/lib/activities";
import { requireApiPermission } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const manualEditSchema = z.object({
  userId: z.string().min(1),
  startTime: z.string().regex(/^\d{2}:\d{2}$/).optional().nullable(),
  endTime: z.string().regex(/^\d{2}:\d{2}$/).optional().nullable(),
  note: z.string().trim().max(300).optional().default(""),
});

export const POST = handler(
  async (req: NextRequest, context: { params: Promise<{ id: string }> }) => {
    const actor = await requireApiPermission("permCheckIn");
    const { id } = await context.params;
    const body = await req.json();
    const parsed = manualEditSchema.safeParse(body);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message ?? "Invalid manual attendance payload", 400);
    }

    const activity = await prisma.activity.findUnique({ where: { id } });
    if (!activity) return fail("Activity not found.", 404);

    const assignment = await prisma.activityAssignment.findUnique({
      where: { activityId_userId: { activityId: id, userId: parsed.data.userId } },
    });
    if (!assignment) {
      return fail("Student is not assigned to this activity.", 404);
    }

    const startAt = parsed.data.startTime
      ? parseActivityDateTimeIST(activity.date, parsed.data.startTime)
      : null;
    const endAt = parsed.data.endTime
      ? parseActivityDateTimeIST(activity.date, parsed.data.endTime)
      : null;

    if (startAt && endAt && endAt.getTime() < startAt.getTime()) {
      return fail("End time cannot be before start time.", 400);
    }

    const durationMinutes =
      startAt && endAt ? calculateActivityDurationMinutes(startAt, endAt) : 0;

    const updated = await prisma.activityAttendance.upsert({
      where: { activityId_userId: { activityId: id, userId: parsed.data.userId } },
      create: {
        activityId: id,
        userId: parsed.data.userId,
        startAt,
        endAt,
        durationMinutes,
        markedByAdmin: true,
        note: parsed.data.note,
      },
      update: {
        startAt,
        endAt,
        durationMinutes,
        markedByAdmin: true,
        note: parsed.data.note,
        lockedUntil: null,
        failedStartAttempts: 0,
        failedEndAttempts: 0,
      },
    });

    await prisma.user.update({
      where: { id: parsed.data.userId },
      data: { rewardDirty: true },
    });

    await audit(actor.id, "ACTIVITY_ATTENDANCE_MANUAL_EDIT", "ActivityAttendance", updated.id, {
      activityId: id,
      userId: parsed.data.userId,
      startTime: parsed.data.startTime ?? null,
      endTime: parsed.data.endTime ?? null,
      durationMinutes,
    });

    return ok({
      attendance: updated,
      durationLabel: formatActivityDuration(durationMinutes),
    });
  }
);
