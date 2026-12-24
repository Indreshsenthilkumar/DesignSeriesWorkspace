import type { IconName } from "@/components/ui/Icon";
import type { Permission } from "./constants";
import { can, canOpenConsole, type PermissionSubject } from "./permissions";

export type NavItem = {
  href: string;
  label: string;
  icon: IconName;
  /** Shown in the mobile bottom bar (max 4 + "More"). */
  primary?: boolean;
  /** Console items only: the permission that unlocks the item. */
  permission?: Permission;
  description: string;
};

/** Everything a signed-in student can reach. */
export const STUDENT_NAV: NavItem[] = [
  {
    href: "/dashboard",
    label: "Dashboard",
    icon: "grid",
    primary: true,
    description: "Your day at a glance — attendance, worklog and what needs doing.",
  },
  {
    href: "/checkin",
    label: "Check-In / Out",
    icon: "qr",
    description: "Scan dynamic QR codes for daily Check-In & Check-Out and view hours.",
  },
  {
    href: "/attendance",
    label: "Missed OTP Attendance",
    icon: "check-circle",
    primary: true,
    description: "Check in for the day and review your hour-by-hour history.",
  },
  {
    href: "/worklog",
    label: "Worklog",
    icon: "clipboard",
    primary: true,
    description: "Log what you worked on in each slot and track mentor remarks.",
  },
  {
    href: "/tasks",
    label: "Tasks",
    icon: "target",
    primary: true,
    description: "Sprint deliverables assigned to you by your mentor.",
  },
  {
    href: "/rewards",
    label: "Reward Points",
    icon: "award",
    description: "Your dynamic reward score, activity breakdown, transactions and performance.",
  },
  {
    href: "/leaves",
    label: "My Leave",
    icon: "calendar",
    description: "Apply for leaves or OnDuty requests and track mentor approvals.",
  },
  {
    href: "/personalized-skill",
    label: "Personalized Skill",
    icon: "skill-head",
    description: "Book PS course slots with level & timing and log course completion status.",
  },
  {
    href: "/announcements",
    label: "Announcements",
    icon: "bell",
    description: "Programme-wide notices from the DesignSeries team.",
  },
  {
    href: "/linkedin",
    label: "LinkedIn Tracker",
    icon: "linkedin",
    description: "Submit build-in-public posts and track verification points.",
  },
  {
    href: "/leaderboard",
    label: "Leaderboard",
    icon: "trophy",
    description: "Reward points across the cohort.",
  },
  {
    href: "/notes",
    label: "Notes",
    icon: "note",
    description: "Your private scratchpad. Never visible to anyone else.",
  },
  {
    href: "/profile",
    label: "Profile",
    icon: "user",
    description: "Your record, links and account security.",
  },
];

export const CONSOLE_NAV: NavItem[] = [
  {
    href: "/console",
    label: "Overview",
    icon: "chart",
    primary: true,
    permission: "permOverview",
    description: "Live programme health: today's floor, trends and what is waiting on you.",
  },
  {
    href: "/console/leaves",
    label: "Leave Request",
    icon: "calendar",
    primary: true,
    permission: "permLeaveRequests",
    description: "Review, approve or reject student leave and on-duty requests.",
  },
  {
    href: "/console/people",
    label: "People",
    icon: "users",
    permission: "permUserManagement",
    primary: true,
    description: "The roster — roles, permissions, account status.",
  },
  {
    href: "/console/attendance",
    label: "Missed OTP Attendance",
    icon: "check-circle",
    permission: "permAttendanceLogs",
    primary: true,
    description: "The full attendance matrix, plus manual entry.",
  },
  {
    href: "/console/worklogs",
    label: "Worklogs",
    icon: "clipboard",
    permission: "permWorklogs",
    primary: true,
    description: "Read every submission and leave mentor remarks.",
  },
  {
    href: "/console/tasks",
    label: "Tasks",
    icon: "target",
    permission: "permMentorTasks",
    description: "Assign sprint work and track completion.",
  },
  {
    href: "/console/personalized-skills",
    label: "Personalized Skills",
    icon: "skill-head",
    permission: "permActivityApproval",
    description: "View student PS slot bookings and course completion statuses.",
  },
  {
    href: "/console/extensions",
    label: "Extensions",
    icon: "clock",
    permission: "permExtensionRequest",
    description: "Reopen a locked worklog date for a student who missed the window.",
  },
  {
    href: "/console/announcements",
    label: "Announcements",
    icon: "bell",
    permission: "permNotifications",
    description: "Publish notices to the whole programme or a single cohort.",
  },
  {
    href: "/console/linkedin",
    label: "LinkedIn tracker",
    icon: "linkedin",
    permission: "permLinkedinTracker",
    description: "Verify build-in-public posts submitted by students.",
  },
  {
    href: "/console/checkin",
    label: "Check-In/Out QR & log",
    icon: "qr",
    permission: "permCheckIn",
    description: "Generate dynamic Check-In / Check-Out QR codes and manage daily checkout unlocks.",
  },
  {
    href: "/console/database",
    label: "Data & audit",
    icon: "layers",
    permission: "permAdminDatabase",
    description: "Export raw tables and read the audit trail.",
  },
  {
    href: "/console/rewards",
    label: "Reward Points",
    icon: "award",
    permission: "permRewardManagement",
    description: "Manage scoring policies, rules, deductions, user performance and audit logs.",
  },
  {
    href: "/console/support",
    label: "Support Tickets",
    icon: "mail",
    permission: "permUserManagement",
    description: "Manage student helpdesk requests, async messages, and SLA resolution.",
  },
];

export function parseDisabledPortalModules(disabledStr?: string | null): Set<string> {
  if (!disabledStr) return new Set();
  return new Set(
    disabledStr
      .split(",")
      .map((s) => s.trim().toLowerCase().replace(/^\//, ""))
      .filter(Boolean)
  );
}

/** True if a given My Portal module href (e.g. "/notes") is enabled for this user. */
export function isPortalModuleEnabled(
  disabledStr: string | null | undefined,
  href: string
): boolean {
  const disabled = parseDisabledPortalModules(disabledStr);
  if (disabled.size === 0) return true;
  const key = href.replace(/^\//, "").toLowerCase();
  if (disabled.has(key) || disabled.has(href.toLowerCase())) return false;
  if (key === "personalized-skill" && (disabled.has("passes") || disabled.has("/passes"))) {
    return false;
  }
  return true;
}

/** Filter My Portal navigation items based on portalNavDisabled string. */
export function studentNavFor(disabledStr?: string | null): NavItem[] {
  const disabled = parseDisabledPortalModules(disabledStr);
  if (disabled.size === 0) return STUDENT_NAV;

  return STUDENT_NAV.filter((item) => isPortalModuleEnabled(disabledStr, item.href));
}

/** First enabled My Portal route for redirects, or null if all are disabled. */
export function firstEnabledPortalHref(disabledStr?: string | null): string | null {
  const nav = studentNavFor(disabledStr);
  return nav[0]?.href ?? null;
}

/** Console items this specific user may see. */
export function consoleNavFor(user: PermissionSubject): NavItem[] {
  if (!canOpenConsole(user)) return [];
  return CONSOLE_NAV.filter((item) => {
    if (user.role === "SUPER_ADMIN") return true;
    return !item.permission || can(user, item.permission);
  });
}

/** Longest-prefix match so `/console/people/abc` still highlights "People". */
export function isActive(pathname: string, href: string): boolean {
  if (href === "/dashboard" || href === "/console") return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function personProfileHref(person: { id: string; rollNo?: string | null }): string {
  const roll = (person.rollNo ?? "").trim();
  if (roll && !roll.includes("@")) {
    return `/console/people/${encodeURIComponent(roll)}`;
  }
  return `/console/people/${encodeURIComponent(person.id)}`;
}

/** Human title for the current route, used by the top bar and <title>. */
export function titleFor(pathname: string): string {
  if (pathname === "/more" || pathname.startsWith("/more/")) return "More";
  const all = [...STUDENT_NAV, ...CONSOLE_NAV];
  const matches = all
    .filter((item) => isActive(pathname, item.href))
    .sort((a, b) => b.href.length - a.href.length);
  return matches[0]?.label ?? "Portal";
}
