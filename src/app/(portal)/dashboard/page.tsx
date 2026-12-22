import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { CheckInPanel } from "@/components/features/CheckInPanel";
import { GreetingText } from "@/components/features/GreetingText";
import { SmartActionCenter, type SmartActionItem } from "@/components/features/SmartActionCenter";
import { Badge, StatusBadge } from "@/components/ui/Badge";
import { Button, LinkButton } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon } from "@/components/ui/Icon";
import { AnalyticsChart } from "@/components/ui/AnalyticsChart";
import { ProgressRing } from "@/components/ui/Progress";
import { StatGrid, StatTile } from "@/components/ui/StatTile";
import { PersonCell } from "@/components/ui/Avatar";
import { requireUser } from "@/lib/auth";
import {
  ATTENDANCE_CUTOFF_MINUTES,
  ATTENDANCE_HOURS,
  CHECKOUT_CUTOFF_MINUTES,
  formatRewardPercent,
} from "@/lib/constants";
import { formatDurationMinutes, formatIstTime } from "@/lib/checkin";
import {
  endOfSundayWeek,
  formatDay,
  greeting,
  isDayWithinRange,
  isSundayDayKey,
  minutesSinceMidnight,
  relativeTime,
  startOfSundayWeek,
  toDayKey,
  toDayKeyFromAny,
  weekdayShort,
} from "@/lib/dates";
import { doesHolidayApplyToUser } from "@/lib/holidays";
import { WEEKLY_LINKEDIN_TARGET } from "@/lib/linkedin";
import { getPsSlotDisplayState, splitCourseAndLevel } from "@/lib/ps-slot";
import { getCachedTodayHolidays, studentDashboard, visibleNotifications } from "@/lib/queries";
import { getPortalBadgeSnapshot } from "@/lib/badge-tracking";
import { shortYear, truncate } from "@/lib/utils";
import { can, canOpenConsole, isAdminLike, type PermissionSubject } from "@/lib/permissions";
import { consoleNavFor, firstEnabledPortalHref, isPortalModuleEnabled, type NavItem } from "@/lib/nav";
import { prisma } from "@/lib/prisma";
import { formatLeaveDateTime, matchesMentor } from "@/lib/leaves";

export const metadata: Metadata = { title: "Dashboard" };
export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const user = await requireUser();
  const subject = user as PermissionSubject;

  if (!isPortalModuleEnabled(user.portalNavDisabled, "/dashboard")) {
    const fallback = firstEnabledPortalHref(user.portalNavDisabled);
    if (fallback && fallback !== "/dashboard") redirect(fallback);
    if (canOpenConsole(subject)) redirect("/console");
    return (
      <div className="mx-auto max-w-lg py-16">
        <Card>
          <EmptyState
            icon="lock"
            tone="amber"
            title="Portal modules disabled"
            description="All My Portal sections are currently disabled for your account. Contact your programme administrator to restore access."
          />
        </Card>
      </div>
    );
  }

  // Mentors and non-student staff should not see student check-ins or attendance obligations.
  // Instead, their dashboard overview displays only the modules/access enabled for them.
  if (user.role === "MENTOR" || user.role === "ADMIN" || user.role === "SUPER_ADMIN") {
    return <MentorDashboard user={user} subject={subject} />;
  }

  return <StudentDashboard user={user} />;
}

// ---------------------------------------------------------------------------
// Mentor / Staff Dashboard Overview
// ---------------------------------------------------------------------------

async function MentorDashboard({
  user,
  subject,
}: {
  user: Awaited<ReturnType<typeof requireUser>>;
  subject: PermissionSubject;
}) {
  const today = toDayKey();
  const isGlobalAdmin = isAdminLike(subject);

  const hasLeaveRequests = can(subject, "permLeaveRequests");
  const hasTasks = can(subject, "permMentorTasks");
  const hasWorklogs = can(subject, "permWorklogs");
  const hasAttendance = can(subject, "permAttendanceLogs");
  const hasPasses = can(subject, "permActivityApproval");
  const hasUsers = can(subject, "permUserManagement");

  const enabledModules = consoleNavFor(subject).filter((item) => item.href !== "/console");

  const [
    rawLeaves,
    tasksData,
    submittedWorklogs,
    pendingPasses,
    notifications,
    attendanceTodayCount,
    studentCount,
  ] = await Promise.all([
    hasLeaveRequests
      ? prisma.leaveRequest.findMany({
        orderBy: { createdAt: "desc" },
        include: {
          user: {
            select: { id: true, name: true, rollNo: true, department: true, year: true, mentorName: true, mobile: true },
          },
          reviewer: { select: { id: true, name: true, role: true } },
        },
        take: 50,
      })
      : Promise.resolve([]),
    hasTasks
      ? Promise.all([
        prisma.task.findMany({
          where: {
            OR: [{ authorId: user.id }, { assignee: { domain: user.domain } }],
          },
          orderBy: [{ status: "asc" }, { dueDate: "asc" }, { createdAt: "desc" }],
          take: 6,
          select: {
            id: true,
            title: true,
            description: true,
            status: true,
            priority: true,
            dueDate: true,
            points: true,
            assignee: { select: { id: true, name: true, rollNo: true, domain: true } },
            author: { select: { name: true } },
          },
        }),
        prisma.task.count({
          where: {
            OR: [{ authorId: user.id }, { assignee: { domain: user.domain } }],
            status: { notIn: ["DONE"] },
          },
        }),
        prisma.task.count({
          where: {
            OR: [{ authorId: user.id }, { assignee: { domain: user.domain } }],
            status: "SUBMITTED",
          },
        }),
      ])
      : Promise.resolve([[], 0, 0] as const),
    hasWorklogs
      ? Promise.all([
        prisma.worklog.findMany({
          where: { status: "SUBMITTED" },
          orderBy: { date: "desc" },
          take: 5,
          select: {
            id: true,
            date: true,
            s1: true,
            user: { select: { id: true, name: true, rollNo: true, domain: true } },
          },
        }),
        prisma.worklog.count({ where: { status: "SUBMITTED" } }),
        prisma.worklog.count({ where: { status: "FLAGGED" } }),
      ])
      : Promise.resolve([[], 0, 0] as const),
    hasPasses
      ? Promise.all([
        prisma.activityPass.findMany({
          where: { status: { not: "CANCELLED" } },
          orderBy: [{ date: "desc" }, { createdAt: "desc" }],
          take: 5,
          select: {
            id: true,
            date: true,
            fromTime: true,
            toTime: true,
            destination: true,
            status: true,
            createdAt: true,
            user: { select: { id: true, name: true, rollNo: true } },
          },
        }),
        prisma.activityPass.count({ where: { status: { not: "CANCELLED" } } }),
      ])
      : Promise.resolve([[], 0] as const),
    visibleNotifications(user),
    hasAttendance
      ? prisma.attendance.count({ where: { date: today } })
      : Promise.resolve(0),
    hasUsers
      ? prisma.user.count({
        where: { role: { in: ["STUDENT", "STUDENT_ADMIN"] }, systemStatus: "ACTIVE" },
      })
      : Promise.resolve(0),
  ]);

  const menteeLeaves = isGlobalAdmin
    ? rawLeaves
    : rawLeaves.filter((l) => matchesMentor(l.user?.mentorName, user.name));

  const pendingLeaves = menteeLeaves.filter((l) => l.status === "PENDING");
  const approvedLeaves = menteeLeaves.filter((l) => l.status === "APPROVED");

  const [recentTasks, openTasksCount, submittedTasksCount] = tasksData;
  const [recentWorklogs, submittedWorklogsCount, flaggedWorklogsCount] = submittedWorklogs;
  const [recentPasses, pendingPassesCount] = pendingPasses;

  return (
    <div className="flex flex-col gap-4 sm:gap-5">
      {/* ------------------------------------------------------------------ */}
      {/* Mentor Hero                                                        */}
      {/* ------------------------------------------------------------------ */}
      <Card padded={false} thread className="animate-rise">
        <div className="flex flex-col gap-5 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div className="min-w-0">
            <p className="text-[12px] font-semibold uppercase tracking-[0.12em]" style={{ color: "var(--text-faint)" }}>
              {formatDay(today, "long")}
            </p>
            <h1 className="mt-1.5 text-[24px] font-bold leading-tight sm:text-[28px]" style={{ letterSpacing: "-0.032em" }}>
              <GreetingText initialGreeting={greeting()} />, {user.name.split(" ")[0]}
              <span style={{ color: "var(--color-brand-amber)" }}>.</span>
            </h1>
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              <Badge tone="amber">{user.role === "MENTOR" ? "Mentor" : user.role === "SUPER_ADMIN" ? "Super Admin" : "Admin"}</Badge>
              {user.domain ? <Badge tone="blue">{user.domain}</Badge> : null}
              {user.rollNo ? <Badge tone="slate">{user.rollNo}</Badge> : null}
              <Badge tone="green">{enabledModules.length} console module{enabledModules.length === 1 ? "" : "s"} enabled</Badge>
            </div>
          </div>

          {/* Quick status chips for mentor obligations */}
          <div className="grid grid-cols-2 sm:flex shrink-0 items-center gap-2.5 sm:gap-3">
            {hasLeaveRequests ? (
              <OverviewChip
                done={pendingLeaves.length === 0}
                label="Leaves"
                detail={pendingLeaves.length > 0 ? `${pendingLeaves.length} pending` : "All clear"}
                href="/console/leaves"
                icon="calendar"
              />
            ) : null}
            {hasTasks ? (
              <OverviewChip
                done={openTasksCount === 0}
                label="Tasks"
                detail={openTasksCount > 0 ? `${openTasksCount} active` : "0 active"}
                href="/console/tasks"
                icon="target"
              />
            ) : null}
            {hasWorklogs ? (
              <OverviewChip
                done={submittedWorklogsCount === 0}
                label="Worklogs"
                detail={submittedWorklogsCount > 0 ? `${submittedWorklogsCount} to review` : "All clear"}
                href="/console/worklogs"
                icon="clipboard"
              />
            ) : null}
            {hasPasses ? (
              <OverviewChip
                done={pendingPassesCount === 0}
                label="Personalized Skills"
                detail={pendingPassesCount > 0 ? `${pendingPassesCount} pending` : "All clear"}
                href="/console/personalized-skills"
                icon="skill-head"
              />
            ) : null}
          </div>
        </div>

        {user.mustChangePassword ? (
          <div
            data-accent="amber"
            className="flex flex-wrap items-center gap-3 border-t px-5 py-3 sm:px-6"
            style={{ background: "var(--tone-soft)", borderColor: "var(--line-soft)" }}
          >
            <Icon name="lock" className="h-4 w-4 shrink-0" style={{ color: "var(--tone)" }} />
            <p className="min-w-0 flex-1 text-[12.5px] font-medium" style={{ color: "var(--tone)" }}>
              You are still on the default issued password. Set your own password to secure your mentor account.
            </p>
            <LinkButton href="/profile#security" size="sm" variant="secondary">
              Change password
            </LinkButton>
          </div>
        ) : null}
      </Card>

      {/* ------------------------------------------------------------------ */}
      {/* Stat Tiles: ONLY for enabled admin console features                 */}
      {/* ------------------------------------------------------------------ */}
      <div className="hidden md:block">
        <StatGrid>
          {hasLeaveRequests ? (
            <StatTile
              label="Leave Requests"
              value={pendingLeaves.length}
              unit="pending"
              icon="calendar"
              tone={pendingLeaves.length > 0 ? "amber" : "green"}
              caption={
                pendingLeaves.length > 0
                  ? `${pendingLeaves.length} awaiting review · ${menteeLeaves.length} total`
                  : `${approvedLeaves.length} approved · ${menteeLeaves.length} total`
              }
              href="/console/leaves"
            />
          ) : null}

          {hasTasks ? (
            <StatTile
              label="Active Tasks"
              value={openTasksCount}
              unit="open"
              icon="target"
              tone={submittedTasksCount > 0 ? "amber" : "blue"}
              caption={
                submittedTasksCount > 0
                  ? `${submittedTasksCount} awaiting sign-off`
                  : "Sprint tasks in your domain"
              }
              href="/console/tasks"
            />
          ) : null}

          {hasWorklogs ? (
            <StatTile
              label="Worklogs to Review"
              value={submittedWorklogsCount}
              unit="submitted"
              icon="clipboard"
              tone={submittedWorklogsCount > 0 ? "amber" : "slate"}
              caption={
                flaggedWorklogsCount > 0
                  ? `${flaggedWorklogsCount} flagged for revision`
                  : "Daily student submissions"
              }
              href="/console/worklogs"
            />
          ) : null}

          {hasPasses ? (
            <StatTile
              label="Personalized Skills"
              value={pendingPassesCount}
              unit="pending"
              icon="skill-head"
              tone={pendingPassesCount > 0 ? "amber" : "slate"}
              caption={pendingPassesCount > 0 ? "Students awaiting approval" : "Queue is clear"}
              href="/console/personalized-skills"
            />
          ) : null}

          {hasAttendance ? (
            <StatTile
              label="Today's Attendance"
              value={attendanceTodayCount}
              unit="logged"
              icon="check-circle"
              tone="green"
              caption="Missed OTP attendance records"
              href="/console/attendance"
            />
          ) : null}

          {hasUsers ? (
            <StatTile
              label="Cohort Students"
              value={studentCount}
              icon="users"
              tone="slate"
              caption="Active student accounts"
              href="/console/people"
            />
          ) : null}

          {enabledModules.length === 0 ? (
            <StatTile
              label="Console Access"
              value="None"
              icon="alert"
              tone="slate"
              caption="No console permissions assigned"
            />
          ) : null}
        </StatGrid>
      </div>

      {/* Mobile-Only Compact Glance Bar for Mentors */}
      <div className="md:hidden grid grid-cols-3 gap-1 rounded-2xl bg-[var(--surface-raised)] border border-[var(--line-default)] p-2.5 shadow-xs">
        {hasLeaveRequests ? (
          <Link href="/console/leaves" prefetch={false} className="flex flex-col items-center justify-center text-center">
            <span className="text-[10px] font-bold uppercase tracking-wider text-amber-500 truncate w-full">Leaves</span>
            <span className="text-[16px] font-extrabold text-[var(--text-strong)] tabular-nums leading-tight mt-0.5">{pendingLeaves.length}</span>
            <span className="text-[9.5px] font-medium text-[var(--text-faint)] truncate w-full">Pending</span>
          </Link>
        ) : null}
        {hasTasks ? (
          <Link href="/console/tasks" prefetch={false} className="flex flex-col items-center justify-center text-center border-l border-[var(--line-soft)]">
            <span className="text-[10px] font-bold uppercase tracking-wider text-blue-500 truncate w-full">Tasks</span>
            <span className="text-[16px] font-extrabold text-[var(--text-strong)] tabular-nums leading-tight mt-0.5">{openTasksCount}</span>
            <span className="text-[9.5px] font-medium text-[var(--text-faint)] truncate w-full">{submittedTasksCount} to sign</span>
          </Link>
        ) : null}
        {hasWorklogs ? (
          <Link href="/console/worklogs" prefetch={false} className="flex flex-col items-center justify-center text-center border-l border-[var(--line-soft)]">
            <span className="text-[10px] font-bold uppercase tracking-wider text-green-500 truncate w-full">Worklogs</span>
            <span className="text-[16px] font-extrabold text-[var(--text-strong)] tabular-nums leading-tight mt-0.5">{submittedWorklogsCount}</span>
            <span className="text-[9.5px] font-medium text-[var(--text-faint)] truncate w-full">Review</span>
          </Link>
        ) : null}
      </div>

      {/* ------------------------------------------------------------------ */}
      {/* Main Grid: Active Queues for Enabled Features + Navigation Hub     */}
      {/* ------------------------------------------------------------------ */}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] sm:gap-5">
        <div className="flex min-w-0 flex-col gap-4 sm:gap-5">
          {/* Leave Requests Queue (if enabled) */}
          {hasLeaveRequests ? (
            <Card className="animate-rise">
              <CardHeader
                icon="calendar"
                title="Student Leave Requests"
                subtitle="Requests submitted by your assigned students."
                action={
                  <LinkButton href="/console/leaves" size="sm" variant="ghost" iconRight="chevron-right">
                    Open console
                  </LinkButton>
                }
              />
              {pendingLeaves.length === 0 ? (
                <EmptyState
                  compact
                  tone="green"
                  icon="check-circle"
                  title="No pending leave requests"
                  description="All leave and OnDuty requests from your mentees have been decided."
                  action={
                    <LinkButton href="/console/leaves" size="sm" variant="secondary">
                      View all leaves ({menteeLeaves.length})
                    </LinkButton>
                  }
                />
              ) : (
                <ul className="flex flex-col gap-2">
                  {pendingLeaves.slice(0, 5).map((leave) => (
                    <li key={leave.id}>
                      <Link
                        href="/console/leaves"
                        prefetch={false}
                        className="inset-panel flex flex-col gap-2 p-3 transition-colors hover:border-[var(--accent)]"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <PersonCell
                            name={leave.name}
                            seed={leave.userId}
                            meta={`${leave.rollNo} · ${leave.department}${leave.year ? ` (${leave.year})` : ""}`}
                            size={32}
                          />
                          <Badge tone="blue">{leave.leaveType}</Badge>
                        </div>
                        <div
                          className="flex flex-wrap items-center justify-between gap-2 border-t pt-2 text-[12px]"
                          style={{ borderColor: "var(--line-soft)" }}
                        >
                          <span style={{ color: "var(--text-muted)" }}>
                            {formatLeaveDateTime(leave.fromDate)} – {formatLeaveDateTime(leave.toDate)}
                            {leave.duration ? ` · ${leave.duration}` : ""}
                          </span>
                          <span className="truncate max-w-[260px] font-medium" style={{ color: "var(--text-strong)" }}>
                            {leave.reason}
                          </span>
                          <StatusBadge status={leave.status} />
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          ) : null}

          {/* Tasks Queue (if enabled) */}
          {hasTasks ? (
            <Card className="animate-rise">
              <CardHeader
                icon="target"
                title="Sprint Deliverables & Tasks"
                subtitle="Tasks assigned to mentees in your domain."
                action={
                  <LinkButton href="/console/tasks" size="sm" variant="ghost" iconRight="chevron-right">
                    Manage tasks
                  </LinkButton>
                }
              />
              {recentTasks.length === 0 ? (
                <EmptyState
                  compact
                  tone="blue"
                  icon="target"
                  title="No active sprint tasks"
                  description="Create and assign sprint work to students in the task console."
                  action={
                    <LinkButton href="/console/tasks" size="sm" variant="secondary" icon="plus">
                      Create task
                    </LinkButton>
                  }
                />
              ) : (
                <ul className="flex flex-col gap-2">
                  {recentTasks.map((task) => (
                    <li key={task.id}>
                      <Link
                        href="/console/tasks"
                        prefetch={false}
                        className="inset-panel flex items-center gap-3 p-3 transition-colors hover:border-[var(--accent)]"
                      >
                        <span
                          data-accent={
                            task.priority === "CRITICAL" ? "red" : task.priority === "HIGH" ? "amber" : "blue"
                          }
                          className="h-8 w-[3px] shrink-0 rounded-full"
                          style={{ background: "var(--tone)" }}
                        />
                        <div className="min-w-0 flex-1">
                          <span className="block truncate text-[13px] font-semibold" style={{ color: "var(--text-strong)" }}>
                            {task.title}
                          </span>
                          <span className="block text-[11.5px]" style={{ color: "var(--text-muted)" }}>
                            {task.assignee ? `${task.assignee.name} (${task.assignee.rollNo})` : "Unassigned"}
                            {task.dueDate ? ` · Due ${formatDay(task.dueDate, "short")}` : ""}
                          </span>
                        </div>
                        <StatusBadge status={task.status} />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          ) : null}

          {/* Worklogs Queue (if enabled) */}
          {hasWorklogs ? (
            <Card className="animate-rise">
              <CardHeader
                icon="clipboard"
                title="Student Worklogs"
                subtitle="Recent student submissions requiring mentor review."
                action={
                  <LinkButton href="/console/worklogs" size="sm" variant="ghost" iconRight="chevron-right">
                    Review all
                  </LinkButton>
                }
              />
              {recentWorklogs.length === 0 ? (
                <EmptyState
                  compact
                  tone="green"
                  icon="check-circle"
                  title="No worklogs to review"
                  description="All submitted student worklogs have been reviewed."
                />
              ) : (
                <ul className="flex flex-col gap-2">
                  {recentWorklogs.map((log) => (
                    <li key={log.id}>
                      <Link
                        href="/console/worklogs"
                        prefetch={false}
                        className="inset-panel flex items-center justify-between gap-3 p-3 transition-colors hover:border-[var(--accent)]"
                      >
                        <PersonCell
                          name={log.user.name}
                          seed={log.user.id}
                          meta={`${log.user.rollNo} · ${formatDay(log.date, "short")}`}
                          size={32}
                        />
                        <span className="truncate max-w-[280px] text-[12px]" style={{ color: "var(--text-muted)" }}>
                          {truncate(log.s1, 60)}
                        </span>
                        <Badge tone="amber">Submitted</Badge>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          ) : null}

          {/* PS Slots (if enabled) */}
          {hasPasses ? (
            <Card className="animate-rise">
              <CardHeader
                icon="skill-head"
                title="Personalized Skills"
                subtitle="Recent student PS course slots."
                action={
                  <LinkButton href="/console/personalized-skills" size="sm" variant="ghost" iconRight="chevron-right">
                    View all
                  </LinkButton>
                }
              />
              {recentPasses.length === 0 ? (
                <EmptyState
                  compact
                  tone="green"
                  icon="check-circle"
                  title="No recent PS slots"
                  description="Student PS slot entries will appear here once booked."
                />
              ) : (
                <ul className="flex flex-col gap-2">
                  {recentPasses.map((pass) => (
                    <li key={pass.id}>
                      <Link
                        href="/console/personalized-skills"
                        prefetch={false}
                        className="inset-panel flex items-center justify-between gap-3 p-3 transition-colors hover:border-[var(--accent)]"
                      >
                        <PersonCell
                          name={pass.user.name}
                          seed={pass.user.id}
                          meta={`${pass.user.rollNo} · ${formatDay(pass.date, "short")}`}
                          size={32}
                        />
                        <div className="text-right">
                          <span className="block text-[12.5px] font-semibold" style={{ color: "var(--text-strong)" }}>
                            {pass.destination}
                          </span>
                          <span className="block text-[11px]" style={{ color: "var(--text-muted)" }}>
                            {pass.fromTime}–{pass.toTime}
                          </span>
                        </div>
                        <Badge tone={pass.status === "COMPLETED" ? "green" : pass.status === "NOT_COMPLETED" ? "red" : "blue"}>
                          {pass.status === "COMPLETED" ? "Completed" : pass.status === "NOT_COMPLETED" ? "Not Completed" : "Scheduled"}
                        </Badge>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          ) : null}

          {/* Empty state if mentor has no queue-based permissions */}
          {enabledModules.length === 0 ? (
            <Card className="animate-rise">
              <EmptyState
                icon="lock"
                title="No Admin Console Modules Enabled"
                description="Your account is assigned the Mentor role, but no console management permissions are currently active. Please contact an administrator to enable access to Leave Requests, Task Management, or Worklogs."
              />
            </Card>
          ) : null}
        </div>

        {/* ---------------------------------------------------------------- */}
        {/* Side Column: Enabled Admin Access Hub + Announcements             */}
        {/* ---------------------------------------------------------------- */}
        <div className="flex min-w-0 flex-col gap-4 sm:gap-5">
          {/* Enabled Console Access Modules List */}
          <Card className="animate-rise">
            <CardHeader
              icon="sparkle"
              title="Enabled Admin Access"
              subtitle="Management console features active for you."
            />
            {enabledModules.length === 0 ? (
              <p className="p-3 text-[12.5px]" style={{ color: "var(--text-muted)" }}>
                No console modules currently assigned.
              </p>
            ) : (
              <div className="flex flex-col gap-2">
                {enabledModules.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    prefetch={false}
                    className="inset-panel flex items-center justify-between gap-3 p-3 transition-colors hover:border-[var(--accent)]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className="grid h-8 w-8 shrink-0 place-items-center rounded-[9px]"
                        style={{ background: "var(--accent-soft)", color: "var(--accent)" }}
                      >
                        <Icon name={item.icon} className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <span className="block truncate text-[13px] font-semibold" style={{ color: "var(--text-strong)" }}>
                          {item.label}
                        </span>
                        <span className="block truncate text-[11px]" style={{ color: "var(--text-muted)" }}>
                          {item.description}
                        </span>
                      </div>
                    </div>
                    <Icon name="chevron-right" className="h-4 w-4 shrink-0" style={{ color: "var(--text-faint)" }} />
                  </Link>
                ))}
              </div>
            )}
          </Card>

          {/* Announcements */}
          <Card className="animate-rise">
            <CardHeader
              icon="bell"
              title="Announcements"
              subtitle={notifications.length > 0 ? "Latest notices" : "You are up to date."}
              action={
                <LinkButton href="/announcements" size="sm" variant="ghost" iconRight="chevron-right">
                  All
                </LinkButton>
              }
            />
            {notifications.length === 0 ? (
              <EmptyState compact icon="bell" title="No announcements yet" />
            ) : (
              <ul className="flex flex-col gap-2.5">
                {notifications.slice(0, 4).map((item) => (
                  <li key={item.id}>
                    <Link href="/announcements" prefetch={false} className="block rounded-[10px] p-2 -m-2 transition-colors hover:bg-[var(--surface-inset)]">
                      <span className="flex items-center gap-2">
                        {!item.read ? (
                          <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: "var(--color-brand-blue)" }} />
                        ) : null}
                        <span
                          className="truncate text-[13px] font-semibold"
                          style={{ color: "var(--text-strong)", opacity: item.read ? 0.75 : 1 }}
                        >
                          {item.title}
                        </span>
                      </span>
                      <span className="mt-1 block text-[12px] leading-snug" style={{ color: "var(--text-muted)" }}>
                        {truncate(item.body, 96)}
                      </span>
                      <span className="mt-1.5 block text-[10.5px] font-medium" style={{ color: "var(--text-faint)" }}>
                        {relativeTime(item.createdAt)} · {item.read ? "Read" : "Unread"}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {/* Quick Actions for Mentor */}
          <MentorQuickLinks enabledModules={enabledModules} />
        </div>
      </div>
    </div>
  );
}

function OverviewChip({
  done,
  label,
  detail,
  href,
  icon,
}: {
  done: boolean;
  label: string;
  detail: string;
  href: string;
  icon: "calendar" | "target" | "clipboard" | "ticket" | "check" | "skill-head";
}) {
  return (
    <Link
      href={href}
      prefetch={false}
      data-accent={done ? "green" : "amber"}
      className="flex flex-col items-center gap-1.5 rounded-[13px] border px-4 py-3 transition-transform hover:-translate-y-0.5"
      style={{ borderColor: "var(--tone)", background: "var(--tone-soft)" }}
    >
      <span
        className={
          done
            ? "grid h-8 w-8 place-items-center rounded-full"
            : "grid h-8 w-8 place-items-center rounded-full animate-pulse-ring"
        }
        style={{ background: "var(--tone)", color: "#fff" }}
      >
        <Icon name={done ? "check" : icon} className="h-[17px] w-[17px]" />
      </span>
      <span className="text-[11px] font-bold uppercase tracking-[0.07em]" style={{ color: "var(--tone)" }}>
        {label}
      </span>
      <span className="text-[10.5px] font-medium tabular-nums" style={{ color: "var(--text-muted)" }}>
        {detail}
      </span>
    </Link>
  );
}

function MentorQuickLinks({ enabledModules }: { enabledModules: NavItem[] }) {
  if (enabledModules.length === 0) return null;

  const tones: ("blue" | "amber" | "green" | "red")[] = ["blue", "amber", "green", "red"];

  return (
    <Card className="animate-rise">
      <CardHeader icon="sparkle" title="Quick actions" />
      <div className="grid grid-cols-2 gap-2">
        {enabledModules.slice(0, 4).map((mod, idx) => {
          const tone = tones[idx % tones.length];
          return (
            <Link
              key={mod.href}
              href={mod.href}
              prefetch={false}
              data-accent={tone}
              className="inset-panel flex flex-col gap-2 p-3 transition-colors hover:border-[var(--tone)]"
            >
              <span
                className="grid h-8 w-8 place-items-center rounded-[9px]"
                style={{ background: "var(--tone-soft)", color: "var(--tone)" }}
              >
                <Icon name={mod.icon} className="h-[17px] w-[17px]" />
              </span>
              <span className="text-[12.5px] font-semibold leading-snug" style={{ color: "var(--text-strong)" }}>
                {mod.label}
              </span>
            </Link>
          );
        })}
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Student Dashboard (Students and Student+ Admins)
// ---------------------------------------------------------------------------

async function StudentDashboard({
  user,
}: {
  user: Awaited<ReturnType<typeof requireUser>>;
}) {
  const today = toDayKey();
  const weekSun = startOfSundayWeek(today);
  const weekSat = endOfSundayWeek(today);
  const twoDaysAgo = new Date(Date.now() - 48 * 3600 * 1000);
  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 3600 * 1000);
  const defaultThreshold = user.lastLoginAt ? new Date(user.lastLoginAt) : user.createdAt;

  const [
    data,
    userApprovedLeaves,
    todayCheckIn,
    todayHolidays,
    extensionRows,
    recentDeductions,
    thisWeekLinkedinCount,
    badgeSnap,
    recentTickets,
  ] = await Promise.all([
    studentDashboard(user),
    prisma.leaveRequest.findMany({
      where: {
        userId: user.id,
        status: { in: ["APPROVED", "Approved", "approved"] },
      },
      orderBy: [{ reviewedAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
      take: 50,
      select: {
        id: true,
        leaveType: true,
        fromDate: true,
        toDate: true,
        status: true,
        reason: true,
        duration: true,
        reviewedAt: true,
      },
    }),
    prisma.checkInRecord.findUnique({
      where: { userId_date: { userId: user.id, date: today } },
      select: {
        checkInAt: true,
        checkOutAt: true,
        totalMinutes: true,
        checkoutOverride: true,
        status: true,
      },
    }),
    getCachedTodayHolidays(today),
    prisma.extensionRequest.findMany({
      where: {
        userId: user.id,
        status: "APPROVED",
      },
      orderBy: { reviewedAt: "desc" },
      take: 15,
      select: { id: true, date: true, type: true, status: true, reviewedAt: true },
    }),
    prisma.rewardTransaction.findMany({
      where: {
        userId: user.id,
        points: { lt: 0 },
        createdAt: { gte: sevenDaysAgo },
      },
      orderBy: { createdAt: "desc" },
      take: 3,
      select: { id: true, category: true, points: true, reason: true, createdAt: true },
    }),
    prisma.linkedinPost.count({
      where: {
        userId: user.id,
        postedOn: { gte: weekSun, lte: weekSat },
        reviewStatus: { not: "FLAGGED" },
      },
    }),
    getPortalBadgeSnapshot(user.id, defaultThreshold.getTime()),
    prisma.supportTicket.findMany({
      where: { userId: user.id, status: { not: "CLOSED" } },
      orderBy: { updatedAt: "desc" },
      take: 5,
      select: {
        id: true,
        ticketNumber: true,
        subject: true,
        messages: {
          where: { isInternalNote: false },
          orderBy: { createdAt: "desc" },
          take: 1,
          select: { senderId: true, senderName: true, senderRole: true, message: true, createdAt: true },
        },
      },
    }),
  ]);
  const activePassesAll = data.activePassesAll;
  const approvedExtensions = extensionRows
    .filter((e) => e.status === "APPROVED")
    .slice(0, 10);
  const flaggedLinkedinCount = badgeSnap.flaggedLinkedinPosts;

  // Reuse recent worklogs fetched in studentDashboard(); only hit DB for extension dates older than that window.
  const worklogExtDates = approvedExtensions
    .filter((e) => (e.type || "WORKLOG") === "WORKLOG")
    .map((e) => e.date);
  const recentWorklogDates = new Set(data.worklog.recent.map((w) => w.date));
  const nonFlaggedRecent = data.worklog.recent.filter((w) => w.status !== "FLAGGED");
  const oldestRecentDate =
    nonFlaggedRecent.length >= 30
      ? nonFlaggedRecent[nonFlaggedRecent.length - 1]?.date ?? ""
      : "";
  const olderExtDatesToCheck = oldestRecentDate
    ? worklogExtDates.filter((d) => d < oldestRecentDate && !recentWorklogDates.has(d))
    : [];
  const existingOlderExtWorklogs =
    olderExtDatesToCheck.length > 0
      ? await prisma.worklog.findMany({
        where: { userId: user.id, date: { in: olderExtDatesToCheck } },
        select: { date: true },
      })
      : [];
  const loggedExtWorklogDates = new Set([
    ...worklogExtDates.filter((d) => recentWorklogDates.has(d)),
    ...existingOlderExtWorklogs.map((w) => w.date),
  ]);

  const todayActiveLeave =
    userApprovedLeaves.find((l) => isDayWithinRange(today, l.fromDate, l.toDate)) || null;
  const todayIsHolidayOrSunday =
    isSundayDayKey(today) ||
    todayHolidays.some((h) => doesHolidayApplyToUser(h, user));

  const nowMins = minutesSinceMidnight();
  const closed = nowMins > ATTENDANCE_CUTOFF_MINUTES;
  const attendanceDelta =
    data.attendance.previousRate > 0
      ? data.attendance.rate - data.attendance.previousRate
      : null;

  const worklogDone = Boolean(data.worklog.todayLog);
  const attendanceDone = data.attendance.todayHours.length >= ATTENDANCE_HOURS.length;

  const showCheckIn = isPortalModuleEnabled(user.portalNavDisabled, "/checkin");
  const showAttendance = isPortalModuleEnabled(user.portalNavDisabled, "/attendance");
  const showWorklog = isPortalModuleEnabled(user.portalNavDisabled, "/worklog");
  const showRewards = isPortalModuleEnabled(user.portalNavDisabled, "/rewards");
  const showLeaderboard = isPortalModuleEnabled(user.portalNavDisabled, "/leaderboard");
  const showTasks = isPortalModuleEnabled(user.portalNavDisabled, "/tasks");
  const showLeaves = isPortalModuleEnabled(user.portalNavDisabled, "/leaves");
  const showAnnouncements = isPortalModuleEnabled(user.portalNavDisabled, "/announcements");
  const showPasses = isPortalModuleEnabled(user.portalNavDisabled, "/personalized-skill");
  const showLinkedin = isPortalModuleEnabled(user.portalNavDisabled, "/linkedin");
  const showSupport = isPortalModuleEnabled(user.portalNavDisabled, "/support");
  const rewardsStatHref = showRewards ? "/rewards" : showLeaderboard ? "/leaderboard" : undefined;

  const isCheckedInActive =
    todayCheckIn?.status === "CHECKED_IN" ||
    Boolean(todayCheckIn?.checkInAt && !todayCheckIn?.checkOutAt);
  const checkInDone =
    !isCheckedInActive &&
    Boolean(
      todayCheckIn?.status === "CHECKED_OUT" ||
        (todayCheckIn?.checkInAt && todayCheckIn?.checkOutAt)
    );
  const checkInDetail = isCheckedInActive
    ? todayCheckIn?.totalMinutes && todayCheckIn.totalMinutes > 0
      ? `${formatDurationMinutes(todayCheckIn.totalMinutes)} · Active`
      : `In ${formatIstTime(todayCheckIn?.checkInAt)}`
    : checkInDone
      ? `${formatDurationMinutes(todayCheckIn?.totalMinutes ?? 0)} · Out`
      : todayCheckIn?.checkoutOverride
        ? "Unlocked"
        : "Open Check-In";

  // ── Smart Action Center reminders & status updates ────────────────────────
  const smartActionItems: SmartActionItem[] = [];

  if ("activityAssignment" in prisma && (prisma as { activityAssignment?: unknown }).activityAssignment) {
    const activeAssignments = await prisma.activityAssignment.findMany({
      where: {
        userId: user.id,
        activity: {
          date: today,
          status: { in: ["SCHEDULED", "ACTIVE"] },
        },
      },
      include: {
        activity: {
          include: {
            attendances: { where: { userId: user.id } },
            leaves: { where: { userId: user.id } },
          },
        },
      },
    });
    for (const assign of activeAssignments) {
      const act = assign.activity;
      const att = act.attendances[0];
      const lv = act.leaves[0];
      if (lv?.status === "APPROVED" || (att?.startAt && att?.endAt)) continue;
      const actStartMs = new Date(`${act.date}T${act.startTime}:00+05:30`).getTime();
      const actEndMs = new Date(`${act.date}T${act.endTime}:00+05:30`).getTime();
      const nowMs = Date.now();
      if (!Number.isNaN(actEndMs) && nowMs > actEndMs + (act.endOtpGraceMinutes ?? 15) * 60000) {
        continue;
      }
      const isLiveNow =
        act.status === "ACTIVE" ||
        (!Number.isNaN(actStartMs) && nowMs >= actStartMs && nowMs <= actEndMs);
      smartActionItems.push({
        id: `action-activity-${act.id}`,
        group: "ACTION",
        categoryLabel: isLiveNow ? "Live Activity" : "Upcoming Activity",
        title: isLiveNow ? `Active: ${act.title}` : `Upcoming: ${act.title}`,
        subtitle: `${act.date} · ${act.startTime}–${act.endTime} IST${
          act.location ? ` · ${act.location}` : ""
        }`,
        ctaLabel: att?.startAt ? "End Activity" : "Open Activities",
        href: "/checkin?tab=activities",
        tone: isLiveNow ? "blue" : "amber",
        icon: "qr",
      });
    }
  }

  // 1. Check-In reminder (non-holiday/non-leave days)
  if (showCheckIn && !todayIsHolidayOrSunday && !todayActiveLeave && !todayCheckIn?.checkInAt && todayCheckIn?.status !== "CHECKED_OUT") {
    smartActionItems.push({
      id: "action-checkin",
      group: "ACTION",
      categoryLabel: "Check-In",
      title: "Check-In Pending",
      subtitle: "Remember to scan the Check-In QR code when arriving.",
      ctaLabel: "Open Check-In",
      href: "/checkin",
      tone: "amber",
      icon: "qr",
    });
  }

  // 2. Check-Out reminder (active open session)
  const hasOpenToday = Boolean(
    todayCheckIn &&
      (todayCheckIn.status === "CHECKED_IN" ||
        (todayCheckIn.checkInAt && !todayCheckIn.checkOutAt))
  );
  if (showCheckIn && hasOpenToday && todayCheckIn) {
    const afterCutoff = nowMins > CHECKOUT_CUTOFF_MINUTES && !todayCheckIn.checkoutOverride;
    if (!afterCutoff) {
      smartActionItems.push({
        id: "action-checkout",
        group: "ACTION",
        categoryLabel: "Check-Out",
        title: "Active Session Open",
        subtitle: "You are currently checked in. Scan Check-Out QR before 4:30 PM IST.",
        ctaLabel: "Open Check-Out",
        href: "/checkin",
        tone: "blue",
        icon: "qr",
      });
    } else {
      smartActionItems.push({
        id: "action-checkout-cutoff",
        group: "ACTION",
        categoryLabel: "Check-Out Closed",
        title: "Missed 4:30 PM Check-Out",
        subtitle: "Daily Check-Out closed at 4:30 PM IST. An open session remains incomplete.",
        ctaLabel: "View Sessions",
        href: "/checkin",
        tone: "red",
        icon: "alert",
      });
    }
  }

  // 3. Worklog reminder — shown ONLY after 3:00 PM IST (15 * 60 = 900 mins)
  if (
    showWorklog &&
    nowMins >= 15 * 60 &&
    !todayIsHolidayOrSunday &&
    !todayActiveLeave &&
    !worklogDone
  ) {
    smartActionItems.push({
      id: "action-worklog-after-3pm",
      group: "ACTION",
      categoryLabel: "Worklog Reminder",
      title: "You haven't logged your worklog today",
      subtitle: "Log today's worklog before the 8:00 PM IST daily lock.",
      ctaLabel: "Write Worklog",
      href: "/worklog?write=1",
      tone: "amber",
      icon: "clipboard",
      badgeText: "Due today",
    });
  }

  // 4. PS Slot ended -> update completion status reminder
  if (showPasses) {
    const awaitStatusSlots = activePassesAll.filter(
      (p) => getPsSlotDisplayState(p.status, p.date, p.toTime) === "AWAITING_STATUS"
    );
    if (awaitStatusSlots.length > 0) {
      const slot = awaitStatusSlots[0];
      const { courseName } = splitCourseAndLevel(slot.destination);
      smartActionItems.push({
        id: `action-ps-status-${slot.id}`,
        group: "ACTION",
        categoryLabel: "Personalized Skill Update",
        title: "Update Personalized Skill Completion Status",
        subtitle: `${courseName} (${formatDay(slot.date, "short")} · ${slot.fromTime} – ${slot.toTime}) ended — mark Completed or Not Completed.`,
        ctaLabel: "Update Status",
        href: "/personalized-skill",
        tone: "amber",
        icon: "ticket",
        badgeText: awaitStatusSlots.length > 1 ? `${awaitStatusSlots.length} slots` : undefined,
      });
    }

    // 5. Active / Upcoming PS Slot reminder (with fromTime -> toTime)
    const scheduledSlots = activePassesAll.filter(
      (p) => getPsSlotDisplayState(p.status, p.date, p.toTime) === "SCHEDULED"
    );
    if (scheduledSlots.length > 0) {
      const nextSlot = scheduledSlots[0];
      smartActionItems.push({
        id: `action-ps-upcoming-${nextSlot.id}`,
        group: "ACTION",
        categoryLabel: "Personalized Skill",
        title: `Personalized Skill ${nextSlot.date === today ? "Today" : formatDay(nextSlot.date, "medium")}`,
        subtitle: `${nextSlot.destination} · ${nextSlot.fromTime} to ${nextSlot.toTime}`,
        ctaLabel: "View Slot",
        href: "/personalized-skill",
        tone: "blue",
        icon: "ticket",
      });
    }
  }

  // 6. Admin-assigned open tasks
  if (showTasks && data.tasks.length > 0) {
    const firstTask = data.tasks[0];
    smartActionItems.push({
      id: "action-assigned-tasks",
      group: "ACTION",
      categoryLabel: "Assigned Task",
      title:
        data.openTaskCount === 1
          ? firstTask.title
          : `${data.openTaskCount} Assigned Tasks Pending`,
      subtitle:
        data.openTaskCount === 1
          ? firstTask.dueDate
            ? `Due ${formatDay(firstTask.dueDate, "medium")} · Priority: ${firstTask.priority}`
            : `Assigned by mentor · Priority: ${firstTask.priority}`
          : `Latest: ${firstTask.title}${firstTask.dueDate ? ` (Due ${formatDay(firstTask.dueDate, "short")})` : ""}`,
      ctaLabel: "Open Tasks",
      href: "/tasks",
      tone: firstTask.priority === "CRITICAL" ? "red" : "blue",
      icon: "target",
      badgeText: data.openTaskCount > 1 ? `${data.openTaskCount} open` : undefined,
    });
  }

  // 7. LinkedIn weekly target or flagged revision reminder
  if (showLinkedin) {
    if (flaggedLinkedinCount > 0) {
      smartActionItems.push({
        id: "action-linkedin-flagged",
        group: "ACTION",
        categoryLabel: "LinkedIn Tracker",
        title: `LinkedIn Post Flagged (${flaggedLinkedinCount})`,
        subtitle: "A mentor requested revisions on your LinkedIn submission. Edit and resubmit.",
        ctaLabel: "Fix & Resubmit",
        href: "/linkedin",
        tone: "red",
        icon: "linkedin",
        badgeText: "Revision",
      });
    } else if (thisWeekLinkedinCount < WEEKLY_LINKEDIN_TARGET) {
      smartActionItems.push({
        id: "action-linkedin-weekly",
        group: "ACTION",
        categoryLabel: "LinkedIn Tracker",
        title: `LinkedIn Target (${thisWeekLinkedinCount}/${WEEKLY_LINKEDIN_TARGET} this week)`,
        subtitle: "Submit your weekly build-in-public LinkedIn post before Saturday.",
        ctaLabel: "Submit Post",
        href: "/linkedin",
        tone: "blue",
        icon: "linkedin",
      });
    }
  }

  // 8. Admin Reply on Support Ticket
  if (showSupport) {
    const repliedTicket = recentTickets.find((t) => {
      const latest = t.messages[0];
      return latest && latest.senderId !== user.id && latest.senderRole !== "STUDENT";
    });
    if (repliedTicket) {
      const msg = repliedTicket.messages[0];
      smartActionItems.push({
        id: `update-ticket-${repliedTicket.id}`,
        group: "UPDATE",
        categoryLabel: "Support Reply",
        title: `Reply on Ticket #${repliedTicket.ticketNumber}`,
        subtitle: `"${truncate(msg.message, 80)}"`,
        ctaLabel: "Open Ticket",
        href: "/support",
        tone: "blue",
        icon: "message",
      });
    }
  }

  // 9. Approved Leave Update
  if (showLeaves) {
    const recentLeave = userApprovedLeaves.find(
      (l) =>
        toDayKeyFromAny(l.toDate) >= today ||
        (l.reviewedAt && l.reviewedAt >= twoDaysAgo)
    );
    if (recentLeave) {
      const fDay = toDayKeyFromAny(recentLeave.fromDate);
      const tDay = toDayKeyFromAny(recentLeave.toDate);
      smartActionItems.push({
        id: `update-leave-${recentLeave.id}`,
        group: "UPDATE",
        categoryLabel: "Leave Approved",
        title: `${recentLeave.leaveType} Approved`,
        subtitle: `${formatDay(fDay, "medium")}${tDay !== fDay ? ` – ${formatDay(tDay, "medium")}` : ""} · ${recentLeave.duration || "Approved"}`,
        ctaLabel: "View Leave",
        href: "/leaves",
        tone: "green",
        icon: "check-circle",
      });
    }
  }

  // 10. Approved Extension Update (unlogged Worklog ext OR recent Check-Out ext)
  const pendingUnloggedWorklogExt = showWorklog
    ? approvedExtensions.find(
      (e) => (e.type || "WORKLOG") === "WORKLOG" && !loggedExtWorklogDates.has(e.date)
    )
    : undefined;
  if (pendingUnloggedWorklogExt) {
    smartActionItems.push({
      id: `update-ext-wl-${pendingUnloggedWorklogExt.id}`,
      group: "ACTION",
      categoryLabel: "Extension Approved",
      title: `Worklog Reopened (${formatDay(pendingUnloggedWorklogExt.date, "medium")})`,
      subtitle: "Your worklog extension was granted. Submit your worklog now.",
      ctaLabel: "Submit Worklog",
      href: `/worklog?write=1&date=${pendingUnloggedWorklogExt.date}`,
      tone: "green",
      icon: "clipboard",
    });
  }

  // 11. Reward Points Deduction Notice
  if (showRewards && recentDeductions.length > 0) {
    const latestDed = recentDeductions[0];
    smartActionItems.push({
      id: `update-reward-${latestDed.id}`,
      group: "UPDATE",
      categoryLabel: "Reward Deduction",
      title: `Reward Points Deducted (${formatRewardPercent(latestDed.points)})`,
      subtitle: latestDed.reason,
      ctaLabel: "View Ledger",
      href: "/rewards",
      tone: "red",
      icon: "award",
      badgeText: recentDeductions.length > 1 ? `${recentDeductions.length} recent` : undefined,
    });
  }

  return (
    <div className="flex flex-col gap-4 sm:gap-5">
      {/* ------------------------------------------------------------------ */}
      {/* Hero                                                                */}
      {/* ------------------------------------------------------------------ */}
      <Card padded={false} thread className="animate-rise">
        <div className="flex flex-col gap-5 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div className="min-w-0">
            <p className="text-[12px] font-semibold uppercase tracking-[0.12em]" style={{ color: "var(--text-faint)" }}>
              {formatDay(today, "long")}
            </p>
            <h1 className="mt-1.5 text-[24px] font-bold leading-tight sm:text-[28px]" style={{ letterSpacing: "-0.032em" }}>
              <GreetingText initialGreeting={greeting()} />, {user.name.split(" ")[0]}
              <span style={{ color: "var(--color-brand-amber)" }}>.</span>
            </h1>
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              <Badge tone="blue">{user.domain}</Badge>
              {user.year ? <Badge tone="slate">{shortYear(user.year)}</Badge> : null}
              {user.mentorName ? <Badge tone="slate">Mentor · {user.mentorName.split(" - ")[0]}</Badge> : null}
            </div>
          </div>

          {/* Today's two obligations, at a glance. */}
          {showCheckIn || showWorklog ? (
            <div className="grid grid-cols-2 sm:flex shrink-0 items-center gap-2.5 sm:gap-3">
              {showCheckIn ? (
                <TodayChip
                  done={checkInDone}
                  label={isCheckedInActive ? "Check-out" : "Check-in"}
                  detail={checkInDetail}
                  href="/checkin"
                />
              ) : null}
              {showWorklog ? (
                <TodayChip
                  done={worklogDone}
                  label="Worklog"
                  detail={worklogDone ? "Submitted" : "Not yet"}
                  href="/worklog"
                />
              ) : null}
            </div>
          ) : null}
        </div>
      </Card>

      {/* ------------------------------------------------------------------ */}
      {/* Smart Action Center (Google Workspace Floating Reminder Hub)       */}
      {/* ------------------------------------------------------------------ */}
      <SmartActionCenter items={smartActionItems} />

      {/* ------------------------------------------------------------------ */}
      {/* KPI row: Full StatGrid on desktop, compact metric bar on mobile      */}
      {/* ------------------------------------------------------------------ */}
      {showAttendance || showWorklog || rewardsStatHref || showTasks ? (
        <div className="hidden md:block">
          <StatGrid>
            {showAttendance ? (
              <StatTile
                label="Missed OTP Attendance"
                value={`${data.attendance.rate}%`}
                icon="check-circle"
                tone={data.attendance.rate >= 85 ? "green" : data.attendance.rate >= 70 ? "amber" : "red"}
                delta={attendanceDelta}
                caption={`${data.attendance.hoursLogged} of ${data.attendance.hoursPossible} hrs · 30 days`}
                href="/attendance"
              />
            ) : null}
            {showWorklog ? (
              <StatTile
                label="Worklogs this week"
                value={data.worklog.thisWeek}
                unit="/ 6"
                icon="clipboard"
                tone={data.worklog.thisWeek >= 5 ? "green" : data.worklog.thisWeek >= 3 ? "amber" : "red"}
                caption={data.worklog.flagged > 0 ? `${data.worklog.flagged} flagged for revision` : `${data.worklog.thisMonth} this month`}
                href="/worklog"
              />
            ) : null}
            {rewardsStatHref ? (
              <StatTile
                label="Reward points"
                value={formatRewardPercent(user.rewardPoints)}
                icon="trophy"
                tone="amber"
                caption={data.rank ? `Rank ${data.rank.position} of ${data.rank.total}` : "Not ranked"}
                href={rewardsStatHref}
              />
            ) : null}
            {showTasks ? (
              <StatTile
                label="Open tasks"
                value={data.openTaskCount}
                icon="target"
                tone={data.openTaskCount === 0 ? "green" : data.openTaskCount > 3 ? "red" : "blue"}
                caption={data.openTaskCount === 0 ? "Nothing pending" : "Assigned by your mentor"}
                href="/tasks"
              />
            ) : null}
          </StatGrid>
        </div>
      ) : null}

      {/* Mobile-Only Android-Style Compact Metric Bar */}
      {showAttendance || showWorklog || rewardsStatHref || showTasks ? (
        <div
          className="md:hidden grid gap-1 rounded-2xl bg-[var(--surface-raised)] border border-[var(--line-default)] p-2.5 shadow-xs"
          style={{
            gridTemplateColumns: `repeat(${[showAttendance, showWorklog, Boolean(rewardsStatHref), showTasks].filter(Boolean).length}, minmax(0, 1fr))`,
          }}
        >
          {showAttendance ? (
            <Link href="/attendance" prefetch={false} className="flex flex-col items-center justify-center text-center">
              <span className="text-[10px] font-bold uppercase tracking-wider text-green-500 truncate w-full">Attendance</span>
              <span className="text-[16px] font-extrabold text-[var(--text-strong)] tabular-nums leading-tight mt-0.5">{data.attendance.rate}%</span>
              <span className="text-[9.5px] font-medium text-[var(--text-faint)] truncate w-full">30 days</span>
            </Link>
          ) : null}
          {showWorklog ? (
            <Link href="/worklog" prefetch={false} className="flex flex-col items-center justify-center text-center border-l first:border-l-0 border-[var(--line-soft)]">
              <span className="text-[10px] font-bold uppercase tracking-wider text-blue-500 truncate w-full">Worklog</span>
              <span className="text-[16px] font-extrabold text-[var(--text-strong)] tabular-nums leading-tight mt-0.5">{data.worklog.thisWeek}<span className="text-[10px] font-semibold text-[var(--text-muted)] ml-0.5">/6</span></span>
              <span className="text-[9.5px] font-medium text-[var(--text-faint)] truncate w-full">This week</span>
            </Link>
          ) : null}
          {rewardsStatHref ? (
            <Link href={rewardsStatHref} prefetch={false} className="flex flex-col items-center justify-center text-center border-l first:border-l-0 border-[var(--line-soft)]">
              <span className="text-[10px] font-bold uppercase tracking-wider text-amber-500 truncate w-full">Rewards</span>
              <span className="text-[16px] font-extrabold text-[var(--text-strong)] tabular-nums leading-tight mt-0.5">{formatRewardPercent(user.rewardPoints)}</span>
              <span className="text-[9.5px] font-medium text-[var(--text-faint)] truncate w-full">{data.rank ? `#${data.rank.position}` : "Rank"}</span>
            </Link>
          ) : null}
          {showTasks ? (
            <Link href="/tasks" prefetch={false} className="flex flex-col items-center justify-center text-center border-l first:border-l-0 border-[var(--line-soft)]">
              <span className="text-[10px] font-bold uppercase tracking-wider text-rose-500 truncate w-full">Tasks</span>
              <span className="text-[16px] font-extrabold text-[var(--text-strong)] tabular-nums leading-tight mt-0.5">{data.openTaskCount}</span>
              <span className="text-[9.5px] font-medium text-[var(--text-faint)] truncate w-full">Pending</span>
            </Link>
          ) : null}
        </div>
      ) : null}

      {/* ------------------------------------------------------------------ */}
      {/* Main grid                                                           */}
      {/* ------------------------------------------------------------------ */}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] sm:gap-5">
        <div className="flex min-w-0 flex-col gap-4 sm:gap-5">
          {/* Check-in */}
          {showAttendance ? (
            <>
              <Card className="animate-rise">
                <CardHeader
                  icon="check-circle"
                  title="Missed OTP attendance"
                  subtitle={
                    attendanceDone
                      ? "All seven hours are in for today."
                      : "Tap each hour you were present for, then add one line about the work."
                  }
                  action={
                    <LinkButton href="/attendance" size="sm" variant="ghost" iconRight="chevron-right">
                      History
                    </LinkButton>
                  }
                />
                <CheckInPanel
                  date={today}
                  loggedHours={data.attendance.todayHours}
                  loggedReason={data.attendance.todayReason}
                  closed={closed}
                  compact
                  activeLeave={todayActiveLeave}
                  activeLeaves={userApprovedLeaves}
                />
              </Card>

              {/* Attendance trend */}
              <Card className="animate-rise">
                <CardHeader
                  icon="chart"
                  title="Last 30 days"
                  subtitle={`${data.attendance.daysPresent} days present · ${data.attendance.fullDays} full days · ${data.attendance.streak}-day streak`}
                />
                <div className="flex flex-col sm:flex-row items-center gap-4 sm:gap-5">
                  <div className="shrink-0 flex items-center justify-center">
                    <ProgressRing
                      value={data.attendance.rate}
                      size={104}
                      tone={data.attendance.rate >= 85 ? "green" : data.attendance.rate >= 70 ? "amber" : "red"}
                      sublabel="attended"
                    />
                  </div>
                  <div className="min-w-0 w-full flex-1">
                    <AnalyticsChart
                      data={data.attendance.byDay}
                      tone="blue"
                      height={150}
                      unit=" hrs"
                      target={ATTENDANCE_HOURS.length}
                      denominator={ATTENDANCE_HOURS.length}
                    />
                  </div>
                </div>
              </Card>
            </>
          ) : null}

          {/* Tasks */}
          {showTasks ? (
            <Card className="animate-rise">
              <CardHeader
                icon="target"
                title="What's on your plate"
                subtitle="Sprint deliverables assigned by your mentor."
                action={
                  <LinkButton href="/tasks" size="sm" variant="ghost" iconRight="chevron-right">
                    All tasks
                  </LinkButton>
                }
              />
              {data.tasks.length === 0 ? (
                <EmptyState
                  compact
                  icon="check-circle"
                  tone="green"
                  title="Nothing outstanding"
                  description="Every task assigned to you is done. Your mentor will add more as the sprint moves."
                />
              ) : (
                <ul className="flex flex-col gap-2">
                  {data.tasks.map((task) => (
                    <li key={task.id}>
                      <Link
                        href="/tasks"
                        prefetch={false}
                        className="inset-panel flex items-center gap-3 p-3 transition-colors hover:border-[var(--accent)]"
                      >
                        <span
                          data-accent={
                            task.priority === "CRITICAL" ? "red" : task.priority === "HIGH" ? "amber" : "blue"
                          }
                          className="h-8 w-[3px] shrink-0 rounded-full"
                          style={{ background: "var(--tone)" }}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13px] font-semibold" style={{ color: "var(--text-strong)" }}>
                            {task.title}
                          </span>
                          <span className="block text-[11.5px]" style={{ color: "var(--text-muted)" }}>
                            {task.dueDate ? `Due ${formatDay(task.dueDate, "medium")}` : "No due date"}
                          </span>
                        </span>
                        <StatusBadge status={task.status} />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          ) : null}
        </div>

        {/* ---------------------------------------------------------------- */}
        {/* Side column                                                       */}
        {/* ---------------------------------------------------------------- */}
        <div className="flex min-w-0 flex-col gap-4 sm:gap-5">
          {showAnnouncements ? (
            <Card className="animate-rise">
              <CardHeader
                icon="bell"
                title="Announcements"
                subtitle={data.unread > 0 ? `${data.unread} unread` : "You are up to date."}
                action={
                  <LinkButton href="/announcements" size="sm" variant="ghost" iconRight="chevron-right">
                    All
                  </LinkButton>
                }
              />
              {data.notifications.length === 0 ? (
                <EmptyState compact icon="bell" title="No announcements yet" />
              ) : (
                <ul className="flex flex-col gap-2.5">
                  {data.notifications.map((item) => (
                    <li key={item.id}>
                      <Link href="/announcements" prefetch={false} className="block rounded-[10px] p-2 -m-2 transition-colors hover:bg-[var(--surface-inset)]">
                        <span className="flex items-center gap-2">
                          {!item.read ? (
                            <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: "var(--color-brand-blue)" }} />
                          ) : null}
                          <span
                            className="truncate text-[13px] font-semibold"
                            style={{ color: "var(--text-strong)", opacity: item.read ? 0.75 : 1 }}
                          >
                            {item.title}
                          </span>
                        </span>
                        <span className="mt-1 block text-[12px] leading-snug" style={{ color: "var(--text-muted)" }}>
                          {truncate(item.body, 96)}
                        </span>
                        <span className="mt-1.5 block text-[10.5px] font-medium" style={{ color: "var(--text-faint)" }}>
                          {relativeTime(item.createdAt)} · {item.read ? "Read" : "Unread"}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          ) : null}

          {showPasses ? (
            <Card className="animate-rise">
              <CardHeader
                icon="skill-head"
                title="Personalized Skill"
                subtitle="Recent PS course slots."
                action={
                  <LinkButton href="/personalized-skill" size="sm" variant="ghost" iconRight="chevron-right">
                    All
                  </LinkButton>
                }
              />
              {data.passes.length === 0 ? (
                <EmptyState
                  compact
                  icon="ticket"
                  title="No PS slots booked yet"
                  description="Book a PS course slot with level and From–To timing."
                  action={
                    <LinkButton href="/personalized-skill" size="sm" variant="secondary" icon="plus">
                      Book Personalized Skill
                    </LinkButton>
                  }
                />
              ) : (
                <ul className="flex flex-col gap-2">
                  {data.passes.map((pass) => (
                    <li key={pass.id} className="inset-panel p-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-[13px] font-semibold" style={{ color: "var(--text-strong)" }}>
                            {pass.destination}
                          </p>
                          <p className="mt-0.5 text-[11.5px]" style={{ color: "var(--text-muted)" }}>
                            {formatDay(pass.date, "medium")} · {pass.fromTime}–{pass.toTime}
                          </p>
                        </div>
                        <Badge tone={pass.status === "COMPLETED" ? "green" : pass.status === "NOT_COMPLETED" ? "red" : "blue"}>
                          {pass.status === "COMPLETED" ? "Completed" : pass.status === "NOT_COMPLETED" ? "Not Completed" : "Scheduled"}
                        </Badge>
                      </div>
                      {pass.remark ? (
                        <p className="mt-1.5 text-[11px] truncate" style={{ color: "var(--text-muted)" }}>
                          {pass.remark}
                        </p>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          ) : null}

          <StudentQuickLinks
            isStaff={canOpenConsole(user as PermissionSubject)}
            portalNavDisabled={user.portalNavDisabled}
          />
        </div>
      </div>
    </div>
  );
}

function TodayChip({
  done,
  label,
  detail,
  href,
}: {
  done: boolean;
  label: string;
  detail: string;
  href: string;
}) {
  return (
    <Link
      href={href}
      prefetch={false}
      data-accent={done ? "green" : "amber"}
      className="flex flex-col items-center gap-1.5 rounded-[13px] border px-4 py-3 transition-transform hover:-translate-y-0.5"
      style={{ borderColor: "var(--tone)", background: "var(--tone-soft)" }}
    >
      <span
        className={done ? "grid h-8 w-8 place-items-center rounded-full" : "grid h-8 w-8 place-items-center rounded-full animate-pulse-ring"}
        style={{ background: "var(--tone)", color: "#fff" }}
      >
        <Icon name={done ? "check" : "clock"} className="h-[17px] w-[17px]" />
      </span>
      <span className="text-[11px] font-bold uppercase tracking-[0.07em]" style={{ color: "var(--tone)" }}>
        {label}
      </span>
      <span className="text-[10.5px] font-medium tabular-nums" style={{ color: "var(--text-muted)" }}>
        {detail}
      </span>
    </Link>
  );
}

function StudentQuickLinks({
  isStaff,
  portalNavDisabled,
}: {
  isStaff: boolean;
  portalNavDisabled?: string | null;
}) {
  const links = [
    isPortalModuleEnabled(portalNavDisabled, "/worklog")
      ? { href: "/worklog", icon: "clipboard" as const, label: "Log today's work", tone: "blue" as const }
      : null,
    isPortalModuleEnabled(portalNavDisabled, "/personalized-skill")
      ? { href: "/personalized-skill", icon: "skill-head" as const, label: "Book Personalized Skill", tone: "amber" as const }
      : null,
    { href: "/linkedin", icon: "linkedin" as const, label: "Submit LinkedIn post", tone: "green" as const },
    isStaff
      ? { href: "/console", icon: "chart" as const, label: "Admin console", tone: "red" as const }
      : isPortalModuleEnabled(portalNavDisabled, "/leaderboard")
        ? { href: "/leaderboard", icon: "trophy" as const, label: "Leaderboard", tone: "red" as const }
        : null,
  ].filter((x): x is NonNullable<typeof x> => Boolean(x));

  if (links.length === 0) return null;

  return (
    <Card className="animate-rise">
      <CardHeader icon="sparkle" title="Quick actions" />
      <div className="grid grid-cols-2 gap-2">
        {links.map((item) => (
          <StudentQuickLink
            key={item.href}
            href={item.href}
            icon={item.icon}
            label={item.label}
            tone={item.tone}
          />
        ))}
      </div>
    </Card>
  );
}

function StudentQuickLink({
  href,
  icon,
  label,
  tone,
}: {
  href: string;
  icon: "clipboard" | "ticket" | "note" | "chart" | "trophy" | "linkedin" | "skill-head";
  label: string;
  tone: "blue" | "red" | "amber" | "green";
}) {
  return (
    <Link
      href={href}
      prefetch={false}
      data-accent={tone}
      className="inset-panel flex flex-col gap-2 p-3 transition-colors hover:border-[var(--tone)]"
    >
      <span
        className="grid h-8 w-8 place-items-center rounded-[9px]"
        style={{ background: "var(--tone-soft)", color: "var(--tone)" }}
      >
        <Icon name={icon} className="h-[17px] w-[17px]" />
      </span>
      <span className="text-[12.5px] font-semibold leading-snug" style={{ color: "var(--text-strong)" }}>
        {label}
      </span>
    </Link>
  );
}
