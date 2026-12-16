/**
 * Shared vocabulary for the portal.
 *
 * Prisma models store these as plain strings (so the schema stays portable
 * between SQLite and Postgres); this file is the single source of truth for
 * what those strings may be, plus the labels shown in the UI.
 */

// ---------------------------------------------------------------------------
// Roles & permissions
// ---------------------------------------------------------------------------

export const ROLES = ["STUDENT", "MENTOR", "ADMIN", "SUPER_ADMIN", "STUDENT_ADMIN"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABEL: Record<Role, string> = {
  STUDENT: "Student",
  MENTOR: "Mentor",
  ADMIN: "Admin",
  SUPER_ADMIN: "Super Admin",
  STUDENT_ADMIN: "Student + Admin",
};

/** Rank used for "can this user act on that user" checks. */
export const ROLE_RANK: Record<Role, number> = {
  STUDENT: 0,
  MENTOR: 1,
  ADMIN: 2,
  SUPER_ADMIN: 3,
  STUDENT_ADMIN: 2,
};

export const PERMISSIONS = [
  "permOverview",
  "permLeaveRequests",
  "permUserManagement",
  "permAttendanceLogs",
  "permWorklogs",
  "permMentorTasks",
  "permActivityApproval",
  "permExtensionRequest",
  "permNotifications",
  "permLinkedinTracker",
  "permAdminDatabase",
  "permRewardManagement",
  "permCheckIn",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

export const PERMISSION_LABEL: Record<Permission, string> = {
  permOverview: "Overview",
  permLeaveRequests: "Leave Request",
  permUserManagement: "People",
  permAttendanceLogs: "Missed OTP Attendance",
  permWorklogs: "Worklogs",
  permMentorTasks: "Tasks",
  permActivityApproval: "PS Slots",
  permExtensionRequest: "Extensions",
  permNotifications: "Announcements",
  permLinkedinTracker: "LinkedIn tracker",
  permAdminDatabase: "Data & audit",
  permRewardManagement: "Reward Points",
  permCheckIn: "Check-In/Out QR & log",
};

export const PERMISSION_HINT: Record<Permission, string> = {
  permOverview: "Live programme health: today's floor, trends and what is waiting on you.",
  permLeaveRequests: "Review, approve or reject student leave and on-duty requests.",
  permUserManagement: "The roster — roles, permissions, account status.",
  permAttendanceLogs: "The full attendance matrix, plus manual entry.",
  permWorklogs: "Read every submission and leave mentor remarks.",
  permMentorTasks: "Assign sprint work and track completion.",
  permActivityApproval: "View student PS slot entries and course completion statuses.",
  permExtensionRequest: "Reopen a locked worklog date for a student who missed the window.",
  permNotifications: "Publish notices to the whole programme or a single cohort.",
  permLinkedinTracker: "Verify build-in-public posts submitted by students.",
  permAdminDatabase: "Export raw tables and read the audit trail.",
  permRewardManagement: "Configure scoring policies, activity rules, deductions, user performance and audit logs.",
  permCheckIn: "Generate dynamic Check-In / Check-Out QR codes and manage checkout overrides.",
};

// ---------------------------------------------------------------------------
// My Portal Modules (Student & Staff portal sections)
// ---------------------------------------------------------------------------

export const PORTAL_MODULES = [
  { key: "dashboard", href: "/dashboard", label: "Dashboard", hint: "Your day at a glance — attendance, worklog and what needs doing." },
  { key: "checkin", href: "/checkin", label: "Check-In", hint: "Scan dynamic QR for daily check-in & check-out and track session hours." },
  { key: "attendance", href: "/attendance", label: "Missed OTP Attendance", hint: "Check in for the day and review your hour-by-hour history." },
  { key: "worklog", href: "/worklog", label: "Worklog", hint: "Log what you worked on in each slot and track mentor remarks." },
  { key: "tasks", href: "/tasks", label: "Tasks", hint: "Sprint deliverables assigned to you by your mentor." },
  { key: "rewards", href: "/rewards", label: "Reward Points", hint: "Your dynamic reward score, activity breakdown, transactions and performance." },
  { key: "leaves", href: "/leaves", label: "My Leave", hint: "Apply for leaves or OnDuty requests and track mentor approvals." },
  { key: "passes", href: "/passes", label: "PS Slot", hint: "Book PS course slots with level & timing and update completion status after the slot." },
  { key: "announcements", href: "/announcements", label: "Announcements", hint: "Programme-wide notices from the DesignSeries team." },
  { key: "leaderboard", href: "/leaderboard", label: "Leaderboard", hint: "Reward points across the cohort." },
  { key: "notes", href: "/notes", label: "Notes", hint: "Your private scratchpad. Never visible to anyone else." },
  { key: "profile", href: "/profile", label: "Profile", hint: "Your record, links and account security." },
] as const;

export type PortalModuleKey = (typeof PORTAL_MODULES)[number]["key"];

// ---------------------------------------------------------------------------
// Attendance
// ---------------------------------------------------------------------------

/** The seven trackable hours of a DesignSeries day. */
export const ATTENDANCE_HOURS = [1, 2, 3, 4, 5, 6, 7] as const;

export const HOUR_WINDOW: Record<number, string> = {
  1: "08:45 – 09:35",
  2: "09:35 – 10:25",
  3: "10:40 – 11:30",
  4: "11:30 – 12:20",
  5: "13:30 – 14:20",
  6: "14:20 – 15:10",
  7: "15:25 – 16:25",
};

export const ATTENDANCE_STATUS = ["PRESENT", "LATE", "EXCUSED", "ABSENT"] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUS)[number];

/** Missed OTP Attendance closes at 4:15 PM (16:15) IST on the same day. */
export const ATTENDANCE_CUTOFF_MINUTES = 16 * 60 + 15;

/** Daily Check-In opens at 8:40 AM (08:40) IST. */
export const CHECKIN_OPEN_MINUTES = 8 * 60 + 40;

/** Final Check-Out deadline is 4:40 PM (16:40) IST (inclusive). */
export const CHECKOUT_CUTOFF_MINUTES = 16 * 60 + 40;

/** Temporarily disabled for local testing only; set back to true to enforce 8:40 AM – 4:40 PM IST. */
export const CHECKIN_TIMING_ENFORCED = false;

/** Worklogs close at 8:00 PM (20:00) IST on the same day. */
export const WORKLOG_CUTOFF_MINUTES = 20 * 60;

/** Approved worklog extension requests stay open until 11:59 AM IST on the next day. */
export function getWorklogExtensionDeadlineMs(ext: {
  date?: string | null;
  reviewedAt?: Date | string | null;
  createdAt?: Date | string | null;
}): number | null {
  let baseDay = ext.date?.trim() || "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(baseDay)) {
    const anchor = ext.reviewedAt ?? ext.createdAt;
    if (!anchor) return null;
    const d = anchor instanceof Date ? anchor : new Date(anchor);
    if (Number.isNaN(d.getTime())) return null;
    baseDay = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(d);
  }
  const [y, m, d] = baseDay.split("-").map(Number);
  const nextUtc = new Date(Date.UTC(y, m - 1, d + 1));
  const nextDay = `${nextUtc.getUTCFullYear()}-${String(nextUtc.getUTCMonth() + 1).padStart(2, "0")}-${String(nextUtc.getUTCDate()).padStart(2, "0")}`;
  return new Date(`${nextDay}T11:59:59+05:30`).getTime();
}

export function isWorklogExtensionActive(
  ext:
    | {
        status?: string | null;
        date?: string | null;
        reviewedAt?: Date | string | null;
        createdAt?: Date | string | null;
      }
    | null
    | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!ext || ext.status !== "APPROVED") return false;
  const deadlineMs = getWorklogExtensionDeadlineMs(ext);
  if (deadlineMs === null || Number.isNaN(deadlineMs)) return false;
  return nowMs <= deadlineMs;
}

// ---------------------------------------------------------------------------
// Worklog slots
// ---------------------------------------------------------------------------

export const WORKLOG_SLOTS = [
  { key: "s1", label: "Slot 1", window: "08:45 – 10:25", required: true },
  { key: "s2", label: "Slot 2", window: "10:40 – 12:30", required: true },
  { key: "s3", label: "Slot 3", window: "13:30 – 15:10", required: true },
  { key: "s4", label: "Slot 4", window: "15:25 – 16:25", required: true },
  { key: "s5", label: "Extra", window: "After hours", required: false },
] as const;

export type WorklogSlotKey = (typeof WORKLOG_SLOTS)[number]["key"];

export const WORKLOG_STATUS = ["SUBMITTED", "REVIEWED", "FLAGGED"] as const;

// ---------------------------------------------------------------------------
// Tasks
// ---------------------------------------------------------------------------

export const TASK_STATUS = ["TODO", "IN_PROGRESS", "SUBMITTED", "OVERDUE", "DONE", "BLOCKED"] as const;
export type TaskStatus = (typeof TASK_STATUS)[number];

export const TASK_STATUS_LABEL: Record<TaskStatus, string> = {
  TODO: "To do",
  IN_PROGRESS: "In progress",
  SUBMITTED: "Submitted",
  OVERDUE: "Overdue",
  DONE: "Done",
  BLOCKED: "Blocked",
};

export const TASK_PRIORITY = ["LOW", "MEDIUM", "HIGH", "CRITICAL"] as const;
export type TaskPriority = (typeof TASK_PRIORITY)[number];

// ---------------------------------------------------------------------------
// PS Slots (backed by ActivityPass table)
// ---------------------------------------------------------------------------

export const PASS_STATUS = ["BOOKED", "COMPLETED", "NOT_COMPLETED", "PENDING", "APPROVED", "REJECTED", "CANCELLED"] as const;
export type PassStatus = (typeof PASS_STATUS)[number];

export const PASS_CATEGORY = ["PS_SLOT", "ACTIVITY", "MEDICAL", "PLACEMENT", "EVENT", "OTHER"] as const;

export const PASS_CATEGORY_LABEL: Record<string, string> = {
  PS_SLOT: "PS Slot",
  ACTIVITY: "Activity",
  MEDICAL: "Medical",
  PLACEMENT: "Placement",
  EVENT: "Event",
  OTHER: "Other",
};

// ---------------------------------------------------------------------------
// Notifications
// ---------------------------------------------------------------------------

export const NOTIFICATION_CATEGORY = ["GENERAL", "URGENT", "EVENT", "DEADLINE", "RESULT"] as const;
export const NOTIFICATION_AUDIENCE = ["ALL", "YEAR", "DOMAIN", "ROLE"] as const;

// ---------------------------------------------------------------------------
// Notes
// ---------------------------------------------------------------------------

export const NOTE_COLORS = [
  "peach",
  "lavender",
  "lime",
  "sky",
  "rose",
  "slate",
  "blue",
  "red",
  "amber",
  "green",
] as const;
export type NoteColor = (typeof NOTE_COLORS)[number];

// ---------------------------------------------------------------------------
// Reward rules — 100% Baseline Deduction Model
// ---------------------------------------------------------------------------

export const DEFAULT_REWARD_DEDUCTION = 0.15;
export const DEFAULT_MONTHLY_FREE_LEAVE_ALLOWANCE = 3;
export const DEFAULT_EXCESS_LEAVE_DEDUCTION = 3;

export function roundRewardScore(val: number): number {
  return Math.round(val * 100) / 100;
}

export function formatRewardPercent(val: number): string {
  const clean = roundRewardScore(Number.isFinite(val) ? val : 0);
  return `${Number.isInteger(clean) ? clean : Number(clean.toFixed(2))}%`;
}
