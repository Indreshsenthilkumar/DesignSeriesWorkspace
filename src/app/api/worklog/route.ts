import { z } from "zod";

import { audit, fail, handler, ok } from "@/lib/api";
import { requireApiPermission, requireApiUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { REWARD_RULES, WORKLOG_CUTOFF_MINUTES } from "@/lib/constants";
import { minutesSinceMidnight, toDayKey } from "@/lib/dates";

const slot = z.string().trim().max(1200);

const schema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  s1: slot.min(10, "Slot 1 needs a real description (at least 10 characters)."),
  s2: slot.min(10, "Slot 2 needs a real description (at least 10 characters)."),
  s3: slot.min(10, "Slot 3 needs a real description (at least 10 characters)."),
  s4: slot.min(10, "Slot 4 needs a real description (at least 10 characters)."),
  s5: slot.default(""),
  taskId: z.string().nullable().optional(),
});

/**
 * Create or update a worklog. One row per student per day, so this upserts:
 * a student editing today's log simply overwrites it, which is what everyone
 * expects from a daily journal.
 */
export const POST = handler(async (request: Request) => {
  const user = await requireApiUser();
  const data = schema.parse(await request.json());

  const [existing, extension] = await Promise.all([
    prisma.worklog.findUnique({
      where: { userId_date: { userId: user.id, date: data.date } },
      select: { id: true, s1: true, s2: true, s3: true, s4: true, s5: true, status: true },
    }),
    prisma.extensionRequest.findUnique({
      where: { userId_date: { userId: user.id, date: data.date } },
      select: { status: true },
    }),
  ]);
  const isFlaggedRevision = existing?.status === "FLAGGED";
  const hasApprovedExtension = extension?.status === "APPROVED";

  const today = toDayKey();
  if (data.date > today) return fail("You cannot log work for a future date.", 422);

  // Flagged worklogs and approved extensions stay open past the 8:00 PM daily cutoff.
  if (
    data.date === today &&
    minutesSinceMidnight() > WORKLOG_CUTOFF_MINUTES &&
    !isFlaggedRevision &&
    !hasApprovedExtension
  ) {
    return fail(
      extension?.status === "PENDING"
        ? "Worklog closed at 8:00 PM and your extension request is pending approval."
        : "Worklog submission for today closed at 8:00 PM. Raise an extension request for today to reopen it.",
      422
    );
  }

  const daysOld = Math.round(
    (new Date(today).getTime() - new Date(data.date).getTime()) / 86_400_000
  );
  // Lock ANY past date unless an approved extension exists or mentor flagged it for revision.
  if (daysOld > 0 && !isFlaggedRevision && !hasApprovedExtension) {
    return fail(
      extension?.status === "PENDING"
        ? "That date is locked and your extension request is still awaiting a decision."
        : "This date is locked. Raise an extension request and your mentor can reopen it.",
      422
    );
  }

  // Only accept a task the student actually owns.
  let taskId: string | null = null;
  let linkedTask: { id: string; status: string; title: string } | null = null;
  if (data.taskId) {
    const task = await prisma.task.findFirst({
      where: { id: data.taskId, assigneeId: user.id },
      select: { id: true, status: true, title: true },
    });
    taskId = task?.id ?? null;
    linkedTask = task;
  }

  const worklog = await prisma.worklog.upsert({
    where: { userId_date: { userId: user.id, date: data.date } },
    create: {
      userId: user.id,
      rollNo: user.rollNo || "",
      email: user.email || user.id,
      name: user.name || "",
      department: user.department || "",
      year: user.year || "",
      date: data.date,
      s1: data.s1,
      s2: data.s2,
      s3: data.s3,
      s4: data.s4,
      s5: data.s5,
      taskId,
      status: "SUBMITTED",
    },
    update: {
      s1: data.s1,
      s2: data.s2,
      s3: data.s3,
      s4: data.s4,
      s5: data.s5,
      taskId,
      // Editing a reviewed log sends it back for review.
      status: "SUBMITTED",
      mentorRemark: "",
      reviewedBy: null,
      reviewedAt: null,
    },
  });

  // Automatically move the linked task to SUBMITTED when a worklog is submitted with it.
  if (linkedTask && linkedTask.status !== "DONE" && linkedTask.status !== "SUBMITTED") {
    await prisma.task.update({
      where: { id: linkedTask.id },
      data: { status: "SUBMITTED" },
    });
    await audit(user.id, "TASK_STATUS", "Task", linkedTask.id, {
      assigneeId: user.id,
      title: linkedTask.title,
      previousStatus: linkedTask.status,
      newStatus: "SUBMITTED",
      viaWorklogId: worklog.id,
    });
  }

  // Points only on first submission for that date.
  if (!existing) {
    await prisma.$transaction([
      prisma.rewardEntry.create({
        data: {
          userId: user.id,
          points: REWARD_RULES.worklogSubmitted,
          reason: `Worklog submitted for ${data.date}`,
          source: "WORKLOG",
        },
      }),
      prisma.user.update({
        where: { id: user.id },
        data: { rewardPoints: { increment: REWARD_RULES.worklogSubmitted } },
      }),
    ]);
  }

  await audit(user.id, existing ? "WORKLOG_UPDATE" : "WORKLOG_CREATE", "Worklog", worklog.id, {
    date: data.date,
    initiatedBy: "USER",
    ...(existing
      ? {
          previousValues: { s1: existing.s1, s2: existing.s2, s3: existing.s3, s4: existing.s4, s5: existing.s5, status: existing.status },
          newValues: { s1: data.s1, s2: data.s2, s3: data.s3, s4: data.s4, s5: data.s5, status: "SUBMITTED" },
        }
      : { newValues: { s1: data.s1, s2: data.s2, s3: data.s3, s4: data.s4, s5: data.s5, status: "SUBMITTED" } }),
  });

  return ok({ id: worklog.id, date: worklog.date, created: !existing, resubmitted: isFlaggedRevision });
});

// ---------------------------------------------------------------------------

const reviewSchema = z.object({
  id: z.string().min(1),
  status: z.enum(["SUBMITTED", "REVIEWED", "FLAGGED"]),
  mentorRemark: z.string().trim().max(600).default(""),
});

/** Mentor review — sets the status and attaches a remark. */
export const PATCH = handler(async (request: Request) => {
  const reviewer = await requireApiPermission("permWorklogs");
  const { id, status, mentorRemark } = reviewSchema.parse(await request.json());

  const worklog = await prisma.worklog.findUnique({
    where: { id },
    select: {
      id: true,
      userId: true,
      date: true,
      status: true,
      mentorRemark: true,
      taskId: true,
      task: { select: { id: true, title: true, status: true, assigneeId: true, points: true } },
    },
  });
  if (!worklog) return fail("That worklog no longer exists.", 404);

  await prisma.worklog.update({
    where: { id },
    data: {
      status,
      mentorRemark,
      reviewedBy: reviewer.id,
      reviewedAt: new Date(),
    },
  });

  // If the admin signs off (REVIEWED) a worklog that links a task, mark that task DONE
  // and award its points once (matching the manual task sign-off rule).
  if (status === "REVIEWED" && worklog.task && worklog.task.status !== "DONE") {
    const task = worklog.task;
    await prisma.task.update({
      where: { id: task.id },
      data: { status: "DONE", completedAt: new Date() },
    });

    if (task.assigneeId) {
      const points = task.points || REWARD_RULES.taskCompletedBase;
      await prisma.$transaction([
        prisma.rewardEntry.create({
          data: { userId: task.assigneeId, points, reason: `Task completed: ${task.title}`, source: "TASK" },
        }),
        prisma.user.update({ where: { id: task.assigneeId }, data: { rewardPoints: { increment: points } } }),
      ]);
    }

    await audit(reviewer.id, "TASK_STATUS", "Task", task.id, {
      assigneeId: task.assigneeId,
      title: task.title,
      previousStatus: task.status,
      newStatus: "DONE",
      viaWorklogReviewId: id,
      actorRole: reviewer.role,
    });
  }

  await audit(reviewer.id, "WORKLOG_REVIEW", "Worklog", id, {
    userId: worklog.userId,
    date: worklog.date,
    status,
    previousStatus: worklog.status,
    newStatus: status,
    previousRemark: worklog.mentorRemark,
    newRemark: mentorRemark,
    actorRole: reviewer.role,
  });

  return ok({ id, status });
});
