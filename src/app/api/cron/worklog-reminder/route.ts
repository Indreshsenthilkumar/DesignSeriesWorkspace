import { fail, handler, ok } from "@/lib/api";
import { getLeaveMinutesOnDay, parseDateTimeBoundary } from "@/lib/attendance-leave";
import { isSundayDayKey, toDayKey } from "@/lib/dates";
import { doesHolidayApplyToUser } from "@/lib/holidays";
import { prisma } from "@/lib/prisma";
import { isAuthorizedCronRequest, sendUserPush } from "@/lib/push";

/**
 * Daily 7:30 PM IST (14:00 UTC) Worklog Reminder Cron:
 * Notifies active students who have NOT submitted today's worklog
 * and do NOT have an active approved leave covering today.
 */
export const GET = handler(async (request: Request) => {
  if (!isAuthorizedCronRequest(request.headers.get("authorization"))) {
    return fail("Unauthorized", 401);
  }

  const today = toDayKey();
  if (isSundayDayKey(today)) {
    return ok({ skipped: true, reason: "Sunday", notified: 0 });
  }

  const [students, todayWorklogs, approvedLeaves, todayHolidays] = await Promise.all([
    prisma.user.findMany({
      where: {
        systemStatus: "ACTIVE",
        role: { in: ["STUDENT", "STUDENT_ADMIN"] },
      },
      select: { id: true, year: true, domain: true },
    }),
    prisma.worklog.findMany({
      where: { date: today },
      select: { userId: true },
    }),
    prisma.leaveRequest.findMany({
      where: { status: "APPROVED" },
      select: { userId: true, leaveType: true, activityId: true, fromDate: true, toDate: true },
    }),
    prisma.scheduledHoliday.findMany({
      where: { date: today },
      select: { date: true, targetType: true, targetYears: true, targetDomains: true, targetUserIds: true },
    }),
  ]);

  const loggedUserIds = new Set(todayWorklogs.map((w) => w.userId));
  const leaveUserIds = new Set<string>();
  for (const lr of approvedLeaves) {
    if (lr.leaveType === "Activity Leave" || lr.activityId) continue;
    const from = parseDateTimeBoundary(lr.fromDate, false);
    const to = parseDateTimeBoundary(lr.toDate, true);
    if (!from || !to) continue;
    if (today >= from.day && today <= to.day) {
      if ((today !== from.day && today !== to.day) || getLeaveMinutesOnDay(today, lr) !== null) {
        leaveUserIds.add(lr.userId);
      }
    }
  }

  const targetUserIds: string[] = [];
  for (const s of students) {
    if (loggedUserIds.has(s.id)) continue;
    if (leaveUserIds.has(s.id)) continue;
    if (todayHolidays.some((h) => doesHolidayApplyToUser(h, s))) continue;
    targetUserIds.push(s.id);
  }

  let sentCount = 0;
  await Promise.allSettled(
    targetUserIds.map(async (uid) => {
      await sendUserPush({
        userId: uid,
        title: "Worklog Reminder · 7:30 PM",
        body: `You haven't logged today's worklog (${today}) yet. Submit before midnight to avoid reward deduction.`,
        url: "/worklog",
        tag: `worklog-reminder-${today}`,
      });
      sentCount += 1;
    })
  );

  return ok({
    date: today,
    eligibleMissing: targetUserIds.length,
    notified: sentCount,
  });
});
