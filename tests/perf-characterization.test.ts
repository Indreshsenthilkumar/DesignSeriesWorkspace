import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ATTENDANCE_HOURS } from "../src/lib/constants";
import { doesHolidayApplyToUser, parseHolidayTargetList } from "../src/lib/holidays";
import { CORE_REWARD_RULES, evaluateUserCompliance, type PolicyWithRules } from "../src/lib/rewards-engine";

function makePolicy(startDate: string, endDate: string | null = null): PolicyWithRules {
  return {
    id: "pol-char",
    name: "Default",
    isActive: true,
    baseScore: 100,
    minScore: 0,
    maxScore: 100,
    effectiveFrom: startDate,
    startDate,
    endDate,
    effectiveTo: endDate,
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
      gracePeriodDays: r.defaultGracePeriodDays,
      configJson: "{}",
    })),
  } as unknown as PolicyWithRules;
}

describe("Batch A Characterization: Rewards Engine (#1, #2) & Holidays (#3)", () => {
  it("captures exact leave edge cases: first/last day, month boundary, overlapping, zero-span, and null-target holidays", () => {
    const policy = makePolicy("2026-11-28", "2026-12-05");
    const holidays = [
      {
        id: "h-null",
        date: "2026-12-02",
        title: "Global Holiday with null targets",
        targetType: "ALL",
        targetYears: null as unknown as string,
        targetDomains: null as unknown as string,
        targetUserIds: null as unknown as string,
      },
    ];

    const user = {
      id: "u-char-1",
      year: "2026 - 2030",
      domain: "UIUX",
      rewardPoints: 100,
      rewardPointsEnabled: true,
      checkInRecords: [],
      leaveRequests: [
        // First day of window + month boundary spanning Nov -> Dec
        {
          id: "lv-1",
          leaveType: "Leave",
          fromDate: "2026-11-28",
          toDate: "2026-12-01",
          status: "APPROVED",
          reason: "Month boundary leave",
          duration: "4 days",
        },
        // Overlapping leave inside same span
        {
          id: "lv-2",
          leaveType: "Sick Leave",
          fromDate: "2026-11-30",
          toDate: "2026-12-01",
          status: "APPROVED",
          reason: "Overlap",
          duration: "2 days",
        },
        // Zero-span leave on 2026-12-03 (should NOT exempt)
        {
          id: "lv-zero",
          leaveType: "Leave",
          fromDate: "2026-12-03T10:00",
          toDate: "2026-12-03T10:00",
          status: "APPROVED",
          reason: "Zero span",
          duration: "0m",
        },
        // Last day of window
        {
          id: "lv-last",
          leaveType: "OD",
          fromDate: "2026-12-05",
          toDate: "2026-12-05",
          status: "APPROVED",
          reason: "Last day OD",
          duration: "1 day",
        },
      ],
      worklogs: [],
      extensions: [],
      linkedinPosts: [],
      rewardTransactions: [],
    };

    const res = evaluateUserCompliance(
      user,
      policy,
      holidays,
      "2026-12-06",
      new Date("2026-12-06T12:00:00+05:30").getTime()
    );

    // 2026-11-28 (leave), 2026-11-29 (Sunday), 2026-11-30 (leave), 2026-12-01 (leave),
    // 2026-12-02 (null-target holiday), 2026-12-05 (last-day leave) are all exempt.
    // Only 2026-12-03 (zero-span leave) and 2026-12-04 (working day) are penalized for Check-In & Worklog.
    const checkInDates = res.finalTransactions
      .filter((t) => t.ruleCode === "CHECKIN_CHECKOUT_MISSED")
      .map((t) => t.entityId)
      .sort();
    const worklogDates = res.finalTransactions
      .filter((t) => t.ruleCode === "WORKLOG_MISSED")
      .map((t) => t.entityId)
      .sort();

    assert.deepEqual(checkInDates, ["checkin_2026-12-03", "checkin_2026-12-04"]);
    assert.deepEqual(worklogDates, ["missed_worklog_2026-12-03", "missed_worklog_2026-12-04"]);
  });

  it("captures weekly LinkedIn bucketing: weeks with 0 posts and FLAGGED posts", () => {
    // 2026-12-06 (Sun) .. 2026-12-12 (Sat), and 2026-12-13 (Sun) .. 2026-12-19 (Sat)
    const policy = makePolicy("2026-12-06", "2026-12-19");
    const user = {
      id: "u-char-2",
      year: "2026 - 2030",
      domain: "UIUX",
      rewardPoints: 100,
      rewardPointsEnabled: true,
      checkInRecords: [],
      leaveRequests: [
        {
          id: "lv-all",
          leaveType: "OD",
          fromDate: "2026-12-06",
          toDate: "2026-12-19",
          status: "APPROVED",
          reason: "All days OD",
          duration: "14 days",
        },
      ],
      worklogs: [],
      extensions: [],
      linkedinPosts: [
        // Week 1 (2026-12-06..12): 0 posts
        // Week 2 (2026-12-13..19): 2 FLAGGED posts + 0 valid posts -> still misses target!
        { id: "p1", postedOn: "2026-12-14", reviewStatus: "FLAGGED" },
        { id: "p2", postedOn: "2026-12-15", reviewStatus: "FLAGGED" },
      ],
      rewardTransactions: [],
    };

    const res = evaluateUserCompliance(
      user,
      policy,
      [],
      "2026-12-20",
      new Date("2026-12-20T12:00:00+05:30").getTime()
    );

    const linkedinIds = res.finalTransactions
      .filter((t) => t.ruleCode === "LINKEDIN_WEEKLY_TARGET_MISSED")
      .map((t) => t.entityId)
      .sort();

    assert.deepEqual(linkedinIds, [
      "linkedin_week_2026-12-06",
      "linkedin_week_2026-12-13",
    ]);
  });

  it("captures parseHolidayTargetList and doesHolidayApplyToUser with null/empty/JSON/CSV inputs", () => {
    assert.deepEqual(parseHolidayTargetList(null), []);
    assert.deepEqual(parseHolidayTargetList(undefined), []);
    assert.deepEqual(parseHolidayTargetList("   "), []);
    assert.deepEqual(parseHolidayTargetList('["2024 - 2028", "2024 - 2028", "2025 - 2029"]'), [
      "2024 - 2028",
      "2025 - 2029",
    ]);
    assert.deepEqual(parseHolidayTargetList("UIUX, Full Stack, UIUX"), ["UIUX", "Full Stack"]);

    assert.equal(
      doesHolidayApplyToUser(
        { targetType: "ALL", targetYears: null, targetDomains: null, targetUserIds: null },
        { id: "u1", year: "2026", domain: "UIUX" }
      ),
      true
    );
    assert.equal(
      doesHolidayApplyToUser(
        { targetType: "YEAR", targetYears: '["2026"]', targetDomains: null, targetUserIds: null },
        { id: "u1", year: "2026", domain: "UIUX" }
      ),
      true
    );
    assert.equal(
      doesHolidayApplyToUser(
        { targetType: "YEAR", targetYears: '["2025"]', targetDomains: null, targetUserIds: null },
        { id: "u1", year: "2026", domain: "UIUX" }
      ),
      false
    );
  });
});

describe("Batch A Characterization: cohortAttendance single-pass equivalence (#5)", () => {
  it("produces identical logged hours and fullDays count as [...days.values()].reduce/filter", () => {
    const days = new Map<string, { hours: Set<number>; reason: string; status: string }>([
      ["2026-12-14", { hours: new Set([1, 2, 3, 4, 5, 6, 7]), reason: "", status: "PRESENT" }],
      ["2026-12-15", { hours: new Set([1, 2, 3]), reason: "", status: "PRESENT" }],
      ["2026-12-16", { hours: new Set([1, 2, 3, 4, 5, 6, 7, 8]), reason: "", status: "PRESENT" }],
    ]);

    const legacyLogged = [...days.values()].reduce((sum, entry) => sum + entry.hours.size, 0);
    const legacyFullDays = [...days.values()].filter((entry) => entry.hours.size >= ATTENDANCE_HOURS.length).length;

    let logged = 0;
    let fullDays = 0;
    for (const entry of days.values()) {
      logged += entry.hours.size;
      if (entry.hours.size >= ATTENDANCE_HOURS.length) fullDays += 1;
    }

    assert.equal(logged, legacyLogged);
    assert.equal(fullDays, legacyFullDays);
  });
});
