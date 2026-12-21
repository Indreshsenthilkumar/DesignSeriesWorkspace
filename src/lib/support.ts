export type TicketCategory =
  | "MISSED_OTP"
  | "CHECKIN_OUT"
  | "TASK"
  | "ACCOUNT"
  | "TECHNICAL"
  | "REWARD_POINTS"
  | "PERSONALIZED_SKILL"
  | "GENERAL"
  | "OTHER";

export type TicketModule =
  | "DASHBOARD"
  | "ATTENDANCE"
  | "WORKLOG"
  | "TASKS"
  | "PERSONALIZED_SKILL"
  | "PROFILE"
  | "GENERAL"
  | "OTHER";

export type TicketPriority = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export type TicketStatus =
  | "NEW"
  | "OPEN"
  | "ASSIGNED"
  | "IN_PROGRESS"
  | "WAITING_STUDENT"
  | "RESOLVED"
  | "CLOSED";

export type CategoryMeta = {
  label: string;
  description: string;
  module: TicketModule;
  subcategories: string[];
};

export const CATEGORIES_CONFIG: Record<TicketCategory, CategoryMeta> = {
  MISSED_OTP: {
    label: "Missed OTP attendance",
    description: "Logged hour discrepancies, missed OTP submissions, cutoffs, or verification queries.",
    module: "ATTENDANCE",
    subcategories: [
      "Logged hours not reflected",
      "Missed OTP check-in blocked",
      "Cutoff time missed due to technical glitch",
      "Discrepancy in absent days calculation",
      "Pending attendance verification",
      "Other attendance issue",
    ],
  },
  CHECKIN_OUT: {
    label: "Check-in / out",
    description: "Dynamic QR check-in/check-out scanning issues, unlocks, or late checkout extensions.",
    module: "ATTENDANCE",
    subcategories: [
      "QR check-in scan failed",
      "Check-out locked / needs admin unlock",
      "Late checkout extension query",
      "Session duration / timestamp issue",
      "Other check-in/out issue",
    ],
  },
  TASK: {
    label: "Task management",
    description: "Assigned tasks not visible, status synchronization, or sprint deliverable issues.",
    module: "TASKS",
    subcategories: [
      "Assigned task not appearing in list",
      "Cannot mark task complete",
      "Mentor sign-off pending",
      "Attachment or submission issue",
      "Other task issue",
    ],
  },
  ACCOUNT: {
    label: "Account & Profile",
    description: "Academic information updates, domain/department discrepancies, password or mentor details.",
    module: "PROFILE",
    subcategories: [
      "Incorrect department / year",
      "Mentor information mismatch",
      "Contact number / email correction",
      "Domain change request",
      "Password / login access query",
      "Other account request",
    ],
  },
  TECHNICAL: {
    label: "Technical issues",
    description: "System bugs, layout breaking on specific devices, or network connection problems.",
    module: "GENERAL",
    subcategories: [
      "Mobile navigation or display glitch",
      "Browser compatibility issue",
      "Slow response / error page",
      "Other technical bug",
    ],
  },
  REWARD_POINTS: {
    label: "Reward points",
    description: "Reward percentage deductions, scheduled holidays, free leave allowance, or leaderboard standings.",
    module: "DASHBOARD",
    subcategories: [
      "Deduction clarification",
      "Monthly free leave allowance query",
      "Scheduled holiday exemption query",
      "Leaderboard rank mismatch",
      "Other reward points query",
    ],
  },
  PERSONALIZED_SKILL: {
    label: "Personalized Skill",
    description: "My Skills profile discrepancies, missing P-Skill levels, slot bookings, or completion status updates.",
    module: "PERSONALIZED_SKILL",
    subcategories: [
      "Missing or incorrect skill in My Skills",
      "Skill level mismatch",
      "Slot booking or timing issue",
      "Completion status update issue",
      "Course not listed in catalog",
      "Other personalized skill query",
    ],
  },
  GENERAL: {
    label: "General Queries",
    description: "Portal policies, design series guidelines, schedules, or operational questions.",
    module: "GENERAL",
    subcategories: [
      "Design series schedule question",
      "Portal policy clarification",
      "General feedback or question",
    ],
  },
  OTHER: {
    label: "Others",
    description: "Formal institutional requests, administrative permissions, or special queries.",
    module: "OTHER",
    subcategories: [
      "Special administrative permission",
      "Official certificate / attendance letter",
      "Other request",
    ],
  },
};

const LEGACY_CATEGORY_META: Record<string, CategoryMeta> = {
  DASHBOARD: CATEGORIES_CONFIG.REWARD_POINTS,
  WORKLOG: {
    label: "Worklog",
    description: "Slot submission failures, locked date extensions, or mentor remark revisions.",
    module: "WORKLOG",
    subcategories: ["Worklog query"],
  },
  AUTH: CATEGORIES_CONFIG.ACCOUNT,
};

export function getCategoryMeta(category: string | null | undefined): CategoryMeta {
  if (!category) return CATEGORIES_CONFIG.OTHER;
  return (
    CATEGORIES_CONFIG[category as TicketCategory] ??
    LEGACY_CATEGORY_META[category] ?? {
      label: category,
      description: "",
      module: "GENERAL",
      subcategories: [],
    }
  );
}

export const MODULES_CONFIG: Record<
  TicketModule,
  { label: string; href: string; icon: string }
> = {
  DASHBOARD: { label: "Dashboard", href: "/dashboard", icon: "grid" },
  ATTENDANCE: { label: "Missed OTP Attendance", href: "/attendance", icon: "clock" },
  WORKLOG: { label: "Worklog", href: "/worklog", icon: "clipboard" },
  TASKS: { label: "Task Management", href: "/tasks", icon: "target" },
  PERSONALIZED_SKILL: { label: "Personalized Skill", href: "/personalized-skill", icon: "skill-head" },
  PROFILE: { label: "Account & Profile", href: "/profile", icon: "user" },
  GENERAL: { label: "General Portal", href: "/dashboard", icon: "layers" },
  OTHER: { label: "Institutional", href: "/dashboard", icon: "shield" },
};

export const STATUS_CONFIG: Record<
  TicketStatus,
  { label: string; tone: "blue" | "amber" | "green" | "red" | "slate"; description: string }
> = {
  NEW: { label: "New", tone: "blue", description: "Submitted and waiting for admin assignment." },
  OPEN: { label: "Open", tone: "blue", description: "Acknowledged by support team." },
  ASSIGNED: { label: "Assigned", tone: "amber", description: "Assigned to an administrator." },
  IN_PROGRESS: { label: "In Progress", tone: "amber", description: "Currently under active investigation." },
  WAITING_STUDENT: { label: "Waiting for Student", tone: "amber", description: "Staff requested additional information from you." },
  RESOLVED: { label: "Resolved", tone: "green", description: "Issue resolved." },
  CLOSED: { label: "Closed", tone: "slate", description: "Request finalized and completed." },
};

export const PRIORITY_CONFIG: Record<
  TicketPriority,
  { label: string; tone: "slate" | "blue" | "amber" | "red"; responseHours: number; resolveHours: number }
> = {
  LOW: { label: "Low", tone: "slate", responseHours: 48, resolveHours: 96 },
  MEDIUM: { label: "Medium", tone: "blue", responseHours: 24, resolveHours: 72 },
  HIGH: { label: "High", tone: "amber", responseHours: 12, resolveHours: 36 },
  CRITICAL: { label: "Critical", tone: "red", responseHours: 4, resolveHours: 24 },
};

export const CANNED_RESPONSES = [
  {
    title: "Request details",
    text: "Thank you for reaching out. Could you please provide the exact date, slot or screenshot description of what you were working on when this occurred?",
  },
  {
    title: "Attendance verified",
    text: "We have reviewed your attendance record against the studio logs. The requested hours have been verified and updated in the system.",
  },
  {
    title: "Worklog extension granted",
    text: "Your extension request for the locked worklog has been reviewed and approved. Please log your slots today before 11:30 PM.",
  },
  {
    title: "Issue resolved",
    text: "The reported issue has now been resolved. Please check your portal section and confirm if everything looks correct.",
  },
  {
    title: "Assigned to department",
    text: "Your request has been routed to the respective academic faculty and administrative lead for resolution.",
  },
];
