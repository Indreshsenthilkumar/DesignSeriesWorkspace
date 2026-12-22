import { NextRequest } from "next/server";
import { z } from "zod";

import { audit, fail, handler, ok } from "@/lib/api";
import { evaluateActivityMissedDeductions } from "@/lib/activities";
import { requireApiPermission } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const rewardActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("RUN_DEDUCTIONS"),
  }),
  z.object({
    action: z.literal("WAIVE"),
    transactionId: z.string().min(1),
    reason: z.string().trim().min(2).max(300).default("Waived by admin"),
  }),
]);

export const GET = handler(
  async (_req: NextRequest, context: { params: Promise<{ id: string }> }) => {
    await requireApiPermission("permCheckIn");
    const { id } = await context.params;

    const transactions = await prisma.activityRewardTransaction.findMany({
      where: { activityId: id },
      include: {
        user: {
          select: { id: true, name: true, rollNo: true, year: true, department: true },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    return ok({ transactions });
  }
);

export const POST = handler(
  async (req: NextRequest, context: { params: Promise<{ id: string }> }) => {
    const actor = await requireApiPermission("permCheckIn");
    const { id } = await context.params;
    const body = await req.json();
    const parsed = rewardActionSchema.safeParse(body);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message ?? "Invalid reward action", 400);
    }

    if (parsed.data.action === "WAIVE") {
      const txn = await prisma.activityRewardTransaction.findFirst({
        where: { id: parsed.data.transactionId, activityId: id },
      });
      if (!txn) return fail("Activity reward transaction not found.", 404);
      if (txn.status === "WAIVED") {
        return fail("Transaction is already waived.", 400);
      }

      const updated = await prisma.activityRewardTransaction.update({
        where: { id: txn.id },
        data: {
          status: "WAIVED",
          waivedById: actor.id,
          waivedAt: new Date(),
          waiveReason: parsed.data.reason,
        },
      });

      await audit(actor.id, "ACTIVITY_REWARD_WAIVED", "ActivityRewardTransaction", txn.id, {
        activityId: id,
        userId: txn.userId,
        reason: parsed.data.reason,
      });

      return ok({ transaction: updated });
    }

    const activity = await prisma.activity.findUnique({
      where: { id },
      include: {
        assignments: { select: { userId: true } },
        attendances: { select: { userId: true, startAt: true, endAt: true } },
        leaves: { select: { userId: true, status: true } },
        rewardTransactions: {
          where: { ruleCode: "ACTIVITY_MISSED" },
          select: { userId: true },
        },
      },
    });
    if (!activity) return fail("Activity not found.", 404);

    const candidates = evaluateActivityMissedDeductions({
      activity,
      assignedUserIds: activity.assignments.map((a) => a.userId),
      attendanceByUserId: new Map(activity.attendances.map((a) => [a.userId, a])),
      leaveByUserId: new Map(activity.leaves.map((l) => [l.userId, l])),
      existingTxnUserIds: new Set(activity.rewardTransactions.map((r) => r.userId)),
      now: new Date(),
    });

    if (candidates.length > 0) {
      await prisma.activityRewardTransaction.createMany({
        data: candidates.map((c) => ({
          activityId: activity.id,
          userId: c.userId,
          ruleCode: "ACTIVITY_MISSED",
          pointsDelta: c.pointsDelta,
          status: "APPLIED",
          reason: c.reason,
          createdById: actor.id,
        })),
        skipDuplicates: true,
      });
    }

    await audit(actor.id, "ACTIVITY_DEDUCTIONS_RUN", "Activity", id, {
      appliedCount: candidates.length,
    });

    return ok({ appliedCount: candidates.length, candidates });
  }
);
