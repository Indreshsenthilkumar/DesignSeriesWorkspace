import "server-only";

import { prisma } from "./prisma";
import { leaderboardRank, visibleNotifications } from "./queries";
import { grantedPermissions, type PermissionSubject } from "./permissions";
import { ROLE_LABEL, type Role } from "./constants";
import { toCsv } from "./utils";
import { parseUserAgent } from "./device";

export const EXPORT_CATEGORIES = [
  {
    key: "profile",
    label: "Profile & Change History",
    description: "Current profile, academic/mentor assignment, links, and profile edit logs.",
    folder: "01_profile_and_security",
  },
  {
    key: "security",
    label: "Account & Password History",
    description: "Account status, role/permissions, and password change or admin reset timestamps.",
    folder: "01_profile_and_security",
  },
  {
    key: "attendance",
    label: "Attendance, Missed OTP & Extensions",
    description: "Hourly attendance logs, missed OTP submissions, admin edits, and extension requests.",
    folder: "02_attendance_and_otp",
  },
  {
    key: "worklogs",
    label: "Worklog History",
    description: "Daily slot-by-slot worklogs, edits, mentor remarks, and review approvals.",
    folder: "03_worklogs",
  },
  {
    key: "tasks",
    label: "Task Management History",
    description: "Assigned tasks, due dates, progress transitions, completions, and sign-offs.",
    folder: "04_tasks",
  },
  {
    key: "rewards",
    label: "Reward Points & Leaderboard",
    description: "Current points balance, leaderboard rank, automated rules, and manual adjustments.",
    folder: "05_rewards_and_leaderboard",
  },
  {
    key: "leaves",
    label: "Leave Management History",
    description: "All leave/OD applications, approvals, rejections, cancellations, and remarks.",
    folder: "06_leaves",
  },
  {
    key: "passes",
    label: "Activity Pass History",
    description: "Created gate/activity passes, pass codes, approvals, rejections, and cancellations.",
    folder: "07_activity_passes",
  },
  {
    key: "announcements",
    label: "Announcements & Read History",
    description: "Announcements visible to your account along with read status and read timestamps.",
    folder: "08_announcements",
  },
  {
    key: "notes",
    label: "Notes History",
    description: "Personal notes, content, pin status, and note creation/edit/deletion logs.",
    folder: "09_notes",
  },
  {
    key: "support",
    label: "Help & Support History",
    description: "Support tickets, replies, status transitions, SLA dates, and feedback ratings.",
    folder: "10_help_and_support",
  },
  {
    key: "sessions",
    label: "Login, Logout & Device Activity",
    description: "Login/logout timestamps, login method, browser/OS metadata, and section views.",
    folder: "11_login_and_device_activity",
  },
  {
    key: "other",
    label: "LinkedIn Posts & Export History",
    description: "Build in Public LinkedIn submissions, verifications, and past export requests.",
    folder: "12_other_portal_data",
  },
] as const;

export type ExportCategoryKey = (typeof EXPORT_CATEGORIES)[number]["key"];
export const ALL_CATEGORY_KEYS: ExportCategoryKey[] = EXPORT_CATEGORIES.map((c) => c.key);

export type ExportFormat = "ZIP" | "JSON" | "CSV" | "HTML";

export type TimelineEvent = {
  timestamp: string;
  module: string;
  categoryKey: ExportCategoryKey;
  action: string;
  actionType: string;
  entity: string;
  recordId: string;
  actorName: string;
  actorRole: string;
  actorCategory: "USER" | "ADMIN" | "SYSTEM";
  previousValue: string;
  newValue: string;
  summary: string;
  remarks: string;
};

export type ExportPackage = {
  metadata: {
    exportedAt: string;
    portal: string;
    userId: string;
    userEmail: string;
    userName: string;
    userRollNo: string;
    dateFrom: string | null;
    dateTo: string | null;
    selectedCategories: ExportCategoryKey[];
    formatRequested: ExportFormat;
    totalRecords: number;
    securityGuarantee: string;
    historicalLimitations: string[];
  };
  categories: Partial<Record<ExportCategoryKey, Record<string, unknown>>>;
  unifiedTimeline: TimelineEvent[];
  summaryCounts: Record<string, number>;
};

function parseJsonSafe(raw: string): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return typeof parsed === "object" && parsed !== null ? parsed : { rawValue: parsed };
  } catch {
    return { rawMeta: raw };
  }
}

function classifyActor(
  actorId: string | null,
  actorRole: string | null,
  subjectUserId: string
): "USER" | "ADMIN" | "SYSTEM" {
  if (!actorId) return "SYSTEM";
  if (actorId === subjectUserId) return "USER";
  if (actorRole && ["ADMIN", "SUPER_ADMIN", "MENTOR", "STUDENT_ADMIN"].includes(actorRole)) {
    return "ADMIN";
  }
  return "ADMIN";
}

function inferActionType(action: string): string {
  const upper = action.toUpperCase();
  if (upper.includes("CREATE") || upper.includes("SUBMIT") || upper.includes("REQUEST") || upper.includes("PUBLISH")) return "Created";
  if (upper.includes("APPROVE") || upper.includes("VERIFY")) return "Approved";
  if (upper.includes("REJECT") || upper.includes("FLAG")) return "Rejected / Flagged";
  if (upper.includes("CANCEL")) return "Cancelled";
  if (upper.includes("DELETE")) return "Deleted";
  if (upper.includes("SUSPEND")) return "Suspended";
  if (upper.includes("REVIEW")) return "Reviewed";
  if (upper.includes("LOGIN_FAILED")) return "Failed Login";
  if (upper.includes("LOGIN")) return "Login";
  if (upper.includes("LOGOUT")) return "Logout";
  if (upper.includes("PASSWORD")) return "Password Event";
  if (upper.includes("EXPORT")) return "Data Export";
  if (upper.includes("ADJUST") || upper.includes("RECALCULATE")) return "Adjusted";
  if (upper.includes("UPDATE") || upper.includes("EDIT") || upper.includes("STATUS") || upper.includes("MANUAL")) return "Updated";
  return action;
}

function inDateRangeDay(dayStr: string | null | undefined, from?: string, to?: string): boolean {
  if (!from && !to) return true;
  if (!dayStr) return true;
  const day = dayStr.slice(0, 10);
  if (from && day < from) return false;
  if (to && day > to) return false;
  return true;
}

function inDateRangeTs(ts: Date | string | null | undefined, from?: string, to?: string): boolean {
  if (!from && !to) return true;
  if (!ts) return true;
  const isoDay = (ts instanceof Date ? ts.toISOString() : String(ts)).slice(0, 10);
  if (from && isoDay < from) return false;
  if (to && isoDay > to) return false;
  return true;
}

function redactUnsafeFields(obj: unknown): unknown {
  if (Array.isArray(obj)) return obj.map(redactUnsafeFields);
  if (obj && typeof obj === "object") {
    const clean: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      if (/passwordhash|password|token|secret|cookie|authorization/i.test(k) && k !== "passwordReset" && k !== "mustChangePassword") {
        continue;
      }
      clean[k] = redactUnsafeFields(v);
    }
    return clean;
  }
  return obj;
}

export async function getExportSummary(
  userId: string,
  preloadedUser?: {
    id: string;
    name: string;
    rollNo: string;
    email: string;
    role: string;
    year: string;
    domain: string;
    createdAt: Date;
    lastLoginAt: Date | null;
    rewardPoints: number;
  }
) {
  const user =
    preloadedUser ??
    (await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true, name: true, rollNo: true, email: true, role: true, year: true, domain: true,
        createdAt: true, lastLoginAt: true, rewardPoints: true,
      },
    }));
  if (!user) throw new Error("User not found");

  const [rawCounts, notifList, directAuditCount] = await Promise.all([
    prisma.$queryRaw<
      Array<{
        attendance_count: number;
        extension_count: number;
        worklog_count: number;
        task_count: number;
        reward_tx_count: number;
        reward_entry_count: number;
        leave_count: number;
        pass_count: number;
        note_count: number;
        ticket_count: number;
        linkedin_count: number;
        export_job_count: number;
        section_view_count: number;
      }>
    >`
      SELECT
        (SELECT COUNT(*)::int FROM "Attendance" WHERE "userId" = ${userId}) AS attendance_count,
        (SELECT COUNT(*)::int FROM "ExtensionRequest" WHERE "userId" = ${userId}) AS extension_count,
        (SELECT COUNT(*)::int FROM "Worklog" WHERE "userId" = ${userId}) AS worklog_count,
        (SELECT COUNT(*)::int FROM "Task" WHERE "assigneeId" = ${userId}) AS task_count,
        (SELECT COUNT(*)::int FROM "RewardTransaction" WHERE "userId" = ${userId}) AS reward_tx_count,
        (SELECT COUNT(*)::int FROM "RewardEntry" WHERE "userId" = ${userId}) AS reward_entry_count,
        (SELECT COUNT(*)::int FROM "LeaveRequest" WHERE "userId" = ${userId}) AS leave_count,
        (SELECT COUNT(*)::int FROM "PersonalizedSkill" WHERE "userId" = ${userId}) AS pass_count,
        (SELECT COUNT(*)::int FROM "Note" WHERE "userId" = ${userId}) AS note_count,
        (SELECT COUNT(*)::int FROM "SupportTicket" WHERE "userId" = ${userId}) AS ticket_count,
        (SELECT COUNT(*)::int FROM "LinkedinPost" WHERE "userId" = ${userId}) AS linkedin_count,
        (SELECT COUNT(*)::int FROM "DataExportJob" WHERE "userId" = ${userId}) AS export_job_count,
        (SELECT COUNT(*)::int FROM "UserSectionView" WHERE "userId" = ${userId}) AS section_view_count
    `,
    visibleNotifications(user as unknown as Parameters<typeof visibleNotifications>[0]),
    prisma.auditLog.count({
      where: { OR: [{ actorId: userId }, { entityId: userId }, { entityId: { startsWith: `${userId}:` } }] },
    }),
  ]);

  const c = rawCounts[0];
  const attendanceCount = Number(c?.attendance_count ?? 0);
  const extensionCount = Number(c?.extension_count ?? 0);
  const worklogCount = Number(c?.worklog_count ?? 0);
  const taskCount = Number(c?.task_count ?? 0);
  const rewardTxCount = Number(c?.reward_tx_count ?? 0);
  const rewardEntryCount = Number(c?.reward_entry_count ?? 0);
  const leaveCount = Number(c?.leave_count ?? 0);
  const passCount = Number(c?.pass_count ?? 0);
  const noteCount = Number(c?.note_count ?? 0);
  const ticketCount = Number(c?.ticket_count ?? 0);
  const linkedinCount = Number(c?.linkedin_count ?? 0);
  const exportJobCount = Number(c?.export_job_count ?? 0);
  const sectionViewCount = Number(c?.section_view_count ?? 0);

  const counts: Record<ExportCategoryKey, number> = {
    profile: 1,
    security: 1,
    attendance: attendanceCount + extensionCount,
    worklogs: worklogCount,
    tasks: taskCount,
    rewards: rewardTxCount + rewardEntryCount + 1,
    leaves: leaveCount,
    passes: passCount,
    announcements: notifList.length,
    notes: noteCount,
    support: ticketCount,
    sessions: directAuditCount + sectionViewCount,
    other: linkedinCount + exportJobCount,
  };

  // Approximate byte estimates per category (overhead + avg bytes/row)
  const avgBytes: Record<ExportCategoryKey, number> = {
    profile: 2400,
    security: 1800,
    attendance: 260,
    worklogs: 650,
    tasks: 480,
    rewards: 340,
    leaves: 420,
    passes: 360,
    announcements: 520,
    notes: 550,
    support: 1200,
    sessions: 280,
    other: 360,
  };

  const categorySummaries = EXPORT_CATEGORIES.map((cat) => {
    const count = counts[cat.key];
    const estimatedBytes = 600 + count * avgBytes[cat.key];
    return { ...cat, count, estimatedBytes };
  });

  return {
    totalRecords: Object.values(counts).reduce((a, b) => a + b, 0),
    estimatedTotalBytes: categorySummaries.reduce((a, b) => a + b.estimatedBytes, 0) + 8192,
    categories: categorySummaries,
  };
}

export async function buildUserDataExport(
  userId: string,
  options: {
    categories: ExportCategoryKey[];
    dateFrom?: string;
    dateTo?: string;
    format: ExportFormat;
  }
): Promise<ExportPackage> {
  const selected = new Set(options.categories);
  const { dateFrom, dateTo } = options;

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      rollNo: true,
      email: true,
      department: true,
      year: true,
      mobile: true,
      domain: true,
      mentorName: true,
      gender: true,
      scholarMode: true,
      legend: true,
      designation: true,
      linkedin: true,
      github: true,
      role: true,
      systemStatus: true,
      mustChangePassword: true,
      lastLoginAt: true,
      permOverview: true,
      permLeaveRequests: true,
      permUserManagement: true,
      permAttendanceLogs: true,
      permWorklogs: true,
      permMentorTasks: true,
      permActivityApproval: true,
      permExtensionRequest: true,
      permNotifications: true,
      permLinkedinTracker: true,
      permAdminDatabase: true,
      permRewardManagement: true,
      permCheckIn: true,
      portalNavDisabled: true,
      rewardPoints: true,
      rewardPointsEnabled: true,
      avatarSeed: true,
      createdAt: true,
      updatedAt: true,
    },
  });
  if (!user) throw new Error("Account not found");

  // Fetch all user-scoped collections in parallel
  const [
    attendanceRows,
    extensionRows,
    worklogRows,
    taskRows,
    authoredTasks,
    rewardTxRows,
    rewardEntryRows,
    rankInfo,
    leaveRows,
    passRows,
    visibleNotifs,
    notifReads,
    noteRows,
    ticketRows,
    linkedinRows,
    sectionViews,
    pastExports,
  ] = await Promise.all([
    prisma.attendance.findMany({ where: { userId }, orderBy: [{ date: "desc" }, { hour: "asc" }] }),
    prisma.extensionRequest.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      include: { reviewer: { select: { id: true, name: true, role: true, email: true } } },
    }),
    prisma.worklog.findMany({
      where: { userId },
      orderBy: [{ date: "desc" }],
      include: { task: { select: { id: true, title: true } } },
    }),
    prisma.task.findMany({
      where: { assigneeId: userId },
      orderBy: [{ createdAt: "desc" }],
      include: { author: { select: { id: true, name: true, role: true, email: true } } },
    }),
    prisma.task.findMany({
      where: { authorId: userId, NOT: { assigneeId: userId } },
      orderBy: { createdAt: "desc" },
      select: { id: true, title: true, priority: true, status: true, dueDate: true, points: true, createdAt: true },
    }),
    prisma.rewardTransaction.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      include: {
        actor: { select: { id: true, name: true, role: true } },
        rule: { select: { code: true, name: true, category: true, type: true } },
      },
    }),
    prisma.rewardEntry.findMany({ where: { userId }, orderBy: { createdAt: "desc" } }),
    leaderboardRank(userId),
    prisma.leaveRequest.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      include: { reviewer: { select: { id: true, name: true, role: true, email: true } } },
    }),
    prisma.activityPass.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      include: { reviewer: { select: { id: true, name: true, role: true, email: true } } },
    }),
    visibleNotifications(user as unknown as Parameters<typeof visibleNotifications>[0]),
    prisma.notificationRead.findMany({ where: { userId }, select: { notificationId: true, readAt: true } }),
    prisma.note.findMany({ where: { userId }, orderBy: { updatedAt: "desc" } }),
    prisma.supportTicket.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      include: {
        assignedTo: { select: { id: true, name: true, role: true } },
        messages: {
          where: { isInternalNote: false }, // Never leak admin internal notes
          orderBy: { createdAt: "asc" },
        },
        activities: {
          where: { NOT: { action: "INTERNAL_NOTE" } },
          orderBy: { createdAt: "asc" },
        },
      },
    }),
    prisma.linkedinPost.findMany({ where: { userId }, orderBy: { createdAt: "desc" } }),
    prisma.userSectionView.findMany({ where: { userId }, orderBy: { viewedAt: "desc" } }),
    prisma.dataExportJob.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      select: {
        id: true, format: true, categories: true, dateFrom: true, dateTo: true,
        status: true, estimatedBytes: true, recordCount: true, createdAt: true,
        completedAt: true, expiresAt: true, downloadCount: true, lastDownloadedAt: true,
      },
    }),
  ]);

  // Resolve reviewer names for Worklog & Attendance markedBy (where stored as IDs)
  const actorIdsToResolve = new Set<string>();
  for (const w of worklogRows) if (w.reviewedBy) actorIdsToResolve.add(w.reviewedBy);
  for (const a of attendanceRows) if (a.markedBy) actorIdsToResolve.add(a.markedBy);
  const resolvedActors = actorIdsToResolve.size
    ? await prisma.user.findMany({
        where: { id: { in: Array.from(actorIdsToResolve) } },
        select: { id: true, name: true, role: true, email: true },
      })
    : [];
  const actorMap = new Map(resolvedActors.map((u) => [u.id, u]));

  // Resolve assigned mentor details if student has one
  let mentorInfo: { name: string; rollNo: string; email: string; mobile: string; department: string; designation: string } | null = null;
  if (user.mentorName?.trim()) {
    const foundMentor = await prisma.user.findFirst({
      where: {
        role: { in: ["MENTOR", "ADMIN", "SUPER_ADMIN"] },
        OR: [
          { name: { equals: user.mentorName.trim(), mode: "insensitive" } },
          { rollNo: { equals: user.mentorName.trim(), mode: "insensitive" } },
        ],
      },
      select: { name: true, rollNo: true, email: true, mobile: true, department: true, designation: true },
    });
    if (foundMentor) mentorInfo = foundMentor;
  }

  // Collect all record IDs owned by user so we pull ALL audit events (both user-triggered and admin-triggered)
  const allOwnedEntityIds = [
    userId,
    ...worklogRows.map((w) => w.id),
    ...taskRows.map((t) => t.id),
    ...leaveRows.map((l) => l.id),
    ...passRows.map((p) => p.id),
    ...extensionRows.map((e) => e.id),
    ...noteRows.map((n) => n.id),
    ...linkedinRows.map((p) => p.id),
  ];

  const rawAudits = await prisma.auditLog.findMany({
    where: {
      OR: [
        { actorId: userId },
        { entityId: { in: allOwnedEntityIds } },
        { entityId: { startsWith: `${userId}:` } },
        { meta: { contains: userId } },
      ],
    },
    orderBy: { createdAt: "desc" },
    take: 5000,
    include: { actor: { select: { id: true, name: true, role: true, email: true } } },
  });

  // Deduplicate & keep only audit rows truly relevant to this user (verify meta contains userId if not actorId/entityId match)
  const ownedSet = new Set(allOwnedEntityIds);
  const userAudits = rawAudits.filter((a) => {
    if (a.actorId === userId) return true;
    if (ownedSet.has(a.entityId) || a.entityId.startsWith(`${userId}:`)) return true;
    const parsed = parseJsonSafe(a.meta);
    return (
      parsed.student === userId ||
      parsed.userId === userId ||
      parsed.assigneeId === userId ||
      parsed.targetUserId === userId
    );
  });

  // Date-filtered views
  const filteredAudits = userAudits.filter((a) => inDateRangeTs(a.createdAt, dateFrom, dateTo));
  const filteredAttendance = attendanceRows.filter((r) => inDateRangeDay(r.date, dateFrom, dateTo));
  const filteredExtensions = extensionRows.filter((r) => inDateRangeDay(r.date, dateFrom, dateTo));
  const filteredWorklogs = worklogRows.filter((r) => inDateRangeDay(r.date, dateFrom, dateTo));
  const filteredTasks = taskRows.filter((r) => inDateRangeTs(r.createdAt, dateFrom, dateTo));
  const filteredRewardTx = rewardTxRows.filter((r) => inDateRangeTs(r.createdAt, dateFrom, dateTo));
  const filteredRewardEntries = rewardEntryRows.filter((r) => inDateRangeTs(r.createdAt, dateFrom, dateTo));
  const filteredLeaves = leaveRows.filter((r) => inDateRangeDay(r.fromDate, dateFrom, dateTo) || inDateRangeTs(r.createdAt, dateFrom, dateTo));
  const filteredPasses = passRows.filter((r) => inDateRangeDay(r.date, dateFrom, dateTo));
  const filteredNotifs = visibleNotifs.filter((n) => inDateRangeTs(n.createdAt, dateFrom, dateTo));
  const filteredNotes = noteRows.filter((n) => inDateRangeTs(n.createdAt, dateFrom, dateTo) || inDateRangeTs(n.updatedAt, dateFrom, dateTo));
  const filteredTickets = ticketRows.filter((t) => inDateRangeTs(t.createdAt, dateFrom, dateTo));
  const filteredLinkedin = linkedinRows.filter((l) => inDateRangeDay(l.postedOn, dateFrom, dateTo));
  const filteredExports = pastExports.filter((e) => inDateRangeTs(e.createdAt, dateFrom, dateTo));

  const categories: ExportPackage["categories"] = {};
  const unifiedTimeline: TimelineEvent[] = [];
  const summaryCounts: Record<string, number> = {};

  const pushTimeline = (ev: TimelineEvent) => {
    unifiedTimeline.push(ev);
  };

  // A. Profile & Change History
  if (selected.has("profile")) {
    const profileAudits = filteredAudits.filter((a) =>
      ["PROFILE_UPDATE", "USER_UPDATE", "USER_CREATE", "USER_BULK_IMPORT", "USER_SUSPEND"].includes(a.action)
    );
    const changes = profileAudits.map((a) => {
      const meta = redactUnsafeFields(parseJsonSafe(a.meta)) as Record<string, unknown>;
      const actorRole = a.actor?.role ?? (meta.actorRole as string) ?? "SYSTEM";
      const actorName = a.actor?.name ?? "System";
      const actorCategory = classifyActor(a.actorId, actorRole, userId);
      const prevVals = meta.previousValues ? JSON.stringify(meta.previousValues) : "Not recorded in legacy log";
      const newVals = meta.newValues ? JSON.stringify(meta.newValues) : meta.fields ? JSON.stringify(meta.fields) : JSON.stringify(meta);

      pushTimeline({
        timestamp: a.createdAt.toISOString(),
        module: "Profile",
        categoryKey: "profile",
        action: a.action,
        actionType: inferActionType(a.action),
        entity: "User",
        recordId: a.entityId,
        actorName,
        actorRole,
        actorCategory,
        previousValue: prevVals,
        newValue: newVals,
        summary: `Profile ${inferActionType(a.action).toLowerCase()} (${Array.isArray(meta.changedFields) ? meta.changedFields.join(", ") : Array.isArray(meta.fields) ? meta.fields.join(", ") : "profile fields"})`,
        remarks: "",
      });

      return {
        auditId: a.id,
        timestamp: a.createdAt.toISOString(),
        action: a.action,
        actionType: inferActionType(a.action),
        performedBy: actorName,
        performedByRole: actorRole,
        actorType: actorCategory,
        changedFields: meta.changedFields ?? meta.fields ?? [],
        previousValues: meta.previousValues ?? null,
        newValues: meta.newValues ?? meta,
        historicalNote: meta.previousValues ? undefined : "Previous field values were not stored before diff-level audit logging was enabled.",
      };
    });

    const permissions = grantedPermissions(user as PermissionSubject);
    categories.profile = {
      currentProfile: {
        id: user.id,
        name: user.name,
        rollNo: user.rollNo,
        email: user.email,
        mobile: user.mobile,
        department: user.department,
        year: user.year,
        gender: user.gender,
        scholarMode: user.scholarMode,
        legend: user.legend,
        designation: user.designation,
        domain: user.domain,
        mentorName: user.mentorName,
        assignedMentorDetails: mentorInfo,
        linkedin: user.linkedin,
        github: user.github,
        role: user.role,
        roleLabel: ROLE_LABEL[user.role as Role] ?? user.role,
        systemStatus: user.systemStatus,
        rewardPoints: user.rewardPoints,
        rewardPointsEnabled: user.rewardPointsEnabled,
        grantedPermissions: permissions,
        portalNavDisabled: user.portalNavDisabled,
        createdAt: user.createdAt.toISOString(),
        updatedAt: user.updatedAt.toISOString(),
        lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
      },
      changeHistory: changes,
    };
    summaryCounts.profile = 1 + changes.length;
  }

  // B. Account & Password History
  if (selected.has("security")) {
    const securityAudits = filteredAudits.filter((a) => {
      if (a.action === "PASSWORD_CHANGE" || a.action === "USER_SUSPEND") return true;
      if (a.action === "USER_UPDATE") {
        const meta = parseJsonSafe(a.meta);
        return Boolean(meta.passwordReset) || (Array.isArray(meta.changedFields) && (meta.changedFields.includes("systemStatus") || meta.changedFields.includes("role")));
      }
      return false;
    });

    const events = securityAudits.map((a) => {
      const meta = redactUnsafeFields(parseJsonSafe(a.meta)) as Record<string, unknown>;
      const actorRole = a.actor?.role ?? (meta.actorRole as string) ?? "SYSTEM";
      const actorName = a.actor?.name ?? "System";
      const actorCategory = classifyActor(a.actorId, actorRole, userId);

      pushTimeline({
        timestamp: a.createdAt.toISOString(),
        module: "Account & Security",
        categoryKey: "security",
        action: a.action,
        actionType: meta.passwordReset ? "Admin Password Reset" : inferActionType(a.action),
        entity: "User",
        recordId: a.entityId,
        actorName,
        actorRole,
        actorCategory,
        previousValue: "",
        newValue: meta.passwordReset ? "Temporary password issued (mustChangePassword=true)" : "Credentials updated",
        summary: a.action === "PASSWORD_CHANGE" ? "User changed account password" : meta.passwordReset ? "Admin reset account password" : a.action,
        remarks: "",
      });

      return {
        eventId: a.id,
        timestamp: a.createdAt.toISOString(),
        eventType: meta.passwordReset ? "ADMIN_PASSWORD_RESET" : a.action,
        initiatedBy: meta.initiatedBy ?? actorCategory,
        actorName,
        actorRole,
        device: meta.browser ? `${meta.browser} on ${meta.os} (${meta.deviceType})` : undefined,
      };
    });

    categories.security = {
      accountSummary: {
        accountId: user.id,
        accountCreatedAt: user.createdAt.toISOString(),
        systemStatus: user.systemStatus,
        mustChangePassword: user.mustChangePassword,
        lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
        passwordValueExported: false,
        securityNote: "Actual passwords, password hashes, session JWT tokens, and OAuth secrets are strictly excluded for your protection.",
      },
      passwordAndSecurityEvents: events,
    };
    summaryCounts.security = 1 + events.length;
  }

  // C. Attendance, Missed OTP & Extensions
  if (selected.has("attendance")) {
    const attendanceAudits = filteredAudits.filter((a) =>
      ["MISSED_OTP_ATTENDANCE_SUBMIT", "ATTENDANCE_USER_EDIT", "ATTENDANCE_MANUAL", "ATTENDANCE_DELETE", "ATTENDANCE_BULK_IMPORT", "EXTENSION_REQUEST", "EXTENSION_APPROVED", "EXTENSION_REJECTED"].includes(a.action)
    );

    const records = filteredAttendance.map((r) => {
      const marker = r.markedBy ? actorMap.get(r.markedBy) : null;
      return {
        id: r.id,
        date: r.date,
        hour: r.hour,
        status: r.status,
        source: r.source,
        reason: r.reason,
        markedById: r.markedBy,
        markedByName: marker?.name ?? (r.source === "SELF" ? user.name : null),
        markedByRole: marker?.role ?? (r.source === "SELF" ? user.role : null),
        createdAt: r.createdAt.toISOString(),
      };
    });

    const extensions = filteredExtensions.map((e) => ({
      id: e.id,
      date: e.date,
      reason: e.reason,
      status: e.status,
      remark: e.remark,
      reviewerName: e.reviewer?.name ?? null,
      reviewerRole: e.reviewer?.role ?? null,
      reviewedAt: e.reviewedAt?.toISOString() ?? null,
      createdAt: e.createdAt.toISOString(),
    }));

    const history = attendanceAudits.map((a) => {
      const meta = parseJsonSafe(a.meta);
      const actorRole = a.actor?.role ?? (meta.actorRole as string) ?? "SYSTEM";
      const actorName = a.actor?.name ?? "System";
      const actorCategory = classifyActor(a.actorId, actorRole, userId);

      pushTimeline({
        timestamp: a.createdAt.toISOString(),
        module: "Attendance & OTP",
        categoryKey: "attendance",
        action: a.action,
        actionType: inferActionType(a.action),
        entity: a.entity,
        recordId: a.entityId,
        actorName,
        actorRole,
        actorCategory,
        previousValue: meta.previousHours ? `Hours: ${JSON.stringify(meta.previousHours)}, Status: ${meta.previousStatus ?? ""}` : "",
        newValue: meta.hours ? `Hours: ${JSON.stringify(meta.hours)}, Status: ${meta.status ?? ""}` : JSON.stringify(meta),
        summary: `${a.action} (${a.entityId})`,
        remarks: String(meta.reason ?? ""),
      });

      return {
        auditId: a.id,
        timestamp: a.createdAt.toISOString(),
        action: a.action,
        actionType: inferActionType(a.action),
        entity: a.entity,
        recordRef: a.entityId,
        performedBy: actorName,
        performedByRole: actorRole,
        actorType: actorCategory,
        details: meta,
      };
    });

    categories.attendance = {
      attendanceRecords: records,
      extensionRequests: extensions,
      changeHistory: history,
    };
    summaryCounts.attendance = records.length + extensions.length + history.length;
  }

  // D. Worklog History
  if (selected.has("worklogs")) {
    const worklogAudits = filteredAudits.filter((a) =>
      ["WORKLOG_CREATE", "WORKLOG_UPDATE", "WORKLOG_REVIEW"].includes(a.action)
    );

    const records = filteredWorklogs.map((w) => {
      const reviewer = w.reviewedBy ? actorMap.get(w.reviewedBy) : null;
      return {
        id: w.id,
        date: w.date,
        slot1: w.s1,
        slot2: w.s2,
        slot3: w.s3,
        slot4: w.s4,
        slot5Extra: w.s5,
        linkedTaskId: w.taskId,
        linkedTaskTitle: w.task?.title ?? null,
        status: w.status,
        mentorRemark: w.mentorRemark,
        reviewedById: w.reviewedBy,
        reviewedByName: reviewer?.name ?? null,
        reviewedByRole: reviewer?.role ?? null,
        reviewedAt: w.reviewedAt?.toISOString() ?? null,
        createdAt: w.createdAt.toISOString(),
        updatedAt: w.updatedAt.toISOString(),
      };
    });

    const history = worklogAudits.map((a) => {
      const meta = parseJsonSafe(a.meta);
      const actorRole = a.actor?.role ?? (meta.actorRole as string) ?? "SYSTEM";
      const actorName = a.actor?.name ?? "System";
      const actorCategory = classifyActor(a.actorId, actorRole, userId);

      pushTimeline({
        timestamp: a.createdAt.toISOString(),
        module: "Worklogs",
        categoryKey: "worklogs",
        action: a.action,
        actionType: inferActionType(a.action),
        entity: "Worklog",
        recordId: a.entityId,
        actorName,
        actorRole,
        actorCategory,
        previousValue: meta.previousStatus ? `${meta.previousStatus}${meta.previousRemark ? ` (${meta.previousRemark})` : ""}` : meta.previousValues ? JSON.stringify(meta.previousValues) : "",
        newValue: meta.newStatus ? `${meta.newStatus}${meta.newRemark ? ` (${meta.newRemark})` : ""}` : meta.newValues ? JSON.stringify(meta.newValues) : JSON.stringify(meta),
        summary: `${a.action} for worklog ${meta.date ?? a.entityId}`,
        remarks: String(meta.newRemark ?? ""),
      });

      return {
        auditId: a.id,
        timestamp: a.createdAt.toISOString(),
        action: a.action,
        actionType: inferActionType(a.action),
        worklogId: a.entityId,
        performedBy: actorName,
        performedByRole: actorRole,
        actorType: actorCategory,
        details: meta,
      };
    });

    categories.worklogs = {
      worklogs: records,
      changeHistory: history,
    };
    summaryCounts.worklogs = records.length + history.length;
  }

  // E. Task Management History
  if (selected.has("tasks")) {
    const taskAudits = filteredAudits.filter((a) =>
      ["TASK_CREATE", "TASK_STATUS", "TASK_DELETE"].includes(a.action)
    );

    const assigned = filteredTasks.map((t) => ({
      id: t.id,
      title: t.title,
      description: t.description,
      priority: t.priority,
      status: t.status,
      assignedDate: t.createdAt.toISOString(),
      dueDate: t.dueDate,
      completedAt: t.completedAt?.toISOString() ?? null,
      points: t.points,
      assignedById: t.author.id,
      assignedByName: t.author.name,
      assignedByRole: t.author.role,
      domain: t.domain,
      year: t.year,
      updatedAt: t.updatedAt.toISOString(),
    }));

    const history = taskAudits.map((a) => {
      const meta = parseJsonSafe(a.meta);
      const actorRole = a.actor?.role ?? (meta.actorRole as string) ?? "SYSTEM";
      const actorName = a.actor?.name ?? "System";
      const actorCategory = classifyActor(a.actorId, actorRole, userId);

      pushTimeline({
        timestamp: a.createdAt.toISOString(),
        module: "Tasks",
        categoryKey: "tasks",
        action: a.action,
        actionType: inferActionType(a.action),
        entity: "Task",
        recordId: a.entityId,
        actorName,
        actorRole,
        actorCategory,
        previousValue: String(meta.previousStatus ?? ""),
        newValue: String(meta.newStatus ?? meta.status ?? ""),
        summary: `${a.action}: ${meta.title ?? a.entityId}`,
        remarks: "",
      });

      return {
        auditId: a.id,
        timestamp: a.createdAt.toISOString(),
        action: a.action,
        actionType: inferActionType(a.action),
        taskId: a.entityId,
        performedBy: actorName,
        performedByRole: actorRole,
        actorType: actorCategory,
        details: meta,
      };
    });

    categories.tasks = {
      assignedTasks: assigned,
      tasksYouAssignedCount: authoredTasks.filter((t) => inDateRangeTs(t.createdAt, dateFrom, dateTo)).length,
      changeHistory: history,
    };
    summaryCounts.tasks = assigned.length + history.length;
  }

  // F. Reward Points & Leaderboard History
  if (selected.has("rewards")) {
    const rewardAudits = filteredAudits.filter((a) =>
      ["REWARD_MANUAL_ADJUST", "REWARD_RECALCULATE_USER"].includes(a.action)
    );

    const transactions = filteredRewardTx.map((tx) => {
      const actorCategory = classifyActor(tx.actorId, tx.actor?.role ?? null, userId);
      pushTimeline({
        timestamp: tx.createdAt.toISOString(),
        module: "Rewards & Leaderboard",
        categoryKey: "rewards",
        action: tx.isManual ? "REWARD_MANUAL_ADJUST" : `REWARD_${tx.type}`,
        actionType: tx.points >= 0 ? "Points Awarded" : "Points Deducted",
        entity: tx.entityType,
        recordId: tx.entityId,
        actorName: tx.actor?.name ?? "Rewards Engine",
        actorRole: tx.actor?.role ?? "SYSTEM",
        actorCategory: tx.isManual ? actorCategory : "SYSTEM",
        previousValue: String(tx.previousScore),
        newValue: String(tx.newScore),
        summary: `${tx.points >= 0 ? "+" : ""}${tx.points} pts (${tx.category}): ${tx.reason}`,
        remarks: tx.meta,
      });

      return {
        id: tx.id,
        createdAt: tx.createdAt.toISOString(),
        ruleCode: tx.ruleCode,
        ruleName: tx.rule?.name ?? null,
        category: tx.category,
        type: tx.type,
        points: tx.points,
        previousBalance: tx.previousScore,
        newBalance: tx.newScore,
        relatedModule: tx.entityType,
        relatedEntityId: tx.entityId,
        reason: tx.reason,
        isManual: tx.isManual,
        awardedByName: tx.actor?.name ?? (tx.isManual ? "Admin" : "Automated System"),
        awardedByRole: tx.actor?.role ?? "SYSTEM",
        meta: parseJsonSafe(tx.meta),
      };
    });

    const legacyEntries = filteredRewardEntries.map((e) => ({
      id: e.id,
      createdAt: e.createdAt.toISOString(),
      points: e.points,
      reason: e.reason,
      source: e.source,
    }));

    categories.rewards = {
      currentBalance: user.rewardPoints,
      rewardPointsEnabled: user.rewardPointsEnabled,
      currentLeaderboardStanding: rankInfo
        ? {
            position: rankInfo.position,
            totalActiveStudents: rankInfo.total,
            points: rankInfo.points,
          }
        : null,
      leaderboardHistoryNote:
        "Historical cohort rank positions are computed dynamically and not stored as daily snapshots; however, your point balance progression is preserved in every RewardTransaction (previousBalance -> newBalance).",
      rewardTransactions: transactions,
      rewardEntries: legacyEntries,
      rewardAuditEvents: rewardAudits.map((a) => ({
        auditId: a.id,
        timestamp: a.createdAt.toISOString(),
        action: a.action,
        performedBy: a.actor?.name ?? "System",
        performedByRole: a.actor?.role ?? "SYSTEM",
        details: parseJsonSafe(a.meta),
      })),
    };
    summaryCounts.rewards = transactions.length + legacyEntries.length + 1;
  }

  // G. Leave Management History
  if (selected.has("leaves")) {
    const leaveAudits = filteredAudits.filter((a) =>
      ["LEAVE_REQUEST", "LEAVE_CANCEL", "LEAVE_APPROVED", "LEAVE_REJECTED"].includes(a.action)
    );

    const leaves = filteredLeaves.map((l) => ({
      id: l.id,
      leaveType: l.leaveType,
      fromDate: l.fromDate,
      toDate: l.toDate,
      duration: l.duration,
      gateOut: l.gateOut,
      gateIn: l.gateIn,
      reason: l.reason,
      remarks: l.remarks,
      venueDetails: l.venueDetails,
      companyDetails: l.companyDetails,
      status: l.status,
      submittedBy: l.name || user.name,
      reviewedByName: l.reviewer?.name ?? null,
      reviewedByRole: l.reviewer?.role ?? null,
      reviewerRemark: l.reviewerRemark,
      reviewedAt: l.reviewedAt?.toISOString() ?? null,
      createdAt: l.createdAt.toISOString(),
      updatedAt: l.updatedAt.toISOString(),
    }));

    const history = leaveAudits.map((a) => {
      const meta = parseJsonSafe(a.meta);
      const actorRole = a.actor?.role ?? "SYSTEM";
      const actorName = a.actor?.name ?? "System";
      const actorCategory = classifyActor(a.actorId, actorRole, userId);

      pushTimeline({
        timestamp: a.createdAt.toISOString(),
        module: "Leaves",
        categoryKey: "leaves",
        action: a.action,
        actionType: inferActionType(a.action),
        entity: "LeaveRequest",
        recordId: a.entityId,
        actorName,
        actorRole,
        actorCategory,
        previousValue: "",
        newValue: String(meta.status ?? a.action),
        summary: `${a.action} (${a.entityId})`,
        remarks: String(meta.reviewerRemark ?? ""),
      });

      return {
        auditId: a.id,
        timestamp: a.createdAt.toISOString(),
        action: a.action,
        actionType: inferActionType(a.action),
        leaveRequestId: a.entityId,
        performedBy: actorName,
        performedByRole: actorRole,
        actorType: actorCategory,
        details: meta,
      };
    });

    categories.leaves = {
      leaveApplications: leaves,
      changeHistory: history,
    };
    summaryCounts.leaves = leaves.length + history.length;
  }

  // H. Activity Pass History
  if (selected.has("passes")) {
    const passAudits = filteredAudits.filter((a) =>
      ["PASS_REQUEST", "PASS_APPROVED", "PASS_REJECTED", "PASS_CANCEL"].includes(a.action)
    );

    const passes = filteredPasses.map((p) => ({
      id: p.id,
      passCode: p.passCode,
      category: p.category,
      date: p.date,
      fromTime: p.fromTime,
      toTime: p.toTime,
      destination: p.destination,
      reason: p.reason,
      status: p.status,
      remark: p.remark,
      reviewedByName: p.reviewer?.name ?? null,
      reviewedByRole: p.reviewer?.role ?? null,
      reviewedAt: p.reviewedAt?.toISOString() ?? null,
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
    }));

    const history = passAudits.map((a) => {
      const meta = parseJsonSafe(a.meta);
      const actorRole = a.actor?.role ?? "SYSTEM";
      const actorName = a.actor?.name ?? "System";
      const actorCategory = classifyActor(a.actorId, actorRole, userId);

      pushTimeline({
        timestamp: a.createdAt.toISOString(),
        module: "Activity Passes",
        categoryKey: "passes",
        action: a.action,
        actionType: inferActionType(a.action),
        entity: "ActivityPass",
        recordId: a.entityId,
        actorName,
        actorRole,
        actorCategory,
        previousValue: "",
        newValue: a.action.replace("PASS_", ""),
        summary: `${a.action} (${a.entityId})`,
        remarks: "",
      });

      return {
        auditId: a.id,
        timestamp: a.createdAt.toISOString(),
        action: a.action,
        actionType: inferActionType(a.action),
        activityPassId: a.entityId,
        performedBy: actorName,
        performedByRole: actorRole,
        actorType: actorCategory,
        details: meta,
      };
    });

    categories.passes = {
      activityPasses: passes,
      changeHistory: history,
      downloadTrackingNote: "Gate pass generation/download events are not separately logged in the database.",
    };
    summaryCounts.passes = passes.length + history.length;
  }

  // I. Announcements & Read History
  if (selected.has("announcements")) {
    const readAtByNotifId = new Map(notifReads.map((r) => [r.notificationId, r.readAt]));
    const records = filteredNotifs.map((n) => {
      const readAt = readAtByNotifId.get(n.id) ?? null;
      if (n.read && readAt) {
        pushTimeline({
          timestamp: readAt.toISOString(),
          module: "Announcements",
          categoryKey: "announcements",
          action: "NOTIFICATION_READ",
          actionType: "Viewed / Read",
          entity: "Notification",
          recordId: n.id,
          actorName: user.name,
          actorRole: user.role,
          actorCategory: "USER",
          previousValue: "Unread",
          newValue: "Read",
          summary: `Read announcement: ${n.title}`,
          remarks: "",
        });
      }
      return {
        id: n.id,
        title: n.title,
        body: n.body,
        category: n.category,
        audience: n.audience,
        audienceValue: n.audienceValue,
        pinned: n.pinned,
        link: n.link,
        authorName: n.author.name,
        publishedAt: n.createdAt.toISOString(),
        read: n.read,
        readAt: readAt?.toISOString() ?? null,
      };
    });

    categories.announcements = {
      announcements: records,
      interactionNote: "Read receipts and readAt timestamps are recorded; outbound link clicks are not tracked by the portal.",
    };
    summaryCounts.announcements = records.length;
  }

  // J. Notes History
  if (selected.has("notes")) {
    const noteAudits = filteredAudits.filter((a) =>
      ["NOTE_CREATE", "NOTE_UPDATE", "NOTE_DELETE"].includes(a.action)
    );

    const notes = filteredNotes.map((n) => ({
      id: n.id,
      title: n.title,
      body: n.body,
      color: n.color,
      pinned: n.pinned,
      createdAt: n.createdAt.toISOString(),
      updatedAt: n.updatedAt.toISOString(),
    }));

    const history = noteAudits.map((a) => {
      const meta = parseJsonSafe(a.meta);
      pushTimeline({
        timestamp: a.createdAt.toISOString(),
        module: "Notes",
        categoryKey: "notes",
        action: a.action,
        actionType: inferActionType(a.action),
        entity: "Note",
        recordId: a.entityId,
        actorName: user.name,
        actorRole: user.role,
        actorCategory: "USER",
        previousValue: meta.previousValues ? JSON.stringify(meta.previousValues) : "",
        newValue: meta.newValues ? JSON.stringify(meta.newValues) : meta.deletedTitle ? `Deleted "${meta.deletedTitle}"` : JSON.stringify(meta),
        summary: `${a.action} (${meta.title ?? meta.deletedTitle ?? a.entityId})`,
        remarks: "",
      });

      return {
        auditId: a.id,
        timestamp: a.createdAt.toISOString(),
        action: a.action,
        noteId: a.entityId,
        details: meta,
      };
    });

    categories.notes = {
      notes,
      changeHistory: history,
    };
    summaryCounts.notes = notes.length + history.length;
  }

  // K. Help & Support History
  if (selected.has("support")) {
    const tickets = filteredTickets.map((t) => {
      for (const act of t.activities) {
        pushTimeline({
          timestamp: act.createdAt.toISOString(),
          module: "Help & Support",
          categoryKey: "support",
          action: act.action,
          actionType: act.action,
          entity: "SupportTicket",
          recordId: t.ticketNumber,
          actorName: act.actorName,
          actorRole: act.actorId === userId ? user.role : "SUPPORT",
          actorCategory: act.actorId === userId ? "USER" : "ADMIN",
          previousValue: act.fromStatus ?? "",
          newValue: act.toStatus ?? "",
          summary: `Ticket ${t.ticketNumber}: ${act.action}`,
          remarks: act.meta,
        });
      }

      return {
        id: t.id,
        ticketNumber: t.ticketNumber,
        subject: t.subject,
        description: t.description,
        category: t.category,
        subcategory: t.subcategory,
        module: t.module,
        priority: t.priority,
        status: t.status,
        assignedToName: t.assignedTo?.name ?? null,
        assignedToRole: t.assignedTo?.role ?? null,
        firstResponseAt: t.firstResponseAt?.toISOString() ?? null,
        resolvedAt: t.resolvedAt?.toISOString() ?? null,
        closedAt: t.closedAt?.toISOString() ?? null,
        reopenedAt: t.reopenedAt?.toISOString() ?? null,
        slaDueAt: t.slaDueAt?.toISOString() ?? null,
        isEscalated: t.isEscalated,
        rating: t.rating,
        feedback: t.feedback,
        feedbackAt: t.feedbackAt?.toISOString() ?? null,
        createdAt: t.createdAt.toISOString(),
        updatedAt: t.updatedAt.toISOString(),
        messages: t.messages.map((m) => ({
          id: m.id,
          senderName: m.senderName,
          senderRole: m.senderRole,
          message: m.message,
          isEdited: m.isEdited,
          editedAt: m.editedAt?.toISOString() ?? null,
          readAt: m.readAt?.toISOString() ?? null,
          createdAt: m.createdAt.toISOString(),
        })),
        activityHistory: t.activities.map((a) => ({
          id: a.id,
          action: a.action,
          actorName: a.actorName,
          fromStatus: a.fromStatus,
          toStatus: a.toStatus,
          meta: a.meta,
          createdAt: a.createdAt.toISOString(),
        })),
      };
    });

    categories.support = {
      tickets,
      privacyNote: "Administrator-only internal ticket notes are excluded under role-based access control.",
    };
    summaryCounts.support = tickets.length;
  }

  // L. Login, Logout & Device Activity
  if (selected.has("sessions")) {
    const authAudits = filteredAudits.filter((a) =>
      ["LOGIN", "LOGOUT", "LOGIN_FAILED", "USER_DATA_EXPORT_CREATE", "USER_DATA_EXPORT_DOWNLOAD"].includes(a.action)
    );

    const events = authAudits.map((a) => {
      const meta = redactUnsafeFields(parseJsonSafe(a.meta)) as Record<string, unknown>;
      const ua = typeof meta.userAgent === "string" ? parseUserAgent(meta.userAgent) : null;

      pushTimeline({
        timestamp: a.createdAt.toISOString(),
        module: "Login & Device Activity",
        categoryKey: "sessions",
        action: a.action,
        actionType: inferActionType(a.action),
        entity: "Session",
        recordId: a.entityId,
        actorName: a.actor?.name ?? user.name,
        actorRole: a.actor?.role ?? user.role,
        actorCategory: "USER",
        previousValue: "",
        newValue: String(meta.loginMethod ?? meta.format ?? a.action),
        summary: `${a.action}${meta.loginMethod ? ` via ${meta.loginMethod}` : ""}${ua && ua.browser !== "Unknown" ? ` (${ua.browser} on ${ua.os})` : ""}`,
        remarks: String(meta.reason ?? ""),
      });

      return {
        auditId: a.id,
        timestamp: a.createdAt.toISOString(),
        event: a.action,
        loginMethod: meta.loginMethod ?? null,
        reason: meta.reason ?? null,
        deviceType: meta.deviceType ?? ua?.deviceType ?? null,
        browser: meta.browser ?? ua?.browser ?? null,
        os: meta.os ?? ua?.os ?? null,
        userAgent: meta.userAgent ?? null,
      };
    });

    categories.sessions = {
      lastRecordedLoginAt: user.lastLoginAt?.toISOString() ?? null,
      authenticationAndExportEvents: events,
      sectionViewTimestamps: sectionViews
        .filter((s) => inDateRangeTs(s.viewedAt, dateFrom, dateTo))
        .map((s) => ({ section: s.section, lastViewedAt: s.viewedAt.toISOString() })),
      sessionTrackingNote: "Session durations and IP addresses are not stored by the portal's stateless JWT cookie session.",
    };
    summaryCounts.sessions = events.length + sectionViews.length;
  }

  // M. Other Portal Modules (LinkedIn Build in Public + Past Export History)
  if (selected.has("other")) {
    const linkedinAudits = filteredAudits.filter((a) =>
      ["LINKEDIN_SUBMIT", "LINKEDIN_VERIFY"].includes(a.action)
    );

    const posts = filteredLinkedin.map((p) => ({
      id: p.id,
      url: p.url,
      caption: p.caption,
      postedOn: p.postedOn,
      reactions: p.reactions,
      comments: p.comments,
      verified: p.verified,
      createdAt: p.createdAt.toISOString(),
    }));

    for (const a of linkedinAudits) {
      const meta = parseJsonSafe(a.meta);
      pushTimeline({
        timestamp: a.createdAt.toISOString(),
        module: "Build in Public (LinkedIn)",
        categoryKey: "other",
        action: a.action,
        actionType: inferActionType(a.action),
        entity: "LinkedinPost",
        recordId: a.entityId,
        actorName: a.actor?.name ?? "System",
        actorRole: a.actor?.role ?? "SYSTEM",
        actorCategory: classifyActor(a.actorId, a.actor?.role ?? null, userId),
        previousValue: "",
        newValue: meta.verified !== undefined ? `Verified: ${meta.verified}` : "Submitted",
        summary: `${a.action} (${a.entityId})`,
        remarks: "",
      });
    }

    categories.other = {
      linkedinPosts: posts,
      linkedinHistory: linkedinAudits.map((a) => ({
        auditId: a.id,
        timestamp: a.createdAt.toISOString(),
        action: a.action,
        postId: a.entityId,
        performedBy: a.actor?.name ?? "System",
        details: parseJsonSafe(a.meta),
      })),
      exportHistory: filteredExports.map((j) => ({
        id: j.id,
        format: j.format,
        categories: parseJsonSafe(j.categories),
        dateFrom: j.dateFrom || null,
        dateTo: j.dateTo || null,
        status: j.status,
        recordCount: j.recordCount,
        estimatedBytes: j.estimatedBytes,
        downloadCount: j.downloadCount,
        createdAt: j.createdAt.toISOString(),
        completedAt: j.completedAt?.toISOString() ?? null,
        expiresAt: j.expiresAt.toISOString(),
      })),
    };
    summaryCounts.other = posts.length + filteredExports.length;
  }

  unifiedTimeline.sort((a, b) => b.timestamp.localeCompare(a.timestamp));

  const totalRecords = Object.values(summaryCounts).reduce((a, b) => a + b, 0);

  return {
    metadata: {
      exportedAt: new Date().toISOString(),
      portal: "KreateUp DesignSeries Portal",
      userId: user.id,
      userEmail: user.email,
      userName: user.name,
      userRollNo: user.rollNo,
      dateFrom: dateFrom || null,
      dateTo: dateTo || null,
      selectedCategories: options.categories,
      formatRequested: options.format,
      totalRecords,
      securityGuarantee:
        "Passwords, bcrypt password hashes, JWT session tokens, OAuth credentials, and internal staff-only ticket notes are strictly omitted.",
      historicalLimitations: [
        "Audit diff payloads (previousValues/newValues) are recorded for modifications made after enhanced audit logging was enabled; older legacy audit rows retain action, actor, and timestamp only.",
        "Leaderboard positions over time are not persisted as historical snapshots; however, your score progression is tracked transaction-by-transaction in RewardTransactions.",
        "Announcement outbound link clicks, Activity Pass download counts, and stateless JWT session durations/IPs are not tracked by the portal.",
        "Notes edit/deletion history records future edits and deletions via AuditLog; prior overwrites before audit tracking show only the latest updatedAt timestamp.",
      ],
    },
    categories,
    unifiedTimeline,
    summaryCounts,
  };
}

export type ExportJobRecord = {
  id: string;
  format: "ZIP" | "JSON" | "CSV" | "HTML";
  categories: string[];
  dateFrom: string;
  dateTo: string;
  status: "PENDING" | "PROCESSING" | "COMPLETED" | "FAILED";
  estimatedBytes: number;
  recordCount: number;
  errorMessage: string | null;
  createdAt: string;
  completedAt: string | null;
  expiresAt: string;
  isExpired: boolean;
  downloadCount: number;
  lastDownloadedAt: string | null;
  downloadUrl: string | null;
};

/**
 * Return recent export jobs for a user with expiration status and download URLs.
 */
export async function listUserExportJobs(userId: string): Promise<ExportJobRecord[]> {
  const jobs = await prisma.dataExportJob.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: 20,
    select: {
      id: true,
      format: true,
      categories: true,
      dateFrom: true,
      dateTo: true,
      status: true,
      estimatedBytes: true,
      recordCount: true,
      errorMessage: true,
      downloadToken: true,
      expiresAt: true,
      downloadCount: true,
      lastDownloadedAt: true,
      completedAt: true,
      createdAt: true,
    },
  });

  const now = Date.now();
  return jobs.map((j) => {
    const expired = j.expiresAt.getTime() <= now;
    let parsedCats: string[] = [];
    try {
      const parsed = JSON.parse(j.categories);
      if (Array.isArray(parsed)) parsedCats = parsed.filter((x): x is string => typeof x === "string");
    } catch {
      parsedCats = [];
    }
    const fmt = (["ZIP", "JSON", "CSV", "HTML"].includes(j.format) ? j.format : "ZIP") as ExportJobRecord["format"];
    const status = (["PENDING", "PROCESSING", "COMPLETED", "FAILED"].includes(j.status)
      ? j.status
      : "FAILED") as ExportJobRecord["status"];

    return {
      id: j.id,
      format: fmt,
      categories: parsedCats,
      dateFrom: j.dateFrom,
      dateTo: j.dateTo,
      status,
      estimatedBytes: j.estimatedBytes,
      recordCount: j.recordCount,
      errorMessage: j.errorMessage,
      createdAt: j.createdAt.toISOString(),
      completedAt: j.completedAt?.toISOString() ?? null,
      expiresAt: j.expiresAt.toISOString(),
      isExpired: expired,
      downloadCount: j.downloadCount,
      lastDownloadedAt: j.lastDownloadedAt?.toISOString() ?? null,
      downloadUrl:
        status === "COMPLETED" && !expired
          ? `/api/profile/export/download?jobId=${encodeURIComponent(j.id)}&token=${encodeURIComponent(j.downloadToken)}`
          : null,
    };
  });
}

export { toCsv };
