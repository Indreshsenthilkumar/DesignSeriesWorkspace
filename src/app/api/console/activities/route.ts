import { NextRequest } from "next/server";
import { z } from "zod";

import { audit, fail, handler, ok } from "@/lib/api";
import {
  ACTIVITY_MODES,
  ACTIVITY_STATUSES,
  ACTIVITY_TARGET_TYPES,
  ACTIVITY_TYPES,
  parseStringArrayJson,
  resolveActivityParticipationStatus,
} from "@/lib/activities";
import { requireApiPermission } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { sendUserPush } from "@/lib/push";

const createActivitySchema = z.object({
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(4000).optional().default(""),
  activityType: z.enum(ACTIVITY_TYPES).default("EXTRA_CLASS"),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD"),
  repeatUntilDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  excludeSundays: z.boolean().optional().default(true),
  startTime: z.string().regex(/^\d{2}:\d{2}$/, "Start time must be HH:mm"),
  endTime: z.string().regex(/^\d{2}:\d{2}$/, "End time must be HH:mm"),
  mode: z.enum(ACTIVITY_MODES).default("OFFLINE"),
  location: z.string().trim().max(240).optional().default(""),
  targetType: z.enum(ACTIVITY_TARGET_TYPES).default("CUSTOM"),
  targetYears: z.array(z.string().trim().min(1)).optional().default([]),
  targetDepartments: z.array(z.string().trim().min(1)).optional().default([]),
  targetDomains: z.array(z.string().trim().min(1)).optional().default([]),
  targetScholarModes: z.array(z.string().trim().min(1)).optional().default([]),
  targetGenders: z.array(z.string().trim().min(1)).optional().default([]),
  userIds: z.array(z.string().trim().min(1)).optional().default([]),
  status: z.enum(["DRAFT", "SCHEDULED"]).optional().default("SCHEDULED"),
  startOtpGraceMinutes: z.number().int().min(0).max(180).optional().default(15),
  endOtpGraceMinutes: z.number().int().min(0).max(180).optional().default(15),
  requireBothOtps: z.boolean().optional().default(true),
  allowLateStart: z.boolean().optional().default(true),
  rewardDeductionEnabled: z.boolean().optional().default(false),
  rewardDeductionPoints: z.number().min(0).max(500).optional().default(0),
});

export const GET = handler(async (req: NextRequest) => {
  await requireApiPermission("permCheckIn");

  const url = new URL(req.url);
  const search = (url.searchParams.get("search") ?? "").trim().toLowerCase();
  const typeFilter = url.searchParams.get("type") ?? "";
  const statusFilter = url.searchParams.get("status") ?? "";
  const dateFilter = url.searchParams.get("date") ?? "";
  const page = Math.max(1, Number(url.searchParams.get("page") ?? "1") || 1);
  const pageSize = Math.min(
    50,
    Math.max(5, Number(url.searchParams.get("pageSize") ?? "15") || 15)
  );

  // Guard against un-migrated local/preview DBs
  if (!("activity" in prisma) || !(prisma as { activity?: unknown }).activity) {
    return ok({
      migrationPending: true,
      overview: {
        totalActivities: 0,
        scheduledActivities: 0,
        activeActivities: 0,
        completedActivities: 0,
        cancelledActivities: 0,
        totalAssignedStudents: 0,
        completedParticipation: 0,
        inProgress: 0,
        notStarted: 0,
        approvedLeave: 0,
        missedAttendance: 0,
      },
      activities: [],
      total: 0,
      page,
      pageSize,
      students: [],
      years: [],
      departments: [],
    });
  }

  const [allActivities, students] = await Promise.all([
    prisma.activity.findMany({
      orderBy: [{ date: "asc" }, { startTime: "asc" }, { createdAt: "asc" }],
      include: {
        assignments: { select: { userId: true } },
        attendances: {
          select: { userId: true, startAt: true, endAt: true, durationMinutes: true },
        },
        leaves: { select: { userId: true, status: true } },
        otps: {
          select: { id: true, kind: true, codeDisplay: true, isActive: true, expiresAt: true },
        },
      },
    }),
    prisma.user.findMany({
      where: { systemStatus: "ACTIVE", role: { in: ["STUDENT", "STUDENT_ADMIN"] } },
      select: {
        id: true,
        name: true,
        rollNo: true,
        year: true,
        department: true,
        domain: true,
        gender: true,
        scholarMode: true,
      },
      orderBy: [{ year: "asc" }, { department: "asc" }, { name: "asc" }],
    }),
  ]);

  const now = new Date();
  const overview = {
    totalActivities: allActivities.length,
    scheduledActivities: 0,
    activeActivities: 0,
    completedActivities: 0,
    cancelledActivities: 0,
    totalAssignedStudents: 0,
    completedParticipation: 0,
    inProgress: 0,
    notStarted: 0,
    approvedLeave: 0,
    missedAttendance: 0,
  };

  const enriched = allActivities.map((act) => {
    if (act.status === "SCHEDULED") overview.scheduledActivities += 1;
    else if (act.status === "ACTIVE") overview.activeActivities += 1;
    else if (act.status === "COMPLETED") overview.completedActivities += 1;
    else if (act.status === "CANCELLED") overview.cancelledActivities += 1;

    const attendanceMap = new Map(act.attendances.map((a) => [a.userId, a]));
    const leaveMap = new Map(act.leaves.map((l) => [l.userId, l]));

    let completedCount = 0;
    let inProgressCount = 0;
    let notStartedCount = 0;
    let approvedLeaveCount = 0;
    let pendingLeaveCount = 0;
    let missedCount = 0;

    for (const assign of act.assignments) {
      overview.totalAssignedStudents += 1;
      const pStatus = resolveActivityParticipationStatus({
        activity: act,
        attendance: attendanceMap.get(assign.userId) ?? null,
        leave: leaveMap.get(assign.userId) ?? null,
        now,
      });
      if (pStatus === "COMPLETED") {
        completedCount += 1;
        overview.completedParticipation += 1;
      } else if (pStatus === "IN_PROGRESS") {
        inProgressCount += 1;
        overview.inProgress += 1;
      } else if (pStatus === "APPROVED_LEAVE") {
        approvedLeaveCount += 1;
        overview.approvedLeave += 1;
      } else if (pStatus === "PENDING_LEAVE") {
        pendingLeaveCount += 1;
        notStartedCount += 1;
        overview.notStarted += 1;
      } else if (pStatus === "MISSED") {
        missedCount += 1;
        overview.missedAttendance += 1;
      } else if (pStatus === "NOT_STARTED") {
        notStartedCount += 1;
        overview.notStarted += 1;
      }
    }

    return {
      id: act.id,
      title: act.title,
      description: act.description,
      activityType: act.activityType,
      date: act.date,
      startTime: act.startTime,
      endTime: act.endTime,
      mode: act.mode,
      location: act.location,
      targetType: act.targetType,
      targetYears: parseStringArrayJson(act.targetYearsJson),
      targetDepartments: parseStringArrayJson(act.targetDepartmentsJson),
      status: act.status,
      startOtpGraceMinutes: act.startOtpGraceMinutes,
      endOtpGraceMinutes: act.endOtpGraceMinutes,
      requireBothOtps: act.requireBothOtps,
      allowLateStart: act.allowLateStart,
      rewardDeductionEnabled: act.rewardDeductionEnabled,
      rewardDeductionPoints: act.rewardDeductionPoints,
      assignedCount: act.assignments.length,
      completedCount,
      inProgressCount,
      notStartedCount,
      approvedLeaveCount,
      pendingLeaveCount,
      missedCount,
      hasStartOtp: act.otps.some((o) => o.kind === "START"),
      activeOtps: act.otps.filter((o) => o.isActive && o.expiresAt > now),
      createdAt: act.createdAt,
    };
  });

  const filtered = enriched.filter((item) => {
    if (typeFilter && item.activityType !== typeFilter) return false;
    if (statusFilter && item.status !== statusFilter) return false;
    if (dateFilter && item.date !== dateFilter) return false;
    if (search) {
      const hay = `${item.title} ${item.location} ${item.activityType}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });

  const total = filtered.length;
  const startIdx = (page - 1) * pageSize;
  const paginated = filtered.slice(startIdx, startIdx + pageSize);

  const years = Array.from(
    new Set(students.map((s) => s.year).filter(Boolean))
  ).sort();
  const departments = Array.from(
    new Set(students.map((s) => s.department).filter(Boolean))
  ).sort();

  return ok({
    migrationPending: false,
    overview,
    activities: paginated,
    total,
    page,
    pageSize,
    students,
    years,
    departments,
  });
});

export const POST = handler(async (req: NextRequest) => {
  const actor = await requireApiPermission("permCheckIn");
  const body = await req.json();
  const parsed = createActivitySchema.safeParse(body);
  if (!parsed.success) {
    return fail(parsed.error.issues[0]?.message ?? "Invalid activity payload", 400);
  }

  const data = parsed.data;
  if (data.endTime <= data.startTime) {
    return fail("End time must be after start time.", 400);
  }

  // Resolve assigned students dynamically & deduplicate
  const activeStudents = await prisma.user.findMany({
    where: { systemStatus: "ACTIVE", role: { in: ["STUDENT", "STUDENT_ADMIN"] } },
    select: {
      id: true,
      year: true,
      department: true,
      domain: true,
      gender: true,
      scholarMode: true,
    },
  });

  const hasSubFilters =
    data.targetDomains.length > 0 ||
    data.targetScholarModes.length > 0 ||
    data.targetGenders.length > 0;

  const yearSet = new Set(data.targetYears);
  const deptSet = new Set(data.targetDepartments);
  const domainSet = new Set(data.targetDomains);
  const scholarSet = new Set(data.targetScholarModes.map((m) => m.toUpperCase()));
  const genderSet = new Set(data.targetGenders.map((g) => g.toLowerCase()));

  const matchesAudienceFilters = (s: (typeof activeStudents)[number]) => {
    if (yearSet.size > 0 && !yearSet.has(s.year)) return false;
    if (deptSet.size > 0 && !deptSet.has(s.department)) return false;
    if (domainSet.size > 0 && !domainSet.has(s.domain)) return false;
    if (scholarSet.size > 0) {
      const modeVal = (s.scholarMode || "").trim().toUpperCase();
      if (scholarSet.has("NOT_SET")) {
        if (modeVal !== "" && !scholarSet.has(modeVal)) return false;
      } else if (!scholarSet.has(modeVal)) {
        return false;
      }
    }
    if (genderSet.size > 0) {
      const gVal = (s.gender || "").trim().toLowerCase();
      if (!genderSet.has(gVal)) return false;
    }
    return true;
  };

  const assignedSet = new Set<string>();
  if (data.targetType === "ALL") {
    for (const s of activeStudents) {
      if (matchesAudienceFilters(s)) assignedSet.add(s.id);
    }
  } else if (data.targetType === "YEAR") {
    for (const s of activeStudents) {
      if (yearSet.has(s.year) && matchesAudienceFilters(s)) assignedSet.add(s.id);
    }
  } else if (data.targetType === "DEPARTMENT") {
    for (const s of activeStudents) {
      if (deptSet.has(s.department) && matchesAudienceFilters(s)) assignedSet.add(s.id);
    }
  } else if (
    hasSubFilters ||
    data.targetYears.length > 0 ||
    data.targetDepartments.length > 0
  ) {
    for (const s of activeStudents) {
      if (matchesAudienceFilters(s)) assignedSet.add(s.id);
    }
  }
  // Always merge explicitly selected userIds (supports CUSTOM and mixed selection)
  const validStudentIds = new Set(activeStudents.map((s) => s.id));
  for (const uid of data.userIds) {
    if (validStudentIds.has(uid)) assignedSet.add(uid);
  }

  if (assignedSet.size === 0) {
    return fail("Select at least one active student to assign this activity.", 400);
  }

  // Build list of dates (single day or daily schedule series up to repeatUntilDate)
  const targetDates: string[] = [];
  if (data.repeatUntilDate && data.repeatUntilDate >= data.date) {
    const startD = new Date(`${data.date}T00:00:00Z`);
    const endD = new Date(`${data.repeatUntilDate}T00:00:00Z`);
    for (
      let cur = new Date(startD);
      cur.getTime() <= endD.getTime() && targetDates.length < 60;
      cur.setUTCDate(cur.getUTCDate() + 1)
    ) {
      if (data.excludeSundays && cur.getUTCDay() === 0) continue;
      targetDates.push(cur.toISOString().slice(0, 10));
    }
  }
  if (targetDates.length === 0) {
    targetDates.push(data.date);
  }

  const assignedList = Array.from(assignedSet);
  const createdActivities = await prisma.$transaction(async (tx) => {
    const list = [];
    for (const dayKey of targetDates) {
      const activity = await tx.activity.create({
        data: {
          title: data.title,
          description: data.description,
          activityType: data.activityType,
          date: dayKey,
          startTime: data.startTime,
          endTime: data.endTime,
          mode: data.mode,
          location: data.location,
          targetType: data.targetType,
          targetYearsJson: JSON.stringify(data.targetYears),
          targetDepartmentsJson: JSON.stringify(data.targetDepartments),
          status: data.status as (typeof ACTIVITY_STATUSES)[number],
          startOtpGraceMinutes: data.startOtpGraceMinutes,
          endOtpGraceMinutes: data.endOtpGraceMinutes,
          requireBothOtps: data.requireBothOtps,
          allowLateStart: data.allowLateStart,
          rewardDeductionEnabled: data.rewardDeductionEnabled,
          rewardDeductionPoints: data.rewardDeductionEnabled
            ? data.rewardDeductionPoints
            : 0,
          createdById: actor.id,
        },
      });

      await tx.activityAssignment.createMany({
        data: assignedList.map((userId) => ({
          activityId: activity.id,
          userId,
          assignedById: actor.id,
        })),
        skipDuplicates: true,
      });

      list.push(activity);
    }
    return list;
  });

  const created = createdActivities[0];

  await audit(
    actor.id,
    "ACTIVITY_CREATED",
    "Activity",
    created.id,
    {
      title: created.title,
      date: created.date,
      createdDaysCount: createdActivities.length,
      assignedCount: assignedSet.size,
      targetType: data.targetType,
    }
  );

  if (created.status !== "DRAFT" && assignedSet.size > 0) {
    const recipientIds = Array.from(assignedSet);
    await Promise.allSettled(
      recipientIds.map((uid) =>
        sendUserPush({
          userId: uid,
          title: `New Activity: ${created.title}`,
          body: `${created.date} · ${created.startTime}–${created.endTime} IST${created.location ? ` · ${created.location}` : ""}`,
          url: "/checkin?tab=activities",
          tag: `activity-assign-${created.id}`,
        })
      )
    );
  }

  return ok(
    {
      activity: created,
      createdCount: createdActivities.length,
      assignedCount: assignedSet.size,
    },
    201
  );
});
