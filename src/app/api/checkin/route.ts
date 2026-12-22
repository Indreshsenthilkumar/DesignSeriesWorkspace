import { unstable_cache } from "next/cache";
import { z } from "zod";

import { audit, fail, handler, ok } from "@/lib/api";
import { tryHandleActivityTokenInScanner } from "@/lib/activity-scan";
import { requireApiUser } from "@/lib/auth";
import { extractQrTokenFromScan, formatDurationMinutes, formatIstTime } from "@/lib/checkin";
import {
  CheckInServiceError,
  performMultiSessionCheckIn,
  performMultiSessionCheckOut,
} from "@/lib/checkin-service";
import { addDays, toDayKey } from "@/lib/dates";
import { isPortalModuleEnabled } from "@/lib/nav";
import { prisma } from "@/lib/prisma";
import { findQrSessionForScan } from "@/lib/qr-rotation-server";
import { markUserRewardDirtyOp } from "@/lib/rewards-engine";

type ActiveQrSession = {
  id: string;
  date: string;
  type: string;
  token: string;
  previousToken: string | null;
  rotatedAt: Date | string | null;
  autoRotateSec: number;
};

export function serializeCheckInRecord(rec: {
  id: string;
  date: string;
  checkInAt: Date | null;
  checkOutAt: Date | null;
  totalMinutes: number | null;
  completedSessionCount: number;
  hasOpenSession: boolean;
  isMultiSession: boolean;
  checkoutOverride: boolean;
  checkoutViaExtension: boolean;
  checkoutOverrideNote: string;
  blockedCheckoutAt: Date | null;
  rewardPenalty: number | null;
  status: string;
  sessions?: Array<{
    id: string;
    sessionNumber: number;
    checkInAt: Date;
    checkOutAt: Date | null;
    durationMinutes: number | null;
    status: string;
    source: string;
    correctionReason: string;
    correctedBy: string | null;
    correctedAt: Date | null;
  }>;
}) {
  return {
    id: rec.id,
    date: rec.date,
    checkInAt: rec.checkInAt?.toISOString() ?? null,
    checkOutAt: rec.checkOutAt?.toISOString() ?? null,
    totalMinutes: rec.totalMinutes,
    completedSessionCount: rec.completedSessionCount,
    hasOpenSession: rec.hasOpenSession,
    isMultiSession: rec.isMultiSession,
    checkoutOverride: rec.checkoutOverride,
    checkoutViaExtension: rec.checkoutViaExtension,
    checkoutOverrideNote: rec.checkoutOverrideNote,
    blockedCheckoutAt: rec.blockedCheckoutAt?.toISOString() ?? null,
    rewardPenalty: rec.rewardPenalty,
    status: rec.status,
    sessions: (rec.sessions ?? []).map((s) => ({
      id: s.id,
      sessionNumber: s.sessionNumber,
      checkInAt: s.checkInAt.toISOString(),
      checkOutAt: s.checkOutAt?.toISOString() ?? null,
      durationMinutes: s.durationMinutes,
      status: s.status,
      source: s.source,
      correctionReason: s.correctionReason,
      correctedBy: s.correctedBy,
      correctedAt: s.correctedAt?.toISOString() ?? null,
    })),
  };
}

function loadActiveQrSessions(today: string): Promise<ActiveQrSession[]> {
  return prisma.checkInQrSession.findMany({
    where: { isActive: true, date: { gte: addDays(today, -1) } },
    orderBy: { updatedAt: "desc" },
    select: {
      id: true,
      date: true,
      type: true,
      token: true,
      previousToken: true,
      rotatedAt: true,
      autoRotateSec: true,
    },
  });
}

const getCachedActiveQrSessions = unstable_cache(loadActiveQrSessions, ["active-checkin-qr-v2"], {
  revalidate: 5,
  tags: ["checkin-qr"],
});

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
      completedSessionCount: true,
      hasOpenSession: true,
      isMultiSession: true,
      checkoutOverride: true,
      checkoutViaExtension: true,
      checkoutOverrideNote: true,
      blockedCheckoutAt: true,
      rewardPenalty: true,
      status: true,
      sessions: {
        orderBy: { sessionNumber: "asc" },
        select: {
          id: true,
          sessionNumber: true,
          checkInAt: true,
          checkOutAt: true,
          durationMinutes: true,
          status: true,
          source: true,
          correctionReason: true,
          correctedBy: true,
          correctedAt: true,
        },
      },
    },
  });

  return ok({
    today,
    records: records.map(serializeCheckInRecord),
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
  const now = new Date();

  const activityResult = await tryHandleActivityTokenInScanner({
    userId: user.id,
    rawToken: body.token,
    now,
  });
  if (activityResult.handled) {
    if (!activityResult.ok) {
      return fail(activityResult.error, 400);
    }
    return ok({
      activityAccepted: true,
      kind: activityResult.kind,
      activityTitle: activityResult.activityTitle,
      durationLabel: activityResult.durationLabel ?? null,
      message: activityResult.message,
    });
  }

  const token = extractQrTokenFromScan(body.token);
  if (!token) {
    return fail("Invalid QR code scanned.", 400);
  }

  const today = toDayKey();

  const qrSession =
    (await findQrSessionForScan(await getCachedActiveQrSessions(today), token, today, now.getTime())) ??
    (await findQrSessionForScan(await loadActiveQrSessions(today), token, today, now.getTime()));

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

  try {
    if (qrSession.type === "CHECK_IN") {
      const { record, session } = await performMultiSessionCheckIn({
        userId: user.id,
        date: today,
        now,
        qrId: qrSession.id,
      });

      await Promise.all([
        audit(user.id, "QR_CHECKIN", "CheckInRecord", record.id, {
          date: today,
          qrId: qrSession.id,
          sessionNumber: session.sessionNumber,
          time: now.toISOString(),
        }),
        prisma.$transaction([markUserRewardDirtyOp(user.id)]),
      ]);

      return ok({
        action: "CHECK_IN",
        sessionNumber: session.sessionNumber,
        message: `Checked in for Session #${session.sessionNumber} at ${formatIstTime(now)}.`,
        record: serializeCheckInRecord(record),
      });
    }

    if (qrSession.type === "CHECK_OUT") {
      const { record, session } = await performMultiSessionCheckOut({
        userId: user.id,
        date: today,
        now,
        qrId: qrSession.id,
      });

      await Promise.all([
        audit(user.id, "QR_CHECKOUT", "CheckInRecord", record.id, {
          date: today,
          qrId: qrSession.id,
          sessionNumber: session.sessionNumber,
          durationMinutes: session.durationMinutes,
          totalMinutes: record.totalMinutes,
        }),
        prisma.$transaction([markUserRewardDirtyOp(user.id)]),
      ]);

      const durText = formatDurationMinutes(session.durationMinutes ?? 0);
      return ok({
        action: "CHECK_OUT",
        sessionNumber: session.sessionNumber,
        message: `Checked out of Session #${session.sessionNumber} (${durText}) at ${formatIstTime(now)}.`,
        record: serializeCheckInRecord(record),
      });
    }
  } catch (err) {
    if (err instanceof CheckInServiceError) {
      return fail(err.message, err.status);
    }
    throw err;
  }

  return fail("Unsupported QR type.", 400);
});
