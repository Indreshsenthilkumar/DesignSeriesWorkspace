import { NextRequest } from "next/server";
import { z } from "zod";

import { audit, fail, handler, ok } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const applyLeaveSchema = z.object({
  reason: z.string().trim().min(5, "Please provide a clear reason (at least 5 characters).").max(1000),
});

export const POST = handler(
  async (req: NextRequest, context: { params: Promise<{ id: string }> }) => {
    const user = await requireApiUser();
    const { id } = await context.params;
    const body = await req.json();
    const parsed = applyLeaveSchema.safeParse(body);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message ?? "Invalid leave request", 400);
    }

    const assignment = await prisma.activityAssignment.findUnique({
      where: { activityId_userId: { activityId: id, userId: user.id } },
      include: { activity: true },
    });
    if (!assignment) {
      return fail("You are not assigned to this activity.", 403);
    }

    if (
      assignment.activity.status === "CANCELLED" ||
      assignment.activity.status === "COMPLETED"
    ) {
      return fail("Leave cannot be applied for a completed or cancelled activity.", 400);
    }

    const existingAttendance = await prisma.activityAttendance.findUnique({
      where: { activityId_userId: { activityId: id, userId: user.id } },
    });
    if (existingAttendance?.startAt || existingAttendance?.endAt) {
      return fail("You have already recorded attendance for this activity.", 400);
    }

    const existingLeave = await prisma.activityLeave.findUnique({
      where: { activityId_userId: { activityId: id, userId: user.id } },
    });
    if (existingLeave && existingLeave.status === "APPROVED") {
      return fail("Your leave for this activity is already approved.", 400);
    }

    const leave = await prisma.activityLeave.upsert({
      where: { activityId_userId: { activityId: id, userId: user.id } },
      create: {
        activityId: id,
        userId: user.id,
        leaveType: "EVENING_CLASS_LEAVE",
        reason: parsed.data.reason,
        status: "PENDING",
      },
      update: {
        leaveType: "EVENING_CLASS_LEAVE",
        reason: parsed.data.reason,
        status: "PENDING",
        reviewedById: null,
        reviewedAt: null,
        reviewNote: "",
      },
    });

    await audit(user.id, "ACTIVITY_LEAVE_APPLIED", "ActivityLeave", leave.id, {
      activityId: id,
    });

    return ok({ leave }, 201);
  }
);

export const DELETE = handler(
  async (_req: NextRequest, context: { params: Promise<{ id: string }> }) => {
    const user = await requireApiUser();
    const { id } = await context.params;

    const existing = await prisma.activityLeave.findUnique({
      where: { activityId_userId: { activityId: id, userId: user.id } },
    });
    if (!existing) {
      return fail("No leave request found for this activity.", 404);
    }
    if (existing.status !== "PENDING") {
      return fail("Only pending leave requests can be cancelled.", 400);
    }

    const updated = await prisma.activityLeave.update({
      where: { id: existing.id },
      data: { status: "CANCELLED" },
    });

    await audit(user.id, "ACTIVITY_LEAVE_CANCELLED", "ActivityLeave", updated.id, {
      activityId: id,
    });

    return ok({ leave: updated });
  }
);
