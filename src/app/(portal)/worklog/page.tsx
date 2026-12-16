import type { Metadata } from "next";
import { after } from "next/server";

import { PageHeader } from "@/components/shell/PageHeader";
import { StatGrid, StatTile } from "@/components/ui/StatTile";
import { isWorklogExtensionActive, WORKLOG_CUTOFF_MINUTES } from "@/lib/constants";
import { requirePortalModule } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { minutesSinceMidnight, startOfMonth, startOfWeek, toDayKey } from "@/lib/dates";
import { markSectionViewed } from "@/lib/badge-tracking";

import { WorklogClient, type WorklogRow } from "./WorklogClient";

export const metadata: Metadata = { title: "Worklog" };
export const dynamic = "force-dynamic";

export default async function WorklogPage({
  searchParams,
}: {
  searchParams?: Promise<{ write?: string; taskId?: string; date?: string }>;
}) {
  const user = await requirePortalModule("/worklog");
  after(async () => {
    await markSectionViewed(user.id, "worklog");
  });
  const today = toDayKey();
  const weekStart = startOfWeek(today);
  const monthStart = startOfMonth(today);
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

  const [openTasks, reviewed, flaggedCount, extensionRows, allRecentLogs] = await Promise.all([
    prisma.task.findMany({
      where: { assigneeId: user.id, status: { notIn: ["DONE"] } },
      select: { id: true, title: true },
      orderBy: { createdAt: "desc" },
    }),
    prisma.worklog.count({ where: { userId: user.id, status: "REVIEWED" } }),
    prisma.worklog.count({ where: { userId: user.id, status: "FLAGGED" } }),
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

  let thisWeek = 0;
  let thisMonth = 0;
  for (const row of allRecentLogs) {
    if (row.date <= today) {
      if (row.date >= weekStart) thisWeek += 1;
      if (row.date >= monthStart) thisMonth += 1;
    }
  }
  const summary = { thisWeek, thisMonth, flagged: flaggedCount };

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

  const todayLog = logs.find((log) => log.date === today) ?? null;

  // Six working days a week (Mon–Sat), so that is the weekly target.
  const weekTarget = 6;

  return (
    <div>
      <PageHeader
        title="Worklog"
        description="A short, honest write-up of each slot. This is the record your mentor reads before a review, and the thing you will be glad to have when you write your portfolio."
      />

      {/* Desktop StatGrid */}
      <div className="hidden md:block">
        <StatGrid>
          <StatTile
            label="This week"
            value={summary.thisWeek}
            unit={`/ ${weekTarget}`}
            icon="calendar"
            tone={summary.thisWeek >= 5 ? "green" : summary.thisWeek >= 3 ? "amber" : "red"}
            caption={`Week of ${weekStart.slice(8)}${weekStart.slice(5, 7) === today.slice(5, 7) ? "" : "/" + weekStart.slice(5, 7)}`}
          />
          <StatTile
            label="This month"
            value={summary.thisMonth}
            icon="clipboard"
            tone="blue"
            caption="Logs submitted"
          />
          <StatTile
            label="Reviewed"
            value={reviewed}
            icon="check-circle"
            tone="green"
            caption="Signed off by a mentor"
          />
          <StatTile
            label="Needs revision"
            value={summary.flagged}
            icon="alert"
            tone={summary.flagged > 0 ? "red" : "slate"}
            caption={summary.flagged > 0 ? "Open them and add detail" : "Nothing flagged"}
          />
        </StatGrid>
      </div>

      {/* Mobile-Only Android-Style Compact Metric Bar */}
      <div className="md:hidden grid grid-cols-4 gap-1 rounded-2xl bg-[var(--surface-raised)] border border-[var(--line-default)] p-2.5 shadow-xs mb-4">
        <div className="flex flex-col items-center justify-center text-center">
          <span className="text-[10px] font-bold uppercase tracking-wider text-green-500 truncate w-full">This Week</span>
          <span className="text-[16px] font-extrabold text-[var(--text-strong)] tabular-nums leading-tight mt-0.5">{summary.thisWeek}<span className="text-[10px] font-semibold text-[var(--text-muted)] ml-0.5">/6</span></span>
          <span className="text-[9.5px] font-medium text-[var(--text-faint)] truncate w-full">Logs</span>
        </div>
        <div className="flex flex-col items-center justify-center text-center border-l border-[var(--line-soft)]">
          <span className="text-[10px] font-bold uppercase tracking-wider text-blue-500 truncate w-full">Month</span>
          <span className="text-[16px] font-extrabold text-[var(--text-strong)] tabular-nums leading-tight mt-0.5">{summary.thisMonth}</span>
          <span className="text-[9.5px] font-medium text-[var(--text-faint)] truncate w-full">Submitted</span>
        </div>
        <div className="flex flex-col items-center justify-center text-center border-l border-[var(--line-soft)]">
          <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-500 truncate w-full">Reviewed</span>
          <span className="text-[16px] font-extrabold text-[var(--text-strong)] tabular-nums leading-tight mt-0.5">{reviewed}</span>
          <span className="text-[9.5px] font-medium text-[var(--text-faint)] truncate w-full">Approved</span>
        </div>
        <div className="flex flex-col items-center justify-center text-center border-l border-[var(--line-soft)]">
          <span className="text-[10px] font-bold uppercase tracking-wider text-rose-500 truncate w-full">Revision</span>
          <span className="text-[16px] font-extrabold text-[var(--text-strong)] tabular-nums leading-tight mt-0.5">{summary.flagged}</span>
          <span className="text-[9.5px] font-medium text-[var(--text-faint)] truncate w-full">Flagged</span>
        </div>
      </div>

      <WorklogClient
        logs={logs}
        tasks={openTasks}
        todayLog={todayLog}
        extensions={extensions}
        extensionRequests={normalizedExtensionRows}
        todayClosed={todayClosed}
        initialAction={initialAction}
      />
    </div>
  );
}
