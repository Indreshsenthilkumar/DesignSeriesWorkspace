import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ATTENDANCE_HOURS } from "../src/lib/constants";
import { doesHolidayApplyToUser, parseHolidayTargetList } from "../src/lib/holidays";
import { doesUserMatchTargets, parseAudienceTargets } from "../src/lib/notifications";
import { CORE_REWARD_RULES, evaluateUserCompliance, type PolicyWithRules } from "../src/lib/rewards-engine";
import { evaluateUserCompliance as evaluateUserComplianceBaseline } from "./helpers/rewards-engine-baseline";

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

describe("Batch B Characterization: Notification filtering (#4) & leavesByKey clamping (#6)", () => {
  it("filter-before-slice-before-map produces identical notifications as map-filter-slice (#4)", () => {
    const user = { id: "u1", year: "2024 - 2028", domain: "UIUX", role: "STUDENT" };
    const candidates = Array.from({ length: 80 }, (_, i) => ({
      id: `n-${i}`,
      title: `Notice ${i}`,
      audience: i % 3 === 0 ? "EVERY_STUDENT" : i % 3 === 1 ? "YEAR" : "STAFF",
      audienceValue: i % 3 === 1 ? "2024 - 2028" : "",
      audienceTargets: null,
      createdAt: new Date(Date.UTC(2026, 11, 1, 0, i)).toISOString(),
    }));

    const legacy = candidates
      .map((n) => ({ ...n, createdAt: new Date(n.createdAt) }))
      .filter((n) => doesUserMatchTargets(user, parseAudienceTargets(n)))
      .slice(0, 60);

    const optimized = candidates
      .filter((n) => doesUserMatchTargets(user, parseAudienceTargets(n)))
      .slice(0, 60)
      .map((n) => ({ ...n, createdAt: new Date(n.createdAt) }));

    assert.deepEqual(optimized, legacy);
    assert.equal(optimized.length, 60);
  });

  it("clamped leavesByKey matches full-month scan across boundaries and overlapping leaves (#6)", () => {
    const allMonthDays = Array.from({ length: 31 }, (_, i) => `2026-12-${String(i + 1).padStart(2, "0")}`);
    const leaves = [
      { id: "lv-outside", userId: "u1", leaveType: "Leave", fromDate: "2026-11-01", toDate: "2026-11-10", status: "APPROVED" },
      { id: "lv-cross-start", userId: "u1", leaveType: "OD", fromDate: "2026-11-28", toDate: "2026-12-03", status: "APPROVED" },
      { id: "lv-overlap-1", userId: "u1", leaveType: "Leave", fromDate: "2026-12-05", toDate: "2026-12-08", status: "PENDING" },
      { id: "lv-overlap-2", userId: "u1", leaveType: "Sick Leave", fromDate: "2026-12-07", toDate: "2026-12-10", status: "APPROVED" },
      { id: "lv-last-day", userId: "u2", leaveType: "Leave", fromDate: "2026-12-31", toDate: "2027-01-02", status: "REJECTED" },
    ];

    const legacyMap = new Map<string, (typeof leaves)[number]>();
    for (const lv of leaves) {
      for (const day of allMonthDays) {
        if (day >= lv.fromDate && day <= lv.toDate) {
          legacyMap.set(`${lv.userId}::${day}`, lv);
        }
      }
    }

    const optimizedMap = new Map<string, (typeof leaves)[number]>();
    const firstDay = allMonthDays[0];
    const lastDay = allMonthDays[allMonthDays.length - 1];
    for (const lv of leaves) {
      const start = lv.fromDate > firstDay ? lv.fromDate : firstDay;
      const end = lv.toDate < lastDay ? lv.toDate : lastDay;
      if (start > end) continue;
      const startIdx = Number(start.slice(8, 10)) - 1;
      const endIdx = Number(end.slice(8, 10)) - 1;
      for (let i = startIdx; i <= endIdx; i++) {
        optimizedMap.set(`${lv.userId}::${allMonthDays[i]}`, lv);
      }
    }

    assert.deepEqual(Array.from(optimizedMap.entries()), Array.from(legacyMap.entries()));
  });
});

describe("Batch C Characterization: Dynamic import equivalence (#7 & QR lazy-load)", () => {
  it("dynamic import('xlsx') produces identical worksheet cells as static import", async () => {
    const XLSX = await import("xlsx");
    const ws = XLSX.utils.aoa_to_sheet([
      ["Roll", "Name", "Hours"],
      ["7376242AD114", "AKASH R", 6],
    ]);
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws);
    assert.deepEqual(rows, [{ Roll: "7376242AD114", Name: "AKASH R", Hours: 6 }]);
  });

  it("dynamic import('jspdf') and import('jspdf-autotable') expose constructor and autoTable", async () => {
    const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([
      import("jspdf"),
      import("jspdf-autotable"),
    ]);
    assert.equal(typeof jsPDF, "function");
    assert.equal(typeof autoTable, "function");
  });

  it("dynamic import('qrcode') generates a valid PNG data URL", async () => {
    const QRCode = (await import("qrcode")).default ?? (await import("qrcode"));
    const url = await QRCode.toDataURL("https://ds.kreateup.in/checkin?qr=123456", { width: 120, margin: 1 });
    assert.ok(url.startsWith("data:image/png;base64,"));
  });
});

describe("Pre-Merge Verification: Frozen holiday cache & 220-user differential test", () => {
  it("freezes parseHolidayTargetList returned arrays so any mutation fails loudly", () => {
    const empty = parseHolidayTargetList(null);
    const cached = parseHolidayTargetList('["2024 - 2028", "2025 - 2029"]');
    assert.ok(Object.isFrozen(empty));
    assert.ok(Object.isFrozen(cached));
    assert.throws(() => empty.push("2026 - 2030"), TypeError);
    assert.throws(() => cached.push("2026 - 2030"), TypeError);
  });

  it("matches baseline (922d151) evaluateUserCompliance deep-equal across 220 seeded users", () => {
    const policy = makePolicy("2026-09-20", "2026-12-18");
    const years = ["2023 - 2027", "2024 - 2028", "2025 - 2029", "2026 - 2030"];
    const domains = ["UIUX", "Full Stack", "AI/ML", "Cloud"];
    const holidays = [
      { id: "h-global", title: "Global Holiday", date: "2026-10-02", targetType: "ALL", targetYears: "", targetDomains: "", targetUserIds: "" },
      { id: "h-year", title: "Year Holiday", date: "2026-10-21", targetType: "YEAR", targetYears: '["2024 - 2028","2026 - 2030"]', targetDomains: "", targetUserIds: "" },
      { id: "h-domain", title: "Domain Holiday", date: "2026-11-14", targetType: "DOMAIN", targetYears: "", targetDomains: "UIUX, AI/ML", targetUserIds: "" },
      { id: "h-user", title: "User Holiday", date: "2026-12-03", targetType: "USER", targetYears: "", targetDomains: "", targetUserIds: '["user-0","user-15","user-99"]' },
    ];

    const nowMs = new Date("2026-12-18T18:00:00+05:30").getTime();
    const today = "2026-12-18";

    for (let u = 0; u < 220; u++) {
      const leaveRequests = [];
      for (let l = 0; l < 6; l++) {
        const month = l % 2 === 0 ? "10" : "11";
        const startDay = 1 + ((u + l * 5) % 24);
        const endDay = Math.min(28, startDay + (l % 4));
        leaveRequests.push({
          id: `lv-${u}-${l}`,
          leaveType: l === 0 ? "OD" : l === 1 ? "Sick Leave" : "Leave",
          fromDate: `2026-${month}-${String(startDay).padStart(2, "0")}`,
          toDate: `2026-${month}-${String(endDay).padStart(2, "0")}`,
          status: l === 4 ? "PENDING" : l === 5 ? "REJECTED" : "APPROVED",
          reason: "Seeded leave",
          duration: "1 day",
        });
      }

      const linkedinPosts = [];
      for (let p = 0; p < (u % 12); p++) {
        const day = 1 + ((u + p * 3) % 27);
        const month = p % 2 === 0 ? "10" : "11";
        linkedinPosts.push({
          id: `post-${u}-${p}`,
          postedOn: `2026-${month}-${String(day).padStart(2, "0")}`,
          reviewStatus: p % 5 === 0 ? "FLAGGED" : "VALID",
        });
      }

      const user = {
        id: `user-${u}`,
        year: years[u % years.length],
        domain: domains[u % domains.length],
        rewardPoints: 100,
        rewardPointsEnabled: true,
        checkInRecords: [
          {
            id: `ci-${u}-1`,
            date: "2026-12-01",
            checkInAt: new Date("2026-12-01T09:00:00+05:30"),
            checkOutAt: u % 3 === 0 ? null : new Date("2026-12-01T16:20:00+05:30"),
            checkoutOverride: false,
            checkoutViaExtension: false,
            rewardPenalty: 0,
            status: u % 3 === 0 ? "OPEN" : "COMPLETED",
            hasOpenSession: u % 3 === 0,
            completedSessionCount: u % 3 === 0 ? 0 : 1,
          },
        ],
        leaveRequests,
        worklogs: [{ id: `wl-${u}-1`, date: "2026-12-01", createdAt: new Date("2026-12-01T19:00:00+05:30") }],
        extensions: [
          {
            id: `ext-${u}-1`,
            type: "WORKLOG",
            date: "2026-12-02",
            status: u % 2 === 0 ? "APPROVED" : "PENDING",
            createdAt: new Date("2026-12-02T22:00:00+05:30"),
          },
        ],
        linkedinPosts,
        rewardTransactions: [],
      };

      const oldOut = evaluateUserComplianceBaseline(user, policy, holidays, today, nowMs);
      const newOut = evaluateUserCompliance(user, policy, holidays, today, nowMs);
      const { TASK: _taskBreakdown, ...newBreakdownWithoutTask } = newOut.breakdown;
      assert.deepEqual(_taskBreakdown, { additions: 0, deductions: 0, net: 0, count: 0 });
      const stripTxTimestamps = <
        T extends {
          createdAt: Date;
          sortMs: number;
          previousScore: number;
          newScore: number;
          entityId: string;
          ruleCode: string;
        }
      >(
        list: T[]
      ) =>
        list
          .map(({ createdAt: _c, sortMs: _s, previousScore: _p, newScore: _n, ...rest }) => rest)
          .sort((a, b) => a.entityId.localeCompare(b.entityId) || a.ruleCode.localeCompare(b.ruleCode));
      assert.deepEqual(
        {
          ...newOut,
          breakdown: newBreakdownWithoutTask,
          finalTransactions: stripTxTimestamps(newOut.finalTransactions),
        },
        {
          ...oldOut,
          finalTransactions: stripTxTimestamps(oldOut.finalTransactions),
        },
        `Mismatch for user-${u}`
      );
    }
  });
});
