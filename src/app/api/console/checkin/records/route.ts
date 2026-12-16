import { revalidateTag } from "next/cache";
import { z } from "zod";

import { audit, fail, handler, ok } from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { computeDurationMinutes } from "@/lib/checkin";
import { recomputeDailyRecordFromSessions } from "@/lib/checkin-service";
import { endOfMonth, toDayKey } from "@/lib/dates";
import { prisma } from "@/lib/prisma";
import { markUserRewardDirtyOp } from "@/lib/rewards-engine";

function serializeAdminRecord(rec: {
  id: string;
  userId: string;
  date: string;
  checkInAt: Date | null;
  checkOutAt: Date | null;
  totalMinutes: number | null;
  completedSessionCount: number;
  hasOpenSession: boolean;
  isMultiSession: boolean;
  checkoutOverride: boolean;
  checkoutOverrideNote: string;
  checkoutOverrideAt: Date | null;
  unlocker?: { id: string; name: string } | null;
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
    corrector?: { id: string; name: string } | null;
  }>;
}) {
  return {
    id: rec.id,
    userId: rec.userId,
    date: rec.date,
    checkInAt: rec.checkInAt?.toISOString() ?? null,
    checkOutAt: rec.checkOutAt?.toISOString() ?? null,
    totalMinutes: rec.totalMinutes,
    completedSessionCount: rec.completedSessionCount,
    hasOpenSession: rec.hasOpenSession,
    isMultiSession: rec.isMultiSession,
    checkoutOverride: rec.checkoutOverride,
    checkoutOverrideNote: rec.checkoutOverrideNote,
    checkoutOverrideAt: rec.checkoutOverrideAt?.toISOString() ?? null,
    unlockerName: rec.unlocker?.name ?? null,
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
      correctedByName: s.corrector?.name ?? null,
      correctedAt: s.correctedAt?.toISOString() ?? null,
    })),
  };
}

export const GET = handler(async (request: Request) => {
  await requireApiPermission("permCheckIn");
  const { searchParams } = new URL(request.url);
  const month = searchParams.get("month");

  if (month && /^\d{4}-\d{2}$/.test(month)) {
    const monthStart = `${month}-01`;
    const monthEnd = endOfMonth(monthStart);

    const [students, records, approvedLeaves] = await Promise.all([
      prisma.user.findMany({
        where: {
          role: { in: ["STUDENT", "STUDENT_ADMIN"] },
          systemStatus: "ACTIVE",
        },
        orderBy: { name: "asc" },
        select: {
          id: true,
          name: true,
          rollNo: true,
          role: true,
          domain: true,
          year: true,
        },
      }),
      prisma.checkInRecord.findMany({
        where: { date: { gte: monthStart, lte: monthEnd } },
        orderBy: [{ date: "desc" }, { updatedAt: "desc" }],
        include: {
          unlocker: { select: { id: true, name: true } },
          sessions: {
            orderBy: { sessionNumber: "asc" },
            include: { corrector: { select: { id: true, name: true } } },
          },
        },
      }),
      prisma.leaveRequest.findMany({
        where: {
          status: { in: ["APPROVED", "Approved", "approved"] },
          fromDate: { lte: monthEnd },
          toDate: { gte: monthStart },
          user: {
            role: { in: ["STUDENT", "STUDENT_ADMIN"] },
            systemStatus: "ACTIVE",
          },
        },
        select: {
          id: true,
          userId: true,
          leaveType: true,
          fromDate: true,
          toDate: true,
          duration: true,
          reason: true,
        },
      }),
    ]);

    return ok({
      month,
      students,
      records: records.map(serializeAdminRecord),
      leaves: approvedLeaves,
    });
  }

  const date = searchParams.get("date") || toDayKey();

  const [students, records] = await Promise.all([
    prisma.user.findMany({
      where: {
        role: { in: ["STUDENT", "STUDENT_ADMIN"] },
        systemStatus: "ACTIVE",
      },
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        rollNo: true,
        domain: true,
        year: true,
      },
    }),
    prisma.checkInRecord.findMany({
      where: { date },
      include: {
        unlocker: { select: { id: true, name: true } },
        sessions: {
          orderBy: { sessionNumber: "asc" },
          include: { corrector: { select: { id: true, name: true } } },
        },
      },
    }),
  ]);

  const byUser = new Map(records.map((r) => [r.userId, r]));

  const rows = students.map((s) => {
    const rec = byUser.get(s.id) ?? null;
    return {
      student: s,
      record: rec ? serializeAdminRecord(rec) : null,
    };
  });

  return ok({ date, rows });
});

const correctSessionSchema = z.object({
  action: z.literal("CORRECT_SESSION"),
  sessionId: z.string().min(1),
  checkInTime: z.string().regex(/^\d{2}:\d{2}$/).optional().or(z.literal("")),
  checkOutTime: z.string().regex(/^\d{2}:\d{2}$/).optional().or(z.literal("")),
  reason: z.string().trim().min(4, "Provide a correction reason (at least 4 characters).").max(300),
});

const createSessionSchema = z.object({
  action: z.literal("CREATE_SESSION"),
  userId: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  checkInTime: z.string().regex(/^\d{2}:\d{2}$/),
  checkOutTime: z.string().regex(/^\d{2}:\d{2}$/).optional().or(z.literal("")),
  reason: z.string().trim().min(4, "Provide a correction reason (at least 4 characters).").max(300),
});

const legacyOverrideSchema = z.object({
  userId: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  allowCheckout: z.boolean(),
  note: z.string().trim().max(300).optional().default(""),
  manualCheckInTime: z.string().regex(/^\d{2}:\d{2}$/).optional().or(z.literal("")),
  manualCheckOutTime: z.string().regex(/^\d{2}:\d{2}$/).optional().or(z.literal("")),
});

export const PATCH = handler(async (request: Request) => {
  const admin = await requireApiPermission("permCheckIn");
  const rawBody = await request.json();

  if (rawBody?.action === "CORRECT_SESSION") {
    const data = correctSessionSchema.parse(rawBody);
    const existing = await prisma.checkInSession.findUnique({
      where: { id: data.sessionId },
    });
    if (!existing) return fail("Attendance session not found.", 404);

    const nextCheckInAt = data.checkInTime
      ? new Date(`${existing.date}T${data.checkInTime}:00+05:30`)
      : existing.checkInAt;
    const nextCheckOutAt = data.checkOutTime
      ? new Date(`${existing.date}T${data.checkOutTime}:00+05:30`)
      : existing.checkOutAt;

    if (Number.isNaN(nextCheckInAt.getTime()) || (nextCheckOutAt && Number.isNaN(nextCheckOutAt.getTime()))) {
      return fail("Invalid time format.", 400);
    }
    if (nextCheckOutAt && nextCheckOutAt.getTime() < nextCheckInAt.getTime()) {
      return fail("Check-Out time cannot be earlier than Check-In time.", 400);
    }

    const durationMinutes = nextCheckOutAt ? computeDurationMinutes(nextCheckInAt, nextCheckOutAt) : null;
    const now = new Date();

    const updatedRecord = await prisma.$transaction(async (tx) => {
      await tx.checkInSession.update({
        where: { id: existing.id },
        data: {
          checkInAt: nextCheckInAt,
          checkOutAt: nextCheckOutAt,
          durationMinutes,
          status: nextCheckOutAt ? "COMPLETED" : "OPEN",
          source: "ADMIN",
          correctionReason: data.reason,
          correctedBy: admin.id,
          correctedAt: now,
        },
      });
      const { updated } = await recomputeDailyRecordFromSessions(tx, existing.recordId);
      await tx.user.update({
        where: { id: existing.userId },
        data: { rewardDirty: true, rewardVersion: { increment: 1 } },
      });
      await tx.auditLog.create({
        data: {
          actorId: admin.id,
          action: "ADMIN_SESSION_CORRECT",
          entity: "CheckInSession",
          entityId: existing.id,
          meta: JSON.stringify({
            userId: existing.userId,
            date: existing.date,
            sessionNumber: existing.sessionNumber,
            previousCheckInAt: existing.checkInAt.toISOString(),
            previousCheckOutAt: existing.checkOutAt?.toISOString() ?? null,
            nextCheckInAt: nextCheckInAt.toISOString(),
            nextCheckOutAt: nextCheckOutAt?.toISOString() ?? null,
            reason: data.reason,
          }),
        },
      });
      return updated;
    });

    revalidateTag("dashboard", { expire: 0 });
    revalidateTag("checkins", { expire: 0 });

    const withCorrector = await prisma.checkInRecord.findUniqueOrThrow({
      where: { id: updatedRecord.id },
      include: {
        unlocker: { select: { id: true, name: true } },
        sessions: {
          orderBy: { sessionNumber: "asc" },
          include: { corrector: { select: { id: true, name: true } } },
        },
      },
    });
    return ok({ record: serializeAdminRecord(withCorrector) });
  }

  if (rawBody?.action === "CREATE_SESSION") {
    const data = createSessionSchema.parse(rawBody);
    const student = await prisma.user.findUnique({
      where: { id: data.userId },
      select: { id: true },
    });
    if (!student) return fail("Student not found.", 404);

    const checkInAt = new Date(`${data.date}T${data.checkInTime}:00+05:30`);
    const checkOutAt = data.checkOutTime
      ? new Date(`${data.date}T${data.checkOutTime}:00+05:30`)
      : null;

    if (Number.isNaN(checkInAt.getTime()) || (checkOutAt && Number.isNaN(checkOutAt.getTime()))) {
      return fail("Invalid time format.", 400);
    }
    if (checkOutAt && checkOutAt.getTime() < checkInAt.getTime()) {
      return fail("Check-Out time cannot be earlier than Check-In time.", 400);
    }

    const durationMinutes = checkOutAt ? computeDurationMinutes(checkInAt, checkOutAt) : null;
    const now = new Date();

    const updatedRecord = await prisma.$transaction(async (tx) => {
      let record = await tx.checkInRecord.findUnique({
        where: { userId_date: { userId: data.userId, date: data.date } },
      });
      if (!record) {
        record = await tx.checkInRecord.create({
          data: {
            userId: data.userId,
            date: data.date,
            isMultiSession: true,
            status: "PENDING",
          },
        });
      }
      const sessions = await tx.checkInSession.findMany({
        where: { recordId: record.id },
        select: { sessionNumber: true, status: true, checkOutAt: true },
      });
      if (!checkOutAt && sessions.some((s) => s.status === "OPEN" || !s.checkOutAt)) {
        throw new Error("An open session already exists for this student on this date.");
      }
      const nextNum =
        sessions.length > 0 ? Math.max(...sessions.map((s) => s.sessionNumber)) + 1 : 1;

      const createdSession = await tx.checkInSession.create({
        data: {
          recordId: record.id,
          userId: data.userId,
          date: data.date,
          sessionNumber: nextNum,
          checkInAt,
          checkOutAt,
          durationMinutes,
          status: checkOutAt ? "COMPLETED" : "OPEN",
          source: "ADMIN",
          correctionReason: data.reason,
          correctedBy: admin.id,
          correctedAt: now,
        },
      });

      const { updated } = await recomputeDailyRecordFromSessions(tx, record.id);
      await tx.user.update({
        where: { id: data.userId },
        data: { rewardDirty: true, rewardVersion: { increment: 1 } },
      });
      await tx.auditLog.create({
        data: {
          actorId: admin.id,
          action: "ADMIN_SESSION_CREATE",
          entity: "CheckInSession",
          entityId: createdSession.id,
          meta: JSON.stringify({
            userId: data.userId,
            date: data.date,
            sessionNumber: nextNum,
            checkInAt: checkInAt.toISOString(),
            checkOutAt: checkOutAt?.toISOString() ?? null,
            reason: data.reason,
          }),
        },
      });
      return updated;
    });

    revalidateTag("dashboard", { expire: 0 });
    revalidateTag("checkins", { expire: 0 });

    const withCorrector = await prisma.checkInRecord.findUniqueOrThrow({
      where: { id: updatedRecord.id },
      include: {
        unlocker: { select: { id: true, name: true } },
        sessions: {
          orderBy: { sessionNumber: "asc" },
          include: { corrector: { select: { id: true, name: true } } },
        },
      },
    });
    return ok({ record: serializeAdminRecord(withCorrector) });
  }

  // Legacy daily override fallback (preserved for backward compatibility)
  const data = legacyOverrideSchema.parse(rawBody);
  const student = await prisma.user.findUnique({
    where: { id: data.userId },
    select: { id: true },
  });
  if (!student) return fail("Student not found.", 404);

  const manualCheckInAt =
    data.allowCheckout && data.manualCheckInTime
      ? new Date(`${data.date}T${data.manualCheckInTime}:00+05:30`)
      : undefined;
  const manualCheckOutAt =
    data.allowCheckout && data.manualCheckOutTime
      ? new Date(`${data.date}T${data.manualCheckOutTime}:00+05:30`)
      : undefined;

  if (
    (manualCheckInAt && Number.isNaN(manualCheckInAt.getTime())) ||
    (manualCheckOutAt && Number.isNaN(manualCheckOutAt.getTime()))
  ) {
    return fail("Invalid manual time.", 400);
  }

  const existing = await prisma.checkInRecord.findUnique({
    where: { userId_date: { userId: data.userId, date: data.date } },
  });
  const now = new Date();

  let record;
  if (data.allowCheckout) {
    const nextCheckInAt = manualCheckInAt ?? existing?.checkInAt ?? null;
    const nextCheckOutAt = manualCheckOutAt ?? existing?.checkOutAt ?? null;
    if (nextCheckInAt && nextCheckOutAt && nextCheckOutAt.getTime() < nextCheckInAt.getTime()) {
      return fail("Check-out time cannot be earlier than check-in time.", 400);
    }
    const nextTotal =
      nextCheckInAt && nextCheckOutAt
        ? computeDurationMinutes(nextCheckInAt, nextCheckOutAt)
        : existing?.totalMinutes ?? null;
    const nextStatus = nextCheckOutAt ? "CHECKED_OUT" : nextCheckInAt ? "CHECKED_IN" : "UNLOCKED";

    const [saved] = existing
      ? await prisma.$transaction([
          prisma.checkInRecord.update({
            where: { id: existing.id },
            data: {
              checkoutOverride: true,
              checkoutOverrideBy: admin.id,
              checkoutOverrideAt: now,
              checkoutOverrideNote:
                data.note || (manualCheckOutAt ? "Manual check-in/out by admin" : "Checkout unlocked by admin"),
              ...(manualCheckInAt ? { checkInAt: manualCheckInAt } : {}),
              ...(manualCheckOutAt ? { checkOutAt: manualCheckOutAt } : {}),
              totalMinutes: nextTotal,
              status: nextStatus,
            },
          }),
          markUserRewardDirtyOp(data.userId),
        ])
      : await prisma.$transaction([
          prisma.checkInRecord.create({
            data: {
              userId: data.userId,
              date: data.date,
              checkInAt: manualCheckInAt ?? null,
              checkOutAt: manualCheckOutAt ?? null,
              totalMinutes: nextTotal,
              checkoutOverride: true,
              checkoutOverrideBy: admin.id,
              checkoutOverrideAt: now,
              checkoutOverrideNote:
                data.note || (manualCheckOutAt ? "Manual check-in/out by admin" : "Checkout unlocked by admin"),
              status: nextStatus,
            },
          }),
          markUserRewardDirtyOp(data.userId),
        ]);
    record = saved;
    await audit(admin.id, "CHECKOUT_OVERRIDE_GRANT", "CheckInRecord", record.id, {
      userId: data.userId,
      date: data.date,
      note: data.note,
    });
  } else {
    if (!existing) return ok({ record: null });
    if (existing.checkOutAt) return fail("Student already checked out for this date.", 409);
    const [saved] = await prisma.$transaction([
      prisma.checkInRecord.update({
        where: { id: existing.id },
        data: {
          checkoutOverride: false,
          checkoutOverrideBy: null,
          checkoutOverrideAt: null,
          checkoutOverrideNote: "",
          status: existing.checkInAt ? "CHECKED_IN" : existing.blockedCheckoutAt ? "BLOCKED_CHECKOUT" : "PENDING",
        },
      }),
      markUserRewardDirtyOp(data.userId),
    ]);
    record = saved;
    await audit(admin.id, "CHECKOUT_OVERRIDE_REVOKE", "CheckInRecord", record.id, {
      userId: data.userId,
      date: data.date,
    });
  }

  revalidateTag("dashboard", { expire: 0 });
  revalidateTag("checkins", { expire: 0 });

  const full = await prisma.checkInRecord.findUniqueOrThrow({
    where: { id: record.id },
    include: {
      unlocker: { select: { id: true, name: true } },
      sessions: {
        orderBy: { sessionNumber: "asc" },
        include: { corrector: { select: { id: true, name: true } } },
      },
    },
  });

  return ok({ record: serializeAdminRecord(full) });
});

const markPresentSchema = z.object({
  userId: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  marked: z.boolean(),
});

export const POST = handler(async (request: Request) => {
  const admin = await requireApiPermission("permCheckIn");
  const data = markPresentSchema.parse(await request.json());

  const student = await prisma.user.findUnique({
    where: { id: data.userId },
    select: { id: true },
  });
  if (!student) return fail("Student not found.", 404);

  const existing = await prisma.checkInRecord.findUnique({
    where: { userId_date: { userId: data.userId, date: data.date } },
  });

  if (data.marked) {
    const now = new Date();
    const [saved] = existing
      ? await prisma.$transaction([
          prisma.checkInRecord.update({
            where: { id: existing.id },
            data: {
              totalMinutes: existing.checkInAt && existing.checkOutAt ? existing.totalMinutes ?? 0 : 0,
              status: "CHECKED_OUT",
              checkoutOverride: true,
              checkoutOverrideBy: admin.id,
              checkoutOverrideAt: now,
              checkoutOverrideNote: "Marked Check-In & Check-Out by admin (0h)",
            },
          }),
          markUserRewardDirtyOp(data.userId),
        ])
      : await prisma.$transaction([
          prisma.checkInRecord.create({
            data: {
              userId: data.userId,
              date: data.date,
              totalMinutes: 0,
              status: "CHECKED_OUT",
              checkoutOverride: true,
              checkoutOverrideBy: admin.id,
              checkoutOverrideAt: now,
              checkoutOverrideNote: "Marked Check-In & Check-Out by admin (0h)",
            },
          }),
          markUserRewardDirtyOp(data.userId),
        ]);

    await audit(admin.id, "CHECKIN_ADMIN_MARK_BOTH", "CheckInRecord", saved.id, {
      userId: data.userId,
      date: data.date,
    });
    revalidateTag("dashboard", { expire: 0 });
    revalidateTag("checkins", { expire: 0 });

    const full = await prisma.checkInRecord.findUniqueOrThrow({
      where: { id: saved.id },
      include: {
        unlocker: { select: { id: true, name: true } },
        sessions: {
          orderBy: { sessionNumber: "asc" },
          include: { corrector: { select: { id: true, name: true } } },
        },
      },
    });
    return ok({ record: serializeAdminRecord(full) });
  }

  if (!existing) return ok({ record: null });
  if (existing.checkInAt || existing.checkOutAt) {
    return fail("Cannot unmark a record that has scanned QR timestamps.", 409);
  }

  await prisma.$transaction([
    prisma.checkInRecord.delete({ where: { id: existing.id } }),
    markUserRewardDirtyOp(data.userId),
  ]);
  await audit(admin.id, "CHECKIN_ADMIN_UNMARK_BOTH", "CheckInRecord", existing.id, {
    userId: data.userId,
    date: data.date,
  });
  revalidateTag("dashboard", { expire: 0 });
  revalidateTag("checkins", { expire: 0 });

  return ok({ record: null });
});
