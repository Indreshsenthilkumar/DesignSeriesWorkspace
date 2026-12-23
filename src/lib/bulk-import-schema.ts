import {
  PERMISSIONS,
  PORTAL_MODULES,
  ROLES,
  type Permission,
  type PortalModuleKey,
  type Role,
} from "./constants";
import { isPortalModuleEnabled } from "./nav";

export type BulkImportUserPayload = {
  role: string;
  legend: string;
  name: string;
  rollNo: string;
  email: string;
  department: string;
  year: string;
  mentorName: string;
  gender: string;
  scholarMode: string;
  domain: string;
  designation: string;
  mobile: string;
  password: string;
  linkedin: string;
  github: string;
  systemStatus: "ACTIVE" | "SUSPENDED";
  rewardPointsEnabled: boolean;
  portalNavDisabled: string;
  hasExplicitRole?: boolean;
  hasExplicitConsolePerms?: boolean;
  hasExplicitPortalNav?: boolean;
  permOverview?: boolean;
  permLeaveRequests?: boolean;
  permUserManagement?: boolean;
  permAttendanceLogs?: boolean;
  permWorklogs?: boolean;
  permMentorTasks?: boolean;
  permActivityApproval?: boolean;
  permExtensionRequest?: boolean;
  permNotifications?: boolean;
  permLinkedinTracker?: boolean;
  permAdminDatabase?: boolean;
  permRewardManagement?: boolean;
  permCheckIn?: boolean;
};

export const BULK_CONSOLE_COLUMNS: Array<{
  perm: Permission;
  header: string;
  aliases: string[];
}> = [
  { perm: "permOverview", header: "Console: Overview", aliases: ["consoleoverview", "permoverview", "navoverview", "overview"] },
  { perm: "permLeaveRequests", header: "Console: Leave Request", aliases: ["consoleleaverequest", "permleaverequests", "navleaverequest", "leaverequest", "leaverequests"] },
  { perm: "permUserManagement", header: "Console: People", aliases: ["consolepeople", "permusermanagement", "navpeople", "people", "usermanagement"] },
  { perm: "permAttendanceLogs", header: "Console: Missed OTP Attendance", aliases: ["consolemissedotpattendance", "permattendancelogs", "navmissedotpattendance", "consoleattendance", "attendancelogs"] },
  { perm: "permWorklogs", header: "Console: Worklogs", aliases: ["consoleworklogs", "permworklogs", "navworklogs", "worklogs"] },
  { perm: "permMentorTasks", header: "Console: Tasks", aliases: ["consoletasks", "permmentortasks", "navtasks", "mentortasks"] },
  { perm: "permActivityApproval", header: "Console: PS Slots", aliases: ["consolepsslots", "consoleapprovals", "permactivityapproval", "navpsslots", "navapprovals", "psslots", "approvals", "activityapproval"] },
  { perm: "permExtensionRequest", header: "Console: Extensions", aliases: ["consoleextensions", "permextensionrequest", "navextensions", "extensions", "extensionrequest"] },
  { perm: "permNotifications", header: "Console: Announcements", aliases: ["consoleannouncements", "permnotifications", "navannouncements", "consolenotifications"] },
  { perm: "permLinkedinTracker", header: "Console: LinkedIn Tracker", aliases: ["consolelinkedintracker", "permlinkedintracker", "navlinkedintracker", "linkedintracker"] },
  { perm: "permAdminDatabase", header: "Console: Data & Audit", aliases: ["consoledataaudit", "permadmindatabase", "navdataaudit", "dataaudit", "admindatabase"] },
  { perm: "permRewardManagement", header: "Console: Reward Points", aliases: ["consolerewardpoints", "permrewardmanagement", "navrewardpoints", "rewardmanagement"] },
  { perm: "permCheckIn", header: "Console: Check-In QR", aliases: ["consolecheckinqr", "consolecheckin", "permcheckin", "navcheckin", "checkinqr"] },
];

export const BULK_PORTAL_COLUMNS: Array<{
  key: PortalModuleKey;
  href: string;
  header: string;
  aliases: string[];
}> = [
  { key: "dashboard", href: "/dashboard", header: "Portal: Dashboard", aliases: ["portaldashboard", "dashboard"] },
  { key: "checkin", href: "/checkin", header: "Portal: Check-In", aliases: ["portalcheckin", "checkin"] },
  { key: "attendance", href: "/attendance", header: "Portal: Missed OTP Attendance", aliases: ["portalmissedotpattendance", "portalattendance", "missedotpattendance", "attendance"] },
  { key: "worklog", href: "/worklog", header: "Portal: Worklog", aliases: ["portalworklog", "worklog"] },
  { key: "tasks", href: "/tasks", header: "Portal: Tasks", aliases: ["portaltasks", "tasks"] },
  { key: "rewards", href: "/rewards", header: "Portal: Reward Points", aliases: ["portalrewardpoints", "portalrewards", "rewardpoints"] },
  { key: "leaves", href: "/leaves", header: "Portal: My Leave", aliases: ["portalmyleave", "portalleaves", "myleave", "leaves"] },
  { key: "passes", href: "/personalized-skill", header: "Portal: Personalized Skill", aliases: ["portalpersonalizedskill", "portalpsslot", "portalactivitypasses", "portalpasses", "personalizedskill", "psslot", "activitypasses", "passes"] },
  { key: "announcements", href: "/announcements", header: "Portal: Announcements", aliases: ["portalannouncements", "announcements"] },
  { key: "leaderboard", href: "/leaderboard", header: "Portal: Leaderboard", aliases: ["portalleaderboard", "leaderboard"] },
  { key: "notes", href: "/notes", header: "Portal: Notes", aliases: ["portalnotes", "notes"] },
  { key: "profile", href: "/profile", header: "Portal: Profile", aliases: ["portalprofile", "profile"] },
];

export function normalizeScholarMode(raw: string): "" | "DAY SCHOLAR" | "HOSTELLER" {
  const clean = raw.trim().toUpperCase().replace(/[\s_-]+/g, " ");
  if (!clean) return "";
  if (clean.includes("DAY") || clean === "DS") return "DAY SCHOLAR";
  if (clean.includes("HOSTEL")) return "HOSTELLER";
  return "";
}

export function normalizeSheetHeader(header: string): string {
  return header.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function normalizeBulkRole(raw: string): Role {
  const clean = raw.trim().toUpperCase().replace(/[^A-Z0-9]+/g, "_");
  if (
    clean === "STUDENT_ADMIN" ||
    clean.includes("STUDENT_ADMIN") ||
    clean.includes("STUDENT+ADMIN") ||
    (clean.includes("STUDENT") && clean.includes("ADMIN"))
  ) {
    return "STUDENT_ADMIN";
  }
  if (clean === "SUPER_ADMIN" || clean === "SUPERADMIN" || clean.includes("SUPER")) {
    return "SUPER_ADMIN";
  }
  if (clean === "ADMIN") return "ADMIN";
  if (clean === "MENTOR" || clean.includes("FACULTY")) return "MENTOR";
  return "STUDENT";
}

export function parseBoolCell(raw: unknown): boolean | null {
  const s = String(raw ?? "").trim().toLowerCase();
  if (!s) return null;
  if (["true", "yes", "y", "1", "on", "enable", "enabled", "allow"].includes(s)) return true;
  if (["false", "no", "n", "0", "off", "disable", "disabled", "deny"].includes(s)) return false;
  return null;
}

export function defaultConsolePermsForRole(role: Role): Record<Permission, boolean> {
  const base = Object.fromEntries(PERMISSIONS.map((p) => [p, false])) as Record<Permission, boolean>;
  if (role === "SUPER_ADMIN") {
    for (const p of PERMISSIONS) base[p] = true;
    return base;
  }
  if (role === "MENTOR" || role === "STUDENT_ADMIN") {
    base.permOverview = true;
    base.permLeaveRequests = true;
    base.permAttendanceLogs = true;
    base.permWorklogs = true;
    base.permMentorTasks = true;
    return base;
  }
  if (role === "ADMIN") {
    for (const p of PERMISSIONS) base[p] = true;
    return base;
  }
  return base;
}

export function parseSheetRowToUser(raw: Record<string, unknown>): BulkImportUserPayload | null {
  const entries = Object.entries(raw).map(([k, v]) => [normalizeSheetHeader(k), String(v ?? "").trim()] as const);
  const byHeader = new Map<string, string>();
  for (const [k, v] of entries) {
    if (k && !byHeader.has(k)) byHeader.set(k, v);
  }

  const pick = (...keys: string[]): string => {
    for (const k of keys) {
      const val = byHeader.get(k);
      if (val !== undefined && val !== "") return val;
    }
    return "";
  };

  const name = pick("name", "studentname", "facultyname", "fullname", "candidatename");
  const rollNo = pick(
    "rollnumberfacultyid",
    "rollnofacultyid",
    "rollnumber",
    "rollnum",
    "rollno",
    "roll",
    "facultyid",
    "regnumber",
    "regno",
    "staffid"
  );
  const email = pick(
    "email",
    "emailid",
    "officialemail",
    "officialemailid",
    "facultyofficialemailid",
    "mailid",
    "collegeemail"
  );

  if (!name && !rollNo && !email) return null;

  const rawRoleCell = pick("role", "accountrole", "accountroleprimaryoption");
  const hasExplicitRole = rawRoleCell.length > 0;
  const rawRole = rawRoleCell || "STUDENT";
  const role = normalizeBulkRole(rawRole);

  const legend = pick("legend", "legendmsmrsmrdr", "salutation", "title");
  const department = pick("department", "facultydepartment", "dept", "branch");
  const year = pick("year", "batch", "yearbatch") || (role === "MENTOR" || role === "ADMIN" || role === "SUPER_ADMIN" ? "Staff" : "");
  const mentorName = pick("mentor", "mentorname", "mentorselect", "assignedmentor");
  const gender = pick("gender", "sex");
  const scholarMode = normalizeScholarMode(
    pick("scholarmode", "scholar", "hostel", "dayscholar", "residenttype", "mode")
  );
  const designation = pick("designation", "facultydesignation");
  const domain =
    pick("domain", "domainselect", "domaintrack") ||
    (role === "MENTOR" ? designation || "Staff" : "Data not Feeded");
  const mobile = pick(
    "mobile",
    "mobilenumber",
    "phone",
    "phonenumber",
    "phonemobilenumber",
    "facultyphonenumber"
  );
  const password = pick("custompassword", "password", "initialpassword");
  const linkedin = pick("linkedin", "linkedinprofile", "linkedinurl");
  const github = pick("github", "githubprofile", "githuburl");
  const rawStatus = pick("status", "systemstatus", "accountstatus").toUpperCase();
  const systemStatus: "ACTIVE" | "SUSPENDED" = rawStatus === "SUSPENDED" ? "SUSPENDED" : "ACTIVE";
  const rewardFlag = parseBoolCell(pick("rewardpointsenabled", "rewardsenabled", "enablerewards"));
  const rewardPointsEnabled = rewardFlag === null ? true : rewardFlag;

  // Admin Console Navigation permissions
  const defaults = defaultConsolePermsForRole(role);
  const perms: Partial<Record<Permission, boolean>> = { ...defaults };
  let hasExplicitConsolePerms = false;

  const groupedConsole = pick("adminconsolenav", "adminconsolenavigation", "consolepermissions", "permissions");
  if (groupedConsole) {
    hasExplicitConsolePerms = true;
    const upper = groupedConsole.toUpperCase();
    if (upper === "ALL") {
      for (const p of PERMISSIONS) perms[p] = true;
    } else if (upper === "NONE") {
      for (const p of PERMISSIONS) perms[p] = false;
    } else if (upper !== "DEFAULT") {
      for (const p of PERMISSIONS) perms[p] = false;
      const tokens = groupedConsole
        .split(/[,;|]+/)
        .map((t) => normalizeSheetHeader(t))
        .filter(Boolean);
      for (const col of BULK_CONSOLE_COLUMNS) {
        if (tokens.some((tok) => col.aliases.includes(tok) || normalizeSheetHeader(col.header) === tok)) {
          perms[col.perm] = true;
        }
      }
    }
  }

  for (const col of BULK_CONSOLE_COLUMNS) {
    for (const alias of col.aliases) {
      const val = byHeader.get(alias);
      if (val !== undefined && val !== "") {
        const parsed = parseBoolCell(val);
        if (parsed !== null) {
          perms[col.perm] = parsed;
          hasExplicitConsolePerms = true;
        }
        break;
      }
    }
  }

  // Students never receive admin console access
  if (role === "STUDENT") {
    for (const p of PERMISSIONS) perms[p] = false;
  } else if (role === "SUPER_ADMIN") {
    for (const p of PERMISSIONS) perms[p] = true;
  }

  // My Portal Navigation (11 modules)
  const portalEnabled = Object.fromEntries(PORTAL_MODULES.map((m) => [m.key, true])) as Record<PortalModuleKey, boolean>;
  let hasExplicitPortalNav = false;

  const groupedPortalEnabled = pick("myportalnav", "myportalnavigation", "portalmodules");
  if (groupedPortalEnabled) {
    hasExplicitPortalNav = true;
    const upper = groupedPortalEnabled.toUpperCase();
    if (upper === "ALL") {
      for (const m of PORTAL_MODULES) portalEnabled[m.key] = true;
    } else if (upper === "NONE") {
      for (const m of PORTAL_MODULES) portalEnabled[m.key] = false;
    } else {
      for (const m of PORTAL_MODULES) portalEnabled[m.key] = false;
      const tokens = groupedPortalEnabled.split(/[,;|]+/).map((t) => normalizeSheetHeader(t)).filter(Boolean);
      for (const col of BULK_PORTAL_COLUMNS) {
        if (tokens.some((tok) => col.aliases.includes(tok) || col.key === tok)) {
          portalEnabled[col.key] = true;
        }
      }
    }
  }

  const groupedPortalDisabled = pick("portalnavdisabled", "disabledportalmodules");
  if (groupedPortalDisabled) {
    hasExplicitPortalNav = true;
    const tokens = groupedPortalDisabled.split(/[,;|]+/).map((t) => t.trim().toLowerCase()).filter(Boolean);
    for (const m of PORTAL_MODULES) {
      if (tokens.includes(m.href.toLowerCase()) || tokens.includes(m.key)) {
        portalEnabled[m.key] = false;
      }
    }
  }

  for (const col of BULK_PORTAL_COLUMNS) {
    for (const alias of col.aliases) {
      const val = byHeader.get(alias);
      if (val !== undefined && val !== "") {
        const parsed = parseBoolCell(val);
        if (parsed !== null) {
          portalEnabled[col.key] = parsed;
          hasExplicitPortalNav = true;
        }
        break;
      }
    }
  }

  const portalNavDisabled = PORTAL_MODULES
    .filter((m) => !portalEnabled[m.key])
    .map((m) => m.href)
    .join(",");

  return {
    role,
    legend,
    name,
    rollNo,
    email,
    department,
    year,
    mentorName,
    gender,
    scholarMode,
    domain,
    designation,
    mobile,
    password,
    linkedin,
    github,
    systemStatus,
    rewardPointsEnabled,
    portalNavDisabled,
    hasExplicitRole,
    hasExplicitConsolePerms,
    hasExplicitPortalNav,
    ...perms,
  };
}

/**
 * Single-sheet template rows covering all 5 roles (STUDENT, STUDENT_ADMIN, MENTOR, ADMIN, SUPER_ADMIN),
 * all input fields from Add New Person, all 13 Admin Console navigation toggles,
 * and all 11 My Portal navigation toggles.
 */
export function buildBulkImportSampleRows(): Array<Record<string, string>> {
  const fullPortal = Object.fromEntries(BULK_PORTAL_COLUMNS.map((c) => [c.header, "TRUE"]));
  const studentConsoleOff = Object.fromEntries(BULK_CONSOLE_COLUMNS.map((c) => [c.header, "FALSE"]));
  const mentorDefaultConsole = Object.fromEntries(
    BULK_CONSOLE_COLUMNS.map((c) => [
      c.header,
      ["permOverview", "permLeaveRequests", "permAttendanceLogs", "permWorklogs", "permMentorTasks"].includes(c.perm)
        ? "TRUE"
        : "FALSE",
    ])
  );
  const fullConsoleOn = Object.fromEntries(BULK_CONSOLE_COLUMNS.map((c) => [c.header, "TRUE"]));

  return [
    {
      Role: "STUDENT",
      Legend: "",
      Name: "John Doe",
      "Roll Number / Faculty ID": "24AD001",
      Email: "johndoe.ad24@bitsathy.ac.in",
      Department: "ARTIFICIAL INTELLIGENCE AND DATA SCIENCE",
      Year: "2024 - 2028",
      Mentor: "Dr. Raghunath M - MC10412",
      Gender: "Male",
      "Scholar Mode": "DAY SCHOLAR",
      Domain: "UI/UX Design",
      Designation: "",
      Mobile: "9876543210",
      "Custom Password": "",
      LinkedIn: "https://linkedin.com/in/johndoe",
      GitHub: "https://github.com/johndoe",
      Status: "ACTIVE",
      "Reward Points Enabled": "TRUE",
      ...studentConsoleOff,
      ...fullPortal,
    },
    {
      Role: "STUDENT_ADMIN",
      Legend: "",
      Name: "Priya S",
      "Roll Number / Faculty ID": "24CS105",
      Email: "priyas.cs24@bitsathy.ac.in",
      Department: "COMPUTER SCIENCE AND ENGINEERING",
      Year: "2024 - 2028",
      Mentor: "Dr. Raghunath M - MC10412",
      Gender: "Female",
      "Scholar Mode": "HOSTELLER",
      Domain: "Full Stack Development",
      Designation: "",
      Mobile: "9876543211",
      "Custom Password": "",
      LinkedIn: "https://linkedin.com/in/priyas",
      GitHub: "https://github.com/priyas",
      Status: "ACTIVE",
      "Reward Points Enabled": "TRUE",
      ...mentorDefaultConsole,
      ...fullPortal,
    },
    {
      Role: "MENTOR",
      Legend: "Dr",
      Name: "Raghunath M",
      "Roll Number / Faculty ID": "MC10412",
      Email: "raghunathm@bitsathy.ac.in",
      Department: "COMPUTER SCIENCE AND ENGINEERING",
      Year: "Staff",
      Mentor: "",
      Gender: "Male",
      "Scholar Mode": "",
      Domain: "UI/UX Design",
      Designation: "Associate Professor",
      Mobile: "9842211005",
      "Custom Password": "",
      LinkedIn: "",
      GitHub: "",
      Status: "ACTIVE",
      "Reward Points Enabled": "TRUE",
      ...mentorDefaultConsole,
      ...fullPortal,
    },
    {
      Role: "ADMIN",
      Legend: "Ms",
      Name: "Anitha V",
      "Roll Number / Faculty ID": "ADM204",
      Email: "anithav@bitsathy.ac.in",
      Department: "DESIGN STUDIO",
      Year: "Staff",
      Mentor: "",
      Gender: "Female",
      "Scholar Mode": "",
      Domain: "Operations & Review",
      Designation: "Programme Coordinator",
      Mobile: "9842211009",
      "Custom Password": "AdminPass@2026",
      LinkedIn: "",
      GitHub: "",
      Status: "ACTIVE",
      "Reward Points Enabled": "TRUE",
      ...fullConsoleOn,
      ...fullPortal,
    },
    {
      Role: "SUPER_ADMIN",
      Legend: "Dr",
      Name: "Director Admin",
      "Roll Number / Faculty ID": "SADM001",
      Email: "director@bitsathy.ac.in",
      Department: "MANAGEMENT",
      Year: "Staff",
      Mentor: "",
      Gender: "Female",
      "Scholar Mode": "",
      Domain: "Programme Leadership",
      Designation: "Dean - DesignSeries",
      Mobile: "9842200001",
      "Custom Password": "SuperAdmin@2026",
      LinkedIn: "",
      GitHub: "",
      Status: "ACTIVE",
      "Reward Points Enabled": "TRUE",
      ...fullConsoleOn,
      ...fullPortal,
    },
  ];
}

export const BULK_IMPORT_HEADERS: string[] = [
  "Role",
  "Legend",
  "Name",
  "Roll Number / Faculty ID",
  "Email",
  "Department",
  "Year",
  "Mentor",
  "Gender",
  "Scholar Mode",
  "Domain",
  "Designation",
  "Mobile",
  "Custom Password",
  "LinkedIn",
  "GitHub",
  "Status",
  "Reward Points Enabled",
  ...BULK_CONSOLE_COLUMNS.map((c) => c.header),
  ...BULK_PORTAL_COLUMNS.map((c) => c.header),
];

/**
 * Formats an existing user record into the exact 42-column Bulk Import row layout
 * so exported spreadsheets include all details + Console/Portal permissions and can be re-imported.
 */
export function buildBulkExportRowForUser(p: {
  role: string;
  legend?: string;
  name: string;
  rollNo: string;
  email: string;
  department: string;
  year: string;
  mentorName: string;
  gender?: string;
  scholarMode?: string;
  domain: string;
  designation?: string;
  mobile: string;
  linkedin: string;
  github: string;
  systemStatus: string;
  rewardPointsEnabled?: boolean;
  portalNavDisabled?: string;
  permissions: Record<Permission, boolean>;
}): string[] {
  const resolvedGender =
    p.gender?.trim() ||
    (/\bfemale\b/i.test(p.year) ? "Female" : /\bmale\b/i.test(p.year) ? "Male" : "");

  return [
    p.role,
    p.legend || "",
    p.name,
    p.rollNo,
    p.email,
    p.department || "",
    p.year || "",
    p.mentorName || "",
    resolvedGender,
    normalizeScholarMode(p.scholarMode || ""),
    p.domain || "",
    p.designation || "",
    p.mobile || "",
    "", // Custom Password left blank on export (passwords are hashed)
    p.linkedin || "",
    p.github || "",
    p.systemStatus || "ACTIVE",
    p.rewardPointsEnabled === false ? "FALSE" : "TRUE",
    ...BULK_CONSOLE_COLUMNS.map((c) => (p.permissions[c.perm] ? "TRUE" : "FALSE")),
    ...BULK_PORTAL_COLUMNS.map((c) =>
      isPortalModuleEnabled(p.portalNavDisabled, c.href) ? "TRUE" : "FALSE"
    ),
  ];
}

export { ROLES };
