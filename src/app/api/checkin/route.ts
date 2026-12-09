import { z } from "zod";

import { audit, fail, handler, ok } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { computeDurationMinutes, extractQrTokenFromScan, formatIstTime } from "@/lib/checkin";
import { CHECKOUT_CUTOFF_MINUTES } from "@/lib/constants";
import { minutesSinceMidnight, toDayKey } from "@/lib/dates";
import { isPortalModuleEnabled } from "@/lib/nav";
import { prisma } from "@/lib/prisma";
import { calculateUserRewardScore } from "@/lib/rewards-engine";

const GRACE_WINDOW_MS = 12_000;

export const GET = handler(async () => {
  const user = await requireApiUser();
  if (!isPortalModuleEnabled(user.portalNavDisabled, "/checkin")) {
    return fail("Check-In section is disabled for your account.", 403);
  }

  const today = toDayKey();
  const records = await prisma.checkInRecord.findMany({
    where: { userId: user.id },
    orderBy: { date: "desc" },
    take: 180,
    select: {
      id: true,
      date: true,
      checkInAt: true,
      checkOutAt: true,
      totalMinutes: true,
      checkoutOverride: true,
      checkoutViaExtension: true,
      checkoutOverrideNote: true,
      blockedCheckoutAt: true,
      rewardPenalty: true,
      status: true,
    },
  });

  return ok({
    today,
    records: records.map((r) => ({
      ...r,
      checkInAt: r.checkInAt?.toISOString() ?? null,
      checkOutAt: r.checkOutAt?.toISOString() ?? null,
      blockedCheckoutAt: r.blockedCheckoutAt?.toISOString() ?? null,
    })),
  });
});

const scanSchema = z.object({
  token: z.string().trim().min(4, "Scan or enter a valid QR code."),
});

export const POST = handler(async (request: Request) => {
  const user = await requireApiUser();
  if (!isPortalModuleEnabled(user.portalNavDisabled, "/checkin")) {
    return fail("Check-In section is disabled for your account.", 403);
  }

  const body = scanSchema.parse(await request.json());
  const token = extractQrTokenFromScan(body.token);
  if (!token) {
    return fail("Invalid QR code scanned.", 400);
  }

  const today = toDayKey();
  const now = new Date();

  // Match active today session by current 6-digit code first, else recent rotated code within grace window
  let qrSession = await prisma.checkInQrSession.findFirst({
    where: {
      date: today,
      isActive: true,
      token,
    },
    orderBy: { updatedAt: "desc" },
  });

  if (!qrSession) {
    qrSession = await prisma.checkInQrSession.findFirst({
      where: {
        isActive: true,
        OR: [
          { token },
          {
            previousToken: token,
            rotatedAt: { gte: new Date(now.getTime() - GRACE_WINDOW_MS) },
          },
        ],
      },
      orderBy: { updatedAt: "desc" },
    });
  }

  if (!qrSession) {
    return fail(
      "This QR code is expired, inactive, or invalid. Scan the live QR shown by your admin.",
      400
    );
  }

  if (qrSession.date !== today) {
    return fail(
      `This QR session is for ${qrSession.date}, not today (${today}). Ask admin to generate today's QR.`,
      400
    );
  }

  const existing = await prisma.checkInRecord.findUnique({
    where: { userId_date: { userId: user.id, date: today } },
  });

  if (qrSession.type === "CHECK_IN") {
    if (existing?.checkInAt) {
      return fail(
        `You already checked in today at ${formatIstTime(existing.checkInAt)}.`,
        409
      );
    }

    const record = existing
      ? await prisma.checkInRecord.update({
          where: { id: existing.id },
          data: {
            checkInAt: now,
            checkInQrId: qrSession.id,
            status: existing.checkOutAt ? "CHECKED_OUT" : "CHECKED_IN",
            totalMinutes: existing.checkOutAt
              ? computeDurationMinutes(now, existing.checkOutAt)
              : null,
          },
        })
      : await prisma.checkInRecord.create({
          data: {
            userId: user.id,
            date: today,
            checkInAt: now,
            checkInQrId: qrSession.id,
            status: "CHECKED_IN",
          },
        });

    await calculateUserRewardScore(user.id, { persist: true }).catch(() => {});

    await audit(user.id, "QR_CHECKIN", "CheckInRecord", record.id, {
      date: today,
      qrId: qrSession.id,
      time: now.toISOString(),
    });

    return ok({
      action: "CHECK_IN",
      message: `Checked in at ${formatIstTime(now)}.`,
      record: {
        ...record,
        checkInAt: record.checkInAt?.toISOString() ?? null,
        checkOutAt: record.checkOutAt?.toISOString() ?? null,
        blockedCheckoutAt: record.blockedCheckoutAt?.toISOString() ?? null,
      },
    });
  }

  // ── CHECK_OUT flow ────────────────────────────────────────────────────────
  if (qrSession.type === "CHECK_OUT") {
    if (existing?.checkOutAt) {
      return fail(
        `You already checked out today at ${formatIstTime(existing.checkOutAt)}.`,
        409
      );
    }

    const hasCheckIn = Boolean(existing?.checkInAt);
    const hasAdminOverride = Boolean(existing?.checkoutOverride);

    if (!hasCheckIn && !hasAdminOverride) {
      // Log blocked attempt so admins see it clearly in Check-In Console
      if (existing) {
        await prisma.checkInRecord.update({
          where: { id: existing.id },
          data: { blockedCheckoutAt: now },
        });
      } else {
        await prisma.checkInRecord.create({
          data: {
            userId: user.id,
            date: today,
            status: "BLOCKED_CHECKOUT",
            blockedCheckoutAt: now,
          },
        });
      }

      await audit(user.id, "QR_CHECKOUT_BLOCKED", "CheckInRecord", existing?.id ?? "", {
        date: today,
        reason: "Missing Check-In for date",
      });

      return fail(
        "Check-in missing for today! Without checking in, check-out is blocked. Ask an admin to revoke this lock so you can check out.",
        403
      );
    }

    // Enforce 4:45 PM IST daily cutoff unless admin explicitly unlocked check-out
    if (!hasAdminOverride && minutesSinceMidnight(now) > CHECKOUT_CUTOFF_MINUTES) {
      await audit(user.id, "QR_CHECKOUT_AFTER_CUTOFF", "CheckInRecord", existing?.id ?? "", {
        date: today,
        time: now.toISOString(),
      });
      return fail(
        "Check-out QR window closed at 4:45 PM IST. Raise a Check-Out Extension Request from Check-In so an admin can mark your check-out.",
        403
      );
    }

    const totalMinutes = existing?.checkInAt
      ? computeDurationMinutes(existing.checkInAt, now)
      : null;

    const record = await prisma.checkInRecord.update({
      where: { id: existing!.id },
      data: {
        checkOutAt: now,
        checkOutQrId: qrSession.id,
        totalMinutes,
        status: "CHECKED_OUT",
      },
    });

    await calculateUserRewardScore(user.id, { persist: true }).catch(() => {});

    await audit(user.id, "QR_CHECKOUT", "CheckInRecord", record.id, {
      date: today,
      qrId: qrSession.id,
      totalMinutes,
      viaOverride: !hasCheckIn && hasAdminOverride,
    });

    return ok({
      action: "CHECK_OUT",
      message: `Checked out at ${formatIstTime(now)}.`,
      record: {
        ...record,
        checkInAt: record.checkInAt?.toISOString() ?? null,
        checkOutAt: record.checkOutAt?.toISOString() ?? null,
        blockedCheckoutAt: record.blockedCheckoutAt?.toISOString() ?? null,
      },
    });
  }

  return fail("Unsupported QR session type.", 400);
});
