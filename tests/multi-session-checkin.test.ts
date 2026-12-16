import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import { formatDurationMinutes } from "../src/lib/checkin";
import {
  isCheckInAllowedAt,
  isCheckOutAllowedAt,
  summarizeCheckInSessions,
} from "../src/lib/checkin-service";
import { CHECKIN_OPEN_MINUTES, CHECKIN_TIMING_ENFORCED, CHECKOUT_CUTOFF_MINUTES } from "../src/lib/constants";
import { CORE_REWARD_RULES, evaluateUserCompliance, type PolicyWithRules } from "../src/lib/rewards-engine";

function makePolicy(effectiveFrom = "2026-12-15") {
  return {
    id: "pol1",
    name: "Default",
    isActive: true,
    baseScore: 100,
    minScore: 0,
    maxScore: 100,
    effectiveFrom,
    startDate: effectiveFrom,
    endDate: null,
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
      gracePeriodDays: r.defaultGracePeriodDays,
      configJson: "{}",
    })),
  } as unknown as PolicyWithRules;
}

describe("Multi-Session Check-In / Check-Out Timing Windows (IST)", () => {
  it("blocks Check-In before 8:40 AM and allows from 8:40 AM until 4:40 PM (or allows all times when bypassed for testing)", () => {
    assert.equal(CHECKIN_OPEN_MINUTES, 8 * 60 + 40);
    assert.equal(CHECKOUT_CUTOFF_MINUTES, 16 * 60 + 40);

    if (CHECKIN_TIMING_ENFORCED) {
      assert.equal(isCheckInAllowedAt(8 * 60 + 39).ok, false);
      assert.equal(isCheckInAllowedAt(8 * 60 + 40).ok, true);
      assert.equal(isCheckInAllowedAt(16 * 60 + 40).ok, true);
      assert.equal(isCheckInAllowedAt(16 * 60 + 41).ok, false);
    } else {
      assert.equal(isCheckInAllowedAt(8 * 60 + 39).ok, true);
      assert.equal(isCheckInAllowedAt(16 * 60 + 41).ok, true);
    }
  });

  it("allows Check-Out inclusively at 4:40 PM and blocks after 4:40 PM (or allows all times when bypassed for testing)", () => {
    assert.equal(isCheckOutAllowedAt(16 * 60 + 40).ok, true);
    assert.equal(isCheckOutAllowedAt(16 * 60 + 41).ok, !CHECKIN_TIMING_ENFORCED);
  });
});

describe("Attendance Duration Calculation Engine", () => {
  it("accumulates multiple completed sessions accurately (335 min = 5h 35m)", () => {
    const summary = summarizeCheckInSessions([
      {
        id: "s1",
        sessionNumber: 1,
        checkInAt: new Date("2026-12-16T08:45:00+05:30"),
        checkOutAt: new Date("2026-12-16T10:00:00+05:30"),
        durationMinutes: 75,
        status: "COMPLETED",
        source: "QR",
      },
      {
        id: "s2",
        sessionNumber: 2,
        checkInAt: new Date("2026-12-16T10:45:00+05:30"),
        checkOutAt: new Date("2026-12-16T12:00:00+05:30"),
        durationMinutes: 75,
        status: "COMPLETED",
        source: "QR",
      },
      {
        id: "s3",
        sessionNumber: 3,
        checkInAt: new Date("2026-12-16T13:00:00+05:30"),
        checkOutAt: new Date("2026-12-16T14:30:00+05:30"),
        durationMinutes: 90,
        status: "COMPLETED",
        source: "QR",
      },
      {
        id: "s4",
        sessionNumber: 4,
        checkInAt: new Date("2026-12-16T15:00:00+05:30"),
        checkOutAt: new Date("2026-12-16T16:35:00+05:30"),
        durationMinutes: 95,
        status: "COMPLETED",
        source: "QR",
      },
    ]);

    assert.equal(summary.completedSessionCount, 4);
    assert.equal(summary.incompleteSessionCount, 0);
    assert.equal(summary.totalMinutes, 335);
    assert.equal(formatDurationMinutes(summary.totalMinutes), "5h 35m");
    assert.equal(summary.hasOpenSession, false);
    assert.equal(summary.status, "CHECKED_OUT");
  });

  it("ignores incomplete open sessions in totalMinutes and flags hasOpenSession", () => {
    const summary = summarizeCheckInSessions([
      {
        id: "s1",
        sessionNumber: 1,
        checkInAt: new Date("2026-12-16T08:45:00+05:30"),
        checkOutAt: new Date("2026-12-16T10:00:00+05:30"),
        durationMinutes: 75,
        status: "COMPLETED",
        source: "QR",
      },
      {
        id: "s2",
        sessionNumber: 2,
        checkInAt: new Date("2026-12-16T13:00:00+05:30"),
        checkOutAt: null,
        durationMinutes: null,
        status: "OPEN",
        source: "QR",
      },
    ]);

    assert.equal(summary.completedSessionCount, 1);
    assert.equal(summary.incompleteSessionCount, 1);
    assert.equal(summary.totalMinutes, 75);
    assert.equal(summary.hasOpenSession, true);
    assert.equal(summary.status, "CHECKED_IN");
  });
});

describe("Multi-Session Reward Points Integration", () => {
  it("Scenario A: no deduction when all sessions are completed", () => {
    const policy = makePolicy("2026-12-15");
    const res = evaluateUserCompliance(
      {
        id: "u1",
        year: "2026",
        domain: "UI/UX",
        rewardPoints: 100,
        rewardPointsEnabled: true,
        checkInRecords: [
          {
            id: "r1",
            date: "2026-12-15",
            checkInAt: new Date("2026-12-15T08:45:00+05:30"),
            checkOutAt: new Date("2026-12-15T16:35:00+05:30"),
            totalMinutes: 335,
            completedSessionCount: 4,
            hasOpenSession: false,
            isMultiSession: true,
            status: "CHECKED_OUT",
            checkoutViaExtension: false,
            rewardPenalty: null,
          },
        ],
        leaveRequests: [],
        worklogs: [{ id: "w1", date: "2026-12-15", createdAt: new Date("2026-12-15T19:00:00+05:30") }],
        extensions: [],
        linkedinPosts: [],
        rewardTransactions: [],
      },
      policy,
      [],
      "2026-12-16",
      new Date("2026-12-16T10:00:00+05:30").getTime()
    );

    assert.equal(
      res.finalTransactions.some((t) => t.ruleCode === "CHECKIN_CHECKOUT_MISSED"),
      false
    );
  });

  it("Scenario B & D: deducts once when an open session remains after 4:40 PM, even without browser reopen", () => {
    const policy = makePolicy("2026-12-16");
    const userWithOpen = {
      id: "u1",
      year: "2026",
      domain: "UI/UX",
      rewardPoints: 100,
      rewardPointsEnabled: true,
      checkInRecords: [
        {
          id: "r1",
          date: "2026-12-16",
          checkInAt: new Date("2026-12-16T08:45:00+05:30"),
          checkOutAt: new Date("2026-12-16T12:00:00+05:30"),
          totalMinutes: 150,
          completedSessionCount: 2,
          hasOpenSession: true,
          isMultiSession: true,
          status: "CHECKED_IN",
          checkoutViaExtension: false,
          rewardPenalty: null,
        },
      ],
      leaveRequests: [],
      worklogs: [],
      extensions: [],
      linkedinPosts: [],
      rewardTransactions: [],
    };

    // Before 4:40 PM same day: not deducted yet
    const beforeCutoff = evaluateUserCompliance(
      userWithOpen,
      policy,
      [],
      "2026-12-16",
      new Date("2026-12-16T15:00:00+05:30").getTime()
    );
    assert.equal(
      beforeCutoff.finalTransactions.some((t) => t.ruleCode === "CHECKIN_CHECKOUT_MISSED"),
      false
    );

    // After 4:40 PM same day: deducted exactly once
    const afterCutoff = evaluateUserCompliance(
      userWithOpen,
      policy,
      [],
      "2026-12-16",
      new Date("2026-12-16T16:41:00+05:30").getTime()
    );
    const checkinDeductions = afterCutoff.finalTransactions.filter(
      (t) => t.ruleCode === "CHECKIN_CHECKOUT_MISSED"
    );
    assert.equal(checkinDeductions.length, 1);
  });

  it("respects scheduled holidays and disables CHECKOUT extensions", () => {
    const policy = makePolicy("2026-12-16");
    const extApiSrc = fs.readFileSync(
      path.join(process.cwd(), "src/app/api/extensions/route.ts"),
      "utf8"
    );
    assert.match(extApiSrc, /Check-Out extension requests are no longer available/);

    const holidayRes = evaluateUserCompliance(
      {
        id: "u1",
        year: "2026",
        domain: "UI/UX",
        rewardPoints: 100,
        rewardPointsEnabled: true,
        checkInRecords: [
          {
            id: "r1",
            date: "2026-12-16",
            checkInAt: new Date("2026-12-16T09:00:00+05:30"),
            checkOutAt: null,
            totalMinutes: null,
            completedSessionCount: 0,
            hasOpenSession: true,
            isMultiSession: true,
            status: "CHECKED_IN",
            checkoutViaExtension: false,
            rewardPenalty: null,
          },
        ],
        leaveRequests: [],
        worklogs: [],
        extensions: [],
        linkedinPosts: [],
        rewardTransactions: [],
      },
      policy,
      [
        {
          date: "2026-12-16",
          title: "Holiday",
          targetType: "ALL",
          targetYears: "",
          targetDomains: "",
          targetUserIds: "",
        },
      ],
      "2026-12-16",
      new Date("2026-12-16T18:00:00+05:30").getTime()
    );

    assert.equal(
      holidayRes.finalTransactions.some((t) => t.ruleCode === "CHECKIN_CHECKOUT_MISSED"),
      false
    );
  });
});
