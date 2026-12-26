import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { consoleNavFor } from "../src/lib/nav";
import { can, canManageAccountRole, canOpenConsole } from "../src/lib/permissions";
import { doesUserMatchTargets, summarizeAudienceTargets } from "../src/lib/notifications";
import { isWorklogExtensionActive } from "../src/lib/constants";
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

describe("Worklog extension same-day midnight cutoff & 12-hour approval window", () => {
  it("enforces same-day-only worklog extension requests in /api/extensions", () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), "src/app/api/extensions/route.ts"),
      "utf8"
    );
    assert.match(src, /if\s*\(date\s*!==\s*today\)/);
    assert.match(src, /12:00 AM midnight/);
  });

  it("keeps approved worklog extension open for 12 hours from approval time (reviewedAt)", () => {
    const appliedAt = new Date("2026-12-14T20:30:00+05:30");
    const approvedAt = new Date("2026-12-14T21:15:00+05:30");
    const ext = {
      status: "APPROVED",
      date: "2026-12-14",
      createdAt: appliedAt,
      reviewedAt: approvedAt,
    };

    const atExact12h = approvedAt.getTime() + 12 * 60 * 60 * 1000;
    const after12h = atExact12h + 1000;

    assert.equal(isWorklogExtensionActive(ext, atExact12h), true);
    assert.equal(isWorklogExtensionActive(ext, after12h), false);
  });

  it("deducts both Missed Daily Worklog and Unused Worklog Extension Penalty when 12h from approval passes", () => {
    const policy = {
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

    const appliedAt = new Date("2026-12-14T20:30:00+05:30");
    const approvedAt = new Date("2026-12-14T21:15:00+05:30");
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
      extensions: [{ date: "2026-12-14", type: "WORKLOG", reviewedAt: approvedAt, createdAt: appliedAt }],
      linkedinPosts: [],
      rewardTransactions: [],
    };

    // Before 12h from approvedAt (e.g. 2026-12-15 09:00 IST): WORKLOG_EXTENSION_EXPIRED is NOT deducted yet
    const activeRes = evaluateUserCompliance(
      baseUser,
      policy,
      [],
      "2026-12-15",
      new Date("2026-12-15T09:00:00+05:30").getTime()
    );
    assert.equal(
      activeRes.finalTransactions.some((t) => t.ruleCode === "WORKLOG_EXTENSION_EXPIRED"),
      false
    );

    // After 12h from approvedAt (e.g. 2026-12-15 09:20 IST): BOTH WORKLOG_MISSED and WORKLOG_EXTENSION_EXPIRED are deducted
    const expiredRes = evaluateUserCompliance(
      baseUser,
      policy,
      [],
      "2026-12-15",
      new Date("2026-12-15T09:20:00+05:30").getTime()
    );
    const codes = expiredRes.finalTransactions.map((t) => t.ruleCode);
    assert.equal(codes.includes("WORKLOG_MISSED"), true);
    assert.equal(codes.includes("WORKLOG_EXTENSION_EXPIRED"), true);
  });
});
