import { after } from "next/server";
import { z } from "zod";

import { audit, fail, handler, ok } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { toDayKey } from "@/lib/dates";
import { sendUserPush } from "@/lib/push";
import { calculateDuration, getLeaveFieldGroup, matchesMentor, requiresBipLoggerId } from "@/lib/leaves";
import {
  calculateAcademicLeaveBreakdown,
  isFreeAllowanceLeaveType,
  parseNonWorkingWeekdays,
} from "@/lib/leave-allowance";
import { isAdminLike, type PermissionSubject } from "@/lib/permissions";
import { ensureDefaultPolicyAndRules, markUserRewardDirtyOp, resolvePolicyForYear } from "@/lib/rewards-engine";

const createLeaveSchema = z
  .object({
    leaveType: z.string().min(1, "Please select a leave type."),
    activityId: z.string().optional(),
    fromDate: z.string().min(1, "Please provide the from date and time."),
    toDate: z.string().min(1, "Please provide the to date and time."),
    reason: z.string().default(""),
    remarks: z.string().default(""),
    venueDetails: z.string().default(""),
    companyDetails: z.string().default(""),
    bipLoggerId: z.string().trim().default(""),
  })
  .superRefine((data, ctx) => {
    const from = new Date(data.fromDate);
    const to = new Date(data.toDate);

    if (isNaN(from.getTime())) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Invalid From Date", path: ["fromDate"] });
    }
    if (isNaN(to.getTime())) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Invalid To Date", path: ["toDate"] });
    }
    if (from.getTime() > to.getTime()) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "To Date must be after From Date", path: ["toDate"] });
    }

    const group = getLeaveFieldGroup(data.leaveType);
    if (group === "REASON_ONLY") {
      const combined = (data.reason || data.remarks || "").trim();
      if (combined.length < 3) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Reason is required (at least 3 characters).", path: ["reason"] });
      }
    } else if (group === "REMARKS_VENUE") {
      if (!data.remarks.trim()) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Remarks are required.", path: ["remarks"] });
      }
      if (!data.venueDetails.trim()) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Venue details are required.", path: ["venueDetails"] });
      }
    } else if (group === "REMARKS_COMPANY") {
      if (!data.remarks.trim()) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Remarks are required.", path: ["remarks"] });
      }
      if (!data.companyDetails.trim()) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Company details are required.", path: ["companyDetails"] });
      }
      if (requiresBipLoggerId(data.leaveType) && !data.bipLoggerId.trim()) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "BIP Logger ID is required for this On-Duty leave type.", path: ["bipLoggerId"] });
      }
    } else if (group === "REMARKS_VENUE_COMPANY") {
      if (!data.remarks.trim()) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Remarks are required.", path: ["remarks"] });
      }
      if (!data.venueDetails.trim()) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Venue details are required.", path: ["venueDetails"] });
      }
      if (!data.companyDetails.trim()) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Company details are required.", path: ["companyDetails"] });
      }
      if (requiresBipLoggerId(data.leaveType) && !data.bipLoggerId.trim()) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "BIP Logger ID is required for this On-Duty leave type.", path: ["bipLoggerId"] });
      }
    }
  });

async function computeServerLeaveDuration(params: {
  leaveType: string;
  fromDate: string;
  toDate: string;
  user: { id: string; year?: string | null; domain?: string | null };
}) {
  if (!isFreeAllowanceLeaveType(params.leaveType)) {
    return calculateDuration(params.fromDate, params.toDate);
  }

  const [scheduledHolidays, rewardPolicy] = await Promise.all([
    prisma.scheduledHoliday.findMany({
      select: {
        date: true,
        targetType: true,
        targetYears: true,
        targetDomains: true,
        targetUserIds: true,
      },
    }),
    ensureDefaultPolicyAndRules(),
  ]);
  const effectivePolicy = resolvePolicyForYear(rewardPolicy, params.user.year);
  const excessRule = effectivePolicy.rules.find((r) => r.code === "EXCESS_LEAVE_DEDUCTION");
  const nonWorkingWeekdays = parseNonWorkingWeekdays(excessRule?.configJson);

  return calculateAcademicLeaveBreakdown({
    leaveType: params.leaveType,
    fromDate: params.fromDate,
    toDate: params.toDate,
    user: params.user,
    scheduledHolidays,
    nonWorkingWeekdays,
  }).formattedDuration;
}

export const POST = handler(async (request: Request) => {
  const user = await requireApiUser();
  const data = createLeaveSchema.parse(await request.json());

  const todayIst = toDayKey();
  if (data.fromDate.slice(0, 10) < todayIst || data.toDate.slice(0, 10) < todayIst) {
    return fail("Past dates are not allowed for leave requests. Please choose today or a future date.", 422);
  }

  const existingDuplicate = await prisma.leaveRequest.findFirst({
    where: {
      userId: user.id,
      leaveType: data.leaveType,
      fromDate: data.fromDate,
      toDate: data.toDate,
      status: { in: ["PENDING", "APPROVED"] },
    },
    select: { id: true },
  });
  if (existingDuplicate) {
    return fail("A leave request with the same category and date range already exists.", 409);
  }

  const duration = await computeServerLeaveDuration({
    leaveType: data.leaveType,
    fromDate: data.fromDate,
    toDate: data.toDate,
    user: { id: user.id, year: user.year, domain: user.domain },
  });

  // Normalize reason / remarks
  const reason = data.reason.trim() || data.remarks.trim();
  const remarks = data.remarks.trim() || data.reason.trim();

  let resolvedActivityId: string | null = null;
  let resolvedFromDate = data.fromDate;
  let resolvedToDate = data.toDate;

  if (data.leaveType === "Activity Leave") {
    if (!data.activityId) {
      return fail("Please select an assigned activity for Activity Leave.", 400);
    }
    const assignment = await prisma.activityAssignment.findUnique({
      where: { activityId_userId: { activityId: data.activityId, userId: user.id } },
      include: { activity: true },
    });
    if (!assignment) {
      return fail("You are not assigned to the selected activity.", 403);
    }
    if (assignment.activity.status === "CANCELLED" || assignment.activity.status === "COMPLETED") {
      return fail("Leave cannot be applied for a completed or cancelled activity.", 400);
    }
    const existingAtt = await prisma.activityAttendance.findUnique({
      where: { activityId_userId: { activityId: data.activityId, userId: user.id } },
    });
    if (existingAtt?.startAt || existingAtt?.endAt) {
      return fail("You have already recorded attendance for this activity.", 400);
    }
    resolvedActivityId = assignment.activity.id;
    resolvedFromDate = `${assignment.activity.date}T${assignment.activity.startTime}`;
    resolvedToDate = `${assignment.activity.date}T${assignment.activity.endTime}`;
  }

  const leave = await prisma.$transaction(async (tx) => {
    const createdLeave = await tx.leaveRequest.create({
      data: {
        userId: user.id,
        rollNo: user.rollNo || "",
        email: user.email || user.id,
        name: user.name || "",
        department: user.department || "",
        year: user.year || "",
        leaveType: data.leaveType,
        activityId: resolvedActivityId,
        fromDate: resolvedFromDate,
        toDate: resolvedToDate,
        duration,
        reason,
        remarks,
        venueDetails: data.venueDetails.trim(),
        companyDetails:
          requiresBipLoggerId(data.leaveType) && data.bipLoggerId.trim()
            ? `${data.companyDetails.trim()} · BIP Logger ID: ${data.bipLoggerId.trim()}`
            : data.companyDetails.trim(),
        status: "PENDING",
      },
    });

    if (resolvedActivityId) {
      await tx.activityLeave.upsert({
        where: { activityId_userId: { activityId: resolvedActivityId, userId: user.id } },
        create: {
          activityId: resolvedActivityId,
          userId: user.id,
          leaveType: "EVENING_CLASS_LEAVE",
          reason,
          status: "PENDING",
        },
        update: {
          leaveType: "EVENING_CLASS_LEAVE",
          reason,
          status: "PENDING",
          reviewedById: null,
          reviewedAt: null,
          reviewNote: "",
        },
      });
    }

    return createdLeave;
  });

  await audit(user.id, "LEAVE_REQUEST", "LeaveRequest", leave.id, {
    leaveType: data.leaveType,
    fromDate: data.fromDate,
    toDate: data.toDate,
  });

  return ok(leave, 201);
});

// ---------------------------------------------------------------------------

const reviewSchema = z.object({
  id: z.string().min(1),
  status: z.enum(["APPROVED", "REJECTED", "CANCELLED"]).optional(),
  action: z.enum(["REVIEW", "EDIT"]).optional(),
  leaveType: z.string().min(1).optional(),
  fromDate: z.string().min(1).optional(),
  toDate: z.string().min(1).optional(),
  reason: z.string().optional(),
  remarks: z.string().optional(),
  reviewerRemark: z.string().trim().max(400).default(""),
});

export const PATCH = handler(async (request: Request) => {
  const user = await requireApiUser();
  const body = reviewSchema.parse(await request.json());
  const { id, status, action, reviewerRemark } = body;

  const leave = await prisma.leaveRequest.findUnique({
    where: { id },
    include: { user: { select: { id: true, year: true, domain: true, mentorName: true } } },
  });

  if (!leave) return fail("Leave request not found.", 404);

  const isModification =
    action === "EDIT" ||
    (!status && (body.fromDate !== undefined || body.toDate !== undefined || body.leaveType !== undefined));

  if (isModification) {
    const canAdminEdit =
      user.role === "ADMIN" ||
      user.role === "SUPER_ADMIN" ||
      user.role === "STUDENT_ADMIN";
    const isOwnerPending = leave.userId === user.id && leave.status === "PENDING";
    if (!canAdminEdit && !isOwnerPending) {
      return fail("Only administrators can modify approved requests, or owners while pending.", 403);
    }
    if (leave.status === "REJECTED" || leave.status === "CANCELLED") {
      return fail(`Cannot modify a ${leave.status.toLowerCase()} leave request.`, 409);
    }

    const nextLeaveType = body.leaveType ?? leave.leaveType;
    const nextFromDate = body.fromDate ?? leave.fromDate;
    const nextToDate = body.toDate ?? leave.toDate;
    const fromParsed = new Date(nextFromDate);
    const toParsed = new Date(nextToDate);
    if (isNaN(fromParsed.getTime()) || isNaN(toParsed.getTime()) || fromParsed.getTime() > toParsed.getTime()) {
      return fail("Invalid leave date/time range.", 400);
    }

    const duration = await computeServerLeaveDuration({
      leaveType: nextLeaveType,
      fromDate: nextFromDate,
      toDate: nextToDate,
      user: {
        id: leave.userId,
        year: leave.user?.year || leave.year,
        domain: leave.user?.domain || "",
      },
    });

    const updateOp = prisma.leaveRequest.update({
      where: { id },
      data: {
        leaveType: nextLeaveType,
        fromDate: nextFromDate,
        toDate: nextToDate,
        duration,
        ...(body.reason !== undefined ? { reason: body.reason.trim() } : {}),
        ...(body.remarks !== undefined ? { remarks: body.remarks.trim() } : {}),
      },
    });

    const [updated] =
      leave.status === "APPROVED"
        ? await prisma.$transaction([updateOp, markUserRewardDirtyOp(leave.userId)])
        : [await updateOp];

    await audit(user.id, "LEAVE_EDIT", "LeaveRequest", leave.id, {
      previousFromDate: leave.fromDate,
      previousToDate: leave.toDate,
      nextFromDate,
      nextToDate,
      duration,
      wasApproved: leave.status === "APPROVED",
    });

    return ok(updated);
  }

  if (!status) {
    return fail("Status is required.", 400);
  }

  // Student self-cancellation is disabled; only assigned mentor or global admin may cancel on behalf
  if (status === "CANCELLED") {
    const canCancelOthers =
      isAdminLike(user as PermissionSubject) ||
      (user.role === "MENTOR" && matchesMentor(leave.user?.mentorName, user.name));
    if (!canCancelOthers) {
      return fail("Leave cancellation is disabled for students.", 403);
    }
    if (leave.status === "CANCELLED" || leave.status === "REJECTED") {
      return fail(`This leave request has already been ${leave.status.toLowerCase()}.`, 409);
    }
    const wasApproved = leave.status === "APPROVED";
    const cancelOp = prisma.leaveRequest.update({
      where: { id },
      data: { status: "CANCELLED" },
    });
    const [updated] = wasApproved
      ? await prisma.$transaction([cancelOp, markUserRewardDirtyOp(leave.userId)])
      : [await cancelOp];
    await audit(user.id, "LEAVE_CANCEL", "LeaveRequest", leave.id, { wasApproved });
    return ok(updated);
  }

  // Only Admin, Super Admin, and Student+ Admin can approve or reject leave requests.
  const canApprove =
    user.role === "ADMIN" ||
    user.role === "SUPER_ADMIN" ||
    user.role === "STUDENT_ADMIN";

  if (!canApprove) {
    return fail("Only administrators, super administrators, and student+ admins can approve or reject leave requests.", 403);
  }

  const wasApproved = leave.status === "APPROVED";
  const canRejectApproved = wasApproved && status === "REJECTED";

  if (leave.status !== "PENDING" && !canRejectApproved) {
    return fail(`This leave request has already been ${leave.status.toLowerCase()}.`, 409);
  }

  const authoritativeDuration =
    status === "APPROVED"
      ? await computeServerLeaveDuration({
          leaveType: leave.leaveType,
          fromDate: leave.fromDate,
          toDate: leave.toDate,
          user: {
            id: leave.userId,
            year: leave.user?.year || leave.year,
            domain: leave.user?.domain || "",
          },
        })
      : leave.duration;

  const [updated] = await prisma.$transaction(async (tx) => {
    const upd = await tx.leaveRequest.update({
      where: { id },
      data: {
        status,
        duration: authoritativeDuration,
        reviewerId: user.id,
        reviewerRemark,
        reviewedAt: new Date(),
      },
    });

    if (leave.activityId) {
      await tx.activityLeave.updateMany({
        where: { activityId: leave.activityId, userId: leave.userId },
        data: {
          status,
          reviewedById: user.id,
          reviewedAt: new Date(),
          reviewNote: reviewerRemark,
        },
      });
    }

    if (status === "APPROVED" || wasApproved || leave.activityId) {
      await tx.user.update({
        where: { id: leave.userId },
        data: { rewardDirty: true },
      });
    }

    return [upd];
  });

  await audit(user.id, `LEAVE_${status}`, "LeaveRequest", leave.id, {
    status,
    wasApproved,
    duration: authoritativeDuration,
    reviewerRemark,
  });

  if (status === "REJECTED") {
    const d = new Date(leave.fromDate);
    const dateLabel = isNaN(d.getTime())
      ? leave.fromDate
      : d.toLocaleDateString("en-IN", {
          day: "numeric",
          month: "short",
          year: "numeric",
          timeZone: "Asia/Kolkata",
        });
    const remarkSuffix = reviewerRemark ? ` Reason: ${reviewerRemark}` : "";
    const pushTitle = wasApproved ? "Approved Leave Rejected" : "Leave Request Rejected";
    const pushBody = wasApproved
      ? `Your approved ${leave.leaveType} (${dateLabel}) was rejected by an admin.${remarkSuffix}`
      : `Your ${leave.leaveType} request (${dateLabel}) was rejected.${remarkSuffix}`;

    after(async () => {
      await sendUserPush({
        userId: leave.userId,
        title: pushTitle,
        body: pushBody,
        tag: `leave-rejected-${leave.id}-${Date.now()}`,
        url: `/leaves/${leave.id}`,
      }).catch(() => {});
    });
  }

  return ok(updated);
});

// ---------------------------------------------------------------------------

export const GET = handler(async (request: Request) => {
  const user = await requireApiUser();
  const url = new URL(request.url);
  const status = url.searchParams.get("status");
  const studentOnly = url.searchParams.get("self") === "true" || user.role === "STUDENT";

  const isStaff =
    user.role === "ADMIN" ||
    user.role === "SUPER_ADMIN" ||
    user.role === "MENTOR" ||
    user.role === "STUDENT_ADMIN" ||
    user.permLeaveRequests ||
    user.permActivityApproval;

  const isGlobalAdmin = isAdminLike(user as PermissionSubject);

  const where: any = {};
  if (studentOnly || !isStaff) {
    where.userId = user.id;
  }
  if (status && status !== "ALL") {
    where.status = status;
  }

  let leaves = await prisma.leaveRequest.findMany({
    where,
    orderBy: { createdAt: "desc" },
    include: {
      user: {
        select: { id: true, name: true, rollNo: true, department: true, year: true, mentorName: true, mobile: true },
      },
      reviewer: {
        select: { id: true, name: true, role: true },
      },
    },
    take: 300,
  });

  // Mentors only see leaves of their assigned mentees
  if (!studentOnly && isStaff && !isGlobalAdmin) {
    leaves = leaves.filter((l) => matchesMentor(l.user?.mentorName, user.name));
  }

  return ok(leaves);
});
