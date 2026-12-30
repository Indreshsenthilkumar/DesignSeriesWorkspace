import { randomBytes } from "crypto";
import { z } from "zod";

import {
  findOverlappingBooking,
  format12hTime,
  getBookingCategoryMeta,
  validateActivityBookingWindow,
} from "@/lib/activity-booking";
import { audit, fail, handler, ok } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { toDayKey } from "@/lib/dates";
import { can, isAdminLike } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";

const createBookingSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  fromTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  toTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  category: z.enum([
    "ACADEMICS",
    "PERSONALIZED_SKILLS",
    "CLUB_ACTIVITY",
    "EVENTS",
    "OTHERS",
  ]),
  remarks: z.string().trim().max(500).default(""),
  course: z.string().trim().max(150).default(""),
  level: z.string().trim().max(60).default(""),
});

const cancelBookingSchema = z.object({
  id: z.string().min(1),
  cancelReason: z.string().trim().max(300).default(""),
  psStatus: z.enum(["COMPLETED", "NOT_COMPLETED"]).optional(),
});

export const GET = handler(async (request: Request) => {
  const user = await requireApiUser();
  const { searchParams } = new URL(request.url);
  const scope = searchParams.get("scope")?.trim();
  const date = searchParams.get("date")?.trim();
  const from = searchParams.get("from")?.trim();
  const to = searchParams.get("to")?.trim();
  const category = searchParams.get("category")?.trim();

  if (scope === "admin") {
    if (!isAdminLike(user) && !can(user, "permCheckIn")) {
      return fail("Forbidden", 403);
    }

    const bookings = await prisma.studentActivityBooking.findMany({
      where: {
        status: "ACTIVE",
        ...(date ? { date } : from && to ? { date: { gte: from, lte: to } } : {}),
        ...(category && category !== "ALL" ? { category } : {}),
      },
      orderBy: [{ date: "desc" }, { fromTime: "asc" }, { createdAt: "desc" }],
      take: 200,
      include: {
        user: {
          select: { id: true, name: true, rollNo: true, year: true, department: true, domain: true },
        },
        cancelledBy: { select: { id: true, name: true } },
      },
    });

    return ok(
      bookings.map((b) => ({
        ...b,
        cancelledAt: b.cancelledAt ? b.cancelledAt.toISOString() : null,
        createdAt: b.createdAt.toISOString(),
        updatedAt: b.updatedAt.toISOString(),
      }))
    );
  }

  const [bookings, psPasses] = await Promise.all([
    prisma.studentActivityBooking.findMany({
      where: {
        userId: user.id,
        status: "ACTIVE",
        ...(date ? { date } : from && to ? { date: { gte: from, lte: to } } : {}),
      },
      orderBy: [{ date: "asc" }, { fromTime: "asc" }],
      take: 150,
      include: {
        cancelledBy: { select: { name: true } },
      },
    }),
    prisma.activityPass.findMany({
      where: { userId: user.id, category: "ACTIVITY" },
      orderBy: { date: "desc" },
      take: 200,
      select: { id: true, date: true, fromTime: true, toTime: true, status: true },
    }),
  ]);

  const passStatusByKey = new Map<string, string>();
  for (const p of psPasses) {
    passStatusByKey.set(`${p.date}|${p.fromTime}|${p.toTime}`, p.status);
  }

  return ok(
    bookings.map((b) => ({
      ...b,
      psStatus:
        b.category === "PERSONALIZED_SKILLS"
          ? passStatusByKey.get(`${b.date}|${b.fromTime}|${b.toTime}`) ?? "PENDING"
          : undefined,
      cancelledAt: b.cancelledAt ? b.cancelledAt.toISOString() : null,
      createdAt: b.createdAt.toISOString(),
      updatedAt: b.updatedAt.toISOString(),
    }))
  );
});

export const POST = handler(async (request: Request) => {
  const user = await requireApiUser();
  const raw = await request.json();
  const data = createBookingSchema.parse(raw);

  const today = toDayKey();
  const check = validateActivityBookingWindow({
    date: data.date,
    fromTime: data.fromTime,
    toTime: data.toTime,
    today,
    allowAnyTime: data.category === "PERSONALIZED_SKILLS",
  });
  if (!check.ok) return fail(check.error, 422);

  if (data.category === "PERSONALIZED_SKILLS" && !data.course.trim()) {
    return fail("Please select or enter a Personalized Skill course.", 422);
  }

  // Students cannot overlap their own active self-bookings on the same day
  const existingDayBookings = await prisma.studentActivityBooking.findMany({
    where: {
      userId: user.id,
      date: data.date,
      status: "ACTIVE",
    },
    select: { id: true, fromTime: true, toTime: true, status: true, title: true },
  });
  const overlap = findOverlappingBooking(existingDayBookings, data.fromTime, data.toTime);
  if (overlap) {
    return fail(
      `Overlaps with your existing booking (${format12hTime(overlap.fromTime)} – ${format12hTime(
        overlap.toTime
      )}). Students cannot book overlapping slots.`,
      409
    );
  }

  const meta = getBookingCategoryMeta(data.category);
  const title =
    data.category === "PERSONALIZED_SKILLS"
      ? data.level
        ? `${data.course} — ${data.level}`
        : data.course
      : meta.label;

  const created = await prisma.$transaction(async (tx) => {
    const booking = await tx.studentActivityBooking.create({
      data: {
        userId: user.id,
        date: data.date,
        fromTime: data.fromTime,
        toTime: data.toTime,
        category: data.category,
        title,
        remarks: data.remarks,
        course: data.course,
        level: data.level,
        status: "ACTIVE",
      },
    });

    // Sync Personalized Skills bookings to ActivityPass so History & Status Update stay connected
    if (data.category === "PERSONALIZED_SKILLS") {
      const passCode = `PS-${randomBytes(3).toString("hex").toUpperCase()}`;
      await tx.activityPass.create({
        data: {
          userId: user.id,
          date: data.date,
          fromTime: data.fromTime,
          toTime: data.toTime,
          destination: title,
          reason: data.remarks || `Personalized Skill slot: ${title}`,
          category: "ACTIVITY",
          status: "PENDING",
          passCode,
        },
      });
    }

    await tx.user.update({
      where: { id: user.id },
      data: { rewardDirty: true },
    });

    return booking;
  });

  await audit(user.id, "ACTIVITY_SELF_BOOKING", "StudentActivityBooking", created.id, {
    date: created.date,
    fromTime: created.fromTime,
    toTime: created.toTime,
    category: created.category,
    title: created.title,
  });

  return ok(
    {
      ...created,
      cancelledAt: null,
      createdAt: created.createdAt.toISOString(),
      updatedAt: created.updatedAt.toISOString(),
    },
    201
  );
});

export const PATCH = handler(async (request: Request) => {
  const actor = await requireApiUser();
  const raw = await request.json();
  const data = cancelBookingSchema.parse(raw);

  const existing = await prisma.studentActivityBooking.findUnique({
    where: { id: data.id },
    select: {
      id: true,
      userId: true,
      date: true,
      fromTime: true,
      toTime: true,
      category: true,
      title: true,
      remarks: true,
    },
  });
  if (!existing) return fail("Booked slot not found.", 404);

  // Student (or admin) updating Personalized Skill completion status from Activity Schedule
  if (data.psStatus) {
    if (existing.category !== "PERSONALIZED_SKILLS") {
      return fail("Completion status only applies to Personalized Skills bookings.", 422);
    }
    const isAdmin = isAdminLike(actor) || can(actor, "permCheckIn");
    if (existing.userId !== actor.id && !isAdmin) {
      return fail("Forbidden", 403);
    }

    const updatedPass = await prisma.activityPass.updateMany({
      where: {
        userId: existing.userId,
        date: existing.date,
        fromTime: existing.fromTime,
        toTime: existing.toTime,
        category: "ACTIVITY",
      },
      data: {
        status: data.psStatus,
        reviewerId: actor.id,
        reviewedAt: new Date(),
      },
    });

    if (updatedPass.count === 0) {
      const passCode = `PS-${randomBytes(3).toString("hex").toUpperCase()}`;
      await prisma.activityPass.create({
        data: {
          userId: existing.userId,
          date: existing.date,
          fromTime: existing.fromTime,
          toTime: existing.toTime,
          destination: existing.title,
          reason: existing.remarks || `Personalized Skill slot: ${existing.title}`,
          category: "ACTIVITY",
          status: data.psStatus,
          passCode,
          reviewerId: actor.id,
          reviewedAt: new Date(),
        },
      });
    }

    await audit(actor.id, "PS_SLOT_STATUS_UPDATE", "StudentActivityBooking", existing.id, {
      psStatus: data.psStatus,
    });

    return ok({ id: existing.id, psStatus: data.psStatus });
  }

  if (!isAdminLike(actor) && !can(actor, "permCheckIn")) {
    return fail("Only admins can cancel a booked activity slot.", 403);
  }

  await prisma.$transaction(async (tx) => {
    if (existing.category === "PERSONALIZED_SKILLS") {
      await tx.activityPass.deleteMany({
        where: {
          userId: existing.userId,
          date: existing.date,
          fromTime: existing.fromTime,
          toTime: existing.toTime,
          category: "ACTIVITY",
        },
      });
    }
    await tx.studentActivityBooking.delete({
      where: { id: existing.id },
    });
    await tx.user.update({
      where: { id: existing.userId },
      data: { rewardDirty: true },
    });
  });

  await audit(actor.id, "ACTIVITY_BOOKING_CANCEL", "StudentActivityBooking", existing.id, {
    userId: existing.userId,
    date: existing.date,
    fromTime: existing.fromTime,
    toTime: existing.toTime,
    cancelReason: data.cancelReason,
  });

  return ok({
    id: existing.id,
    deleted: true,
  });
});
