import { z } from "zod";

import { audit, fail, handler, ok } from "@/lib/api";
import { requireApiPermission, requireApiUser } from "@/lib/auth";
import { formatLeaveWindowSummary, getBlockedHoursForDate } from "@/lib/attendance-leave";
import { can, isStaff } from "@/lib/permissions";
import { markUserRewardDirtyOp } from "@/lib/rewards-engine";
import { prisma } from "@/lib/prisma";
import { ATTENDANCE_CUTOFF_MINUTES, ATTENDANCE_HOURS } from "@/lib/constants";
import { minutesSinceMidnight, toDayKey } from "@/lib/dates";

const checkInSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date format."),
  hours: z.array(z.number().int().min(1).max(7)).min(1, "Select at least one hour."),
  reason: z.string().trim().min(4, "Please provide a reason (at least 4 characters).").max(65, "Reason cannot exceed 65 characters."),
});

/**
 * Missed OTP Attendance — Student Submission.
 *
 * Rules:
 * 1. Date must be the current calendar day (same-day submission only).
 * 2. Only ONE submission allowed per day. Records cannot be edited, appended to, or deleted once submitted.
 * 3. Row-per-Hour Storage: Each selected hour is stored as a distinct database row sharing
 *    the same student details, reason, date, and authoritative submission timestamp.
 * 4. 23:30 cutoff enforcement.
 */
export const POST = handler(async (request: Request) => {
  const user = await requireApiUser();
  const { date, hours, reason } = checkInSchema.parse(await request.json());

  const today = toDayKey();
  if (date > today) return fail("You cannot submit Missed OTP Attendance for a future date.", 422);
  if (date < today) {
    return fail(
      "Back-dated Missed OTP Attendance must be added by your mentor or an administrator.",
      422
    );
  }
  if (minutesSinceMidnight() > ATTENDANCE_CUTOFF_MINUTES) {
    return fail("Missed OTP Attendance for today closed at 4:15 PM. Delayed submissions must be added by your mentor or admin.", 422);
  }

  // Deduplicate and sort requested hours (1 to 7)
  const uniqueHours = Array.from(new Set(hours)).sort((a, b) => a - b);
  if (uniqueHours.length === 0) {
    return fail("Select at least one valid hour (1 to 7).", 422);
  }

  // Check if user has an APPROVED leave overlapping the requested hours (bypassed if manual entry by admin/staff)
  const isAdminOrStaff = isStaff(user) || can(user, "permAttendanceLogs");
  if (!isAdminOrStaff) {
    const userLeaves = await prisma.leaveRequest.findMany({
      where: {
        userId: user.id,
        status: { in: ["APPROVED", "Approved", "approved"] },
        activityId: null,
        leaveType: { not: "Activity Leave" },
      },
      select: { id: true, leaveType: true, fromDate: true, toDate: true, status: true, reason: true },
    });

    const blockedMap = getBlockedHoursForDate(date, userLeaves);
    const conflictingHours = uniqueHours.filter((h) => blockedMap.has(h));

    if (conflictingHours.length > 0) {
      const sampleLeave = blockedMap.get(conflictingHours[0])!;
      return fail(
        `Hour${conflictingHours.length > 1 ? "s" : ""} ${conflictingHours.join(", ")} overlap with your approved leave (${sampleLeave.leaveType}: ${formatLeaveWindowSummary(sampleLeave)}). Log only the hours outside your leave window.`,
        400
      );
    }
  }

  // Enforce one-submission-per-day rule
  const existingSubmissions = await prisma.attendance.findMany({
    where: { userId: user.id, date },
    select: { id: true, hour: true },
  });

  if (existingSubmissions.length > 0) {
    return fail(
      "You have already submitted Missed OTP Attendance for today. You can edit your logged hours in the attendance history section below.",
      409
    );
  }

  // Authoritative timestamp for all rows in this submission batch
  const submissionTimestamp = new Date();

  // Create Row-per-Hour records
  const recordsData = uniqueHours.map((hour) => ({
    userId: user.id,
    rollNo: user.rollNo || "",
    name: user.name || "",
    email: user.email || user.id,
    department: user.department || "",
    year: user.year || "",
    date,
    hour,
    reason: reason.trim(),
    status: "PRESENT",
    source: "SELF",
    createdAt: submissionTimestamp,
  }));

  await prisma.attendance.createMany({
    data: recordsData,
  });

  await audit(user.id, "MISSED_OTP_ATTENDANCE_SUBMIT", "Attendance", `${user.id}:${date}`, {
    hours: uniqueHours,
    hoursCount: uniqueHours.length,
    timestamp: submissionTimestamp.toISOString(),
  });

  return ok({
    date,
    recorded: uniqueHours,
    recordedHours: uniqueHours,
    totalHours: uniqueHours.length,
    timestamp: submissionTimestamp.toISOString(),
  });
});

// ---------------------------------------------------------------------------

const manualSchema = z.object({
  userId: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  hours: z.array(z.number().int().min(1).max(7)).min(1),
  status: z.enum(["PRESENT", "LATE", "EXCUSED", "ABSENT"]).default("PRESENT"),
  reason: z.string().trim().max(65).default("Added by admin"),
});

/** Manual or Self Edit entry — can edit or log hours. Students can edit their own logs. */
export const PUT = handler(async (request: Request) => {
  const caller = await requireApiUser();
  const { userId, date, hours, status, reason } = manualSchema.parse(await request.json());

  // Check authorization: A user can edit their own attendance.
  // Editing other members requires permAttendanceLogs.
  const isSelf = caller.id === userId;
  if (!isSelf && !can(caller, "permAttendanceLogs")) {
    return fail("You are not authorized to edit attendance for other users.", 403);
  }

  if (date > toDayKey()) return fail("You cannot record attendance for a future date.", 422);

  const uniqueHours = Array.from(new Set(hours)).sort((a, b) => a - b);

  // If user is editing their own attendance, ensure requested hours don't overlap an approved leave
  // Bypassed if manual entry by admin/staff
  const isAdminOrStaff = isStaff(caller) || can(caller, "permAttendanceLogs");
  if (isSelf && !isAdminOrStaff) {
    const userLeaves = await prisma.leaveRequest.findMany({
      where: {
        userId,
        status: { in: ["APPROVED", "Approved", "approved"] },
        activityId: null,
        leaveType: { not: "Activity Leave" },
      },
      select: { id: true, leaveType: true, fromDate: true, toDate: true, status: true, reason: true },
    });
    const blockedMap = getBlockedHoursForDate(date, userLeaves);
    const conflictingHours = uniqueHours.filter((h) => blockedMap.has(h));
    if (conflictingHours.length > 0) {
      const sampleLeave = blockedMap.get(conflictingHours[0])!;
      return fail(
        `Hour${conflictingHours.length > 1 ? "s" : ""} ${conflictingHours.join(", ")} overlap with your approved leave (${sampleLeave.leaveType}: ${formatLeaveWindowSummary(sampleLeave)}).`,
        400
      );
    }
  }

  const target = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true, rollNo: true, email: true, department: true, year: true, rewardPoints: true },
  });
  if (!target) return fail("User is not on the roster.", 404);

  const existingRows = await prisma.attendance.findMany({
    where: { userId, date },
    select: { id: true, hour: true, status: true, reason: true },
  });
  const editTimestamp = new Date();

  await prisma.$transaction(async (tx) => {
    await tx.attendance.deleteMany({ where: { userId, date } });
    await tx.attendance.createMany({
      data: uniqueHours.map((hour) => ({
        userId,
        rollNo: target.rollNo || "",
        email: target.email || target.id,
        name: target.name || "",
        department: target.department || "",
        year: target.year || "",
        date,
        hour,
        reason: reason.trim() || (isSelf ? "Missed OTP Attendance Log" : "Added by admin"),
        status: isSelf ? "PRESENT" : status,
        source: isSelf ? "SELF" : "ADMIN",
        markedBy: isSelf ? undefined : caller.id,
        createdAt: editTimestamp,
      })),
    });
  });

  await audit(caller.id, isSelf ? "ATTENDANCE_USER_EDIT" : "ATTENDANCE_MANUAL", "Attendance", `${userId}:${date}`, {
    userId,
    date,
    previousHours: existingRows.map((r) => r.hour).sort((a, b) => a - b),
    previousStatus: existingRows[0]?.status ?? null,
    previousReason: existingRows[0]?.reason ?? "",
    hours: uniqueHours,
    status: isSelf ? "PRESENT" : status,
    reason: reason.trim() || (isSelf ? "Missed OTP Attendance Log" : "Added by admin"),
    isSelf,
    actorRole: caller.role,
  });

  return ok({ userId, date, hours: uniqueHours, status });
});

// ---------------------------------------------------------------------------

const deleteSchema = z.object({
  userId: z.string().optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  /** Only count what would be removed. */
  preview: z.boolean().optional(),
  /** The count the admin was shown and agreed to. Required for range deletes. */
  expectedCount: z.number().int().min(0).optional(),
});

/** Keeps each audit row small enough to list comfortably. */
const DELETED_ROWS_PER_AUDIT = 200;

/**
 * Removes attendance. The removed rows are copied into the audit log in the same
 * transaction, because this table is the only place students' hours are kept.
 */
export const DELETE = handler(async (request: Request) => {
  const admin = await requireApiPermission("permAttendanceLogs");
  const { userId, date, fromDate, toDate, preview, expectedCount } = deleteSchema.parse(await request.json());

  const where: any = {};
  if (userId && userId !== "ALL") {
    where.userId = userId;
  }

  if (fromDate && toDate) {
    if (fromDate > toDate) {
      return fail("From date must be earlier than or equal to To date.", 422);
    }
    where.date = { gte: fromDate, lte: toDate };
  } else if (date) {
    where.date = date;
  } else {
    return fail("Please specify a date or from/to date range to delete.", 422);
  }

  const rows = await prisma.attendance.findMany({
    where,
    orderBy: [{ date: "asc" }, { userId: "asc" }, { hour: "asc" }],
    select: {
      id: true, userId: true, date: true, hour: true, reason: true,
      status: true, source: true, markedBy: true, createdAt: true,
    },
  });

  if (preview) {
    return ok({ count: rows.length, members: new Set(rows.map((r) => r.userId)).size });
  }

  // Clearing one member's single day is a routine correction; anything wider must be confirmed by count.
  const isSingleDay = Boolean(where.userId) && typeof where.date === "string";
  if (!isSingleDay && expectedCount !== rows.length) {
    return fail(
      `This would delete ${rows.length} record(s), which is not the number you confirmed. Nothing was deleted. Reload the page, then check and confirm again.`,
      409
    );
  }

  const entityId = `${where.userId || "ALL"}:${fromDate || date}..${toDate || date}`;
  const chunks: (typeof rows)[] = [];
  for (let i = 0; i < rows.length; i += DELETED_ROWS_PER_AUDIT) {
    chunks.push(rows.slice(i, i + DELETED_ROWS_PER_AUDIT));
  }

  const results = await prisma.$transaction([
    prisma.auditLog.createMany({
      data: chunks.map((chunk, index) => ({
        actorId: admin.id,
        action: "ATTENDANCE_DELETE",
        entity: "Attendance",
        entityId,
        meta: JSON.stringify({
          removed: rows.length,
          part: index + 1,
          parts: chunks.length,
          deletedRows: chunk,
        }),
      })),
    }),
    prisma.attendance.deleteMany({ where: { id: { in: rows.map((r) => r.id) } } }),
  ]);

  const affectedUserIds = Array.from(new Set(rows.map((r) => r.userId)));
  if (affectedUserIds.length > 0) {
    await Promise.allSettled(affectedUserIds.map((uid) => markUserRewardDirtyOp(uid)));
  }

  return ok({ removed: results[1].count });
});
