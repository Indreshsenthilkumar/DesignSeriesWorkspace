import type { Metadata } from "next";
import { after } from "next/server";

import { PageHeader } from "@/components/shell/PageHeader";
import { isWorklogExtensionActive, WORKLOG_CUTOFF_MINUTES } from "@/lib/constants";
import { requirePortalModule } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { minutesSinceMidnight, toDayKey } from "@/lib/dates";
import { markSectionViewed } from "@/lib/badge-tracking";

import { WorklogClient, type WorklogRow } from "./WorklogClient";
import type { WorklogAssignedTask } from "@/components/features/WorklogTasksCard";

export const metadata: Metadata = { title: "Tasks & Worklog" };
export const dynamic = "force-dynamic";

export default async function WorklogPage({
  searchParams,
}: {
  searchParams?: Promise<{ write?: string; taskId?: string; date?: string }>;
}) {
  const user = await requirePortalModule("/worklog");
  after(async () => {
    await Promise.all([
      markSectionViewed(user.id, "worklog"),
      markSectionViewed(user.id, "tasks"),
    ]);
  });
  const today = toDayKey();
  const sp = (await searchParams) ?? {};
  const rawDate = typeof sp.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : null;
  const initialAction =
    sp.write === "1"
      ? {
          write: true,
          taskId: typeof sp.taskId === "string" && sp.taskId.trim() ? sp.taskId.trim() : null,
          date: rawDate && rawDate <= today ? rawDate : today,
        }
      : undefined;

  const [openTasks, allAssignedTasks, extensionRows, allRecentLogs] = await Promise.all([
    prisma.task.findMany({
      where: { assigneeId: user.id, status: { notIn: ["DONE"] } },
      select: { id: true, title: true },
      orderBy: { createdAt: "desc" },
    }),
    prisma.task.findMany({
      where: { assigneeId: user.id },
      orderBy: [{ dueDate: "desc" }, { createdAt: "desc" }],
      take: 100,
      select: {
        id: true,
        title: true,
        description: true,
        status: true,
        priority: true,
        dueDate: true,
        points: true,
        createdAt: true,
        author: { select: { name: true } },
        attachments: {
          orderBy: { createdAt: "asc" },
          select: { id: true, fileName: true, mimeType: true, sizeBytes: true },
        },
        worklogs: {
          orderBy: { date: "desc" },
          select: { date: true },
        },
      },
    }),
    prisma.extensionRequest.findMany({
      where: { userId: user.id, type: "WORKLOG" },
      orderBy: { date: "desc" },
      select: { date: true, status: true, reason: true, remark: true, reviewedAt: true, createdAt: true },
    }),
    prisma.worklog.findMany({
      where: { userId: user.id },
      orderBy: { date: "desc" },
      take: 120,
      include: { task: { select: { id: true, title: true } } },
    }),
  ]);

  const nowMs = Date.now();
  const normalizedExtensionRows = extensionRows.map((row) => {
    const expired = row.status === "APPROVED" && !isWorklogExtensionActive(row, nowMs);
    return {
      date: row.date,
      status: expired ? "EXPIRED" : row.status,
      reason: row.reason,
      remark: row.remark,
    };
  });
  const extensions = Object.fromEntries(normalizedExtensionRows.map((row) => [row.date, row.status]));
  const todayClosed = minutesSinceMidnight() > WORKLOG_CUTOFF_MINUTES;

  const logs: WorklogRow[] = allRecentLogs.map((log) => ({
    id: log.id,
    date: log.date,
    s1: log.s1,
    s2: log.s2,
    s3: log.s3,
    s4: log.s4,
    s5: log.s5,
    status: log.status,
    mentorRemark: log.mentorRemark,
    taskId: log.taskId,
    task: log.task,
  }));

  const assignedTasks: WorklogAssignedTask[] = allAssignedTasks.map((t) => ({
    id: t.id,
    title: t.title,
    description: t.description,
    status: t.status,
    priority: t.priority,
    dueDate: t.dueDate,
    points: t.points,
    createdAt: t.createdAt.toISOString(),
    authorName: t.author.name,
    attachments: t.attachments,
    linkedWorklogDates: t.worklogs.map((w) => w.date),
  }));

  const todayLog = logs.find((log) => log.date === today) ?? null;

  return (
    <div>
      <PageHeader title="Tasks & Worklog" />

      <WorklogClient
        logs={logs}
        tasks={openTasks}
        assignedTasks={assignedTasks}
        todayLog={todayLog}
        extensions={extensions}
        extensionRequests={normalizedExtensionRows}
        todayClosed={todayClosed}
        initialAction={initialAction}
      />
    </div>
  );
}
