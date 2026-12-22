import { NextRequest } from "next/server";
import { z } from "zod";

import { audit, fail, handler, ok } from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const reviewLeaveSchema = z.object({
  leaveId: z.string().min(1),
  status: z.enum(["APPROVED", "REJECTED"]),
  reviewNote: z.string().trim().max(500).optional().default(""),
});

export const GET = handler(async (req: NextRequest) => {
  await requireApiPermission("permCheckIn");

  if (!("activityLeave" in prisma) || !(prisma as { activityLeave?: unknown }).activityLeave) {
    return ok({ leaves: [] });
  }

  const url = new URL(req.url);
  const statusFilter = url.searchParams.get("status") ?? "";
  const activityId = url.searchParams.get("activityId") ?? "";

  const leaves = await prisma.activityLeave.findMany({
    where: {
      ...(statusFilter ? { status: statusFilter } : {}),
      ...(activityId ? { activityId } : {}),
    },
    include: {
      activity: {
        select: {
          id: true,
          title: true,
          activityType: true,
          date: true,
          startTime: true,
          endTime: true,
          status: true,
        },
      },
      user: {
        select: {
          id: true,
          name: true,
          rollNo: true,
          year: true,
          department: true,
        },
      },
      reviewedBy: {
        select: { id: true, name: true },
      },
    },
    orderBy: [{ createdAt: "desc" }],
  });

  return ok({ leaves });
});

export const PATCH = handler(async (req: NextRequest) => {
  const actor = await requireApiPermission("permCheckIn");
  const body = await req.json();
  const parsed = reviewLeaveSchema.safeParse(body);
  if (!parsed.success) {
    return fail(parsed.error.issues[0]?.message ?? "Invalid leave review payload", 400);
  }

  const existing = await prisma.activityLeave.findUnique({
    where: { id: parsed.data.leaveId },
  });
  if (!existing) return fail("Activity leave request not found.", 404);
  if (existing.status === "CANCELLED") {
    return fail("Student cancelled this leave request.", 400);
  }

  const updated = await prisma.activityLeave.update({
    where: { id: existing.id },
    data: {
      status: parsed.data.status,
      reviewedById: actor.id,
      reviewedAt: new Date(),
      reviewNote: parsed.data.reviewNote,
    },
  });

  await audit(actor.id, "ACTIVITY_LEAVE_REVIEWED", "ActivityLeave", updated.id, {
    activityId: existing.activityId,
    studentId: existing.userId,
    status: parsed.data.status,
  });

  return ok({ leave: updated });
});
