import { z } from "zod";

import { audit, fail, handler, ok } from "@/lib/api";
import { requireApiPermission, requireApiUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { TASK_PRIORITY, TASK_STATUS } from "@/lib/constants";
import { toDayKey } from "@/lib/dates";
import { sendUserPush } from "@/lib/push";
import { markUserRewardDirtyOp } from "@/lib/rewards-engine";

const createSchema = z.object({
  title: z.string().trim().min(4, "Give the task a clear title.").max(5000),
  description: z.string().trim().max(10000).default(""),
  /** Empty means "broadcast" — the task is created for every matching student. */
  assigneeIds: z.array(z.string()).default([]),
  domain: z.string().trim().max(120).default(""),
  year: z.string().trim().max(120).default(""),
  priority: z.enum(TASK_PRIORITY).default("MEDIUM"),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
  points: z.number().int().min(0).max(200).default(10),
});

/** Create one task, or fan it out across a cohort. */
export const POST = handler(async (request: Request) => {
  const author = await requireApiPermission("permMentorTasks");
  const data = createSchema.parse(await request.json());

  let assignees = data.assigneeIds;

  // No explicit assignees: resolve the cohort from domain/year filters.
  if (assignees.length === 0) {
    if (!data.domain && !data.year) {
      return fail("Pick at least one student, or a domain or year to broadcast to.", 422);
    }
    const cohort = await prisma.user.findMany({
      where: {
        role: { in: ["STUDENT", "STUDENT_ADMIN"] },
        systemStatus: "ACTIVE",
        ...(data.domain ? { domain: data.domain } : {}),
        ...(data.year ? { year: data.year } : {}),
      },
      select: { id: true },
    });
    assignees = cohort.map((s) => s.id);
  }

  if (assignees.length === 0) return fail("No active students match that cohort.", 422);

  const createdTasks = await prisma.$transaction(
    assignees.map((assigneeId) =>
      prisma.task.create({
        data: {
          title: data.title,
          description: data.description,
          authorId: author.id,
          assigneeId,
          domain: data.domain,
          year: data.year,
          priority: data.priority,
          status: "TODO",
          dueDate: data.dueDate,
          points: data.points,
        },
        select: { id: true },
      })
    )
  );

  await Promise.all(
    assignees.map((assigneeId) => markUserRewardDirtyOp(assigneeId))
  );

  await audit(author.id, "TASK_CREATE", "Task", createdTasks[0]?.id ?? "", {
    title: data.title,
    assigned: createdTasks.length,
  });

  const uniqueAssignees = Array.from(new Set(assignees));
  await Promise.allSettled(
    uniqueAssignees.map((assigneeId) =>
      sendUserPush({
        userId: assigneeId,
        title: "New Task Assigned",
        body: `${data.title}${data.dueDate ? ` · Due ${data.dueDate}` : ""}`,
        tag: `task-assigned-${createdTasks[0]?.id ?? "new"}`,
        url: "/worklog",
      })
    )
  );

  return ok({ created: createdTasks.length, ids: createdTasks.map((t) => t.id) }, 201);
});

// ---------------------------------------------------------------------------

const statusUpdateSchema = z.object({
  id: z.string().min(1),
  action: z.literal("status").optional(),
  status: z.enum(TASK_STATUS),
});

const editTaskSchema = z.object({
  id: z.string().min(1),
  action: z.literal("edit"),
  title: z.string().trim().min(4, "Give the task a clear title.").max(5000),
  description: z.string().trim().max(10000).default(""),
  assigneeId: z.string().min(1).nullable().optional(),
  priority: z.enum(TASK_PRIORITY).default("MEDIUM"),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
  points: z.number().int().min(0).max(200).default(10),
});

/**
 * Status change or admin edit. A student may move their own task between TODO,
 * IN_PROGRESS, BLOCKED and SUBMITTED; only a mentor/admin can mark it DONE or
 * edit assigned task details.
 */
export const PATCH = handler(async (request: Request) => {
  const user = await requireApiUser();
  const raw = (await request.json()) as Record<string, unknown>;

  if (raw?.action === "edit") {
    const isMentor = user.role === "SUPER_ADMIN" || user.permMentorTasks;
    if (!isMentor) {
      return fail("Only admins or mentors with task permission can edit assigned tasks.", 403);
    }
    const parsed = editTaskSchema.parse(raw);
    const existing = await prisma.task.findUnique({
      where: { id: parsed.id },
      select: {
        id: true,
        title: true,
        description: true,
        assigneeId: true,
        priority: true,
        dueDate: true,
        points: true,
        status: true,
      },
    });
    if (!existing) return fail("That task no longer exists.", 404);

    const today = toDayKey();
    const nextAssigneeId =
      parsed.assigneeId !== undefined ? parsed.assigneeId : existing.assigneeId;
    const shouldClearOverdue =
      existing.status === "OVERDUE" && (!parsed.dueDate || parsed.dueDate >= today);

    const ops = [
      prisma.task.update({
        where: { id: parsed.id },
        data: {
          title: parsed.title,
          description: parsed.description,
          assigneeId: nextAssigneeId,
          priority: parsed.priority,
          dueDate: parsed.dueDate,
          points: parsed.points,
          ...(shouldClearOverdue ? { status: "TODO" } : {}),
        },
        select: { id: true },
      }),
    ];
    if (existing.assigneeId) ops.push(markUserRewardDirtyOp(existing.assigneeId) as never);
    if (nextAssigneeId && nextAssigneeId !== existing.assigneeId) {
      ops.push(markUserRewardDirtyOp(nextAssigneeId) as never);
    }
    await prisma.$transaction(ops);

    await audit(user.id, "TASK_EDIT", "Task", parsed.id, {
      previousTitle: existing.title,
      newTitle: parsed.title,
      previousAssigneeId: existing.assigneeId,
      newAssigneeId: nextAssigneeId,
      previousDueDate: existing.dueDate,
      newDueDate: parsed.dueDate,
      actorRole: user.role,
    });

    if (nextAssigneeId && nextAssigneeId !== existing.assigneeId) {
      await sendUserPush({
        userId: nextAssigneeId,
        title: "New Task Assigned",
        body: `${parsed.title}${parsed.dueDate ? ` · Due ${parsed.dueDate}` : ""}`,
        tag: `task-assigned-${parsed.id}`,
        url: "/worklog",
      });
    }

    return ok({ id: parsed.id, updated: true });
  }

  const { id, status } = statusUpdateSchema.parse(raw);

  const task = await prisma.task.findUnique({
    where: { id },
    select: { id: true, assigneeId: true, status: true, points: true, title: true },
  });
  if (!task) return fail("That task no longer exists.", 404);

  const isOwner = task.assigneeId === user.id;
  const isMentor = user.role === "SUPER_ADMIN" || user.permMentorTasks;

  if (!isOwner && !isMentor) return fail("That task is not assigned to you.", 403);
  if (status === "DONE" && !isMentor) {
    return fail("Only your mentor can mark a task as done. Submit it for review instead.", 403);
  }

  const nowDone = status === "DONE";

  await prisma.task.update({
    where: { id },
    data: { status, completedAt: nowDone ? new Date() : null },
  });

  await audit(user.id, "TASK_STATUS", "Task", id, {
    assigneeId: task.assigneeId,
    title: task.title,
    status,
    previousStatus: task.status,
    newStatus: status,
    actorRole: user.role,
  });

  return ok({ id, status });
});

// ---------------------------------------------------------------------------

export const DELETE = handler(async (request: Request) => {
  const author = await requireApiPermission("permMentorTasks");
  const { id } = z.object({ id: z.string().min(1) }).parse(await request.json());

  const existing = await prisma.task.findUnique({
    where: { id },
    select: { id: true, title: true, assigneeId: true, status: true },
  });
  await prisma.task.delete({ where: { id } });
  if (existing?.assigneeId) {
    await prisma.$transaction([markUserRewardDirtyOp(existing.assigneeId)]);
  }
  await audit(author.id, "TASK_DELETE", "Task", id, {
    title: existing?.title ?? "",
    assigneeId: existing?.assigneeId ?? "",
    previousStatus: existing?.status ?? "",
    actorRole: author.role,
  });

  return ok({ deleted: id });
});
