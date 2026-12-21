import { z } from "zod";

import { audit, fail, handler, ok } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { PASS_CATEGORY } from "@/lib/constants";
import { can, type PermissionSubject } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { formatCourseWithLevel, hasSlotEnded } from "@/lib/ps-slot";
import { generatePassCode } from "@/lib/utils";

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const createSchema = z
  .object({
    studentId: z.string().min(1).optional(),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Select a valid slot date."),
    fromTime: z.string().regex(TIME, "Select slot start time."),
    toTime: z.string().regex(TIME, "Select slot end time."),
    courseName: z.string().trim().min(2, "Enter the course name.").max(120).optional(),
    level: z.string().trim().min(1, "Mention the course level.").max(40).optional(),
    destination: z.string().trim().min(2).max(160).optional(),
    reason: z.string().trim().max(600).optional().default(""),
    status: z.enum(["BOOKED", "COMPLETED", "NOT_COMPLETED"]).optional(),
    category: z.enum(PASS_CATEGORY).default("PS_SLOT"),
  })
  .refine((data) => Boolean(data.courseName || data.destination), {
    message: "Enter the course name with level.",
    path: ["courseName"],
  })
  .refine((data) => data.toTime > data.fromTime, {
    message: "Slot To time must be after From time.",
    path: ["toTime"],
  });

/**
 * Students book PS Slots freely (e.g. tomorrow or today) with Course Name + Level,
 * Slot Date, and Timing (From – To). Once To time ends, they update Course Status.
 */
export const POST = handler(async (request: Request) => {
  const actor = await requireApiUser();
  const data = createSchema.parse(await request.json());

  const subject = actor as PermissionSubject;
  const isStaffManager = can(subject, "permActivityApproval") || actor.role === "SUPER_ADMIN" || actor.role === "ADMIN";
  const targetUserId = data.studentId && isStaffManager ? data.studentId : actor.id;
  if (data.studentId && data.studentId !== actor.id && !isStaffManager) {
    return fail("You do not have permission to add slots for other students.", 403);
  }

  const combinedCourse = data.courseName
    ? formatCourseWithLevel(data.courseName, data.level ?? "")
    : data.destination!.trim();

  const noteText =
    data.reason?.trim() ||
    (data.level?.trim() ? `Personalized Skill · ${data.level.trim()}` : "Personalized Skill booking");

  const initialStatus = isStaffManager && data.status ? data.status : "BOOKED";

  const pass = await prisma.activityPass.create({
    data: {
      date: data.date,
      fromTime: data.fromTime,
      toTime: data.toTime,
      destination: combinedCourse,
      reason: noteText,
      category: data.category,
      userId: targetUserId,
      status: initialStatus,
      ...(initialStatus !== "BOOKED" ? { reviewerId: actor.id, reviewedAt: new Date() } : {}),
      passCode: generatePassCode(),
    },
    select: { id: true, passCode: true, status: true, destination: true },
  });

  await audit(actor.id, "PS_SLOT_CREATE", "ActivityPass", pass.id, {
    targetUserId,
    date: data.date,
    fromTime: data.fromTime,
    toTime: data.toTime,
    course: combinedCourse,
  });

  return ok(pass, 201);
});

// ---------------------------------------------------------------------------

const statusSchema = z.object({
  id: z.string().min(1),
  status: z.enum(["BOOKED", "COMPLETED", "NOT_COMPLETED", "APPROVED", "REJECTED"]).optional(),
  remark: z.string().trim().max(400).optional(),
  courseName: z.string().trim().min(2).max(120).optional(),
  level: z.string().trim().max(40).optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  fromTime: z.string().regex(TIME).optional(),
  toTime: z.string().regex(TIME).optional(),
});

/**
 * Updates course completion status (`COMPLETED` or `NOT_COMPLETED` + text note)
 * once the slot's `toTime` has ended, or allows authorized staff to edit any slot field.
 */
export const PATCH = handler(async (request: Request) => {
  const actor = await requireApiUser();
  const parsed = statusSchema.parse(await request.json());
  const { id, status, remark, courseName, level, date, fromTime, toTime } = parsed;

  const pass = await prisma.activityPass.findUnique({
    where: { id },
    select: { id: true, status: true, userId: true, date: true, fromTime: true, toTime: true, destination: true, remark: true },
  });
  if (!pass) return fail("That slot entry no longer exists.", 404);

  const subject = actor as PermissionSubject;
  const isStaffManager = can(subject, "permActivityApproval") || actor.role === "SUPER_ADMIN" || actor.role === "ADMIN";
  if (pass.userId !== actor.id && !isStaffManager) {
    return fail("You do not have permission to update this slot.", 403);
  }

  if (!isStaffManager && (!status || !remark || remark.trim().length < 2)) {
    return fail("Enter your course completion status note.", 422);
  }

  if (pass.userId === actor.id && !isStaffManager && !hasSlotEnded(pass.date, pass.toTime)) {
    return fail(`Course status opens after the slot ends at ${pass.toTime}.`, 422);
  }

  const normalizedStatus = status
    ? status === "APPROVED"
      ? "COMPLETED"
      : status === "REJECTED"
      ? "NOT_COMPLETED"
      : status
    : pass.status;

  const nextFrom = fromTime ?? pass.fromTime;
  const nextTo = toTime ?? pass.toTime;
  if (nextTo <= nextFrom) {
    return fail("Slot To time must be after From time.", 422);
  }

  const nextDestination =
    isStaffManager && courseName
      ? formatCourseWithLevel(courseName, level ?? "")
      : pass.destination;

  await prisma.activityPass.update({
    where: { id },
    data: {
      status: normalizedStatus,
      remark: remark !== undefined ? remark.trim() : pass.remark,
      ...(isStaffManager
        ? {
            destination: nextDestination,
            date: date ?? pass.date,
            fromTime: nextFrom,
            toTime: nextTo,
          }
        : {}),
      reviewerId: actor.id,
      reviewedAt: new Date(),
    },
  });

  await audit(actor.id, `PS_SLOT_${normalizedStatus}`, "ActivityPass", id, {
    student: pass.userId,
    remark: remark?.trim() ?? pass.remark,
  });

  return ok({ id, status: normalizedStatus, remark: remark?.trim() ?? pass.remark });
});

// ---------------------------------------------------------------------------

/** Owner or authorized staff can remove a slot entry. */
export const DELETE = handler(async (request: Request) => {
  const actor = await requireApiUser();
  const { id } = z.object({ id: z.string().min(1) }).parse(await request.json());

  const pass = await prisma.activityPass.findUnique({
    where: { id },
    select: { id: true, userId: true },
  });
  if (!pass) return fail("Slot entry not found.", 404);

  const subject = actor as PermissionSubject;
  const isStaffManager = can(subject, "permActivityApproval") || actor.role === "SUPER_ADMIN" || actor.role === "ADMIN";
  if (pass.userId !== actor.id && !isStaffManager) {
    return fail("That slot entry is not yours.", 403);
  }

  await prisma.activityPass.delete({ where: { id } });
  await audit(actor.id, "PS_SLOT_DELETE", "ActivityPass", id);

  return ok({ id, deleted: true });
});
