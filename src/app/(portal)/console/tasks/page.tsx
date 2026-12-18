import type { Metadata } from "next";

import { PageHeader } from "@/components/shell/PageHeader";
import { LinkButton } from "@/components/ui/Button";
import { StatGrid, StatTile } from "@/components/ui/StatTile";
import { requirePermission, requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { filterOptions } from "@/lib/queries";
import { toDayKey } from "@/lib/dates";
import { markSectionViewed } from "@/lib/badge-tracking";
import { syncOverdueTasks } from "@/lib/task-sync";

import { TaskConsole, type Candidate, type ConsoleTaskRow } from "./TaskConsole";

export const metadata: Metadata = { title: "Task assignment" };
export const dynamic = "force-dynamic";

export default async function ConsoleTasksPage() {
  await requirePermission("permMentorTasks");
  const user = await requireUser();
  await markSectionViewed(user.id, "console_tasks");
  const today = toDayKey();
  await syncOverdueTasks();

  const [tasks, students, options] = await Promise.all([
    prisma.task.findMany({
      orderBy: [{ status: "asc" }, { dueDate: "asc" }, { createdAt: "desc" }],
      take: 250,
      select: {
        id: true, title: true, description: true, status: true, priority: true,
        dueDate: true, points: true, createdAt: true,
        assignee: { select: { id: true, name: true, rollNo: true, domain: true, year: true } },
        author: { select: { name: true } },
        attachments: {
          orderBy: { createdAt: "asc" },
          select: { id: true, fileName: true, mimeType: true, sizeBytes: true },
        },
        worklogs: {
          orderBy: { date: "asc" },
          take: 1,
          select: { date: true },
        },
      },
    }),
    prisma.user.findMany({
      where: { role: { in: ["STUDENT", "STUDENT_ADMIN"] }, systemStatus: "ACTIVE" },
      orderBy: { name: "asc" },
      select: { id: true, name: true, rollNo: true, domain: true, year: true },
    }),
    filterOptions(),
  ]);

  const rows: ConsoleTaskRow[] = tasks.map((task) => ({
    id: task.id,
    title: task.title,
    description: task.description,
    status: task.status,
    priority: task.priority,
    dueDate: task.dueDate,
    points: task.points,
    createdAt: task.createdAt.toISOString(),
    assignee: task.assignee,
    authorName: task.author.name,
    attachments: task.attachments,
    worklogSubmittedAt: task.worklogs[0]?.date ?? null,
  }));

  const candidates: Candidate[] = students;

  const isOverdueRow = (t: ConsoleTaskRow) =>
    Boolean(
      t.dueDate &&
        t.dueDate < today &&
        (!t.worklogSubmittedAt || t.worklogSubmittedAt > t.dueDate)
    );

  const overdue = rows.filter(isOverdueRow).length;
  const worklogLinked = rows.filter((t) => Boolean(t.worklogSubmittedAt)).length;
  const upcoming = rows.filter((t) => Boolean(t.dueDate && t.dueDate >= today && !t.worklogSubmittedAt)).length;

  return (
    <div>
      <PageHeader
        title="Task assignment"
        description="Assign sprint work to a student or cohort, edit deadlines, and track overdue tasks."
        actions={
          <LinkButton href="/api/export?table=tasks" variant="secondary" icon="download" size="sm">
            Export CSV
          </LinkButton>
        }
      />

      <StatGrid>
        <StatTile label="Total Assigned" value={rows.length} icon="target" tone="blue" caption="All assigned tasks" />
        <StatTile label="Overdue" value={overdue} icon="calendar" tone={overdue > 0 ? "red" : "green"} caption="Missed deadline without worklog" />
        <StatTile label="Worklog Linked" value={worklogLinked} icon="clipboard" tone="green" caption="Linked to a student worklog" />
        <StatTile label="Upcoming" value={upcoming} icon="clock" tone="amber" caption="Due today or later" />
      </StatGrid>

      <TaskConsole
        tasks={rows}
        students={candidates}
        options={{ domains: options.domains, years: options.years }}
      />
    </div>
  );
}
