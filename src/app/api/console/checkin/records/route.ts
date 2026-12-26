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
          role: { in: ["STUDENT", "STUDENT_ADMIN", "ADMIN"] },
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
          activityId: null,
          leaveType: { not: "Activity Leave" },
          fromDate: { lte: monthEnd },
          toDate: { gte: monthStart },
          user: {
            role: { in: ["STUDENT", "STUDENT_ADMIN", "ADMIN"] },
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
  checkInTime: z.string().regex(/^\d{2}:\d{2}$/, "Use HH:MM (24-hour IST)."),
  checkOutTime: z.string().regex(/^\d{2}:\d{2}$/).optional().or(z.literal("")),
  correctionReason: z.string().trim().min(3, "Enter a reason for this correction (min 3 chars).").max(300),
});

const addSessionSchema = z.object({
  action: z.literal("ADD_SESSION"),
  userId: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  checkInTime: z.string().regex(/^\d{2}:\d{2}$/, "Use HH:MM (24-hour IST)."),
  checkOutTime: z.string().regex(/^\d{2}:\d{2}$/).optional().or(z.literal("")),
  correctionReason: z.string().trim().min(3, "Enter a reason for adding this session (min 3 chars).").max(300),
});

const overrideSchema = z.object({
  userId: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  allowCheckout: z.boolean(),
  note: z.string().trim().max(300).optional().default(""),
  manualCheckInTime: z.string().regex(/^\d{2}:\d{2}$/).optional().or(z.literal("")),
  manualCheckOutTime: z.string().regex(/^\d{2}:\d{2}$/).optional().or(z.literal("")),
});

export const PATCH = handler(async (request: Request) => {
  const admin = await requireApiPermission("permCheckIn");
  const raw = await request.json();

  if (raw && raw.action === "CORRECT_SESSION") {
    const data = correctSessionSchema.parse(raw);
    const existingSession = await prisma.checkInSession.findUnique({
      where: { id: data.sessionId },
    });
    if (!existingSession) return fail("Session not found.", 404);

    const nextIn = new Date(`${existingSession.date}T${data.checkInTime}:00+05:30`);
    if (Number.isNaN(nextIn.getTime())) return fail("Invalid Check-In time.", 400);

    let nextOut: Date | null = null;
    if (data.checkOutTime) {
      nextOut = new Date(`${existingSession.date}T${data.checkOutTime}:00+05:30`);
      if (Number.isNaN(nextOut.getTime())) return fail("Invalid Check-Out time.", 400);
      if (nextOut.getTime() < nextIn.getTime()) {
        return fail("Check-Out time cannot be earlier than Check-In time.", 400);
      }
    }

    const durationMinutes = nextOut ? computeDurationMinutes(nextIn, nextOut) : null;
    const now = new Date();

    const updatedRecord = await prisma.$transaction(async (tx) => {
      await tx.checkInSession.update({
        where: { id: existingSession.id },
        data: {
          checkInAt: nextIn,
          checkOutAt: nextOut,
          durationMinutes,
          status: nextOut ? "COMPLETED" : "OPEN",
          source: "ADMIN_CORRECTION",
          correctionReason: data.correctionReason,
          correctedBy: admin.id,
          correctedAt: now,
        },
      });
      await recomputeDailyRecordFromSessions(tx, existingSession.recordId);
      await markUserRewardDirtyOp(existingSession.userId);
      return tx.checkInRecord.findUniqueOrThrow({
        where: { id: existingSession.recordId },
        include: {
          unlocker: { select: { id: true, name: true } },
          sessions: {
            orderBy: { sessionNumber: "asc" },
            include: { corrector: { select: { id: true, name: true } } },
          },
        },
      });
    });

    await audit(admin.id, "CHECKIN_SESSION_CORRECTED", "CheckInSession", existingSession.id, {
      userId: existingSession.userId,
      date: existingSession.date,
      sessionNumber: existingSession.sessionNumber,
      previousIn: existingSession.checkInAt.toISOString(),
      previousOut: existingSession.checkOutAt?.toISOString() ?? null,
      nextIn: nextIn.toISOString(),
      nextOut: nextOut?.toISOString() ?? null,
      reason: data.correctionReason,
    });

    revalidateTag("dashboard", { expire: 0 });
    revalidateTag("checkins", { expire: 0 });
    return ok({ record: serializeAdminRecord(updatedRecord) });
  }

  if (raw && raw.action === "ADD_SESSION") {
    const data = addSessionSchema.parse(raw);
    const student = await prisma.user.findUnique({
      where: { id: data.userId },
      select: { id: true },
    });
    if (!student) return fail("Student not found.", 404);

    const nextIn = new Date(`${data.date}T${data.checkInTime}:00+05:30`);
    if (Number.isNaN(nextIn.getTime())) return fail("Invalid Check-In time.", 400);

    let nextOut: Date | null = null;
    if (data.checkOutTime) {
      nextOut = new Date(`${data.date}T${data.checkOutTime}:00+05:30`);
      if (Number.isNaN(nextOut.getTime())) return fail("Invalid Check-Out time.", 400);
      if (nextOut.getTime() < nextIn.getTime()) {
        return fail("Check-Out time cannot be earlier than Check-In time.", 400);
      }
    }

    const durationMinutes = nextOut ? computeDurationMinutes(nextIn, nextOut) : null;
    const now = new Date();

    const updatedRecord = await prisma.$transaction(async (tx) => {
      let record = await tx.checkInRecord.findUnique({
        where: { userId_date: { userId: data.userId, date: data.date } },
        include: { sessions: { orderBy: { sessionNumber: "asc" } } },
      });

      if (!record) {
        record = await tx.checkInRecord.create({
          data: {
            userId: data.userId,
            date: data.date,
            checkInAt: nextIn,
            checkOutAt: nextOut,
            totalMinutes: durationMinutes,
            status: nextOut ? "CHECKED_OUT" : "CHECKED_IN",
            isMultiSession: true,
            checkoutOverride: true,
            checkoutOverrideBy: admin.id,
            checkoutOverrideAt: now,
            checkoutOverrideNote: data.correctionReason,
          },
          include: { sessions: { orderBy: { sessionNumber: "asc" } } },
        });
      } else if (record.sessions.length === 0 && record.checkInAt) {
        await tx.checkInSession.create({
          data: {
            recordId: record.id,
            userId: data.userId,
            date: data.date,
            sessionNumber: 1,
            checkInAt: record.checkInAt,
            checkOutAt: record.checkOutAt,
            durationMinutes:
              record.checkOutAt ? record.totalMinutes ?? computeDurationMinutes(record.checkInAt, record.checkOutAt) : null,
            status: record.checkOutAt ? "COMPLETED" : "OPEN",
            source: "QR",
          },
        });
      }

      const currentSessions = await tx.checkInSession.findMany({
        where: { recordId: record.id },
        orderBy: { sessionNumber: "asc" },
      });
      const nextNum =
        currentSessions.length > 0 ? currentSessions[currentSessions.length - 1].sessionNumber + 1 : 1;

      await tx.checkInSession.create({
        data: {
          recordId: record.id,
          userId: data.userId,
          date: data.date,
          sessionNumber: nextNum,
          checkInAt: nextIn,
          checkOutAt: nextOut,
          durationMinutes,
          status: nextOut ? "COMPLETED" : "OPEN",
          source: "ADMIN_CORRECTION",
          correctionReason: data.correctionReason,
          correctedBy: admin.id,
          correctedAt: now,
        },
      });

      await recomputeDailyRecordFromSessions(tx, record.id);
      await markUserRewardDirtyOp(data.userId);

      return tx.checkInRecord.findUniqueOrThrow({
        where: { id: record.id },
        include: {
          unlocker: { select: { id: true, name: true } },
          sessions: {
            orderBy: { sessionNumber: "asc" },
            include: { corrector: { select: { id: true, name: true } } },
          },
        },
      });
    });

    await audit(admin.id, "CHECKIN_SESSION_ADDED", "CheckInRecord", updatedRecord.id, {
      userId: data.userId,
      date: data.date,
      reason: data.correctionReason,
    });

    revalidateTag("dashboard", { expire: 0 });
    revalidateTag("checkins", { expire: 0 });
    return ok({ record: serializeAdminRecord(updatedRecord) });
  }

  // Legacy override / unlock flow
  const data = overrideSchema.parse(raw);

  const student = await prisma.user.findUnique({
    where: { id: data.userId },
    select: { id: true, name: true, rollNo: true },
  });
  if (!student) return fail("Student not found.", 404);

  let manualCheckInAt: Date | undefined;
  if (data.allowCheckout && data.manualCheckInTime) {
    manualCheckInAt = new Date(`${data.date}T${data.manualCheckInTime}:00+05:30`);
    if (Number.isNaN(manualCheckInAt.getTime())) {
      return fail("Invalid manual check-in time.", 400);
    }
  }

  let manualCheckOutAt: Date | undefined;
  if (data.allowCheckout && data.manualCheckOutTime) {
    manualCheckOutAt = new Date(`${data.date}T${data.manualCheckOutTime}:00+05:30`);
    if (Number.isNaN(manualCheckOutAt.getTime())) {
      return fail("Invalid manual check-out time.", 400);
    }
  }

  const existing = await prisma.checkInRecord.findUnique({
    where: { userId_date: { userId: data.userId, date: data.date } },
    include: { sessions: { orderBy: { sessionNumber: "asc" } } },
  });

  const now = new Date();
  let recordId: string;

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
    const nextStatus = nextCheckOutAt
      ? "CHECKED_OUT"
      : nextCheckInAt
      ? "CHECKED_IN"
      : "UNLOCKED";

    const saved = await prisma.$transaction(async (tx) => {
      const rec = existing
        ? await tx.checkInRecord.update({
            where: { id: existing.id },
            data: {
              checkInAt: nextCheckInAt,
              checkOutAt: nextCheckOutAt,
              totalMinutes: nextTotal,
              status: nextStatus,
              checkoutOverride: true,
              checkoutOverrideBy: admin.id,
              checkoutOverrideAt: now,
              checkoutOverrideNote:
                data.note ||
                (manualCheckInAt && manualCheckOutAt
                  ? `Manual check-in (${data.manualCheckInTime}) & check-out (${data.manualCheckOutTime}) recorded by ${admin.name}`
                  : manualCheckOutAt
                    ? `Manual check-out (${data.manualCheckOutTime}) recorded by ${admin.name}`
                    : manualCheckInAt
                      ? `Manual check-in (${data.manualCheckInTime}) recorded by ${admin.name}`
                      : "Unlocked by admin"),
            },
          })
        : await tx.checkInRecord.create({
            data: {
              userId: data.userId,
              date: data.date,
              checkInAt: nextCheckInAt,
              checkOutAt: nextCheckOutAt,
              totalMinutes: nextTotal,
              checkoutOverride: true,
              checkoutOverrideBy: admin.id,
              checkoutOverrideAt: now,
              checkoutOverrideNote:
                data.note ||
                (manualCheckInAt && manualCheckOutAt
                  ? `Manual check-in (${data.manualCheckInTime}) & check-out (${data.manualCheckOutTime}) recorded by ${admin.name}`
                  : manualCheckOutAt
                    ? `Manual check-out (${data.manualCheckOutTime}) recorded by ${admin.name}`
                    : manualCheckInAt
                      ? `Manual check-in (${data.manualCheckInTime}) recorded by ${admin.name}`
                      : "Unlocked by admin"),
              status: nextStatus,
            },
          });

      // Keep session #1 in sync when editing single/first session via override modal
      if (nextCheckInAt && (!existing || existing.sessions.length === 0)) {
        await tx.checkInSession.create({
          data: {
            recordId: rec.id,
            userId: data.userId,
            date: data.date,
            sessionNumber: 1,
            checkInAt: nextCheckInAt,
            checkOutAt: nextCheckOutAt,
            durationMinutes: nextTotal,
            status: nextCheckOutAt ? "COMPLETED" : "OPEN",
            source: "ADMIN_CORRECTION",
            correctionReason: data.note || "Manual entry by admin",
            correctedBy: admin.id,
            correctedAt: now,
          },
        });
        await recomputeDailyRecordFromSessions(tx, rec.id);
      }

      await markUserRewardDirtyOp(data.userId);
      return rec;
    });
    recordId = saved.id;
  } else {
    if (!existing) return fail("No record found to revoke.", 404);
    const saved = await prisma.$transaction(async (tx) => {
      const rec = await tx.checkInRecord.update({
        where: { id: existing.id },
        data: {
          checkoutOverride: false,
          checkoutOverrideBy: null,
          checkoutOverrideAt: null,
          checkoutOverrideNote: "",
          status: existing.checkOutAt
            ? "CHECKED_OUT"
            : existing.checkInAt
            ? "CHECKED_IN"
            : "BLOCKED_CHECKOUT",
        },
      });
      await markUserRewardDirtyOp(data.userId);
      return rec;
    });
    recordId = saved.id;
  }

  const fresh = await prisma.checkInRecord.findUniqueOrThrow({
    where: { id: recordId },
    include: {
      unlocker: { select: { id: true, name: true } },
      sessions: {
        orderBy: { sessionNumber: "asc" },
        include: { corrector: { select: { id: true, name: true } } },
      },
    },
  });

  await audit(admin.id, data.allowCheckout ? "CHECKIN_UNLOCK_GRANTED" : "CHECKIN_UNLOCK_REVOKED", "CheckInRecord", fresh.id, {
    userId: data.userId,
    date: data.date,
    note: data.note,
    manualCheckInTime: data.manualCheckInTime || null,
    manualCheckOutTime: data.manualCheckOutTime || null,
  });

  revalidateTag("dashboard", { expire: 0 });
  revalidateTag("checkins", { expire: 0 });

  return ok({ record: serializeAdminRecord(fresh) });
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
    include: {
      unlocker: { select: { id: true, name: true } },
      sessions: {
        orderBy: { sessionNumber: "asc" },
        include: { corrector: { select: { id: true, name: true } } },
      },
    },
  });

  if (data.marked) {
    const now = new Date();
    const [saved] = existing
      ? await prisma.$transaction([
          prisma.checkInRecord.update({
            where: { id: existing.id },
            data: {
              checkInAt: existing.checkInAt ?? null,
              checkOutAt: existing.checkOutAt ?? null,
              totalMinutes:
                existing.checkInAt && existing.checkOutAt
                  ? existing.totalMinutes ?? 0
                  : 0,
              status: "CHECKED_OUT",
              checkoutOverride: true,
              checkoutOverrideBy: admin.id,
              checkoutOverrideAt: now,
              checkoutOverrideNote: "Marked Check-In & Check-Out by admin (0h)",
            },
            include: {
              unlocker: { select: { id: true, name: true } },
              sessions: {
                orderBy: { sessionNumber: "asc" },
                include: { corrector: { select: { id: true, name: true } } },
              },
            },
          }),
          markUserRewardDirtyOp(data.userId),
        ])
      : await prisma.$transaction([
          prisma.checkInRecord.create({
            data: {
              userId: data.userId,
              date: data.date,
              checkInAt: null,
              checkOutAt: null,
              totalMinutes: 0,
              status: "CHECKED_OUT",
              checkoutOverride: true,
              checkoutOverrideBy: admin.id,
              checkoutOverrideAt: now,
              checkoutOverrideNote: "Marked Check-In & Check-Out by admin (0h)",
            },
            include: {
              unlocker: { select: { id: true, name: true } },
              sessions: {
                orderBy: { sessionNumber: "asc" },
                include: { corrector: { select: { id: true, name: true } } },
              },
            },
          }),
          markUserRewardDirtyOp(data.userId),
        ]);

    await audit(admin.id, "CHECKIN_ADMIN_MARK_BOTH", "CheckInRecord", saved.id, {
      userId: data.userId,
      date: data.date,
      totalMinutes: saved.totalMinutes,
    });
    revalidateTag("dashboard", { expire: 0 });
    revalidateTag("checkins", { expire: 0 });

    return ok({ record: serializeAdminRecord(saved) });
  }

  if (!existing) return ok({ record: null });
  if (existing.checkInAt || existing.checkOutAt || existing.sessions.length > 0) {
    return fail("Cannot unmark a record that has scanned QR or session timestamps.", 409);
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
