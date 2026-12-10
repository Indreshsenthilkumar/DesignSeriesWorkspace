import { revalidateTag } from "next/cache";
import { z } from "zod";
import { audit, fail, handler, ok } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { recalculateAllRewardScores } from "@/lib/rewards-engine";
import { requireRewardAdmin } from "../route";

export const GET = handler(async () => {
  try {
    await requireRewardAdmin();
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Access denied";
    return fail(message, 403);
  }

  const holidays = await prisma.scheduledHoliday.findMany({
    orderBy: [{ date: "asc" }, { createdAt: "desc" }],
  });

  return ok({ holidays });
});

const createHolidaySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD").optional(),
  dates: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Each date must be YYYY-MM-DD")).optional(),
  title: z.string().trim().min(2, "Title is required").max(100),
  category: z.string().trim().default("INSTITUTIONAL"),
  description: z.string().trim().max(300).default(""),
  targetType: z.enum(["ALL", "YEAR", "DOMAIN", "USER", "CUSTOM"]).default("ALL"),
  targetYears: z.array(z.string().trim()).default([]),
  targetDomains: z.array(z.string().trim()).default([]),
  targetUserIds: z.array(z.string().trim()).default([]),
});

export const POST = handler(async (request: Request) => {
  let admin;
  try {
    admin = await requireRewardAdmin();
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Access denied";
    return fail(message, 403);
  }

  const data = createHolidaySchema.parse(await request.json());

  const dateList = Array.from(
    new Set([...(data.dates ?? []), ...(data.date ? [data.date] : [])])
  ).sort();

  if (dateList.length === 0) {
    return fail("Select at least one holiday date.", 422);
  }
  if (dateList.length > 60) {
    return fail("Cannot schedule more than 60 dates at once.", 422);
  }

  const cleanYears = Array.from(new Set(data.targetYears.filter(Boolean)));
  const cleanDomains = Array.from(new Set(data.targetDomains.filter(Boolean)));
  const cleanUsers = Array.from(new Set(data.targetUserIds.filter(Boolean)));

  const hasTargets = cleanYears.length > 0 || cleanDomains.length > 0 || cleanUsers.length > 0;
  const resolvedTargetType = !hasTargets
    ? "ALL"
    : cleanUsers.length > 0 && cleanYears.length === 0 && cleanDomains.length === 0
    ? "USER"
    : cleanYears.length > 0 && cleanDomains.length === 0 && cleanUsers.length === 0
    ? "YEAR"
    : cleanDomains.length > 0 && cleanYears.length === 0 && cleanUsers.length === 0
    ? "DOMAIN"
    : "CUSTOM";

  const targetYearsJson = JSON.stringify(cleanYears);
  const targetDomainsJson = JSON.stringify(cleanDomains);
  const targetUserIdsJson = JSON.stringify(cleanUsers);

  const createdOrUpdated = await prisma.$transaction(async (tx) => {
    const results = [];
    for (const date of dateList) {
      const existing = await tx.scheduledHoliday.findFirst({
        where: {
          date,
          targetType: resolvedTargetType,
          targetYears: targetYearsJson,
          targetDomains: targetDomainsJson,
          targetUserIds: targetUserIdsJson,
        },
      });
      if (existing) {
        results.push(
          await tx.scheduledHoliday.update({
            where: { id: existing.id },
            data: {
              title: data.title,
              category: data.category,
              description: data.description,
            },
          })
        );
      } else {
        results.push(
          await tx.scheduledHoliday.create({
            data: {
              date,
              title: data.title,
              category: data.category,
              description: data.description,
              targetType: resolvedTargetType,
              targetYears: targetYearsJson,
              targetDomains: targetDomainsJson,
              targetUserIds: targetUserIdsJson,
            },
          })
        );
      }
    }
    return results;
  });

  await audit(admin.id, "REWARD_HOLIDAY_SCHEDULED", "ScheduledHoliday", createdOrUpdated[0]?.id ?? "", {
    dates: dateList,
    title: data.title,
    targetType: resolvedTargetType,
    targetYears: cleanYears,
    targetDomains: cleanDomains,
    targetUserCount: cleanUsers.length,
  });

  revalidateTag("holidays", { expire: 0 });
  await recalculateAllRewardScores(admin.id).catch(() => {});

  return ok({ holiday: createdOrUpdated[0], holidays: createdOrUpdated });
});

const deleteHolidaySchema = z.object({
  id: z.string().min(1),
});

export const DELETE = handler(async (request: Request) => {
  let admin;
  try {
    admin = await requireRewardAdmin();
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Access denied";
    return fail(message, 403);
  }

  const { id } = deleteHolidaySchema.parse(await request.json());

  const deleted = await prisma.scheduledHoliday.delete({
    where: { id },
  });

  await audit(admin.id, "REWARD_HOLIDAY_REMOVED", "ScheduledHoliday", id, {
    date: deleted.date,
    title: deleted.title,
  });

  revalidateTag("holidays", { expire: 0 });
  await recalculateAllRewardScores(admin.id).catch(() => {});

  return ok({ deleted });
});
