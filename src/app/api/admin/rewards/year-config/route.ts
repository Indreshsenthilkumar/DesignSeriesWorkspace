import { revalidateTag } from "next/cache";
import { z } from "zod";
import { audit, fail, handler, ok } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { recalculateAllRewardScores } from "@/lib/rewards-engine";
import { requireRewardAdmin } from "../route";

const ruleOverrideSchema = z.object({
  points: z.number().min(0).max(100).optional(),
  isEnabled: z.boolean().optional(),
  gracePeriodDays: z.number().int().min(0).max(31).optional(),
});

const upsertYearConfigSchema = z.object({
  policyId: z.string().min(1),
  year: z.string().trim().min(1, "Select a batch year."),
  baseScore: z.number().min(1).max(100).nullable().optional(),
  startDate: z
    .union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal(""), z.null()])
    .optional(),
  endDate: z
    .union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal(""), z.null()])
    .optional(),
  rules: z.record(z.string(), ruleOverrideSchema).optional().default({}),
});

export const PUT = handler(async (request: Request) => {
  let admin;
  try {
    admin = await requireRewardAdmin();
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Access denied";
    return fail(message, 403);
  }

  const parsed = upsertYearConfigSchema.parse(await request.json());
  const normalizedStart =
    parsed.startDate === "" || parsed.startDate === undefined
      ? null
      : parsed.startDate;
  const normalizedEnd =
    parsed.endDate === "" || parsed.endDate === undefined ? null : parsed.endDate;

  if (normalizedStart && normalizedEnd && normalizedStart > normalizedEnd) {
    return fail("From date must be before or equal to To date.", 422);
  }

  const cleanRules: Record<
    string,
    { points?: number; isEnabled?: boolean; gracePeriodDays?: number }
  > = {};
  for (const [code, ov] of Object.entries(parsed.rules || {})) {
    cleanRules[code] = {
      ...(ov.points !== undefined
        ? { points: Math.round(ov.points * 100) / 100 }
        : {}),
      ...(ov.isEnabled !== undefined ? { isEnabled: Boolean(ov.isEnabled) } : {}),
      ...(ov.gracePeriodDays !== undefined
        ? { gracePeriodDays: Math.max(0, Math.round(ov.gracePeriodDays)) }
        : {}),
    };
  }

  const config = await prisma.rewardYearConfig.upsert({
    where: {
      policyId_year: {
        policyId: parsed.policyId,
        year: parsed.year,
      },
    },
    update: {
      baseScore:
        parsed.baseScore !== undefined && parsed.baseScore !== null
          ? Math.round(parsed.baseScore * 100) / 100
          : null,
      startDate: normalizedStart,
      endDate: normalizedEnd,
      rulesJson: JSON.stringify(cleanRules),
    },
    create: {
      policyId: parsed.policyId,
      year: parsed.year,
      baseScore:
        parsed.baseScore !== undefined && parsed.baseScore !== null
          ? Math.round(parsed.baseScore * 100) / 100
          : null,
      startDate: normalizedStart,
      endDate: normalizedEnd,
      rulesJson: JSON.stringify(cleanRules),
    },
  });

  revalidateTag("reward-policy", { expire: 0 });
  const recalc = await recalculateAllRewardScores(admin.id);

  await audit(admin.id, "REWARD_YEAR_CONFIG_UPDATE", "RewardYearConfig", config.id, {
    year: parsed.year,
    baseScore: config.baseScore,
    startDate: config.startDate,
    endDate: config.endDate,
    rules: cleanRules,
    recalculated: recalc.totalRecalculated,
  });

  return ok({ config, totalRecalculated: recalc.totalRecalculated });
});

const deleteSchema = z.object({
  policyId: z.string().min(1),
  year: z.string().trim().min(1),
});

export const DELETE = handler(async (request: Request) => {
  let admin;
  try {
    admin = await requireRewardAdmin();
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Access denied";
    return fail(message, 403);
  }

  const { policyId, year } = deleteSchema.parse(await request.json());

  await prisma.rewardYearConfig.deleteMany({
    where: { policyId, year },
  });

  revalidateTag("reward-policy", { expire: 0 });
  const recalc = await recalculateAllRewardScores(admin.id);

  await audit(admin.id, "REWARD_YEAR_CONFIG_RESET", "RewardYearConfig", year, {
    year,
    recalculated: recalc.totalRecalculated,
  });

  return ok({ year, totalRecalculated: recalc.totalRecalculated });
});
