import "server-only";
import { cache } from "react";
import { unstable_cache } from "next/cache";

import { prisma } from "./prisma";
import { ATTENDANCE_HOURS } from "./constants";
import { doesUserMatchTargets, parseAudienceTargets } from "./notifications";
import {
  addDays,
  endOfMonth,
  fromDayKey,
  isSundayDayKey,
  lastNDays,
  rangeOfDays,
  startOfMonth,
  startOfWeek,
  toDayKey,
} from "./dates";
import { pct } from "./utils";

/** Fields every announcement list needs. */
const NOTIFICATION_SELECT = {
  id: true,
  title: true,
  body: true,
  category: true,
  audience: true,
  audienceValue: true,
  audienceTargets: true,
  pinned: true,
  link: true,
  formSchemaJson: true,
  allowResponseEdit: true,
  createdAt: true,
  author: { select: { name: true, role: true } },
  attachments: {
    orderBy: { createdAt: "asc" as const },
    select: { id: true, fileName: true, mimeType: true, sizeBytes: true },
  },
} as const;

const getCachedRecentNotifications = unstable_cache(
  async () => {
    const notifications = await prisma.notification.findMany({
      select: NOTIFICATION_SELECT,
      orderBy: [{ createdAt: "desc" }],
      take: 150,
    });

    const ids = notifications.map((n) => n.id);
    const followUps =
      ids.length > 0 && prisma.notificationFollowUp
        ? await prisma.notificationFollowUp
            .findMany({
              where: { notificationId: { in: ids } },
              orderBy: { createdAt: "asc" },
              select: {
                id: true,
                notificationId: true,
                body: true,
                createdAt: true,
                author: { select: { name: true } },
              },
            })
            .catch(() => [])
        : [];

    const followUpsByNotif = new Map<
      string,
      Array<{ id: string; body: string; createdAt: string; authorName: string }>
    >();
    for (const f of followUps) {
      const arr = followUpsByNotif.get(f.notificationId) ?? [];
      arr.push({
        id: f.id,
        body: f.body,
        createdAt: f.createdAt.toISOString(),
        authorName: f.author.name,
      });
      followUpsByNotif.set(f.notificationId, arr);
    }

    const enriched = notifications.map((n) => {
      const threadFollowUps = followUpsByNotif.get(n.id) ?? [];
      const latestFollowUpIso = threadFollowUps[threadFollowUps.length - 1]?.createdAt;
      const sortIso =
        latestFollowUpIso && latestFollowUpIso > n.createdAt.toISOString()
          ? latestFollowUpIso
          : n.createdAt.toISOString();
      return {
        ...n,
        followUps: threadFollowUps,
        latestActivityAt: sortIso,
      };
    });

    enriched.sort((a, b) => b.latestActivityAt.localeCompare(a.latestActivityAt));
    return enriched;
  },
  ["recent-notifications"],
  { revalidate: 60, tags: ["notifications"] }
);

const getUserReadNotificationIds = cache(async (userId: string, key: string) => {
  const ids = key ? key.split(",") : [];
  if (ids.length === 0) return new Set<string>();
  const reads = await prisma.notificationRead.findMany({
    where: { userId, notificationId: { in: ids } },
    select: { notificationId: true },
  });
  return new Set(reads.map((r) => r.notificationId));
});

const getVisibleNotificationsCached = cache(
  async (userId: string, year: string, domain: string, role: string) => {
    const candidates = await getCachedRecentNotifications();
    const user = { id: userId, year, domain, role };

    const notifications = candidates
      .filter((n) => doesUserMatchTargets(user, parseAudienceTargets(n)))
      .slice(0, 60)
      .map((n) => ({ ...n, createdAt: new Date(n.createdAt) }));

    const readIds = await getUserReadNotificationIds(
      userId,
      notifications.map((n) => n.id).join(",")
    );

    return notifications.map((n) => ({ ...n, read: readIds.has(n.id) }));
  }
);

/**
 * Announcements this user is allowed to see: everything addressed to ALL, plus
 * anything matching their year, domain, role, or direct user targeting (including multi-category targets).
 * Memoized per request via React cache() and shared notifications cached for 60s.
 */
export async function visibleNotifications(user: {
  id: string;
  year: string;
  domain: string;
  role: string;
}) {
  return getVisibleNotificationsCached(user.id, user.year, user.domain, user.role);
}

export async function unreadNotificationCount(user: {
  id: string;
  year: string;
  domain: string;
  role: string;
}) {
  const items = await visibleNotifications(user);
  return items.filter((n) => !n.read).length;
}

// ---------------------------------------------------------------------------
// Attendance
// ---------------------------------------------------------------------------

export type AttendanceSummary = {
  /** Percentage of trackable hours attended in the window. */
  rate: number;
  /** Percentage over the preceding window of the same length, for the delta. */
  previousRate: number;
  hoursLogged: number;
  hoursPossible: number;
  fullDays: number;
  daysPresent: number;
  daysTracked: number;
  streak: number;
  todayHours: number[];
  todayReason?: string;
  byDay: Array<{ key: string; value: number; max: number }>;
};

/**
 * Everything the dashboard and attendance page need in one pass.
 *
 * "Trackable" days exclude Sundays and any day before the student's account
 * existed — otherwise a student who joined last week would show a punishing
 * percentage they had no way of earning.
 */
export function buildAttendanceSummaryFromRows(
  rows: Array<{ date: string; hour: number; reason: string | null }>,
  options: { days?: number; joinedAt?: Date } = {}
): AttendanceSummary {
  const days = options.days ?? 30;
  const today = toDayKey();

  const window = lastNDays(days, today);
  const previousWindow = lastNDays(days, addDays(window[0], -1));
  const minKey = previousWindow[0];

  const joinKey = options.joinedAt ? toDayKey(options.joinedAt) : window[0];
  const trackable = (key: string) => !isSundayDayKey(key) && key >= joinKey;

  const byDate = new Map<string, Set<number>>();
  let todayReason = "";
  for (const row of rows) {
    if (row.date < minKey || row.date > today) continue;
    const set = byDate.get(row.date) ?? new Set<number>();
    set.add(row.hour);
    byDate.set(row.date, set);
    if (row.date === today && row.reason && !todayReason) {
      todayReason = row.reason;
    }
  }

  const countIn = (keys: string[]) => {
    const trackedDays = keys.filter(trackable);
    const logged = trackedDays.reduce((sum, key) => sum + (byDate.get(key)?.size ?? 0), 0);
    return {
      logged,
      possible: trackedDays.length * ATTENDANCE_HOURS.length,
      trackedDays,
    };
  };

  const current = countIn(window);
  const previous = countIn(previousWindow);

  const fullDays = current.trackedDays.filter(
    (key) => (byDate.get(key)?.size ?? 0) >= ATTENDANCE_HOURS.length
  ).length;
  const daysPresent = current.trackedDays.filter((key) => (byDate.get(key)?.size ?? 0) > 0).length;

  // Consecutive trackable days with at least one hour, walking backwards.
  let streak = 0;
  for (let i = current.trackedDays.length - 1; i >= 0; i -= 1) {
    const key = current.trackedDays[i];
    if (key === today && (byDate.get(key)?.size ?? 0) === 0) continue; // today is still open
    if ((byDate.get(key)?.size ?? 0) > 0) streak += 1;
    else break;
  }

  return {
    rate: pct(current.logged, current.possible),
    previousRate: pct(previous.logged, previous.possible),
    hoursLogged: current.logged,
    hoursPossible: current.possible,
    fullDays,
    daysPresent,
    daysTracked: current.trackedDays.length,
    streak,
    todayHours: [...(byDate.get(today) ?? [])].sort((a, b) => a - b),
    todayReason,
    byDay: window.map((key) => ({
      key,
      value: byDate.get(key)?.size ?? 0,
      max: ATTENDANCE_HOURS.length,
    })),
  };
}

export function buildCheckInAnalyticsSummaryFromRows(
  rows: Array<{
    date: string;
    checkInAt: Date | null;
    checkOutAt: Date | null;
    totalMinutes: number | null;
    status: string;
  }>,
  options: { days?: number; joinedAt?: Date } = {}
): AttendanceSummary {
  const days = options.days ?? 30;
  const today = toDayKey();

  const window = lastNDays(days, today);
  const previousWindow = lastNDays(days, addDays(window[0], -1));
  const minKey = previousWindow[0];

  const joinKey = options.joinedAt ? toDayKey(options.joinedAt) : window[0];
  const trackable = (key: string) => !isSundayDayKey(key) && key >= joinKey;

  const byDate = new Map<string, { present: boolean; checkedOut: boolean; hours: number }>();
  for (const row of rows) {
    if (row.date < minKey || row.date > today) continue;
    const checkedOut = row.status === "CHECKED_OUT" || Boolean(row.checkOutAt);
    const present = checkedOut || Boolean(row.checkInAt);
    let hours = 0;
    if (row.totalMinutes != null && row.totalMinutes > 0) {
      hours = Math.round((row.totalMinutes / 60) * 10) / 10;
    } else if (row.checkInAt && !row.checkOutAt && row.date === today) {
      hours = Math.max(0, Math.round(((Date.now() - row.checkInAt.getTime()) / 3_600_000) * 10) / 10);
    }
    byDate.set(row.date, { present, checkedOut, hours });
  }

  const countIn = (keys: string[]) => {
    const trackedDays = keys.filter(trackable);
    const presentDays = trackedDays.filter((key) => byDate.get(key)?.present).length;
    const hours =
      Math.round(
        trackedDays.reduce((sum, key) => sum + (byDate.get(key)?.hours ?? 0), 0) * 10
      ) / 10;
    return {
      presentDays,
      hours,
      possibleHours: trackedDays.length * ATTENDANCE_HOURS.length,
      trackedDays,
    };
  };

  const current = countIn(window);
  const previous = countIn(previousWindow);

  const fullDays = current.trackedDays.filter((key) => {
    const entry = byDate.get(key);
    return Boolean(entry?.checkedOut || (entry?.hours ?? 0) >= ATTENDANCE_HOURS.length);
  }).length;
  const daysPresent = current.presentDays;

  let streak = 0;
  for (let i = current.trackedDays.length - 1; i >= 0; i -= 1) {
    const key = current.trackedDays[i];
    if (key === today && !byDate.get(key)?.present) continue;
    if (byDate.get(key)?.present) streak += 1;
    else break;
  }

  return {
    rate: pct(daysPresent, current.trackedDays.length),
    previousRate: pct(previous.presentDays, previous.trackedDays.length),
    hoursLogged: current.hours,
    hoursPossible: current.possibleHours,
    fullDays,
    daysPresent,
    daysTracked: current.trackedDays.length,
    streak,
    todayHours: [],
    todayReason: "",
    byDay: window.map((key) => ({
      key,
      value: Math.min(ATTENDANCE_HOURS.length, byDate.get(key)?.hours ?? 0),
      max: ATTENDANCE_HOURS.length,
    })),
  };
}

export async function checkInAnalyticsSummary(
  userId: string,
  options: { days?: number; joinedAt?: Date } = {}
): Promise<AttendanceSummary> {
  const days = options.days ?? 30;
  const today = toDayKey();
  const window = lastNDays(days, today);
  const previousWindow = lastNDays(days, addDays(window[0], -1));

  const rows = await prisma.checkInRecord.findMany({
    where: { userId, date: { gte: previousWindow[0], lte: today } },
    select: {
      date: true,
      checkInAt: true,
      checkOutAt: true,
      totalMinutes: true,
      status: true,
    },
  });

  return buildCheckInAnalyticsSummaryFromRows(rows, options);
}

export async function attendanceSummary(
  userId: string,
  options: { days?: number; joinedAt?: Date } = {}
): Promise<AttendanceSummary> {
  const days = options.days ?? 30;
  const today = toDayKey();
  const window = lastNDays(days, today);
  const previousWindow = lastNDays(days, addDays(window[0], -1));

  const rows = await prisma.attendance.findMany({
    where: { userId, date: { gte: previousWindow[0], lte: today } },
    select: { date: true, hour: true, reason: true },
  });

  return buildAttendanceSummaryFromRows(rows, options);
}

/** Month grid for the attendance calendar. */
export async function attendanceMonth(userId: string, monthKey: string) {
  const from = startOfMonth(monthKey);
  const to = endOfMonth(monthKey);

  const rows = await prisma.attendance.findMany({
    where: { userId, date: { gte: from, lte: to } },
    select: { date: true, hour: true, status: true, reason: true },
    orderBy: [{ date: "asc" }, { hour: "asc" }],
  });

  const byDate = new Map<string, { hours: number[]; reason: string; status: string }>();
  for (const row of rows) {
    const entry = byDate.get(row.date) ?? { hours: [], reason: row.reason, status: row.status };
    entry.hours.push(row.hour);
    if (!entry.reason) entry.reason = row.reason;
    byDate.set(row.date, entry);
  }

  return rangeOfDays(from, to).map((key) => ({
    date: key,
    hours: byDate.get(key)?.hours ?? [],
    reason: byDate.get(key)?.reason ?? "",
    status: byDate.get(key)?.status ?? "",
  }));
}

// ---------------------------------------------------------------------------
// Worklog
// ---------------------------------------------------------------------------

export async function worklogSummary(userId: string) {
  const today = toDayKey();
  const weekStart = startOfWeek(today);
  const monthStart = startOfMonth(today);

  const [recentUpToToday, flaggedRows] = await Promise.all([
    prisma.worklog.findMany({
      where: { userId, date: { lte: today } },
      orderBy: { date: "desc" },
      take: 40,
      include: { task: { select: { id: true, title: true } } },
    }),
    prisma.worklog.findMany({
      where: { userId, status: "FLAGGED" },
      orderBy: { date: "desc" },
      include: { task: { select: { id: true, title: true } } },
    }),
  ]);

  let thisWeek = 0;
  let thisMonth = 0;
  let todayLog: (typeof recentUpToToday)[number] | null = null;
  for (const row of recentUpToToday) {
    if (row.date === today) todayLog = row;
    if (row.date >= weekStart) thisWeek += 1;
    if (row.date >= monthStart) thisMonth += 1;
  }

  const recent = recentUpToToday.slice(0, 30);
  const seenIds = new Set(recent.map((r) => r.id));
  const mergedRecent = [...recent];
  for (const row of flaggedRows) {
    if (!seenIds.has(row.id)) mergedRecent.push(row);
  }
  mergedRecent.sort((a, b) => b.date.localeCompare(a.date));

  return {
    thisWeek,
    thisMonth,
    todayLog,
    flagged: flaggedRows.length,
    recent: mergedRecent,
  };
}

export const getCachedTodayHolidays = unstable_cache(
  async (today: string) => {
    return prisma.scheduledHoliday.findMany({
      where: { date: today },
      select: {
        date: true,
        title: true,
        targetType: true,
        targetYears: true,
        targetDomains: true,
        targetUserIds: true,
      },
    });
  },
  ["today-holidays"],
  { revalidate: 60, tags: ["holidays"] }
);

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------

export async function studentDashboard(user: {
  id: string;
  year: string;
  domain: string;
  role: string;
  rewardPoints?: number;
  createdAt: Date;
}) {
  const today = toDayKey();

  const [attendance, worklog, allOpenTasks, allRelevantPasses, notifications, rank] = await Promise.all([
    checkInAnalyticsSummary(user.id, { days: 30, joinedAt: user.createdAt }),
    worklogSummary(user.id),
    prisma.task.findMany({
      where: { assigneeId: user.id, status: { not: "DONE" } },
      orderBy: [{ status: "asc" }, { dueDate: "asc" }],
      take: 50,
      select: { id: true, title: true, status: true, priority: true, dueDate: true, points: true },
    }),
    prisma.activityPass.findMany({
      where: {
        userId: user.id,
        status: { not: "CANCELLED" },
        OR: [{ date: { gte: today } }, { status: { in: ["BOOKED", "APPROVED"] } }],
      },
      orderBy: [{ date: "desc" }, { fromTime: "desc" }],
      take: 60,
      select: { id: true, date: true, fromTime: true, toTime: true, destination: true, status: true, remark: true, passCode: true },
    }),
    visibleNotifications(user),
    leaderboardRank(
      user.id,
      typeof user.rewardPoints === "number"
        ? { rewardPoints: user.rewardPoints, role: user.role, year: user.year }
        : undefined
    ),
  ]);

  const passes = allRelevantPasses
    .filter((p) => p.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 3);
  const activePassesAll = allRelevantPasses
    .filter((p) => p.status === "BOOKED" || p.status === "APPROVED")
    .slice(0, 40);

  const tasks = allOpenTasks.slice(0, 6);
  const openTaskCount = allOpenTasks.length;

  return {
    attendance,
    worklog,
    tasks,
    openTaskCount,
    passes,
    activePassesAll,
    notifications: notifications.slice(0, 4),
    unread: notifications.filter((n) => !n.read).length,
    rank,
  };
}

// ---------------------------------------------------------------------------
// Leaderboard
// ---------------------------------------------------------------------------

export async function leaderboard(limit = 50, year?: string | null) {
  const yearFilter = year && year.trim() && year.trim().toLowerCase() !== "staff" ? { year: year.trim() } : {};
  return prisma.user.findMany({
    where: {
      role: { in: ["STUDENT", "STUDENT_ADMIN"] },
      systemStatus: "ACTIVE",
      ...yearFilter,
    },
    orderBy: [{ rewardPoints: "desc" }, { name: "asc" }],
    take: limit,
    select: { id: true, name: true, rollNo: true, domain: true, year: true, rewardPoints: true },
  });
}

export async function leaderboardRank(
  userId: string,
  knownUser?: { rewardPoints: number; role: string; year: string }
) {
  const me =
    knownUser ??
    (await prisma.user.findUnique({
      where: { id: userId },
      select: { rewardPoints: true, role: true, year: true },
    }));
  if (!me || (me.role !== "STUDENT" && me.role !== "STUDENT_ADMIN")) return null;

  const yearTrimmed = me.year && me.year.trim() && me.year.trim().toLowerCase() !== "staff" ? me.year.trim() : null;

  const rows = yearTrimmed
    ? await prisma.$queryRaw<Array<{ ahead: number; total: number }>>`
        SELECT
          COUNT(*) FILTER (WHERE "rewardPoints" > ${me.rewardPoints})::int AS ahead,
          COUNT(*)::int AS total
        FROM "User"
        WHERE role IN ('STUDENT', 'STUDENT_ADMIN')
          AND "systemStatus" = 'ACTIVE'
          AND year = ${yearTrimmed}
      `
    : await prisma.$queryRaw<Array<{ ahead: number; total: number }>>`
        SELECT
          COUNT(*) FILTER (WHERE "rewardPoints" > ${me.rewardPoints})::int AS ahead,
          COUNT(*)::int AS total
        FROM "User"
        WHERE role IN ('STUDENT', 'STUDENT_ADMIN')
          AND "systemStatus" = 'ACTIVE'
      `;

  const ahead = Number(rows[0]?.ahead ?? 0);
  const total = Number(rows[0]?.total ?? 0);
  return { position: ahead + 1, total, points: me.rewardPoints };
}

// ---------------------------------------------------------------------------
// Console
// ---------------------------------------------------------------------------

export async function consoleOverview() {
  const today = toDayKey();
  const window = lastNDays(14, today);

  const [
    studentCount,
    activeCount,
    worklogsToday,
    pendingPasses,
    flaggedWorklogs,
    openTasks,
    dailyAttendanceStats,
    domains,
  ] = await Promise.all([
    prisma.user.count({ where: { role: { in: ["STUDENT", "STUDENT_ADMIN"] } } }),
    prisma.user.count({ where: { systemStatus: "ACTIVE" } }),
    prisma.worklog.count({ where: { date: today } }),
    prisma.activityPass.count({ where: { status: "PENDING" } }),
    prisma.worklog.count({ where: { status: "FLAGGED" } }),
    prisma.task.count({ where: { status: { notIn: ["DONE"] } } }),
    prisma.$queryRaw<Array<{ date: string; present_count: number; total_hours: number }>>`
      SELECT
        date,
        COUNT(DISTINCT "userId")::int AS present_count,
        COUNT(*)::int AS total_hours
      FROM "Attendance"
      WHERE date >= ${window[0]} AND date <= ${today}
      GROUP BY date
    `,
    prisma.user.groupBy({
      by: ["domain"],
      where: { role: { in: ["STUDENT", "STUDENT_ADMIN"] } },
      _count: { domain: true },
      orderBy: { _count: { domain: "desc" } },
    }),
  ]);

  const byDate = new Map<string, { present: number; hours: number }>();
  for (const row of dailyAttendanceStats) {
    byDate.set(row.date, {
      present: Number(row.present_count ?? 0),
      hours: Number(row.total_hours ?? 0),
    });
  }
  const todayStats = byDate.get(today) ?? { present: 0, hours: 0 };
  const presentToday = todayStats.present;

  return {
    studentCount,
    activeCount,
    presentToday,
    attendanceRateToday: pct(presentToday, studentCount),
    hoursLoggedToday: todayStats.hours,
    worklogsToday,
    worklogRateToday: pct(worklogsToday, studentCount),
    pendingPasses,
    flaggedWorklogs,
    openTasks,
    trend: window.map((key) => ({
      key,
      value: byDate.get(key)?.present ?? 0,
      max: studentCount,
    })),
    domains: domains.map((d) => ({ domain: d.domain, count: d._count.domain })),
  };
}

/** Attendance table for the console across all users (students, mentors, admins) over a date range. */
export async function cohortAttendance(
  from: string,
  to: string,
  filters: { year?: string; domain?: string; role?: string } = {}
) {
  const users = await prisma.user.findMany({
    where: {
      ...(filters.role && filters.role !== "ALL"
        ? filters.role === "STUDENT"
          ? { role: { in: ["STUDENT", "STUDENT_ADMIN"] } }
          : { role: filters.role as any }
        : {}),
      ...(filters.year && filters.year !== "ALL" ? { year: filters.year } : {}),
      ...(filters.domain && filters.domain !== "ALL" ? { domain: filters.domain } : {}),
    },
    orderBy: [{ role: "asc" }, { name: "asc" }],
    select: {
      id: true,
      name: true,
      rollNo: true,
      year: true,
      domain: true,
      mentorName: true,
      role: true,
    },
  });

  const ids = users.map((s) => s.id);
  const rows = await prisma.attendance.findMany({
    where: { userId: { in: ids }, date: { gte: from, lte: to } },
    select: { userId: true, date: true, hour: true, reason: true, status: true },
  });

  const trackedDays = rangeOfDays(from, to).filter((key) => fromDayKey(key).getDay() !== 0);
  const possible = trackedDays.length * ATTENDANCE_HOURS.length;

  const byUser = new Map<string, Map<string, { hours: Set<number>; reason: string; status: string }>>();
  for (const row of rows) {
    const days = byUser.get(row.userId) ?? new Map<string, { hours: Set<number>; reason: string; status: string }>();
    const entry = days.get(row.date) ?? { hours: new Set<number>(), reason: row.reason || "", status: row.status };
    entry.hours.add(row.hour);
    if (!entry.reason && row.reason) entry.reason = row.reason;
    days.set(row.date, entry);
    byUser.set(row.userId, days);
  }

  return {
    trackedDays,
    students: users.map((user) => {
      const days = byUser.get(user.id) ?? new Map<string, { hours: Set<number>; reason: string; status: string }>();
      let logged = 0;
      let fullDays = 0;
      for (const entry of days.values()) {
        const size = entry.hours.size;
        logged += size;
        if (size >= ATTENDANCE_HOURS.length) fullDays += 1;
      }
      return {
        ...user,
        hours: logged,
        rate: pct(logged, possible),
        fullDays,
        daysPresent: days.size,
        perDay: trackedDays.map((key) => days.get(key)?.hours.size ?? 0),
        dayDetails: Object.fromEntries(
          [...days.entries()].map(([dateKey, val]) => [
            dateKey,
            { hours: [...val.hours].sort((a, b) => a - b), reason: val.reason, status: val.status },
          ])
        ),
      };
    }),
  };
}

/** Distinct filter values, derived from dynamic RosterOptions and the user database (cached 120s). */
export const filterOptions = unstable_cache(
  async () => {
  const [rosterOptions, userYears, userDomains, userMentors, userRoles, userDepts, staffUsers] = await Promise.all([
    (prisma as any).rosterOption?.findMany
      ? (prisma as any).rosterOption.findMany({ orderBy: [{ order: "asc" }, { value: "asc" }] })
      : Promise.resolve([]),
    prisma.user.groupBy({ by: ["year"], orderBy: { year: "asc" } }),
    prisma.user.groupBy({ by: ["domain"], orderBy: { domain: "asc" } }),
    prisma.user.groupBy({ by: ["mentorName"], orderBy: { mentorName: "asc" } }),
    prisma.user.groupBy({ by: ["role"], orderBy: { role: "asc" } }),
    prisma.user.groupBy({ by: ["department"], orderBy: { department: "asc" } }),
    prisma.user.findMany({
      where: { role: { in: ["MENTOR", "ADMIN", "SUPER_ADMIN"] }, systemStatus: "ACTIVE" },
      select: { name: true },
      orderBy: { name: "asc" },
    }),
  ]);

  const deptsFromOptions = (rosterOptions as Array<{ category: string; value: string }>).filter((o) => o.category === "DEPARTMENT").map((o) => o.value);
  const yearsFromOptions = (rosterOptions as Array<{ category: string; value: string }>).filter((o) => o.category === "YEAR").map((o) => o.value);
  const domainsFromOptions = (rosterOptions as Array<{ category: string; value: string }>).filter((o) => o.category === "DOMAIN").map((o) => o.value);
  const mentorsFromOptions = (rosterOptions as Array<{ category: string; value: string }>).filter((o) => o.category === "MENTOR").map((o) => o.value);

  const departments = Array.from(new Set([
    ...deptsFromOptions,
    ...userDepts.map((d) => d.department),
  ])).filter(Boolean);

  const years = Array.from(new Set([
    ...yearsFromOptions,
    ...userYears.map((y) => y.year),
  ])).filter(Boolean);

  const domains = Array.from(new Set([
    ...domainsFromOptions,
    ...userDomains.map((d) => d.domain),
  ])).filter(Boolean);

  const mentors = Array.from(new Set([
    ...mentorsFromOptions,
    ...staffUsers.map((s) => s.name),
    ...userMentors.map((m) => m.mentorName),
  ])).filter(Boolean);

  const roles = Array.from(new Set([
    "STUDENT",
    "MENTOR",
    "ADMIN",
    "SUPER_ADMIN",
    "STUDENT_ADMIN",
    ...userRoles.map((r) => r.role),
  ])).filter(Boolean);

  return {
    departments: departments.length > 0 ? departments : [
      "Artificial Intelligence and Data Science",
      "Computer Science and Engineering",
      "Information Technology",
      "Electronics and Communication Engineering",
      "Mechanical Engineering",
      "Electrical and Electronics Engineering",
      "Civil Engineering",
      "Biotechnology",
      "Mechatronics Engineering",
    ],
    years: years.length > 0 ? years : ["1st Year", "2nd Year", "3rd Year", "4th Year", "Staff"],
    domains: domains.length > 0 ? domains : ["UI/UX Design", "Full Stack Development", "AI & Machine Learning", "Mobile App Development", "Cloud & DevOps", "Data not Feeded"],
    mentors: mentors.length > 0 ? mentors : ["Dr. Sarah Jenkins - Lead Architect", "Prof. Alex Rivera - Systems & UI", "Elena Rostova - Full Stack Specialist", "Karthik Raman - AI/ML Lead"],
    roles,
  };
  },
  ["filter-options"],
  { revalidate: 120, tags: ["roster-options"] }
);

/** Small cached staff directory used by student profile cards to resolve mentor contact details cleanly. */
export const getCachedStaffMentorDirectory = unstable_cache(
  async () => {
    return prisma.user.findMany({
      where: {
        role: { in: ["MENTOR", "ADMIN", "SUPER_ADMIN"] },
      },
      select: {
        id: true,
        name: true,
        rollNo: true,
        department: true,
        gender: true,
        legend: true,
        email: true,
        mobile: true,
        designation: true,
      },
    });
  },
  ["staff-mentor-directory"],
  { revalidate: 300, tags: ["users"] }
);
