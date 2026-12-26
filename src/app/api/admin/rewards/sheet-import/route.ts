import { z } from "zod";

import { fail, handler, ok } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { requireRewardAdmin } from "../route";

const entrySchema = z.object({
  rollNo: z.string().trim().min(1),
  tabName: z.string().trim().default(""),
  cumulativePoints: z.string().trim(),
  redeemedPoints: z.string().trim(),
  balancePoints: z.string().trim(),
});

const importSchema = z.object({
  entries: z.array(entrySchema).min(1, "No valid student rows found.").max(10000),
});

export const POST = handler(async (request: Request) => {
  let admin;
  try {
    admin = await requireRewardAdmin();
  } catch (err: unknown) {
    return fail(err instanceof Error ? err.message : "Access denied", 403);
  }

  const body = importSchema.parse(await request.json());

  const byRollNo: Record<
    string,
    { tabName: string; cumulativePoints: string; redeemedPoints: string; balancePoints: string }
  > = {};

  for (const item of body.entries) {
    const key = item.rollNo.trim().toUpperCase();
    if (!key) continue;
    byRollNo[key] = {
      tabName: item.tabName.trim(),
      cumulativePoints: item.cumulativePoints || "0",
      redeemedPoints: item.redeemedPoints || "0",
      balancePoints: item.balancePoints || "0",
    };
  }

  const count = Object.keys(byRollNo).length;
  if (count === 0) {
    return fail("No valid roll numbers found in the uploaded/pasted sheet.", 422);
  }

  await prisma.auditLog.create({
    data: {
      actorId: admin.id,
      action: "REWARD_SHEET_SNAPSHOT",
      entity: "RewardSheet",
      entityId: "latest",
      meta: JSON.stringify({
        syncedAt: new Date().toISOString(),
        count,
        byRollNo,
      }),
    },
  });

  return ok({ count });
});
