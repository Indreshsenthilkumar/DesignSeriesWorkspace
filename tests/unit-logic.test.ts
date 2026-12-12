import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { getBlockedHoursForDate, getLeaveMinutesOnDay } from "../src/lib/attendance-leave";
import { normalizeBulkRole } from "../src/lib/bulk-import-schema";
import { computeDurationMinutes, extractQrTokenFromScan, formatSixDigitCode } from "../src/lib/checkin";
import { doesHolidayApplyToUser } from "../src/lib/holidays";
import { getAllowanceDaysByMonth, getMonthAllowanceSummary, isFreeAllowanceLeaveType } from "../src/lib/leave-allowance";
import { parseEmbedSubmission } from "../src/lib/linkedin";
import { isSundayDayKey, isWeekend } from "../src/lib/dates";
import { can, canManageAccountRole, canOpenConsole, isAdminLike } from "../src/lib/permissions";
import { getPsSlotDisplayState, hasSlotEnded } from "../src/lib/ps-slot";
import { CORE_REWARD_RULES, parseYearRulesJson, resolvePolicyForYear, type PolicyWithRules } from "../src/lib/rewards-engine";

describe("RBAC & Account Role Hierarchy (permissions.ts)", () => {
  it("enforces strict role hierarchy in canManageAccountRole", () => {
    assert.equal(canManageAccountRole("SUPER_ADMIN", "SUPER_ADMIN"), true);
    assert.equal(canManageAccountRole("SUPER_ADMIN", "ADMIN"), true);

    assert.equal(canManageAccountRole("ADMIN", "SUPER_ADMIN"), false);
    assert.equal(canManageAccountRole("ADMIN", "ADMIN"), true);
    assert.equal(canManageAccountRole("ADMIN", "STUDENT_ADMIN"), true);

    assert.equal(canManageAccountRole("STUDENT_ADMIN", "SUPER_ADMIN"), false);
    assert.equal(canManageAccountRole("STUDENT_ADMIN", "ADMIN"), false);
    assert.equal(canManageAccountRole("STUDENT_ADMIN", "STUDENT_ADMIN"), true);
    assert.equal(canManageAccountRole("STUDENT_ADMIN", "MENTOR"), true);
    assert.equal(canManageAccountRole("STUDENT_ADMIN", "STUDENT"), true);

    assert.equal(canManageAccountRole("MENTOR", "STUDENT"), true);
    assert.equal(canManageAccountRole("MENTOR", "MENTOR"), false);
    assert.equal(canManageAccountRole("MENTOR", "STUDENT_ADMIN"), false);
    assert.equal(canManageAccountRole("MENTOR", "ADMIN"), false);
    assert.equal(canManageAccountRole("MENTOR", "SUPER_ADMIN"), false);
  });

  it("blocks all permissions and console access for suspended accounts", () => {
    assert.equal(can({ role: "SUPER_ADMIN", systemStatus: "SUSPENDED" }, "permAdminDatabase"), false);
    assert.equal(canOpenConsole({ role: "ADMIN", systemStatus: "SUSPENDED" }), false);
    assert.equal(canOpenConsole({ role: "STUDENT", systemStatus: "ACTIVE", permWorklogs: true }), true);
    assert.equal(canOpenConsole({ role: "STUDENT", systemStatus: "ACTIVE" }), false);
    assert.equal(isAdminLike({ role: "STUDENT_ADMIN" }), true);
    assert.equal(isAdminLike({ role: "MENTOR" }), false);
  });
});

describe("Scheduled Holiday Targeting (holidays.ts)", () => {
  const stu2024Fsd = { id: "s1@bitsathy.ac.in", year: "2024 - 2028", domain: "Full Stack Development" };
  const stu2025Ui = { id: "s2@bitsathy.ac.in", year: "2025 - 2029", domain: "UI / UX Design" };

  it("matches global holidays and scoped YEAR / DOMAIN / USER targets accurately", () => {
    assert.equal(doesHolidayApplyToUser({ targetType: "ALL" }, stu2024Fsd), true);
    assert.equal(doesHolidayApplyToUser({ targetType: "YEAR", targetYears: '["2024 - 2028"]' }, stu2024Fsd), true);
    assert.equal(doesHolidayApplyToUser({ targetType: "YEAR", targetYears: '["2024 - 2028"]' }, stu2025Ui), false);

    assert.equal(
      doesHolidayApplyToUser(
        { targetType: "DOMAIN", targetYears: '["2024 - 2028"]', targetDomains: '["Full Stack Development"]' },
        stu2024Fsd
      ),
      true
    );
    assert.equal(
      doesHolidayApplyToUser(
        { targetType: "DOMAIN", targetYears: '["2025 - 2029"]', targetDomains: '["Full Stack Development"]' },
        stu2025Ui
      ),
      false
    );

    assert.equal(
      doesHolidayApplyToUser({ targetType: "USER", targetUserIds: "s2@bitsathy.ac.in, s3@bitsathy.ac.in" }, stu2025Ui),
      true
    );
    assert.equal(
      doesHolidayApplyToUser({ targetType: "USER", targetUserIds: "s2@bitsathy.ac.in" }, stu2024Fsd),
      false
    );
  });
});

describe("Monthly Free Leave Allowance & Exemptions (leave-allowance.ts)", () => {
  const user = { id: "stu@bitsathy.ac.in", year: "2024 - 2028", domain: "Full Stack Development" };

  it("classifies free-allowance vs non-allowance leave categories accurately", () => {
    assert.equal(isFreeAllowanceLeaveType("Leave"), true);
    assert.equal(isFreeAllowanceLeaveType("Sick Leave"), true);
    assert.equal(isFreeAllowanceLeaveType("SickLeave"), true);
    assert.equal(isFreeAllowanceLeaveType("Emergency Leave"), true);
    assert.equal(isFreeAllowanceLeaveType("OnDuty (OD)"), false);
    assert.equal(isFreeAllowanceLeaveType("GP"), false);
  });

  it("excludes Sundays, applicable Scheduled Holidays, OD, unapproved leaves, and deduplicates overlapping dates", () => {
    // Dec 2026: 2026-12-06 is Sunday, 2026-12-07..2026-12-11 Mon-Fri
    const leaves = [
      // 5 calendar days (Mon..Fri), with 2026-12-08 as a scheduled holiday for 2024-2028 => 4 chargeable days
      { id: "l1", leaveType: "Leave", fromDate: "2026-12-07", toDate: "2026-12-11", status: "APPROVED" },
      // Overlapping Emergency Leave on 2026-12-10 + Sunday 2026-12-06 => should not double count 10th or charge Sunday
      { id: "l2", leaveType: "Emergency Leave", fromDate: "2026-12-06", toDate: "2026-12-10", status: "APPROVED" },
      // OnDuty + Pending should not consume free leave allowance
      { id: "l3", leaveType: "OnDuty (OD)", fromDate: "2026-12-14", toDate: "2026-12-15", status: "APPROVED" },
      { id: "l4", leaveType: "Sick Leave", fromDate: "2026-12-16", toDate: "2026-12-17", status: "PENDING" },
    ];
    const holidays = [
      { date: "2026-12-08", targetType: "YEAR", targetYears: '["2024 - 2028"]' },
      // Holiday scoped to 2025-2029 must NOT exempt 2024-2028 student
      { date: "2026-12-09", targetType: "YEAR", targetYears: '["2025 - 2029"]' },
    ];

    const byMonth = getAllowanceDaysByMonth({ user, leaves, scheduledHolidays: holidays });
    const dec = getMonthAllowanceSummary("2026-12", byMonth, 3);
    assert.deepEqual(dec.dates, ["2026-12-07", "2026-12-09", "2026-12-10", "2026-12-11"]);
    assert.equal(dec.used, 4);
    assert.equal(dec.remaining, 0);
    assert.equal(dec.excess, 1);
  });
});

describe("Attendance-Leave Hour Overlap Blocking (attendance-leave.ts)", () => {
  it("preserves edge slots when leave starts mid-Hour-1 or ends before Hour-7", () => {
    const partialLeave = [
      {
        id: "p1",
        leaveType: "Leave",
        fromDate: "2026-12-08T09:30",
        toDate: "2026-12-08T14:20",
        status: "APPROVED",
      },
    ];
    assert.deepEqual(getLeaveMinutesOnDay("2026-12-08", partialLeave[0]), [9 * 60 + 30, 14 * 60 + 20]);
    const blocked = getBlockedHoursForDate("2026-12-08", partialLeave);
    assert.equal(blocked.has(1), false); // Hour 1 08:45-09:35 (only 5m overlap)
    assert.equal(blocked.has(2), true);
    assert.equal(blocked.has(3), true);
    assert.equal(blocked.has(4), true);
    assert.equal(blocked.has(5), true); // Hour 5 13:30-14:20 (50m overlap)
    assert.equal(blocked.has(7), false); // Hour 7 15:25-16:25
  });
});

describe("Check-In QR Parsing & Duration Math (checkin.ts)", () => {
  it("extracts 6-digit QR tokens cleanly and computes session durations", () => {
    assert.equal(extractQrTokenFromScan("https://portal.example/checkin?qr=482%20915"), "482915");
    assert.equal(extractQrTokenFromScan("checkin://910203"), "910203");
    assert.equal(extractQrTokenFromScan("482 915"), "482915");
    assert.equal(formatSixDigitCode("482915"), "482 915");

    const t0 = new Date("2026-12-10T03:30:00.000Z");
    const t1 = new Date("2026-12-10T11:15:00.000Z");
    assert.equal(computeDurationMinutes(t0, t1), 465);
    assert.equal(computeDurationMinutes(t1, t0), 0);
    assert.equal(computeDurationMinutes(t0, null), null);
  });
});

describe("LinkedIn Embed Normalization & PS Slot Status (linkedin.ts, ps-slot.ts)", () => {
  it("normalizes iframe snippets and post URLs cleanly", () => {
    const iframe = '<iframe src="https://www.linkedin.com/embed/feed/update/urn:li:ugcPost:7200000000000000000?a=1&amp;b=2"></iframe>';
    const parsedIframe = parseEmbedSubmission(iframe);
    assert.ok(parsedIframe);
    assert.equal(parsedIframe.isLinkedinEmbed, true);
    assert.match(parsedIframe.embedUrl, /urn:li:ugcPost:7200000000000000000/);

    const postUrl = parseEmbedSubmission("https://www.linkedin.com/posts/student_design-activity-7300000000000000000-AbCd");
    assert.ok(postUrl);
    assert.equal(postUrl.isLinkedinEmbed, true);
    assert.equal(postUrl.embedUrl, "https://www.linkedin.com/embed/feed/update/urn:li:activity:7300000000000000000");

    assert.equal(parseEmbedSubmission("   "), null);
  });

  it("computes PS slot end status relative to IST clock", () => {
    const beforeEnd = new Date("2026-12-10T04:00:00.000Z"); // 09:30 IST
    const afterEnd = new Date("2026-12-10T05:30:00.000Z"); // 11:00 IST
    assert.equal(hasSlotEnded("2026-12-10", "10:30", beforeEnd), false);
    assert.equal(hasSlotEnded("2026-12-10", "10:30", afterEnd), true);
    assert.equal(getPsSlotDisplayState("APPROVED", "2026-12-10", "10:30", beforeEnd), "SCHEDULED");
    assert.equal(getPsSlotDisplayState("APPROVED", "2026-12-10", "10:30", afterEnd), "AWAITING_STATUS");
    assert.equal(getPsSlotDisplayState("COMPLETED", "2026-12-10", "10:30", beforeEnd), "COMPLETED");
  });
});

describe("Reward Rules, Year Overrides & Bulk Role Normalization (rewards-engine.ts, bulk-import-schema.ts)", () => {
  it("preserves canonical core rule amounts and safely resolves year overrides", () => {
    assert.equal(CORE_REWARD_RULES.CHECKIN_CHECKOUT_MISSED.defaultPoints, 0.15);
    assert.equal(CORE_REWARD_RULES.LINKEDIN_WEEKLY_TARGET_MISSED.defaultPoints, 0.15);
    assert.equal(CORE_REWARD_RULES.WORKLOG_MISSED.defaultPoints, 0.15);
    assert.equal(CORE_REWARD_RULES.WORKLOG_EXTENSION_USED.defaultPoints, 0.15);
    assert.equal(CORE_REWARD_RULES.CHECKOUT_EXTENSION_USED.defaultPoints, 0.15);
    assert.equal(CORE_REWARD_RULES.EXCESS_LEAVE_DEDUCTION.defaultPoints, 3);
    assert.equal(CORE_REWARD_RULES.EXCESS_LEAVE_DEDUCTION.defaultGracePeriodDays, 3);

    assert.deepEqual(parseYearRulesJson("{invalid json"), {});

    const fakePolicy = {
      id: "pol1",
      name: "Default Policy",
      description: null,
      baseScore: 100,
      minScore: 0,
      maxScore: 100,
      startDate: "2026-12-01",
      endDate: null,
      rules: [
        {
          id: "r1",
          policyId: "pol1",
          code: "CHECKIN_CHECKOUT_MISSED",
          name: "Missed Check-In / Out",
          description: null,
          category: "CHECKIN",
          points: 0.15,
          isEnabled: true,
          gracePeriodDays: 0,
        },
        {
          id: "r2",
          policyId: "pol1",
          code: "EXCESS_LEAVE_DEDUCTION",
          name: "Excess Leave",
          description: null,
          category: "LEAVE",
          points: 3,
          isEnabled: true,
          gracePeriodDays: 3,
        },
      ],
      yearConfigs: [
        {
          id: "yc1",
          policyId: "pol1",
          year: "2025 - 2029",
          baseScore: 100,
          startDate: "2026-12-05",
          endDate: null,
          rulesJson: JSON.stringify({
            CHECKIN_CHECKOUT_MISSED: { points: 0.25, isEnabled: true },
            EXCESS_LEAVE_DEDUCTION: { points: 2, gracePeriodDays: 4 },
          }),
        },
      ],
    } as unknown as PolicyWithRules;

    const resolved2025 = resolvePolicyForYear(fakePolicy, "2025 - 2029");
    assert.equal(resolved2025.isYearOverridden, true);
    assert.equal(resolved2025.startDate, "2026-12-05");
    assert.equal(resolved2025.rules[0].points, 0.25);
    assert.equal(resolved2025.rules[1].points, 2);
    assert.equal(resolved2025.rules[1].gracePeriodDays, 4);

    const resolvedOther = resolvePolicyForYear(fakePolicy, "2024 - 2028");
    assert.equal(resolvedOther.isYearOverridden, false);
    assert.equal(resolvedOther.startDate, "2026-12-01");
    assert.equal(resolvedOther.rules[0].points, 0.15);
    assert.equal(resolvedOther.rules[1].gracePeriodDays, 3);
  });

  it("normalizes CSV/Excel role labels accurately", () => {
    assert.equal(normalizeBulkRole("Student+Admin"), "STUDENT_ADMIN");
    assert.equal(normalizeBulkRole("student admin"), "STUDENT_ADMIN");
    assert.equal(normalizeBulkRole("Mentor"), "MENTOR");
    assert.equal(normalizeBulkRole("Admin"), "ADMIN");
    assert.equal(normalizeBulkRole("Super Admin"), "SUPER_ADMIN");
    assert.equal(normalizeBulkRole("Student"), "STUDENT");
  });
});

describe("Cache Revalidation Consistency", () => {
  it("never uses stale-while-revalidate 'max' profile for mutable portal tags", () => {
    const apiRoot = path.join(process.cwd(), "src", "app", "api");
    const stack = [apiRoot];
    const staleMatches: string[] = [];

    while (stack.length > 0) {
      const dir = stack.pop()!;
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          stack.push(full);
        } else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) {
          const content = fs.readFileSync(full, "utf8");
          if (/revalidateTag\([^)]*["']max["']\s*\)/.test(content)) {
            staleMatches.push(path.relative(process.cwd(), full));
          }
        }
      }
    }

    assert.deepEqual(staleMatches, []);
  });
});

describe("CPU Optimization Invariants", () => {
  it("evaluates isSundayDayKey and isWeekend identically via UTC arithmetic", () => {
    // 2026-12-06 is Sunday, 2026-12-11 is Friday, 2026-12-12 is Saturday
    assert.equal(isSundayDayKey("2026-12-06"), true);
    assert.equal(isSundayDayKey("2026-12-11"), false);
    assert.equal(isSundayDayKey("2026-12-12"), false);
    assert.equal(isWeekend("2026-12-06"), true);
    assert.equal(isWeekend("2026-12-11"), false);
    assert.equal(isWeekend("2026-12-12"), true);
  });

  it("excludes both RESOLVED and CLOSED tickets from triggering student live polling", () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), "src", "lib", "badge-tracking.ts"),
      "utf8"
    );
    assert.match(src, /st\.status NOT IN \('RESOLVED', 'CLOSED'\)/);
  });

  it("keeps Middleware disabled in src/ to avoid Edge invocation/CPU amplification", () => {
    assert.equal(fs.existsSync(path.join(process.cwd(), "src", "middleware.ts")), false);
  });

  it("uses nulls: 'last' ordering for bounded leave queries on dashboard and attendance", () => {
    const dashSrc = fs.readFileSync(
      path.join(process.cwd(), "src", "app", "(portal)", "dashboard", "page.tsx"),
      "utf8"
    );
    const attSrc = fs.readFileSync(
      path.join(process.cwd(), "src", "app", "(portal)", "attendance", "page.tsx"),
      "utf8"
    );
    assert.match(dashSrc, /reviewedAt:\s*\{\s*sort:\s*"desc",\s*nulls:\s*"last"\s*\}/);
    assert.match(attSrc, /toDate:\s*"desc"/);
    assert.match(attSrc, /reviewedAt:\s*\{\s*sort:\s*"desc",\s*nulls:\s*"last"\s*\}/);
  });

  it("exposes reward syncStatus and blocks incomplete reward CSV exports explicitly", () => {
    const engineSrc = fs.readFileSync(
      path.join(process.cwd(), "src", "lib", "rewards-engine.ts"),
      "utf8"
    );
    const exportSrc = fs.readFileSync(
      path.join(process.cwd(), "src", "app", "api", "admin", "rewards", "export", "route.ts"),
      "utf8"
    );
    assert.match(engineSrc, /syncStatus:\s*\{/);
    assert.match(engineSrc, /remainingDirtyCount/);
    assert.match(exportSrc, /remainingDirty > 0/);
    assert.match(exportSrc, /Export aborted:/);
  });

  it("preserves requested historical ?week= context across LinkedIn feed and pagination", () => {
    const lqSrc = fs.readFileSync(
      path.join(process.cwd(), "src", "lib", "linkedin-queries.ts"),
      "utf8"
    );
    const apiSrc = fs.readFileSync(
      path.join(process.cwd(), "src", "app", "api", "linkedin", "route.ts"),
      "utf8"
    );
    const uiSrc = fs.readFileSync(
      path.join(process.cwd(), "src", "components", "features", "StudentLinkedinSection.tsx"),
      "utf8"
    );
    assert.match(lqSrc, /fetchPeerFeedRows\(userId,\s*PEER_FEED_INITIAL_TAKE,\s*0,\s*week\)/);
    assert.match(apiSrc, /getPeerLinkedinFeedBatch\(user\.id,\s*skip,\s*take,\s*week\)/);
    assert.match(uiSrc, /&week=\$\{encodeURIComponent\(week\.sunday\)\}/);
  });

  it("guards AdminTicketDrawer against duplicate refreshes and stale responses", () => {
    const drawerSrc = fs.readFileSync(
      path.join(process.cwd(), "src", "app", "(portal)", "console", "support", "AdminTicketDrawer.tsx"),
      "utf8"
    );
    assert.match(drawerSrc, /requestSeqRef/);
    assert.match(drawerSrc, /latestTicketIdRef/);
    assert.match(drawerSrc, /loadedTicketIdRef/);
    assert.match(drawerSrc, /new AbortController\(\)/);
  });
});
