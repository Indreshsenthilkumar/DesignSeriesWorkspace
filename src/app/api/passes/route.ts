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
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Select a valid slot date."),
    fromTime: z.string().regex(TIME, "Select slot start time."),
    toTime: z.string().regex(TIME, "Select slot end time."),
    courseName: z.string().trim().min(2, "Enter the course name.").max(120).optional(),
    level: z.string().trim().min(1, "Mention the course level.").max(40).optional(),
    destination: z.string().trim().min(2).max(160).optional(),
    reason: z.string().trim().max(600).optional().default(""),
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
  const user = await requireApiUser();
  const data = createSchema.parse(await request.json());

  const combinedCourse = data.courseName
    ? formatCourseWithLevel(data.courseName, data.level ?? "")
    : data.destination!.trim();

  const noteText =
    data.reason?.trim() ||
    (data.level?.trim() ? `PS Slot · ${data.level.trim()}` : "PS Slot booking");

  const pass = await prisma.activityPass.create({
    data: {
      date: data.date,
      fromTime: data.fromTime,
      toTime: data.toTime,
      destination: combinedCourse,
      reason: noteText,
      category: data.category,
      userId: user.id,
      status: "BOOKED",
      passCode: generatePassCode(),
    },
    select: { id: true, passCode: true, status: true, destination: true },
  });

  await audit(user.id, "PS_SLOT_CREATE", "ActivityPass", pass.id, {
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
  status: z.enum(["COMPLETED", "NOT_COMPLETED", "APPROVED", "REJECTED"]),
  remark: z.string().trim().min(2, "Enter your course completion status note.").max(400),
});

/**
 * Updates course completion status (`COMPLETED` or `NOT_COMPLETED` + text note)
 * once the slot's `toTime` has ended (or immediately if updated by an authorized staff member).
 */
export const PATCH = handler(async (request: Request) => {
  const actor = await requireApiUser();
  const { id, status, remark } = statusSchema.parse(await request.json());

  const pass = await prisma.activityPass.findUnique({
    where: { id },
    select: { id: true, status: true, userId: true, date: true, toTime: true },
  });
  if (!pass) return fail("That PS slot entry no longer exists.", 404);

  const subject = actor as PermissionSubject;
  const isStaffManager = can(subject, "permActivityApproval") || actor.role === "SUPER_ADMIN" || actor.role === "ADMIN";
  if (pass.userId !== actor.id && !isStaffManager) {
    return fail("You do not have permission to update this PS slot.", 403);
  }

  if (pass.userId === actor.id && !isStaffManager && !hasSlotEnded(pass.date, pass.toTime)) {
    return fail(`Course status opens after the slot ends at ${pass.toTime}.`, 422);
  }

  const normalizedStatus =
    status === "APPROVED" ? "COMPLETED" : status === "REJECTED" ? "NOT_COMPLETED" : status;

  await prisma.activityPass.update({
    where: { id },
    data: {
      status: normalizedStatus,
      remark: remark.trim(),
      reviewerId: actor.id,
      reviewedAt: new Date(),
    },
  });

  await audit(actor.id, `PS_SLOT_${normalizedStatus}`, "ActivityPass", id, {
    student: pass.userId,
    remark: remark.trim(),
  });

  return ok({ id, status: normalizedStatus, remark: remark.trim() });
});

// ---------------------------------------------------------------------------

/** Owner can remove any of their own PS slot entries. */
export const DELETE = handler(async (request: Request) => {
  const user = await requireApiUser();
  const { id } = z.object({ id: z.string().min(1) }).parse(await request.json());

  const pass = await prisma.activityPass.findUnique({
    where: { id },
    select: { id: true, userId: true },
  });
  if (!pass || pass.userId !== user.id) return fail("That PS slot entry is not yours.", 403);

  await prisma.activityPass.delete({ where: { id } });
  await audit(user.id, "PS_SLOT_DELETE", "ActivityPass", id);

  return ok({ id, deleted: true });
});
