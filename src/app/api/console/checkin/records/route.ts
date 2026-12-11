import { revalidateTag } from "next/cache";
import { z } from "zod";

import { audit, fail, handler, ok } from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { computeDurationMinutes } from "@/lib/checkin";
import { toDayKey } from "@/lib/dates";
import { prisma } from "@/lib/prisma";
import { markUserRewardDirtyOp } from "@/lib/rewards-engine";

export const GET = handler(async (request: Request) => {
  await requireApiPermission("permCheckIn");
  const { searchParams } = new URL(request.url);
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
      },
    }),
  ]);

  const byUser = new Map(records.map((r) => [r.userId, r]));

  const rows = students.map((s) => {
    const rec = byUser.get(s.id) ?? null;
    return {
      student: s,
      record: rec
        ? {
            id: rec.id,
            date: rec.date,
            checkInAt: rec.checkInAt?.toISOString() ?? null,
            checkOutAt: rec.checkOutAt?.toISOString() ?? null,
            totalMinutes: rec.totalMinutes,
            checkoutOverride: rec.checkoutOverride,
            checkoutOverrideNote: rec.checkoutOverrideNote,
            checkoutOverrideAt: rec.checkoutOverrideAt?.toISOString() ?? null,
            unlockerName: rec.unlocker?.name ?? null,
            blockedCheckoutAt: rec.blockedCheckoutAt?.toISOString() ?? null,
            rewardPenalty: rec.rewardPenalty,
            status: rec.status,
          }
        : null,
    };
  });

  return ok({ date, rows });
});

const overrideSchema = z.object({
  userId: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  allowCheckout: z.boolean(),
  note: z.string().trim().max(300).optional().default(""),
  /** Optional HH:MM (24h IST) manual check-in time when admin unlocks/grants check-in + checkout. */
  manualCheckInTime: z.string().regex(/^\d{2}:\d{2}$/).optional().or(z.literal("")),
});

export const PATCH = handler(async (request: Request) => {
  const admin = await requireApiPermission("permCheckIn");
  const data = overrideSchema.parse(await request.json());

  const student = await prisma.user.findUnique({
    where: { id: data.userId },
    select: { id: true, name: true, rollNo: true },
  });
  if (!student) return fail("Student not found.", 404);

  let manualCheckInAt: Date | undefined;
  if (data.allowCheckout && data.manualCheckInTime) {
    // Parse IST date + HH:MM -> UTC Date (+05:30 offset)
    manualCheckInAt = new Date(`${data.date}T${data.manualCheckInTime}:00+05:30`);
    if (Number.isNaN(manualCheckInAt.getTime())) {
      return fail("Invalid manual check-in time.", 400);
    }
  }

  const existing = await prisma.checkInRecord.findUnique({
    where: { userId_date: { userId: data.userId, date: data.date } },
  });

  const now = new Date();

  let record;
  if (data.allowCheckout) {
    const nextCheckInAt = manualCheckInAt ?? existing?.checkInAt ?? null;
    const nextTotal =
      nextCheckInAt && existing?.checkOutAt
        ? computeDurationMinutes(nextCheckInAt, existing.checkOutAt)
        : existing?.totalMinutes ?? null;
    const nextStatus = existing?.checkOutAt
      ? "CHECKED_OUT"
      : nextCheckInAt
      ? "CHECKED_IN"
      : "UNLOCKED";

    const [saved] = existing
      ? await prisma.$transaction([
          prisma.checkInRecord.update({
            where: { id: existing.id },
            data: {
              checkoutOverride: true,
              checkoutOverrideBy: admin.id,
              checkoutOverrideAt: now,
              checkoutOverrideNote: data.note || "Checkout unlocked by admin",
              ...(manualCheckInAt ? { checkInAt: manualCheckInAt } : {}),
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
              checkoutOverride: true,
              checkoutOverrideBy: admin.id,
              checkoutOverrideAt: now,
              checkoutOverrideNote: data.note || "Checkout unlocked by admin",
              status: nextStatus,
            },
          }),
          markUserRewardDirtyOp(data.userId),
        ]);
    record = saved;

    await audit(admin.id, "CHECKOUT_OVERRIDE_GRANT", "CheckInRecord", record.id, {
      userId: data.userId,
      date: data.date,
      manualCheckInTime: data.manualCheckInTime || null,
      note: data.note,
    });
  } else {
    if (!existing) {
      return ok({ record: null });
    }
    if (existing.checkOutAt) {
      return fail("Student already checked out for this date.", 409);
    }
    const [saved] = await prisma.$transaction([
      prisma.checkInRecord.update({
        where: { id: existing.id },
        data: {
          checkoutOverride: false,
          checkoutOverrideBy: null,
          checkoutOverrideAt: null,
          checkoutOverrideNote: "",
          status: existing.checkInAt
            ? "CHECKED_IN"
            : existing.blockedCheckoutAt
            ? "BLOCKED_CHECKOUT"
            : "PENDING",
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

  return ok({
    record: {
      ...record,
      checkInAt: record.checkInAt?.toISOString() ?? null,
      checkOutAt: record.checkOutAt?.toISOString() ?? null,
      checkoutOverrideAt: record.checkoutOverrideAt?.toISOString() ?? null,
      blockedCheckoutAt: record.blockedCheckoutAt?.toISOString() ?? null,
    },
  });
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

    return ok({
      record: {
        ...saved,
        checkInAt: saved.checkInAt?.toISOString() ?? null,
        checkOutAt: saved.checkOutAt?.toISOString() ?? null,
        checkoutOverrideAt: saved.checkoutOverrideAt?.toISOString() ?? null,
        blockedCheckoutAt: saved.blockedCheckoutAt?.toISOString() ?? null,
      },
    });
  }

  // Uncheck: only remove if it has no scanned timestamps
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
