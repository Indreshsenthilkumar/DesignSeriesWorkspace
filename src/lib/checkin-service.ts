import { Prisma } from "@prisma/client";

import { computeDurationMinutes } from "@/lib/checkin";
import { CHECKIN_OPEN_MINUTES, CHECKOUT_CUTOFF_MINUTES } from "@/lib/constants";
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
  hasOpenSession: boolean;
  totalMinutes: number;
  firstCheckInAt: Date | null;
  lastCheckOutAt: Date | null;
  status: "CHECKED_IN" | "CHECKED_OUT" | "NOT_CHECKED_IN";
};

export function isCheckInAllowedAt(nowMins: number): { ok: true } | { ok: false; reason: string } {
  if (nowMins < CHECKIN_OPEN_MINUTES) {
    return { ok: false, reason: "Daily Check-In opens at 8:45 AM IST." };
  }
  if (nowMins > CHECKOUT_CUTOFF_MINUTES) {
    return {
      ok: false,
      reason: "Daily Check-In / Check-Out window closed at 4:30 PM IST.",
    };
  }
  return { ok: true };
}

export function isCheckOutAllowedAt(nowMins: number): { ok: true } | { ok: false; reason: string } {
  if (nowMins < CHECKIN_OPEN_MINUTES) {
    return { ok: false, reason: "Daily Check-In / Check-Out opens at 8:45 AM IST." };
  }
  if (nowMins > CHECKOUT_CUTOFF_MINUTES) {
    return {
      ok: false,
      reason: "Daily Check-Out deadline (4:30 PM IST) has passed.",
    };
  }
  return { ok: true };
}

/**
 * Authoritative daily aggregation from individual CheckInSession rows.
 * Incomplete (OPEN) sessions are never counted toward totalMinutes.
 */
export function summarizeCheckInSessions(sessions: SessionLike[]): DailySessionSummary {
  if (sessions.length === 0) {
    return {
      completedSessionCount: 0,
      hasOpenSession: false,
      totalMinutes: 0,
      firstCheckInAt: null,
      lastCheckOutAt: null,
      status: "NOT_CHECKED_IN",
    };
  }

  const ordered = [...sessions].sort((a, b) => a.sessionNumber - b.sessionNumber);
  let totalMinutes = 0;
  let completedSessionCount = 0;
  let hasOpenSession = false;
  let lastCheckOutAt: Date | null = null;

  for (const s of ordered) {
    if (s.checkOutAt && s.status === "COMPLETED") {
      const mins =
        typeof s.durationMinutes === "number" && s.durationMinutes >= 0
          ? s.durationMinutes
          : computeDurationMinutes(s.checkInAt, s.checkOutAt);
      totalMinutes += mins ?? 0;
      completedSessionCount += 1;
      if (!lastCheckOutAt || s.checkOutAt.getTime() > lastCheckOutAt.getTime()) {
        lastCheckOutAt = s.checkOutAt;
      }
    } else {
      hasOpenSession = true;
    }
  }

  const firstCheckInAt = ordered[0].checkInAt;
  const status: DailySessionSummary["status"] = hasOpenSession
    ? "CHECKED_IN"
    : completedSessionCount > 0
      ? "CHECKED_OUT"
      : "NOT_CHECKED_IN";

  return {
    completedSessionCount,
    hasOpenSession,
    totalMinutes,
    firstCheckInAt,
    lastCheckOutAt,
    status,
  };
}

export async function recomputeDailyRecordFromSessions(
  tx: Prisma.TransactionClient,
  recordId: string
) {
  const sessions = await tx.checkInSession.findMany({
    where: { recordId },
    orderBy: { sessionNumber: "asc" },
  });
  const summary = summarizeCheckInSessions(sessions);

  const updated = await tx.checkInRecord.update({
    where: { id: recordId },
    data: {
      checkInAt: summary.firstCheckInAt,
      checkOutAt: summary.lastCheckOutAt,
      totalMinutes: summary.completedSessionCount > 0 ? summary.totalMinutes : null,
      completedSessionCount: summary.completedSessionCount,
      hasOpenSession: summary.hasOpenSession,
      isMultiSession: true,
      status: summary.status === "NOT_CHECKED_IN" ? "CHECKED_OUT" : summary.status,
    },
    include: {
      sessions: {
        orderBy: { sessionNumber: "asc" },
      },
    },
  });

  return { record: updated, summary };
}

const RECORD_SELECT_WITH_SESSIONS = {
  id: true,
  userId: true,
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
    orderBy: { sessionNumber: "asc" as const },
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
};

export async function performMultiSessionCheckIn(params: {
  userId: string;
  date: string;
  now: Date;
  qrId: string;
}) {
  const { userId, date, now, qrId } = params;
  const check = isCheckInAllowedAt(minutesSinceMidnight(now));
  if (!check.ok) {
    throw new CheckInServiceError(422, check.reason);
  }

  return prisma.$transaction(
    async (tx) => {
      let record = await tx.checkInRecord.findUnique({
        where: { userId_date: { userId, date } },
        include: { sessions: { orderBy: { sessionNumber: "asc" } } },
      });

      if (!record) {
        record = await tx.checkInRecord.create({
          data: {
            userId,
            date,
            checkInAt: now,
            checkInQrId: qrId,
            status: "CHECKED_IN",
            isMultiSession: true,
            hasOpenSession: true,
            completedSessionCount: 0,
          },
          include: { sessions: { orderBy: { sessionNumber: "asc" } } },
        });
      } else {
        // Legacy day record support: if record has checkInAt but no sessions yet
        if (record.sessions.length === 0 && record.checkInAt) {
          if (!record.checkOutAt) {
            throw new CheckInServiceError(
              409,
              "You already have an active Check-In session. Please Check-Out before starting another session."
            );
          }
          // Materialize the legacy completed session so numbering & totals stay accurate
          await tx.checkInSession.create({
            data: {
              recordId: record.id,
              userId,
              date,
              sessionNumber: 1,
              checkInAt: record.checkInAt,
              checkOutAt: record.checkOutAt,
              durationMinutes:
                record.totalMinutes ?? computeDurationMinutes(record.checkInAt, record.checkOutAt),
              status: "COMPLETED",
              source: "QR",
              checkInQrId: record.checkInQrId,
              checkOutQrId: record.checkOutQrId,
            },
          });
        }
      }

      const existingSessions = await tx.checkInSession.findMany({
        where: { recordId: record.id },
        orderBy: { sessionNumber: "asc" },
      });

      const openSession = existingSessions.find((s) => s.status === "OPEN" || !s.checkOutAt);
      if (openSession) {
        throw new CheckInServiceError(
          409,
          `Session #${openSession.sessionNumber} is currently open. Please Check-Out before starting a new Check-In.`
        );
      }

      const nextSessionNumber =
        existingSessions.length > 0
          ? existingSessions[existingSessions.length - 1].sessionNumber + 1
          : 1;

      const createdSession = await tx.checkInSession.create({
        data: {
          recordId: record.id,
          userId,
          date,
          sessionNumber: nextSessionNumber,
          checkInAt: now,
          status: "OPEN",
          source: "QR",
          checkInQrId: qrId,
        },
      });

      await recomputeDailyRecordFromSessions(tx, record.id);
      const freshRecord = await tx.checkInRecord.findUniqueOrThrow({
        where: { id: record.id },
        select: RECORD_SELECT_WITH_SESSIONS,
      });

      return { record: freshRecord, session: createdSession };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
  );
}

export async function performMultiSessionCheckOut(params: {
  userId: string;
  date: string;
  now: Date;
  qrId: string;
}) {
  const { userId, date, now, qrId } = params;
  const check = isCheckOutAllowedAt(minutesSinceMidnight(now));
  if (!check.ok) {
    throw new CheckInServiceError(422, check.reason);
  }

  return prisma.$transaction(
    async (tx) => {
      const record = await tx.checkInRecord.findUnique({
        where: { userId_date: { userId, date } },
        include: { sessions: { orderBy: { sessionNumber: "asc" } } },
      });

      if (!record || (!record.checkInAt && record.sessions.length === 0)) {
        throw new CheckInServiceError(
          409,
          "No active Check-In found for today. Scan the Check-In QR first."
        );
      }

      // Legacy single-session open record compatibility
      if (record.sessions.length === 0 && record.checkInAt && !record.checkOutAt) {
        const mins = computeDurationMinutes(record.checkInAt, now);
        const createdSession = await tx.checkInSession.create({
          data: {
            recordId: record.id,
            userId,
            date,
            sessionNumber: 1,
            checkInAt: record.checkInAt,
            checkOutAt: now,
            durationMinutes: mins,
            status: "COMPLETED",
            source: "QR",
            checkInQrId: record.checkInQrId,
            checkOutQrId: qrId,
          },
        });
        await recomputeDailyRecordFromSessions(tx, record.id);
        const freshRecord = await tx.checkInRecord.findUniqueOrThrow({
          where: { id: record.id },
          select: RECORD_SELECT_WITH_SESSIONS,
        });
        return { record: freshRecord, session: createdSession };
      }

      const openSession = record.sessions.find((s) => s.status === "OPEN" || !s.checkOutAt);
      if (!openSession) {
        throw new CheckInServiceError(
          409,
          "You have no open Check-In session right now. Scan the Check-In QR to start a new session."
        );
      }

      const durationMinutes = computeDurationMinutes(openSession.checkInAt, now);
      const closedSession = await tx.checkInSession.update({
        where: { id: openSession.id },
        data: {
          checkOutAt: now,
          durationMinutes,
          status: "COMPLETED",
          checkOutQrId: qrId,
        },
      });

      await recomputeDailyRecordFromSessions(tx, record.id);
      const freshRecord = await tx.checkInRecord.findUniqueOrThrow({
        where: { id: record.id },
        select: RECORD_SELECT_WITH_SESSIONS,
      });

      return { record: freshRecord, session: closedSession };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
  );
}
