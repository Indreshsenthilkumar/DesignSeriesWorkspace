import { unstable_cache } from "next/cache";
import { audit } from "@/lib/api";
import {
  calculateActivityDurationMinutes,
  canEndActivity,
  canStartActivity,
  formatActivityDuration,
  verifyActivityOtpHash,
} from "@/lib/activities";
import { prisma } from "@/lib/prisma";

export type ActivityScanResult =
  | { handled: false }
  | {
      handled: true;
      ok: true;
      kind: "START" | "END";
      activityTitle: string;
      durationLabel?: string;
      message: string;
    }
  | {
      handled: true;
      ok: false;
      error: string;
    };

const getCachedActiveActivityOtps = unstable_cache(
  async () => {
    const now = new Date();
    return prisma.activityOtp.findMany({
      where: {
        isActive: true,
        expiresAt: { gt: now },
        activity: { status: { in: ["SCHEDULED", "ACTIVE"] } },
      },
      include: { activity: true },
      orderBy: { createdAt: "desc" },
      take: 25,
    });
  },
  ["active-activity-otps"],
  { tags: ["activity-otps"], revalidate: 30 }
);

export async function tryHandleActivityTokenInScanner({
  userId,
  rawToken,
  now = new Date(),
}: {
  userId: string;
  rawToken: string;
  now?: Date;
}): Promise<ActivityScanResult> {
  if (!("activityOtp" in prisma) || !(prisma as { activityOtp?: unknown }).activityOtp) {
    return { handled: false };
  }

  const trimmed = rawToken.trim();
  let matchedOtp: {
    id: string;
    activityId: string;
    kind: string;
    codeHash: string;
    activity: {
      id: string;
      title: string;
      date: string;
      startTime: string;
      endTime: string;
      status: string;
      startOtpGraceMinutes: number;
      endOtpGraceMinutes: number;
      requireBothOtps: boolean;
      allowLateStart: boolean;
    };
  } | null = null;

  if (trimmed.startsWith("ACTIVITY:")) {
    const parts = trimmed.split(":");
    if (parts.length !== 4 || !/^\d{6}$/.test(parts[3]) || (parts[2] !== "START" && parts[2] !== "END")) {
      return { handled: true, ok: false, error: "Invalid Activity QR code." };
    }
    const [, qrActivityId, qrKind, qrCode] = parts;
    const candidate = await prisma.activityOtp.findFirst({
      where: {
        activityId: qrActivityId,
        kind: qrKind,
        isActive: true,
        expiresAt: { gt: now },
      },
      include: { activity: true },
      orderBy: { createdAt: "desc" },
    });
    if (!candidate || !verifyActivityOtpHash(qrCode, candidate.codeHash)) {
      return { handled: true, ok: false, error: "This Activity QR code is expired or invalid." };
    }
    matchedOtp = candidate;
  } else if (/^\d{6}$/.test(trimmed)) {
    const activeOtps = await getCachedActiveActivityOtps();
    for (const candidate of activeOtps) {
      if (new Date(candidate.expiresAt) > now && verifyActivityOtpHash(trimmed, candidate.codeHash)) {
        matchedOtp = candidate;
        break;
      }
    }
    if (!matchedOtp) {
      return { handled: false };
    }
  } else {
    return { handled: false };
  }

  const assignment = await prisma.activityAssignment.findUnique({
    where: {
      activityId_userId: {
        activityId: matchedOtp.activityId,
        userId,
      },
    },
  });
  if (!assignment) {
    return {
      handled: true,
      ok: false,
      error: "You are not assigned to this activity.",
    };
  }

  const [attendance, leave] = await Promise.all([
    prisma.activityAttendance.findUnique({
      where: { activityId_userId: { activityId: matchedOtp.activityId, userId } },
    }),
    prisma.activityLeave.findUnique({
      where: { activityId_userId: { activityId: matchedOtp.activityId, userId } },
    }),
  ]);

  const kind = matchedOtp.kind as "START" | "END";
  if (kind === "START") {
    const check = canStartActivity({
      activity: matchedOtp.activity,
      attendance,
      leave,
      now,
    });
    if (!check.allowed) {
      return { handled: true, ok: false, error: check.reason ?? "Cannot start activity." };
    }

    const updated = await prisma.$transaction(async (tx) => {
      if (attendance) {
        const res = await tx.activityAttendance.updateMany({
          where: { id: attendance.id, startAt: null },
          data: {
            startAt: now,
            startOtpId: matchedOtp.id,
            isLateStart: Boolean(check.isLateStart),
            failedStartAttempts: 0,
            lockedUntil: null,
          },
        });
        if (res.count === 0) return null;
        await tx.user.update({ where: { id: userId }, data: { rewardDirty: true } });
        return tx.activityAttendance.findUnique({ where: { id: attendance.id } });
      }
      const created = await tx.activityAttendance.create({
        data: {
          activityId: matchedOtp.activityId,
          userId,
          startAt: now,
          startOtpId: matchedOtp.id,
          isLateStart: Boolean(check.isLateStart),
        },
      });
      await tx.user.update({ where: { id: userId }, data: { rewardDirty: true } });
      return created;
    });

    if (!updated) {
      return { handled: true, ok: false, error: "Activity already started." };
    }

    await audit(userId, "ACTIVITY_STARTED", "ActivityAttendance", updated.id, {
      activityId: matchedOtp.activityId,
      via: "SCANNER",
    });

    return {
      handled: true,
      ok: true,
      kind: "START",
      activityTitle: matchedOtp.activity.title,
      message: `Activity OTP accepted · Started "${matchedOtp.activity.title}".`,
    };
  }

  const endCheck = canEndActivity({
    activity: matchedOtp.activity,
    attendance,
    leave,
    now,
  });
  if (!endCheck.allowed) {
    return { handled: true, ok: false, error: endCheck.reason ?? "Cannot end activity." };
  }

  const durationMinutes = attendance?.startAt
    ? calculateActivityDurationMinutes(attendance.startAt, now)
    : 0;
  const durationLabel = formatActivityDuration(durationMinutes);

  const updated = await prisma.$transaction(async (tx) => {
    if (attendance) {
      const res = await tx.activityAttendance.updateMany({
        where: { id: attendance.id, endAt: null },
        data: {
          endAt: now,
          endOtpId: matchedOtp.id,
          durationMinutes,
          failedEndAttempts: 0,
          lockedUntil: null,
        },
      });
      if (res.count === 0) return null;
      await tx.user.update({ where: { id: userId }, data: { rewardDirty: true } });
      return tx.activityAttendance.findUnique({ where: { id: attendance.id } });
    }
    const created = await tx.activityAttendance.create({
      data: {
        activityId: matchedOtp.activityId,
        userId,
        endAt: now,
        endOtpId: matchedOtp.id,
        durationMinutes: 0,
      },
    });
    await tx.user.update({ where: { id: userId }, data: { rewardDirty: true } });
    return created;
  });

  if (!updated) {
    return { handled: true, ok: false, error: "Activity already ended." };
  }

  await audit(userId, "ACTIVITY_ENDED", "ActivityAttendance", updated.id, {
    activityId: matchedOtp.activityId,
    durationMinutes,
    via: "SCANNER",
  });

  return {
    handled: true,
    ok: true,
    kind: "END",
    activityTitle: matchedOtp.activity.title,
    durationLabel,
    message: `Activity OTP accepted · Completed "${matchedOtp.activity.title}" (${durationLabel}).`,
  };
}
