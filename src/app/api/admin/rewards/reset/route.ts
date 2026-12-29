import { revalidatePath, revalidateTag } from "next/cache";
import { z } from "zod";

import { audit, fail, handler, ok } from "@/lib/api";
import { toDayKey } from "@/lib/dates";
import { prisma } from "@/lib/prisma";
import { ensureDefaultPolicyAndRules } from "@/lib/rewards-engine";
import { requireRewardAdmin } from "../route";

const resetSchema = z.object({
  year: z.string().trim().min(1, "Select a year or ALL."),
});

export const POST = handler(async (request: Request) => {
  let admin;
  try {
    admin = await requireRewardAdmin();
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Access denied";
    return fail(message, 403);
  }

  const { year } = resetSchema.parse(await request.json());
  const today = toDayKey();
  const policy = await ensureDefaultPolicyAndRules();

  const targetUsers = await prisma.user.findMany({
    where: {
      role: { in: ["STUDENT", "STUDENT_ADMIN"] },
      ...(year !== "ALL" ? { year } : {}),
    },
    select: { id: true, year: true },
  });

  const userIds = targetUsers.map((u) => u.id);
  const affectedYears = Array.from(
    new Set(targetUsers.map((u) => u.year).filter((y) => y && y.trim()))
  );

  const deletedCount = await prisma.$transaction(async (tx) => {
    let deletedTx = 0;
    if (userIds.length > 0) {
      const delRes = await tx.rewardTransaction.deleteMany({
        where: { userId: { in: userIds } },
      });
      deletedTx = delRes.count;

      await tx.user.updateMany({
        where: { id: { in: userIds } },
        data: {
          rewardPoints: policy.baseScore,
          rewardDirty: false,
          rewardVersion: { increment: 1 },
        },
      });
    }

    if (year === "ALL") {
      await tx.rewardPolicy.update({
        where: { id: policy.id },
        data: { startDate: today },
      });
      await tx.rewardYearConfig.updateMany({
        where: { policyId: policy.id },
        data: { startDate: today },
      });
    } else {
      const targetYearList = affectedYears.includes(year) ? affectedYears : [year];
      for (const yr of targetYearList) {
        await tx.rewardYearConfig.upsert({
          where: { policyId_year: { policyId: policy.id, year: yr } },
          create: {
            policyId: policy.id,
            year: yr,
            startDate: today,
          },
          update: {
            startDate: today,
          },
        });
      }
    }

    return deletedTx;
  });

  revalidateTag("reward-policy", { expire: 0 });
  revalidatePath("/rewards");

  await audit(admin.id, "REWARD_YEAR_RESET", "RewardPolicy", policy.id, {
    year,
    resetUsersCount: userIds.length,
    deletedTransactionsCount: deletedCount,
    baseline: policy.baseScore,
    effectiveFrom: today,
  });

  return ok({
    year,
    resetUsersCount: userIds.length,
    deletedTransactionsCount: deletedCount,
    baseline: policy.baseScore,
    effectiveFrom: today,
  });
});
