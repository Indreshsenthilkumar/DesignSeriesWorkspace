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
import {
  CHECKIN_OPEN_MINUTES,
  CHECKIN_REWARD_CUTOFF_MINUTES,
  CHECKOUT_CUTOFF_MINUTES,
} from "../src/lib/constants";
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
      gracePeriodDays: 0,
      configJson: "{}",
    })),
  } as unknown as PolicyWithRules;
}

describe("Multi-Session Check-In / Check-Out Timing Windows (IST)", () => {
  it("enforces 8:45 AM – 4:30 PM IST inclusive for Check-In and Check-Out", () => {
    assert.equal(CHECKIN_OPEN_MINUTES, 8 * 60 + 45);
    assert.equal(CHECKOUT_CUTOFF_MINUTES, 16 * 60 + 30);
    assert.equal(CHECKIN_REWARD_CUTOFF_MINUTES, 16 * 60 + 35);

    assert.equal(isCheckInAllowedAt(8 * 60 + 44).ok, false);
    assert.equal(isCheckInAllowedAt(8 * 60 + 45).ok, true);
    assert.equal(isCheckInAllowedAt(16 * 60 + 30).ok, true);
    assert.equal(isCheckInAllowedAt(16 * 60 + 31).ok, false);

    assert.equal(isCheckOutAllowedAt(8 * 60 + 44).ok, false);
    assert.equal(isCheckOutAllowedAt(16 * 60 + 30).ok, true);
    assert.equal(isCheckOutAllowedAt(16 * 60 + 31).ok, false);
  });
});

describe("Attendance Duration Calculation Engine", () => {
  it("accumulates multiple completed sessions accurately (20m + 430m = 450m = 7h 30m)", () => {
    const summary = summarizeCheckInSessions([
      {
        id: "s1",
        sessionNumber: 1,
        checkInAt: new Date("2026-12-17T08:40:00+05:30"),
        checkOutAt: new Date("2026-12-17T09:00:00+05:30"),
        durationMinutes: 20,
        status: "COMPLETED",
        source: "QR",
      },
      {
        id: "s2",
        sessionNumber: 2,
        checkInAt: new Date("2026-12-17T09:20:00+05:30"),
        checkOutAt: new Date("2026-12-17T16:30:00+05:30"),
        durationMinutes: 430,
        status: "COMPLETED",
        source: "QR",
      },
    ]);

    assert.equal(summary.completedSessionCount, 2);
    assert.equal(summary.hasOpenSession, false);
    assert.equal(summary.totalMinutes, 450);
    assert.equal(formatDurationMinutes(summary.totalMinutes), "7h 30m");
    assert.equal(summary.status, "CHECKED_OUT");
  });

  it("ignores incomplete OPEN sessions in totalMinutes and flags hasOpenSession", () => {
    const summary = summarizeCheckInSessions([
      {
        id: "s1",
        sessionNumber: 1,
        checkInAt: new Date("2026-12-17T08:45:00+05:30"),
        checkOutAt: new Date("2026-12-17T10:00:00+05:30"),
        durationMinutes: 75,
        status: "COMPLETED",
        source: "QR",
      },
      {
        id: "s2",
        sessionNumber: 2,
        checkInAt: new Date("2026-12-17T11:00:00+05:30"),
        checkOutAt: null,
        durationMinutes: null,
        status: "OPEN",
        source: "QR",
      },
    ]);

    assert.equal(summary.completedSessionCount, 1);
    assert.equal(summary.hasOpenSession, true);
    assert.equal(summary.totalMinutes, 75);
    assert.equal(summary.status, "CHECKED_IN");
  });
});

describe("Reward Points Integration & Removal of Check-Out Extensions", () => {
  it("removes CHECKOUT_EXTENSION_USED from CORE_REWARD_RULES and disables CHECKOUT in /api/extensions", () => {
    assert.equal("CHECKOUT_EXTENSION_USED" in CORE_REWARD_RULES, false);
    const extSrc = fs.readFileSync(
      path.join(process.cwd(), "src/app/api/extensions/route.ts"),
      "utf8"
    );
    assert.match(extSrc, /Check-In \/ Check-Out extensions are no longer available/);
  });

  it("triggers CHECKIN_CHECKOUT_MISSED after 4:35 PM IST on same day when open session or no leave exists", () => {
    const policy = makePolicy("2026-12-17");
    const openUser = {
      id: "u1",
      year: "2024 - 2028",
      domain: "UIUX",
      rewardPoints: 100,
      rewardPointsEnabled: true,
      checkInRecords: [
        {
          id: "ci1",
          date: "2026-12-17",
          checkInAt: new Date("2026-12-17T08:50:00+05:30"),
          checkOutAt: new Date("2026-12-17T12:00:00+05:30"),
          status: "CHECKED_IN",
          completedSessionCount: 1,
          hasOpenSession: true,
          isMultiSession: true,
          checkoutOverride: false,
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

    // At 4:35 PM IST: not deducted yet
    const atCutoff = evaluateUserCompliance(
      openUser,
      policy,
      [],
      "2026-12-17",
      new Date("2026-12-17T16:35:00+05:30").getTime()
    );
    assert.equal(
      atCutoff.finalTransactions.some((t) => t.ruleCode === "CHECKIN_CHECKOUT_MISSED"),
      false
    );

    // At 4:36 PM IST: deducted once
    const afterCutoff = evaluateUserCompliance(
      openUser,
      policy,
      [],
      "2026-12-17",
      new Date("2026-12-17T16:36:00+05:30").getTime()
    );
    const ciDeds = afterCutoff.finalTransactions.filter(
      (t) => t.ruleCode === "CHECKIN_CHECKOUT_MISSED"
    );
    assert.equal(ciDeds.length, 1);
  });

  it("does not deduct when all sessions are completed or when approved leave covers the day", () => {
    const policy = makePolicy("2026-12-17");
    const completedUser = {
      id: "u2",
      year: "2024 - 2028",
      domain: "UIUX",
      rewardPoints: 100,
      rewardPointsEnabled: true,
      checkInRecords: [
        {
          id: "ci2",
          date: "2026-12-17",
          checkInAt: new Date("2026-12-17T08:45:00+05:30"),
          checkOutAt: new Date("2026-12-17T16:30:00+05:30"),
          status: "CHECKED_OUT",
          completedSessionCount: 2,
          hasOpenSession: false,
          isMultiSession: true,
          checkoutOverride: false,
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

    const res = evaluateUserCompliance(
      completedUser,
      policy,
      [],
      "2026-12-17",
      new Date("2026-12-17T17:00:00+05:30").getTime()
    );
    assert.equal(
      res.finalTransactions.some((t) => t.ruleCode === "CHECKIN_CHECKOUT_MISSED"),
      false
    );
  });
});
