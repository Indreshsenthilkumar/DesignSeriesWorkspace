import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { consoleNavFor } from "../src/lib/nav";
import { can, canManageAccountRole, canOpenConsole } from "../src/lib/permissions";
import { doesUserMatchTargets, summarizeAudienceTargets } from "../src/lib/notifications";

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

describe("Worklog extension same-day midnight cutoff", () => {
  it("enforces same-day-only worklog extension requests in /api/extensions", () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), "src/app/api/extensions/route.ts"),
      "utf8"
    );
    assert.match(src, /if\s*\(date\s*!==\s*today\)/);
    assert.match(src, /12:00 AM midnight/);
  });
});
