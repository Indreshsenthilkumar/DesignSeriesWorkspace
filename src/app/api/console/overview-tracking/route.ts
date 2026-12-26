import { NextRequest } from "next/server";

import { handler, ok } from "@/lib/api";
import { requireConsole } from "@/lib/auth";
import { addDays, isSundayDayKey, toDayKey } from "@/lib/dates";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export const GET = handler(async (req: NextRequest) => {
  await requireConsole();

  const url = new URL(req.url);
  const today = toDayKey();
  const dateParam = url.searchParams.get("date")?.trim();
  const selectedDate =
    dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? dateParam : today;

  const windowStart = addDays(today, -30);

  // Recent 14 working days (excluding Sundays) for consecutive worklog miss streak
  const workingDaysDesc: string[] = [];
  for (let offset = 1; offset <= 21 && workingDaysDesc.length < 14; offset++) {
    const dk = addDays(today, -offset);
    if (!isSundayDayKey(dk)) workingDaysDesc.push(dk);
  }
  const streakWindowStart = workingDaysDesc[workingDaysDesc.length - 1] ?? windowStart;

  const [
    students,
    dayCheckIns,
    dayLeaves,
    dayActivities,
    recentCheckIns,
    recentLeaves,
    recentWorklogs,
    recentExtensions,
    recentCheckInOverrides,
    recentDeductions,
    openTasks,
    recentActivities,
    recentLinkedinPosts,
    pSkillProfiles,
  ] = await Promise.all([
    prisma.user.findMany({
      where: {
        role: { in: ["STUDENT", "STUDENT_ADMIN"] },
        systemStatus: "ACTIVE",
      },
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        email: true,
        rollNo: true,
        department: true,
        year: true,
        domain: true,
        scholarMode: true,
        rewardPoints: true,
      },
    }),
    prisma.checkInRecord.findMany({
      where: { date: selectedDate },
      select: {
        userId: true,
        checkInAt: true,
        checkOutAt: true,
        totalMinutes: true,
        status: true,
        checkoutOverride: true,
        checkoutViaExtension: true,
      },
    }),
    prisma.leaveRequest.findMany({
      where: {
        status: "APPROVED",
        activityId: null,
        leaveType: { not: "Activity Leave" },
        fromDate: { lte: `${selectedDate}T23:59` },
        toDate: { gte: selectedDate },
      },
      select: {
        userId: true,
        leaveType: true,
      },
    }),
    prisma.activity.findMany({
      where: {
        date: selectedDate,
        status: { not: "CANCELLED" },
      },
      select: {
        id: true,
        title: true,
        assignments: { select: { userId: true } },
        attendances: { select: { userId: true, startAt: true, endAt: true } },
        leaves: { where: { status: "APPROVED" }, select: { userId: true } },
      },
    }),
    prisma.checkInRecord.findMany({
      where: { date: { gte: windowStart, lte: today } },
      select: {
        userId: true,
        checkInAt: true,
        checkOutAt: true,
      },
    }),
    prisma.leaveRequest.findMany({
      where: {
        activityId: null,
        leaveType: { not: "Activity Leave" },
        fromDate: { gte: windowStart },
        status: { in: ["APPROVED", "PENDING", "REJECTED"] },
      },
      select: {
        userId: true,
        leaveType: true,
        status: true,
      },
    }),
    prisma.worklog.findMany({
      where: {
        date: { gte: windowStart, lte: today },
      },
      select: {
        userId: true,
        date: true,
        status: true,
      },
    }),
    prisma.extensionRequest.findMany({
      where: {
        createdAt: { gte: new Date(`${windowStart}T00:00:00.000Z`) },
      },
      select: {
        userId: true,
        type: true,
        status: true,
      },
    }),
    prisma.checkInRecord.findMany({
      where: {
        date: { gte: windowStart },
        OR: [{ checkoutOverride: true }, { checkoutViaExtension: true }],
      },
      select: {
        userId: true,
        checkoutOverride: true,
        checkoutViaExtension: true,
      },
    }),
    prisma.rewardTransaction.findMany({
      where: {
        points: { lt: 0 },
        createdAt: { gte: new Date(`${windowStart}T00:00:00.000Z`) },
      },
      select: {
        userId: true,
        category: true,
        ruleCode: true,
        points: true,
      },
    }),
    prisma.task.findMany({
      where: {
        assigneeId: { not: null },
        status: { in: ["TODO", "IN_PROGRESS", "OVERDUE", "SUBMITTED", "BLOCKED"] },
      },
      select: {
        assigneeId: true,
        status: true,
      },
    }),
    prisma.activity.findMany({
      where: {
        date: { gte: windowStart, lte: today },
        status: { not: "CANCELLED" },
      },
      select: {
        id: true,
        assignments: { select: { userId: true } },
        attendances: { select: { userId: true, startAt: true, endAt: true } },
        leaves: { where: { status: "APPROVED" }, select: { userId: true } },
      },
    }),
    prisma.linkedinPost.findMany({
      where: { postedOn: { gte: windowStart } },
      select: { userId: true },
    }),
    prisma.studentPSkillProfile
      ? prisma.studentPSkillProfile
          .findMany({ select: { userId: true, totalCount: true } })
          .catch(() => [])
      : Promise.resolve([]),
  ]);

  const checkInByUser = new Map(dayCheckIns.map((c) => [c.userId, c]));
  const dayLeaveByUser = new Map<string, string>();
  for (const lv of dayLeaves) {
    if (!dayLeaveByUser.has(lv.userId)) dayLeaveByUser.set(lv.userId, lv.leaveType);
  }

  // Activity missed on selectedDate
  const activityMissedByUser = new Map<string, string[]>();
  for (const act of dayActivities) {
    const attendedSet = new Set(
      act.attendances.filter((a) => Boolean(a.startAt || a.endAt)).map((a) => a.userId)
    );
    const leaveSet = new Set(act.leaves.map((l) => l.userId));
    for (const assign of act.assignments) {
      if (!attendedSet.has(assign.userId) && !leaveSet.has(assign.userId)) {
        const list = activityMissedByUser.get(assign.userId) ?? [];
        list.push(act.title);
        activityMissedByUser.set(assign.userId, list);
      }
    }
  }

  // 30d Activity stats per user
  const activity30dMap = new Map<string, { assigned: number; attended: number; missed: number }>();
  for (const act of recentActivities) {
    const attendedSet = new Set(
      act.attendances.filter((a) => Boolean(a.startAt || a.endAt)).map((a) => a.userId)
    );
    const leaveSet = new Set(act.leaves.map((l) => l.userId));
    for (const assign of act.assignments) {
      const cur = activity30dMap.get(assign.userId) ?? { assigned: 0, attended: 0, missed: 0 };
      cur.assigned += 1;
      if (attendedSet.has(assign.userId)) cur.attended += 1;
      else if (!leaveSet.has(assign.userId)) cur.missed += 1;
      activity30dMap.set(assign.userId, cur);
    }
  }

  // 30d Check-in counts per user
  const checkIn30dMap = new Map<string, { daysIn: number; daysOut: number }>();
  for (const c of recentCheckIns) {
    const cur = checkIn30dMap.get(c.userId) ?? { daysIn: 0, daysOut: 0 };
    if (c.checkInAt) cur.daysIn += 1;
    if (c.checkOutAt) cur.daysOut += 1;
    checkIn30dMap.set(c.userId, cur);
  }

  // 30d Deductions map
  const deductionMap = new Map<
    string,
    { total: number; attendance: number; worklog: number; leave: number; activity: number; other: number }
  >();
  for (const tx of recentDeductions) {
    const cur = deductionMap.get(tx.userId) ?? {
      total: 0,
      attendance: 0,
      worklog: 0,
      leave: 0,
      activity: 0,
      other: 0,
    };
    const pts = Math.abs(tx.points);
    cur.total += pts;
    if (tx.ruleCode.includes("ACTIVITY")) cur.activity += pts;
    else if (tx.category === "ATTENDANCE") cur.attendance += pts;
    else if (tx.category === "WORKLOG") cur.worklog += pts;
    else if (tx.category === "LEAVE" || tx.category === "ON_DUTY") cur.leave += pts;
    else cur.other += pts;
    deductionMap.set(tx.userId, cur);
  }

  // 30d Leave stats
  const leaveStats = new Map<string, { count: number; approved: number; pending: number; odCount: number }>();
  for (const lv of recentLeaves) {
    const cur = leaveStats.get(lv.userId) ?? { count: 0, approved: 0, pending: 0, odCount: 0 };
    cur.count += 1;
    if (lv.status === "APPROVED") cur.approved += 1;
    else if (lv.status === "PENDING") cur.pending += 1;
    if (lv.leaveType.toLowerCase().includes("duty")) cur.odCount += 1;
    leaveStats.set(lv.userId, cur);
  }

  // Worklogs & streak
  const worklogDatesByUser = new Map<string, Set<string>>();
  const worklog30dMap = new Map<string, { total: number; flagged: number }>();
  for (const wl of recentWorklogs) {
    if (wl.date >= streakWindowStart) {
      const set = worklogDatesByUser.get(wl.userId) ?? new Set<string>();
      set.add(wl.date);
      worklogDatesByUser.set(wl.userId, set);
    }
    const cur = worklog30dMap.get(wl.userId) ?? { total: 0, flagged: 0 };
    cur.total += 1;
    if (wl.status === "FLAGGED") cur.flagged += 1;
    worklog30dMap.set(wl.userId, cur);
  }

  // Extensions & overrides
  const extOverrideMap = new Map<
    string,
    { extensions: number; approvedExt: number; worklogExt: number; checkoutExt: number; overrides: number }
  >();
  for (const ext of recentExtensions) {
    const cur = extOverrideMap.get(ext.userId) ?? {
      extensions: 0,
      approvedExt: 0,
      worklogExt: 0,
      checkoutExt: 0,
      overrides: 0,
    };
    cur.extensions += 1;
    if (ext.status === "APPROVED") cur.approvedExt += 1;
    if (ext.type === "CHECKOUT") cur.checkoutExt += 1;
    else cur.worklogExt += 1;
    extOverrideMap.set(ext.userId, cur);
  }
  for (const ov of recentCheckInOverrides) {
    const cur = extOverrideMap.get(ov.userId) ?? {
      extensions: 0,
      approvedExt: 0,
      worklogExt: 0,
      checkoutExt: 0,
      overrides: 0,
    };
    if (ov.checkoutOverride) cur.overrides += 1;
    extOverrideMap.set(ov.userId, cur);
  }

  // Tasks, LinkedIn, P-Skills
  const taskMap = new Map<string, { open: number; overdue: number }>();
  for (const t of openTasks) {
    if (!t.assigneeId) continue;
    const cur = taskMap.get(t.assigneeId) ?? { open: 0, overdue: 0 };
    cur.open += 1;
    if (t.status === "OVERDUE") cur.overdue += 1;
    taskMap.set(t.assigneeId, cur);
  }
  const linkedinCountMap = new Map<string, number>();
  for (const p of recentLinkedinPosts) {
    linkedinCountMap.set(p.userId, (linkedinCountMap.get(p.userId) ?? 0) + 1);
  }
  const pSkillMap = new Map<string, number>(pSkillProfiles.map((p) => [p.userId, p.totalCount]));

  const isSelectedSunday = isSundayDayKey(selectedDate);
  let notCheckedInCount = 0;
  let notCheckedOutCount = 0;
  let leaveOverrideCount = 0;
  let activityMissedCount = 0;

  // Build unified 360-degree profile per student
  const studentProfiles = students.map((s) => {
    const rec = checkInByUser.get(s.id);
    const onLeaveType = dayLeaveByUser.get(s.id) ?? null;
    const missedActivities = activityMissedByUser.get(s.id) ?? [];

    const notCheckedIn = !isSelectedSunday && !rec?.checkInAt && !onLeaveType;
    const notCheckedOut = Boolean(rec?.checkInAt && !rec?.checkOutAt);
    const hasLeaveOverride = Boolean(onLeaveType && rec?.checkInAt);
    const hasCheckoutOverride = Boolean(rec?.checkoutOverride || rec?.checkoutViaExtension);
    const hasActivityMissed = missedActivities.length > 0;

    if (notCheckedIn) notCheckedInCount++;
    if (notCheckedOut) notCheckedOutCount++;
    if (hasLeaveOverride || hasCheckoutOverride) leaveOverrideCount++;
    if (hasActivityMissed) activityMissedCount++;

    const wlDates = worklogDatesByUser.get(s.id) ?? new Set<string>();
    let consecutiveMissed = 0;
    for (const dk of workingDaysDesc) {
      if (wlDates.has(dk)) break;
      consecutiveMissed++;
    }
    const totalMissed14d = workingDaysDesc.filter((dk) => !wlDates.has(dk)).length;

    const ded = deductionMap.get(s.id) ?? {
      total: 0,
      attendance: 0,
      worklog: 0,
      leave: 0,
      activity: 0,
      other: 0,
    };
    const lv = leaveStats.get(s.id) ?? { count: 0, approved: 0, pending: 0, odCount: 0 };
    const ext = extOverrideMap.get(s.id) ?? {
      extensions: 0,
      approvedExt: 0,
      worklogExt: 0,
      checkoutExt: 0,
      overrides: 0,
    };
    const wl30 = worklog30dMap.get(s.id) ?? { total: 0, flagged: 0 };
    const act30 = activity30dMap.get(s.id) ?? { assigned: 0, attended: 0, missed: 0 };
    const ci30 = checkIn30dMap.get(s.id) ?? { daysIn: 0, daysOut: 0 };
    const tasks = taskMap.get(s.id) ?? { open: 0, overdue: 0 };
    const linkedinPosts30d = linkedinCountMap.get(s.id) ?? 0;
    const pSkillCount = pSkillMap.get(s.id) ?? 0;

    const riskScore =
      (notCheckedIn ? 2 : 0) +
      (notCheckedOut ? 1 : 0) +
      (consecutiveMissed >= 3 ? 3 : consecutiveMissed >= 1 ? 1 : 0) +
      (tasks.overdue > 0 ? 2 : 0) +
      (act30.missed > 0 ? 2 : 0) +
      (ded.total >= 5 ? 3 : ded.total > 0 ? 1 : 0);

    const riskLevel: "HIGH" | "WATCH" | "HEALTHY" =
      riskScore >= 5 ? "HIGH" : riskScore >= 2 ? "WATCH" : "HEALTHY";

    return {
      userId: s.id,
      name: s.name,
      email: s.email,
      rollNo: s.rollNo,
      department: s.department,
      year: s.year,
      domain: s.domain,
      scholarMode: s.scholarMode ?? "",
      rewardPoints: s.rewardPoints,
      riskLevel,
      riskScore,
      today: {
        checkedIn: Boolean(rec?.checkInAt),
        checkedOut: Boolean(rec?.checkOutAt),
        notCheckedIn,
        notCheckedOut,
        onLeaveType,
        hasLeaveOverride,
        hasCheckoutOverride,
        missedActivities,
        hasActivityMissed,
      },
      checkIn30d: ci30,
      worklog: {
        consecutiveMissed,
        totalMissed14d,
        submitted30d: wl30.total,
        flagged30d: wl30.flagged,
      },
      leaves30d: lv,
      extensions30d: ext,
      activities30d: act30,
      tasks,
      linkedinPosts30d,
      pSkillCount,
      deductions30d: {
        total: Math.round(ded.total * 100) / 100,
        attendance: Math.round(ded.attendance * 100) / 100,
        worklog: Math.round(ded.worklog * 100) / 100,
        leave: Math.round(ded.leave * 100) / 100,
        activity: Math.round(ded.activity * 100) / 100,
        other: Math.round(ded.other * 100) / 100,
      },
    };
  });

  const years = Array.from(new Set(students.map((s) => s.year).filter(Boolean))).sort();
  const departments = Array.from(new Set(students.map((s) => s.department).filter(Boolean))).sort();

  return ok({
    selectedDate,
    isSelectedSunday,
    filters: { years, departments },
    dailySummary: {
      notCheckedInCount,
      notCheckedOutCount,
      leaveOverrideCount,
      activityMissedCount,
      totalFlagged: studentProfiles.filter(
        (p) =>
          p.today.notCheckedIn ||
          p.today.notCheckedOut ||
          p.today.hasLeaveOverride ||
          p.today.hasCheckoutOverride ||
          p.today.hasActivityMissed
      ).length,
      highRiskCount: studentProfiles.filter((p) => p.riskLevel === "HIGH").length,
    },
    students: studentProfiles,
  });
});
