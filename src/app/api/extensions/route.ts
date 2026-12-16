import { z } from "zod";

import { audit, fail, handler, ok } from "@/lib/api";
import { requireApiPermission, requireApiUser } from "@/lib/auth";
import { computeDurationMinutes } from "@/lib/checkin";
import { CHECKOUT_CUTOFF_MINUTES, WORKLOG_CUTOFF_MINUTES } from "@/lib/constants";
import { minutesSinceMidnight, toDayKey } from "@/lib/dates";
import { prisma } from "@/lib/prisma";
import { markUserRewardDirtyOp } from "@/lib/rewards-engine";

/**
 * Extension requests — the escape hatch for locked worklogs (after 8:00 PM IST)
 * and missed studio check-outs (after 4:45 PM IST).
 */

const createSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date."),
  type: z.enum(["WORKLOG", "CHECKOUT"]).optional().default("WORKLOG"),
  reason: z.string().trim().min(15, "Explain what happened — at least 15 characters.").max(600),
});

export const POST = handler(async (request: Request) => {
  const user = await requireApiUser();
  const { date, type, reason } = createSchema.parse(await request.json());

  const today = toDayKey();
  if (date > today) return fail("You cannot request an extension for a future date.", 422);

  const daysOld = Math.round((new Date(today).getTime() - new Date(date).getTime()) / 86_400_000);
  if (daysOld > 30) {
    return fail("That date is more than a month old and can no longer be reopened.", 422);
  }

  if (type === "CHECKOUT") {
    if (date === today && minutesSinceMidnight() <= CHECKOUT_CUTOFF_MINUTES) {
      return fail(
        "Check-out QR is still open until 4:45 PM IST — scan the Check-Out QR directly.",
        422
      );
    }
    const existingCheckIn = await prisma.checkInRecord.findUnique({
      where: { userId_date: { userId: user.id, date } },
      select: { id: true, checkInAt: true, checkOutAt: true },
    });
    if (!existingCheckIn || !existingCheckIn.checkInAt) {
      return fail(
        "No check-in record found for that date — ask an admin to manage missing check-ins.",
        422
      );
    }
    if (existingCheckIn.checkOutAt) {
      return fail("You already checked out for that date.", 409);
    }
  } else {
    if (date !== today) {
      return fail(
        "Worklog extensions can only be requested on the same day before 12:00 AM midnight.",
        422
      );
    }
    if (minutesSinceMidnight() <= WORKLOG_CUTOFF_MINUTES) {
      return fail("Today's worklog is still open until 8:00 PM — you can submit directly.", 422);
    }

    const existingWorklog = await prisma.worklog.findUnique({
      where: { userId_date: { userId: user.id, date } },
      select: { id: true },
    });
    if (existingWorklog) {
      return fail("You already logged a worklog for that date.", 409);
    }
  }

  const existing = await prisma.extensionRequest.findUnique({
    where: { userId_date_type: { userId: user.id, date, type } },
    select: { id: true, status: true },
  });
  if (existing) {
    if (existing.status === "REJECTED") {
      const reopened = await prisma.extensionRequest.update({
        where: { id: existing.id },
        data: { reason, status: "PENDING", remark: "", reviewedAt: null, reviewerId: null },
        select: { id: true, date: true, type: true, status: true },
      });
      await audit(user.id, "EXTENSION_REQUEST", "ExtensionRequest", reopened.id, {
        date,
        type,
        resubmitted: true,
      });
      return ok(reopened, 201);
    }
    return fail(
      existing.status === "PENDING"
        ? `You already have a ${type === "CHECKOUT" ? "check-out" : "worklog"} extension request pending for that date.`
        : type === "CHECKOUT"
        ? "Check-out extension already approved for that date."
        : "Extension already approved — you can log your worklog now.",
      409
    );
  }

  const created = await prisma.extensionRequest.create({
    data: { userId: user.id, date, type, reason },
    select: { id: true, date: true, type: true, status: true },
  });

  await audit(user.id, "EXTENSION_REQUEST", "ExtensionRequest", created.id, { date, type });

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
    select: { id: true, status: true, userId: true, date: true, type: true },
  });
  if (!found) return fail("That request no longer exists.", 404);
  if (found.status !== "PENDING") {
    return fail(`This request was already ${found.status.toLowerCase()}.`, 409);
  }
  if (status === "REJECTED" && remark.trim().length < 4) {
    return fail("Give the student a reason when you reject a request.", 422);
  }

  const now = new Date();
  let markedCheckedOut = false;

  if (status === "APPROVED" && found.type === "CHECKOUT") {
    const existingCheckIn = await prisma.checkInRecord.findUnique({
      where: { userId_date: { userId: found.userId, date: found.date } },
    });

    const canMarkCheckOut = Boolean(existingCheckIn && !existingCheckIn.checkOutAt);
    const today = toDayKey();
    const checkOutAt =
      found.date === today ? now : new Date(`${found.date}T16:45:00+05:30`);
    const totalMinutes = existingCheckIn?.checkInAt
      ? computeDurationMinutes(existingCheckIn.checkInAt, checkOutAt)
      : null;

    const results = await prisma.$transaction([
      prisma.extensionRequest.updateMany({
        where: { id, status: "PENDING" },
        data: { status, remark, reviewerId: reviewer.id, reviewedAt: now },
      }),
      ...(canMarkCheckOut && existingCheckIn
        ? [
            prisma.checkInRecord.updateMany({
              where: { id: existingCheckIn.id, checkOutAt: null },
              data: {
                checkOutAt,
                totalMinutes,
                status: "CHECKED_OUT",
                checkoutViaExtension: true,
                checkoutOverrideNote: `Checked out via approved extension (${reviewer.name})`,
              },
            }),
          ]
        : []),
      markUserRewardDirtyOp(found.userId),
    ]);
    if (results[0].count === 0) {
      return fail("This request was already reviewed.", 409);
    }
    markedCheckedOut = canMarkCheckOut && Number((results[1] as { count?: number } | undefined)?.count ?? 0) > 0;
  } else if (status === "APPROVED") {
    const [updated] = await prisma.$transaction([
      prisma.extensionRequest.updateMany({
        where: { id, status: "PENDING" },
        data: { status, remark, reviewerId: reviewer.id, reviewedAt: now },
      }),
      markUserRewardDirtyOp(found.userId),
    ]);
    if (updated.count === 0) {
      return fail("This request was already reviewed.", 409);
    }
  } else {
    const updated = await prisma.extensionRequest.updateMany({
      where: { id, status: "PENDING" },
      data: { status, remark, reviewerId: reviewer.id, reviewedAt: now },
    });
    if (updated.count === 0) {
      return fail("This request was already reviewed.", 409);
    }
  }

  if (status === "APPROVED" && found.type === "CHECKOUT") {
    try {
      await prisma.notification.create({
        data: {
          title: "Check-Out Extension Approved",
          body: `Your check-out extension for ${found.date} was approved by ${reviewer.name} and your session has been marked as checked out.`,
          category: "GENERAL",
          audience: "USER",
          audienceValue: found.userId,
          link: "/checkin",
          authorId: reviewer.id,
        },
      });
    } catch {
      /* do not block extension decision on notification error */
    }
  }

  await audit(reviewer.id, `EXTENSION_${status}`, "ExtensionRequest", id, {
    student: found.userId,
    date: found.date,
    type: found.type,
    markedCheckedOut,
  });

  return ok({ id, status, type: found.type, markedCheckedOut });
});
