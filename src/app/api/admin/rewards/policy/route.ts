import { revalidatePath, revalidateTag } from "next/cache";
import { z } from "zod";
import { audit, fail, handler, ok } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { recalculateAllRewardScores } from "@/lib/rewards-engine";
import { requireRewardAdmin } from "../route";

const policySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(2).max(100).optional(),
  baseScore: z.number().min(1).max(100).optional(),
  maxScore: z.number().min(1).max(100).optional(),
  minScore: z.number().min(0).max(100).optional(),
  startDate: z
    .union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal(""), z.null()])
    .optional(),
  endDate: z
    .union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal(""), z.null()])
    .optional(),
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

  const { id, startDate, endDate, ...rest } = policySchema.parse(
    await request.json()
  );

  const normalizedStart =
    startDate === "" ? null : startDate !== undefined ? startDate : undefined;
  const normalizedEnd =
    endDate === "" ? null : endDate !== undefined ? endDate : undefined;

  if (normalizedStart && normalizedEnd && normalizedStart > normalizedEnd) {
    return fail("From date must be before or equal to To date.", 422);
  }

  const policy = await prisma.rewardPolicy.update({
    where: { id },
    data: {
      ...rest,
      ...(normalizedStart !== undefined ? { startDate: normalizedStart } : {}),
      ...(normalizedEnd !== undefined ? { endDate: normalizedEnd } : {}),
    },
  });

  revalidateTag("reward-policy", { expire: 0 });
  revalidatePath("/rewards");
  const recalc = await recalculateAllRewardScores(admin.id);

  await audit(admin.id, "REWARD_POLICY_UPDATE", "RewardPolicy", id, {
    changes: {
      ...rest,
      startDate: policy.startDate,
      endDate: policy.endDate,
    },
    recalculated: recalc.totalRecalculated,
  });

  return ok({ policy, totalRecalculated: recalc.totalRecalculated });
});
