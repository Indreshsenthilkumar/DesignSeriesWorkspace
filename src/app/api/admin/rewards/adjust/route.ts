import { after } from "next/server";
import { z } from "zod";
import { audit, fail, handler, ok } from "@/lib/api";
import { sendUserPush } from "@/lib/push";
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

  await audit(admin.id, "REWARD_MANUAL_ADJUST", "User", userId, {
    points,
    reason: cleanReason,
    previousScore: result.previousScore,
    newScore: result.newScore,
  });

  after(async () => {
    const absPoints = Math.round(Math.abs(points) * 100) / 100;
    await sendUserPush({
      userId,
      title: points < 0 ? "Reward Points Deducted" : "Reward Points Updated",
      body:
        points < 0
          ? `Today your reward points were deducted (${absPoints}%): ${cleanReason}`
          : `+${absPoints}% reward points added: ${cleanReason}`,
      tag: `reward-adjust-${userId}-${Date.now()}`,
      url: "/rewards",
    }).catch(() => {});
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

  await audit(admin.id, "REWARD_MANUAL_REVOKE", "User", tx.userId, {
    revokedTransactionId: tx.id,
    points: tx.points,
    reason: tx.reason,
    newScore: result.newScore,
  });

  return ok(result);
});
