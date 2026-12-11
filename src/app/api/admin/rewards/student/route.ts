import { NextRequest } from "next/server";

import { fail, handler, ok } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { toDayKey, rangeOfDays } from "@/lib/dates";
const isSunday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay() === 0;
import { doesHolidayApplyToUser } from "@/lib/holidays";
import { getAllowanceDaysByMonth, getMonthAllowanceSummary } from "@/lib/leave-allowance";
import { WEEKLY_LINKEDIN_TARGET } from "@/lib/linkedin";
import { can, isAdminLike } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";

export const GET = handler(async (request: NextRequest) => {
  const actor = await requireApiUser();
  if (!isAdminLike(actor) && !can(actor, "permRewardManagement") && !can(actor, "permUserManagement")) {
    return fail("Forbidden", 403);
  }

  const userId = request.nextUrl.searchParams.get("userId")?.trim();
  if (!userId) return fail("userId is required", 400);

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      rollNo: true,
      email: true,
      year: true,
      domain: true,
      rewardPoints: true,
      createdAt: true,
    },
  });
  if (!user) return fail("User not found", 404);

  const today = toDayKey();
  const requestedMonth = request.nextUrl.searchParams.get("month")?.trim();
  const currentMonth = requestedMonth && /^\d{4}-\d{2}$/.test(requestedMonth) ? requestedMonth : today.slice(0, 7);

  // Current week Monday..Sunday
  const now = new Date();
  const istNow = new Date(now.getTime() + 330 * 60_000);
  const dayOfWeek = istNow.getUTCDay();
  const diffToMon = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const mon = new Date(istNow);
  mon.setUTCDate(istNow.getUTCDate() + diffToMon);
  const defaultWeekStart = toDayKey(mon);
  const requestedWeek = request.nextUrl.searchParams.get("weekStart")?.trim();
  const weekStart = requestedWeek && /^\d{4}-\d{2}-\d{2}$/.test(requestedWeek) ? requestedWeek : defaultWeekStart;

  const wEnd = new Date(`${weekStart}T00:00:00Z`);
  wEnd.setUTCDate(wEnd.getUTCDate() + 6);
  const weekEnd = toDayKey(wEnd);

  // Build clean Mon-Sun week options (last 8 weeks) and month options (last 6 months)
  const weekOptions: Array<{ weekStart: string; label: string }> = [];
  const fmtShort = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  for (let i = 0; i < 8; i++) {
    const ws = new Date(`${defaultWeekStart}T00:00:00Z`);
    ws.setUTCDate(ws.getUTCDate() - i * 7);
    const we = new Date(ws);
    we.setUTCDate(ws.getUTCDate() + 6);
    const key = toDayKey(ws);
    const range = `${fmtShort.format(ws)} – ${fmtShort.format(we)}`;
    weekOptions.push({ weekStart: key, label: i === 0 ? `${range} (This week)` : range });
  }

  const monthOptions: Array<{ month: string; label: string }> = [];
  const fmtMo = new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
  const baseYear = istNow.getUTCFullYear();
  const baseMonth = istNow.getUTCMonth();
  for (let i = 0; i < 6; i++) {
    const mDate = new Date(Date.UTC(baseYear, baseMonth - i, 1));
    monthOptions.push({
      month: `${mDate.getUTCFullYear()}-${String(mDate.getUTCMonth() + 1).padStart(2, "0")}`,
      label: fmtMo.format(mDate),
    });
  }

  // Resolve Calculate From Date from active RewardPolicy / YearConfig
  const activePolicy = await prisma.rewardPolicy.findFirst({
    where: { isActive: true },
    select: {
      startDate: true,
      yearConfigs: { where: { year: user.year }, select: { startDate: true } },
    },
  });
  const d30 = new Date();
  d30.setUTCDate(d30.getUTCDate() - 29);
  const fromDate = activePolicy?.yearConfigs[0]?.startDate || activePolicy?.startDate || toDayKey(d30);

  const [
    linkedinPosts,
    leaves,
    holidays,
    extensions,
    checkIns,
    worklogs,
    transactions,
  ] = await Promise.all([
    prisma.linkedinPost.findMany({
      where: { userId, postedOn: { gte: weekStart, lte: weekEnd } },
      select: { id: true, postedOn: true, reviewStatus: true },
    }),
    prisma.leaveRequest.findMany({
      where: { userId, status: "APPROVED" },
      select: { id: true, leaveType: true, fromDate: true, toDate: true, status: true },
    }),
    prisma.scheduledHoliday.findMany({
      where: { date: { gte: fromDate } },
      select: { date: true, targetType: true, targetYears: true, targetDomains: true, targetUserIds: true },
    }),
    prisma.extensionRequest.findMany({
      where: { userId },
      select: { id: true, type: true, status: true, date: true },
    }),
    prisma.checkInRecord.findMany({
      where: { userId, date: { gte: fromDate } },
      orderBy: { date: "desc" },
      select: { id: true, date: true, checkInAt: true, checkOutAt: true, totalMinutes: true, status: true },
    }),
    prisma.worklog.findMany({
      where: { userId, date: { gte: fromDate } },
      select: { date: true, status: true },
    }),
    prisma.rewardTransaction.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: {
        id: true,
        category: true,
        type: true,
        points: true,
        previousScore: true,
        newScore: true,
        reason: true,
        isManual: true,
        createdAt: true,
      },
    }),
  ]);

  // Monthly free leave allowance
  const byMonth = getAllowanceDaysByMonth({
    user,
    leaves,
    scheduledHolidays: holidays,
  });
  const leaveAllowance = getMonthAllowanceSummary(currentMonth, byMonth, 3);

  // Missing Check-In/Out & Worklog dates in last 30 days (excluding Sundays, holidays, approved leaves)
  const holidaySet = new Set(
    holidays.filter((h) => doesHolidayApplyToUser(h, user)).map((h) => h.date)
  );
  const leaveDateSet = new Set<string>();
  for (const l of leaves) {
    const f = l.fromDate.slice(0, 10);
    const t = l.toDate.slice(0, 10);
    for (const day of rangeOfDays(f, t)) leaveDateSet.add(day);
  }
  const checkInMap = new Map(checkIns.map((c) => [c.date, c]));
  const worklogSet = new Set(worklogs.map((w) => w.date));

  const missingCheckInDates: string[] = [];
  const missingWorklogDates: string[] = [];
  const joinedDay = toDayKey(user.createdAt);
  for (const day of rangeOfDays(fromDate, today)) {
    if (day < joinedDay || isSunday(day) || holidaySet.has(day) || leaveDateSet.has(day)) continue;
    const ci = checkInMap.get(day);
    const completed = Boolean(
      ci && ((ci.checkInAt && ci.checkOutAt) || ci.status === "CHECKED_OUT")
    );
    const hasOpenCheckIn = Boolean(ci && ci.checkInAt && day === today);
    if (!completed && !hasOpenCheckIn) {
      missingCheckInDates.push(day);
    }
    if (!worklogSet.has(day) && day < today) {
      missingWorklogDates.push(day);
    }
  }

  return ok({
    user,
    fromDate,
    weekStart,
    month: currentMonth,
    weekOptions,
    monthOptions,
    linkedin: {
      weekCount: linkedinPosts.filter((p) => p.reviewStatus !== "FLAGGED").length,
      target: WEEKLY_LINKEDIN_TARGET,
    },
    leaveAllowance: {
      used: leaveAllowance.used,
      limit: 3,
      excess: leaveAllowance.excess,
    },
    extensions: {
      total: extensions.length,
      approved: extensions.filter((e) => e.status === "APPROVED").length,
    },
    checkIns: {
      logs: checkIns.slice(0, 15),
      missingCount: missingCheckInDates.length,
      missingDates: missingCheckInDates.reverse(),
    },
    worklogs: {
      missingCount: missingWorklogDates.length,
      missingDates: missingWorklogDates.reverse(),
    },
    transactions,
  });
});
