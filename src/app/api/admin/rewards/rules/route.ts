import { revalidatePath, revalidateTag } from "next/cache";
import { z } from "zod";
import { audit, fail, handler, ok } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { recalculateAllRewardScores } from "@/lib/rewards-engine";
import { requireRewardAdmin } from "../route";

const updateRuleSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(2).max(100).optional(),
  points: z.number().min(0).max(100).optional(),
  gracePeriodDays: z.number().int().min(0).max(31).optional(),
  isEnabled: z.boolean().optional(),
  description: z.string().max(300).optional(),
});

export const PATCH = handler(async (request: Request) => {
  let admin;
  try {
    admin = await requireRewardAdmin();
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Access denied";
    return fail(message, 403);
  }

  const { id, ...data } = updateRuleSchema.parse(await request.json());

  const cleanPoints =
    data.points !== undefined ? Math.round(data.points * 100) / 100 : undefined;

  const rule = await prisma.rewardRule.update({
    where: { id },
    data: {
      ...data,
      ...(cleanPoints !== undefined ? { points: cleanPoints } : {}),
    },
  });

  revalidateTag("reward-policy", { expire: 0 });
  revalidatePath("/rewards");
  const recalc = await recalculateAllRewardScores(admin.id);

  await audit(admin.id, "REWARD_RULE_UPDATE", "RewardRule", id, {
    code: rule.code,
    changes: { ...data, ...(cleanPoints !== undefined ? { points: cleanPoints } : {}) },
    recalculated: recalc.totalRecalculated,
  });

  return ok({ rule, totalRecalculated: recalc.totalRecalculated });
});
