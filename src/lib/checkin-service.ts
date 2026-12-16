import { computeDurationMinutes } from "@/lib/checkin";
import { CHECKIN_OPEN_MINUTES, CHECKIN_TIMING_ENFORCED, CHECKOUT_CUTOFF_MINUTES } from "@/lib/constants";
import { minutesSinceMidnight } from "@/lib/dates";
import { prisma } from "@/lib/prisma";

export class CheckInServiceError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message);
  }
}

export type SessionLike = {
  id: string;
  sessionNumber: number;
  checkInAt: Date;
  checkOutAt: Date | null;
  durationMinutes: number | null;
  status: string;
  source: string;
};

export type DailySessionSummary = {
  completedSessionCount: number;
  incompleteSessionCount: number;
  totalMinutes: number;
  firstCheckInAt: Date | null;
  lastCheckOutAt: Date | null;
  hasOpenSession: boolean;
  openSessionId: string | null;
  status: "CHECKED_IN" | "CHECKED_OUT" | "PENDING";
};

export function isCheckInAllowedAt(nowMins: number): { ok: true } | { ok: false; reason: string } {
  if (!CHECKIN_TIMING_ENFORCED) {
    return { ok: true };
  }
  if (nowMins < CHECKIN_OPEN_MINUTES) {
    return { ok: false, reason: "Daily Check-In opens at 8:40 AM IST." };
  }
  if (nowMins > CHECKOUT_CUTOFF_MINUTES) {
    return {
      ok: false,
      reason: "Daily attendance window closed at 4:40 PM IST. Check-In is no longer available today.",
    };
  }
  return { ok: true };
}

export function isCheckOutAllowedAt(nowMins: number): { ok: true } | { ok: false; reason: string } {
  if (!CHECKIN_TIMING_ENFORCED) {
    return { ok: true };
  }
  if (nowMins > CHECKOUT_CUTOFF_MINUTES) {
    return {
      ok: false,
      reason: "Final Check-Out deadline (4:40 PM IST) has passed.",
    };
  }
  return { ok: true };
}

export function summarizeCheckInSessions(sessions: SessionLike[]): DailySessionSummary {
  const ordered = [...sessions].sort((a, b) => a.sessionNumber - b.sessionNumber);
  let completedSessionCount = 0;
  let incompleteSessionCount = 0;
  let totalMinutes = 0;
  let firstCheckInAt: Date | null = null;
  let lastCheckOutAt: Date | null = null;
  let openSessionId: string | null = null;

  for (const s of ordered) {
    if (!firstCheckInAt || s.checkInAt.getTime() < firstCheckInAt.getTime()) {
      firstCheckInAt = s.checkInAt;
    }

    if (s.checkOutAt && s.status === "COMPLETED") {
      completedSessionCount += 1;
      const dur =
        s.durationMinutes !== null && s.durationMinutes !== undefined
          ? Math.max(0, s.durationMinutes)
          : computeDurationMinutes(s.checkInAt, s.checkOutAt) ?? 0;
      totalMinutes += dur;
      if (!lastCheckOutAt || s.checkOutAt.getTime() > lastCheckOutAt.getTime()) {
        lastCheckOutAt = s.checkOutAt;
      }
    } else {
      incompleteSessionCount += 1;
      openSessionId = s.id;
    }
  }

  const hasOpenSession = incompleteSessionCount > 0;
  const status: "CHECKED_IN" | "CHECKED_OUT" | "PENDING" = hasOpenSession
    ? "CHECKED_IN"
    : completedSessionCount > 0
      ? "CHECKED_OUT"
      : "PENDING";

  return {
    completedSessionCount,
    incompleteSessionCount,
    totalMinutes,
    firstCheckInAt,
    lastCheckOutAt,
    hasOpenSession,
    openSessionId,
    status,
  };
}

type TxClient = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

export async function recomputeDailyRecordFromSessions(tx: TxClient, recordId: string) {
  const sessions = await tx.checkInSession.findMany({
    where: { recordId },
    orderBy: { sessionNumber: "asc" },
  });

  const summary = summarizeCheckInSessions(sessions);

  const updated = await tx.checkInRecord.update({
    where: { id: recordId },
    data: {
      isMultiSession: true,
      checkInAt: summary.firstCheckInAt,
      checkOutAt: summary.lastCheckOutAt,
      totalMinutes: summary.completedSessionCount > 0 ? summary.totalMinutes : null,
      completedSessionCount: summary.completedSessionCount,
      hasOpenSession: summary.hasOpenSession,
      status: summary.status,
    },
    include: {
      sessions: { orderBy: { sessionNumber: "asc" } },
    },
  });

  return { updated, summary };
}

export async function performMultiSessionCheckIn(params: {
  userId: string;
  qrSessionId: string;
  now: Date;
  today: string;
}) {
  const { userId, qrSessionId, now, today } = params;
  const nowMins = minutesSinceMidnight(now);
  const gate = isCheckInAllowedAt(nowMins);
  if (!gate.ok) {
    throw new CheckInServiceError(403, gate.reason);
  }

  return prisma.$transaction(async (tx) => {
    let record = await tx.checkInRecord.findUnique({
      where: { userId_date: { userId, date: today } },
    });

    if (!record) {
      record = await tx.checkInRecord.create({
        data: {
          userId,
          date: today,
          isMultiSession: true,
          status: "PENDING",
        },
      });
    }

    const existingSessions = await tx.checkInSession.findMany({
      where: { recordId: record.id },
      orderBy: { sessionNumber: "asc" },
    });

    const openSession = existingSessions.find((s) => s.status === "OPEN" || !s.checkOutAt);
    if (openSession) {
      throw new CheckInServiceError(
        409,
        `Session #${openSession.sessionNumber} is already open. Scan the Check-Out QR to close it before checking in again.`
      );
    }

    const nextNumber =
      existingSessions.length > 0
        ? Math.max(...existingSessions.map((s) => s.sessionNumber)) + 1
        : 1;

    const createdSession = await tx.checkInSession.create({
      data: {
        recordId: record.id,
        userId,
        date: today,
        sessionNumber: nextNumber,
        checkInAt: now,
        status: "OPEN",
        source: "QR",
        checkInQrId: qrSessionId,
      },
    });

    const { updated } = await recomputeDailyRecordFromSessions(tx, record.id);

    await tx.user.update({
      where: { id: userId },
      data: { rewardDirty: true, rewardVersion: { increment: 1 } },
    });

    await tx.auditLog.create({
      data: {
        actorId: userId,
        action: "QR_CHECKIN",
        entity: "CheckInSession",
        entityId: createdSession.id,
        meta: JSON.stringify({
          date: today,
          sessionNumber: nextNumber,
          qrId: qrSessionId,
          time: now.toISOString(),
        }),
      },
    });

    return { record: updated, session: createdSession };
  });
}

export async function performMultiSessionCheckOut(params: {
  userId: string;
  qrSessionId: string;
  now: Date;
  today: string;
}) {
  const { userId, qrSessionId, now, today } = params;
  const nowMins = minutesSinceMidnight(now);
  const gate = isCheckOutAllowedAt(nowMins);
  if (!gate.ok) {
    throw new CheckInServiceError(403, gate.reason);
  }

  return prisma.$transaction(async (tx) => {
    const record = await tx.checkInRecord.findUnique({
      where: { userId_date: { userId, date: today } },
      include: { sessions: { orderBy: { sessionNumber: "asc" } } },
    });

    const openSession = record?.sessions.find((s) => s.status === "OPEN" || !s.checkOutAt) ?? null;
    if (!record || !openSession) {
      throw new CheckInServiceError(
        403,
        "No active Check-In session found for today. Scan the Check-In QR first."
      );
    }

    const durationMinutes = computeDurationMinutes(openSession.checkInAt, now) ?? 0;

    const closed = await tx.checkInSession.updateMany({
      where: { id: openSession.id, status: "OPEN", checkOutAt: null },
      data: {
        checkOutAt: now,
        durationMinutes,
        status: "COMPLETED",
        checkOutQrId: qrSessionId,
      },
    });

    if (closed.count === 0) {
      throw new CheckInServiceError(409, "This Check-In session was already checked out.");
    }

    const { updated } = await recomputeDailyRecordFromSessions(tx, record.id);
    const completedSession = updated.sessions.find((s) => s.id === openSession.id)!;

    await tx.user.update({
      where: { id: userId },
      data: { rewardDirty: true, rewardVersion: { increment: 1 } },
    });

    await tx.auditLog.create({
      data: {
        actorId: userId,
        action: "QR_CHECKOUT",
        entity: "CheckInSession",
        entityId: openSession.id,
        meta: JSON.stringify({
          date: today,
          sessionNumber: openSession.sessionNumber,
          qrId: qrSessionId,
          durationMinutes,
          totalDailyMinutes: updated.totalMinutes,
        }),
      },
    });

    return { record: updated, session: completedSession };
  });
}
