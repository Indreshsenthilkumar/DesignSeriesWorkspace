import { NextRequest } from "next/server";
import { z } from "zod";

import { audit, fail, handler, ok } from "@/lib/api";
import {
  OTP_LOCK_MINUTES,
  OTP_MAX_ATTEMPTS,
  calculateActivityDurationMinutes,
  canEndActivity,
  extractActivityOtpFromInput,
  formatActivityDuration,
  verifyActivityOtpHash,
} from "@/lib/activities";
import { requireApiUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const otpInputSchema = z.object({
  otp: z.string().trim().min(6, "Enter a valid 6-digit End OTP or scan the Activity QR."),
});

export const POST = handler(
  async (req: NextRequest, context: { params: Promise<{ id: string }> }) => {
    const user = await requireApiUser();
    const { id } = await context.params;
    const body = await req.json();
    const parsed = otpInputSchema.safeParse(body);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message ?? "Invalid End OTP", 400);
    }

    const assignment = await prisma.activityAssignment.findUnique({
      where: { activityId_userId: { activityId: id, userId: user.id } },
      include: { activity: true },
    });
    if (!assignment) {
      return fail("You are not assigned to this activity.", 403);
    }

    const now = new Date();
    const [attendance, leave, activeOtp] = await Promise.all([
      prisma.activityAttendance.findUnique({
        where: { activityId_userId: { activityId: id, userId: user.id } },
      }),
      prisma.activityLeave.findUnique({
        where: { activityId_userId: { activityId: id, userId: user.id } },
      }),
      prisma.activityOtp.findFirst({
        where: {
          activityId: id,
          kind: "END",
          isActive: true,
          expiresAt: { gt: now },
        },
        orderBy: { createdAt: "desc" },
      }),
    ]);

    const eligibility = canEndActivity({
      activity: assignment.activity,
      attendance,
      leave,
      now,
    });
    if (!eligibility.allowed) {
      return fail(eligibility.reason ?? "Cannot end activity.", 400);
    }

    if (!activeOtp) {
      return fail("No active End OTP is available. Ask your admin to generate one.", 400);
    }

    const extracted = extractActivityOtpFromInput(parsed.data.otp, id, "END");
    if (!extracted.code) {
      return fail(extracted.error ?? "Invalid End OTP or QR.", 400);
    }

    const isValid = verifyActivityOtpHash(extracted.code, activeOtp.codeHash);
    if (!isValid) {
      const nextAttempts = (attendance?.failedEndAttempts ?? 0) + 1;
      const shouldLock = nextAttempts >= OTP_MAX_ATTEMPTS;
      const lockedUntil = shouldLock
        ? new Date(now.getTime() + OTP_LOCK_MINUTES * 60000)
        : null;

      await prisma.activityAttendance.upsert({
        where: { activityId_userId: { activityId: id, userId: user.id } },
        create: {
          activityId: id,
          userId: user.id,
          failedEndAttempts: nextAttempts,
          lastFailedAttemptAt: now,
          lockedUntil,
        },
        update: {
          failedEndAttempts: nextAttempts,
          lastFailedAttemptAt: now,
          ...(lockedUntil ? { lockedUntil } : {}),
        },
      });

      return fail(
        shouldLock
          ? `Too many invalid attempts. Locked for ${OTP_LOCK_MINUTES} minutes.`
          : `Invalid End OTP. ${OTP_MAX_ATTEMPTS - nextAttempts} attempt(s) remaining.`,
        400
      );
    }

    const durationMinutes = attendance?.startAt
      ? calculateActivityDurationMinutes(attendance.startAt, now)
      : 0;

    const updated = await prisma.$transaction(async (tx) => {
      if (attendance) {
        const res = await tx.activityAttendance.updateMany({
          where: {
            id: attendance.id,
            endAt: null,
          },
          data: {
            endAt: now,
            endOtpId: activeOtp.id,
            durationMinutes,
            failedEndAttempts: 0,
            lockedUntil: null,
          },
        });
        if (res.count === 0) return null;
        return tx.activityAttendance.findUnique({ where: { id: attendance.id } });
      }

      return tx.activityAttendance.create({
        data: {
          activityId: id,
          userId: user.id,
          endAt: now,
          endOtpId: activeOtp.id,
          durationMinutes: 0,
        },
      });
    });

    if (!updated) {
      return fail("Activity already ended.", 409);
    }

    await prisma.user.update({ where: { id: user.id }, data: { rewardDirty: true } });

    await audit(user.id, "ACTIVITY_ENDED", "ActivityAttendance", updated.id, {
      activityId: id,
      durationMinutes,
    });

    return ok({
      attendance: updated,
      durationMinutes,
      durationLabel: formatActivityDuration(durationMinutes),
    });
  }
);
