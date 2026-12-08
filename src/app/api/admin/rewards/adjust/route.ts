import { z } from "zod";
import { audit, fail, handler, ok } from "@/lib/api";
import { formatRewardPercent } from "@/lib/constants";
import { prisma } from "@/lib/prisma";
import { manuallyAdjustPoints, revokeManualAdjustment } from "@/lib/rewards-engine";
import { requireRewardAdmin } from "../route";

const adjustSchema = z.object({
  userId: z.string().min(1),
  points: z
    .number()
    .finite()
    .min(-100)
    .max(100)
    .refine((p) => Math.round(p * 100) !== 0, "Adjustment cannot be zero"),
  reason: z.string().trim().max(300).optional().default(""),
});

export const POST = handler(async (request: Request) => {
  let admin;
  try {
    admin = await requireRewardAdmin();
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Access denied";
    return fail(message, 403);
  }

  const { userId, points, reason } = adjustSchema.parse(await request.json());

  const result = await manuallyAdjustPoints({
    userId,
    points,
    reason,
    actorId: admin.id,
  });

  const cleanReason =
    reason.trim().length > 0
      ? reason.trim()
      : "Manual reward adjustment by staff";

  try {
    await prisma.notification.create({
      data: {
        title: `Reward Score ${points > 0 ? "Credit" : "Deduction"}: ${points > 0 ? "+" : ""}${formatRewardPercent(points)}`,
        body: `Your reward score was updated (${cleanReason}). Current score: ${formatRewardPercent(result.newScore)}.`,
        category: "GENERAL",
        audience: "USER",
        audienceValue: userId,
        link: "/rewards",
        authorId: admin.id,
      },
    });
  } catch {
    // Do not fail manual adjustment if notification fails
  }

  await audit(admin.id, "REWARD_MANUAL_ADJUST", "User", userId, {
    points,
    reason: cleanReason,
    previousScore: result.previousScore,
    newScore: result.newScore,
  });

  return ok(result);
});

const revokeSchema = z.object({
  transactionId: z.string().min(1),
});

export const DELETE = handler(async (request: Request) => {
  let admin;
  try {
    admin = await requireRewardAdmin();
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Access denied";
    return fail(message, 403);
  }

  const { transactionId } = revokeSchema.parse(await request.json());

  let result;
  try {
    result = await revokeManualAdjustment({
      transactionId,
      actorId: admin.id,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Could not revoke adjustment";
    return fail(message, 422);
  }

  const tx = result.revokedTransaction;

  try {
    await prisma.notification.create({
      data: {
        title: "Manual Reward Adjustment Revoked",
        body: `A manual adjustment (${tx.points > 0 ? "+" : ""}${formatRewardPercent(tx.points)} · "${tx.reason}") was revoked by staff. Updated score: ${formatRewardPercent(result.newScore)}.`,
        category: "GENERAL",
        audience: "USER",
        audienceValue: tx.userId,
        link: "/rewards",
        authorId: admin.id,
      },
    });
  } catch {
    // Do not abort revoke if notification creation fails
  }

  await audit(admin.id, "REWARD_MANUAL_REVOKE", "User", tx.userId, {
    revokedTransactionId: tx.id,
    points: tx.points,
    reason: tx.reason,
    newScore: result.newScore,
  });

  return ok(result);
});
