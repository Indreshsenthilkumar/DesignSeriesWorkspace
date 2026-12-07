import { z } from "zod";

import { audit, fail, handler, ok } from "@/lib/api";
import { requireApiPermission, requireApiUser } from "@/lib/auth";
import { WORKLOG_CUTOFF_MINUTES } from "@/lib/constants";
import { prisma } from "@/lib/prisma";
import { minutesSinceMidnight, toDayKey } from "@/lib/dates";

/**
 * Extension requests — the escape hatch for the worklog lock.
 *
 * Same-day worklog closes at 8:00 PM IST. After 8:00 PM (or on past dates),
 * students request an extension for a specific date and a mentor decides.
 */

const createSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date."),
  reason: z.string().trim().min(15, "Explain what happened — at least 15 characters.").max(600),
});

export const POST = handler(async (request: Request) => {
  const user = await requireApiUser();
  const { date, reason } = createSchema.parse(await request.json());

  const today = toDayKey();
  if (date > today) return fail("You cannot request an extension for a future date.", 422);

  if (date === today && minutesSinceMidnight() <= WORKLOG_CUTOFF_MINUTES) {
    return fail("Today's worklog is still open until 8:00 PM — you can submit directly.", 422);
  }

  const daysOld = Math.round((new Date(today).getTime() - new Date(date).getTime()) / 86_400_000);
  if (daysOld > 30) {
    return fail("That date is more than a month old and can no longer be reopened.", 422);
  }

  const existingWorklog = await prisma.worklog.findUnique({
    where: { userId_date: { userId: user.id, date } },
    select: { id: true },
  });
  if (existingWorklog) {
    return fail("You already logged a worklog for that date.", 409);
  }

  const existing = await prisma.extensionRequest.findUnique({
    where: { userId_date: { userId: user.id, date } },
    select: { id: true, status: true },
  });
  if (existing) {
    if (existing.status === "REJECTED") {
      const reopened = await prisma.extensionRequest.update({
        where: { id: existing.id },
        data: { reason, status: "PENDING", remark: "", reviewedAt: null, reviewerId: null },
        select: { id: true, date: true, status: true },
      });
      await audit(user.id, "EXTENSION_REQUEST", "ExtensionRequest", reopened.id, { date, resubmitted: true });
      return ok(reopened, 201);
    }
    return fail(
      existing.status === "PENDING"
        ? "You already have a request pending for that date."
        : "Extension already approved — you can log your worklog now.",
      409
    );
  }

  const created = await prisma.extensionRequest.create({
    data: { userId: user.id, date, reason },
    select: { id: true, date: true, status: true },
  });

  await audit(user.id, "EXTENSION_REQUEST", "ExtensionRequest", created.id, { date });

  return ok(created, 201);
});

// ---------------------------------------------------------------------------

const decideSchema = z.object({
  id: z.string().min(1),
  status: z.enum(["APPROVED", "REJECTED"]),
  remark: z.string().trim().max(400).default(""),
});

export const PATCH = handler(async (request: Request) => {
  const reviewer = await requireApiPermission("permExtensionRequest");
  const { id, status, remark } = decideSchema.parse(await request.json());

  const found = await prisma.extensionRequest.findUnique({
    where: { id },
    select: { id: true, status: true, userId: true, date: true },
  });
  if (!found) return fail("That request no longer exists.", 404);
  if (found.status !== "PENDING") {
    return fail(`This request was already ${found.status.toLowerCase()}.`, 409);
  }
  if (status === "REJECTED" && remark.trim().length < 4) {
    return fail("Give the student a reason when you reject a request.", 422);
  }

  await prisma.extensionRequest.update({
    where: { id },
    data: { status, remark, reviewerId: reviewer.id, reviewedAt: new Date() },
  });

  await audit(reviewer.id, `EXTENSION_${status}`, "ExtensionRequest", id, {
    student: found.userId,
    date: found.date,
  });

  return ok({ id, status });
});
