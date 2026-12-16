import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { consoleNavFor } from "../src/lib/nav";
import { can, canManageAccountRole, canOpenConsole } from "../src/lib/permissions";
import { doesUserMatchTargets, summarizeAudienceTargets } from "../src/lib/notifications";
import { isWorklogExtensionActive, WORKLOG_EXTENSION_WINDOW_MS } from "../src/lib/constants";
import { CORE_REWARD_RULES, evaluateUserCompliance, type PolicyWithRules } from "../src/lib/rewards-engine";

describe("Role-based console navigation & STUDENT_ADMIN role management", () => {
  it("shows only enabled Admin Console sections for ADMIN and STUDENT_ADMIN", () => {
    const restrictedAdmin = {
      role: "ADMIN",
      systemStatus: "ACTIVE",
      permCheckIn: true,
    };
    const restrictedStudentAdmin = {
      role: "STUDENT_ADMIN",
      systemStatus: "ACTIVE",
      permCheckIn: true,
    };

    assert.equal(canOpenConsole(restrictedAdmin), true);
    assert.equal(canOpenConsole(restrictedStudentAdmin), true);
    assert.equal(can(restrictedStudentAdmin, "permCheckIn"), true);
    assert.equal(can(restrictedStudentAdmin, "permWorklogs"), false);

    const adminNav = consoleNavFor(restrictedAdmin);
    const studentAdminNav = consoleNavFor(restrictedStudentAdmin);

    assert.deepEqual(
      adminNav.map((i) => i.href),
      ["/console/checkin"]
    );
    assert.deepEqual(
      studentAdminNav.map((i) => i.href),
      ["/console/checkin"]
    );
    assert.equal(adminNav[0].label, "Check-In/Out QR & log");
  });

  it("allows STUDENT_ADMIN to assign any role including ADMIN and SUPER_ADMIN", () => {
    for (const targetRole of ["STUDENT", "MENTOR", "STUDENT_ADMIN", "ADMIN", "SUPER_ADMIN"]) {
      assert.equal(canManageAccountRole("STUDENT_ADMIN", targetRole), true);
    }
  });
});

describe("Announcements Every Student target audience", () => {
  it("matches STUDENT and STUDENT_ADMIN across all years and excludes staff", () => {
    const everyStudentTargets = {
      all: false,
      years: [],
      domains: [],
      roles: ["STUDENT", "STUDENT_ADMIN"],
      userIds: [],
    };

    assert.equal(summarizeAudienceTargets(everyStudentTargets).summary, "Every Student");

    assert.equal(
      doesUserMatchTargets(
        { id: "u1", year: "2026", domain: "UI/UX", role: "STUDENT" },
        everyStudentTargets
      ),
      true
    );
    assert.equal(
      doesUserMatchTargets(
        { id: "u2", year: "2027", domain: "Frontend", role: "STUDENT_ADMIN" },
        everyStudentTargets
      ),
      true
    );
    assert.equal(
      doesUserMatchTargets(
        { id: "u3", year: "", domain: "UI/UX", role: "MENTOR" },
        everyStudentTargets
      ),
      false
    );
    assert.equal(
      doesUserMatchTargets(
        { id: "u4", year: "", domain: "", role: "ADMIN" },
        everyStudentTargets
      ),
      false
    );
    assert.equal(
      doesUserMatchTargets(
        { id: "u5", year: "", domain: "", role: "SUPER_ADMIN" },
        everyStudentTargets
      ),
      false
    );
  });
});

describe("Worklog extension same-day midnight cutoff & 24h approval window", () => {
  it("enforces same-day-only worklog extension requests in /api/extensions", () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), "src/app/api/extensions/route.ts"),
      "utf8"
    );
    assert.match(src, /if\s*\(date\s*!==\s*today\)/);
    assert.match(src, /12:00 AM midnight/);
  });

  it("keeps approved worklog extension open for exactly 24h from reviewedAt", () => {
    const approvedAt = new Date("2026-12-14T21:00:00+05:30");
    const ext = { status: "APPROVED", reviewedAt: approvedAt, createdAt: approvedAt };

    assert.equal(isWorklogExtensionActive(ext, approvedAt.getTime() + 1000), true);
    assert.equal(
      isWorklogExtensionActive(ext, approvedAt.getTime() + WORKLOG_EXTENSION_WINDOW_MS),
      true
    );
    assert.equal(
      isWorklogExtensionActive(ext, approvedAt.getTime() + WORKLOG_EXTENSION_WINDOW_MS + 1),
      false
    );
  });

  it("deducts both Missed Daily Worklog and Worklog Submitted via Extension when 24h window expires unused", () => {
    const policy: PolicyWithRules = {
      id: "pol1",
      name: "Default",
      isActive: true,
      baseScore: 100,
      minScore: 0,
      maxScore: 100,
      effectiveFrom: "2026-12-14",
      effectiveTo: null,
      description: "",
      yearConfigs: [],
      rules: Object.values(CORE_REWARD_RULES).map((r, idx) => ({
        id: `rule_${idx}`,
        code: r.code,
        name: r.name,
        category: r.category,
        description: r.description,
        points: r.defaultPoints,
        isEnabled: true,
        gracePeriodDays: 0,
        configJson: "{}",
      })),
    } as unknown as PolicyWithRules;

    const approvedAt = new Date("2026-12-14T21:00:00+05:30");
    const baseUser = {
      id: "u1",
      year: "2026",
      domain: "UI/UX",
      rewardPoints: 100,
      rewardPointsEnabled: true,
      checkInRecords: [
        {
          id: "ci1",
          date: "2026-12-14",
          checkInAt: new Date("2026-12-14T09:00:00+05:30"),
          checkOutAt: new Date("2026-12-14T16:30:00+05:30"),
          status: "CHECKED_OUT",
          checkoutViaExtension: false,
          rewardPenalty: null,
        },
      ],
      leaveRequests: [],
      worklogs: [],
      extensions: [{ date: "2026-12-14", type: "WORKLOG", reviewedAt: approvedAt, createdAt: approvedAt }],
      linkedinPosts: [],
      rewardTransactions: [],
    };

    // Within 24h window: only WORKLOG_MISSED (if closed day), NOT WORKLOG_EXTENSION_USED
    const activeRes = evaluateUserCompliance(
      baseUser,
      policy,
      [],
      "2026-12-15",
      approvedAt.getTime() + 2 * 60 * 60 * 1000
    );
    assert.equal(
      activeRes.finalTransactions.some((t) => t.ruleCode === "WORKLOG_EXTENSION_USED"),
      false
    );

    // After 24h window expires unused: BOTH WORKLOG_MISSED and WORKLOG_EXTENSION_USED are deducted
    const expiredRes = evaluateUserCompliance(
      baseUser,
      policy,
      [],
      "2026-12-16",
      approvedAt.getTime() + WORKLOG_EXTENSION_WINDOW_MS + 60_000
    );
    const codes = expiredRes.finalTransactions.map((t) => t.ruleCode);
    assert.equal(codes.includes("WORKLOG_MISSED"), true);
    assert.equal(codes.includes("WORKLOG_EXTENSION_USED"), true);
  });
});
