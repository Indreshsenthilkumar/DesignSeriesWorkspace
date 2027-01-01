import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  computeMergedBookedMinutes,
  findOverlappingBooking,
  FULL_DAY_BOOKING_EXEMPT_MINUTES,
  getUnbookedStudioMinutes,
  isFullDayCoveredByBookings,
  validateActivityBookingWindow,
} from "../src/lib/activity-booking";
import { evaluateUserCompliance, type PolicyWithRules } from "../src/lib/rewards-engine";

describe("Activity self-booking validation & interval merging", () => {
  it("accepts valid college-day bookings from 08:45 to 16:30", () => {
    const res = validateActivityBookingWindow({
      date: "2026-12-30",
      fromTime: "08:45",
      toTime: "10:25",
      today: "2026-12-30",
    });
    assert.equal(res.ok, true);

    // Personalized Skills allows any valid time window (e.g. evening 18:00-20:00)
    const psRes = validateActivityBookingWindow({
      date: "2026-12-30",
      fromTime: "18:00",
      toTime: "20:00",
      today: "2026-12-30",
      allowAnyTime: true,
    });
    assert.equal(psRes.ok, true);
  });

  it("rejects out-of-hours, inverted, and past-date bookings", () => {
    assert.equal(
      validateActivityBookingWindow({
        date: "2026-12-30",
        fromTime: "08:30",
        toTime: "10:00",
        today: "2026-12-30",
      }).ok,
      false
    );
    assert.equal(
      validateActivityBookingWindow({
        date: "2026-12-30",
        fromTime: "15:00",
        toTime: "17:00",
        today: "2026-12-30",
      }).ok,
      false
    );
    assert.equal(
      validateActivityBookingWindow({
        date: "2026-12-30",
        fromTime: "11:00",
        toTime: "10:00",
        today: "2026-12-30",
      }).ok,
      false
    );
    assert.equal(
      validateActivityBookingWindow({
        date: "2026-12-29",
        fromTime: "09:00",
        toTime: "11:00",
        today: "2026-12-30",
      }).ok,
      false
    );
  });

  it("merges overlapping bookings accurately without double counting", () => {
    // 08:45-10:25 (100m) + 09:30-12:30 (180m) => merged 08:45-12:30 = 225m
    const merged = computeMergedBookedMinutes([
      { fromTime: "08:45", toTime: "10:25" },
      { fromTime: "09:30", toTime: "12:30" },
    ]);
    assert.equal(merged, 225);

    // Full college day: 08:45-12:30 (225m) + 13:30-16:30 (180m) = 405m >= 360m
    const fullDay = computeMergedBookedMinutes([
      { fromTime: "08:45", toTime: "12:30" },
      { fromTime: "13:30", toTime: "16:30" },
    ]);
    assert.equal(fullDay, 405);
    assert.ok(fullDay >= FULL_DAY_BOOKING_EXEMPT_MINUTES);
  });

  it("blocks overlapping student bookings while allowing adjacent or cancelled slots", () => {
    const existing = [
      { id: "b1", fromTime: "08:45", toTime: "10:25", status: "ACTIVE" },
      { id: "b2", fromTime: "13:30", toTime: "16:30", status: "CANCELLED" },
    ];
    // Overlaps b1
    assert.equal(findOverlappingBooking(existing, "09:30", "11:30")?.id, "b1");
    assert.equal(findOverlappingBooking(existing, "08:45", "16:30")?.id, "b1");
    // Adjacent to b1 (10:25 to 12:30) is allowed
    assert.equal(findOverlappingBooking(existing, "10:25", "12:30"), null);
    // Overlaps only cancelled b2 is allowed
    assert.equal(findOverlappingBooking(existing, "14:00", "16:00"), null);
  });
});

describe("Rewards engine full-day self-booking exemption", () => {
  const nowDate = new Date("2026-12-30T00:00:00.000Z");
  const policy: PolicyWithRules = {
    id: "default",
    name: "Default Policy",
    baseScore: 100,
    maxScore: 100,
    minScore: 0,
    startDate: "2026-12-29",
    endDate: null,
    isActive: true,
    periodType: "MONTHLY",
    description: "",
    yearConfigs: [],
    createdAt: nowDate,
    updatedAt: nowDate,
    rules: [
      {
        id: "r1",
        policyId: "default",
        code: "CHECKIN_CHECKOUT_MISSED",
        name: "Missed Check-In/Out",
        description: "",
        category: "CHECKIN",
        subCategory: null,
        type: "DEDUCTION",
        points: 1,
        isPercentage: false,
        isEnabled: true,
        maxDeductionsPerPeriod: null,
        gracePeriodDays: 0,
        effectiveFrom: null,
        effectiveTo: null,
        scheduledDates: "",
        configJson: "{}",
        createdAt: nowDate,
        updatedAt: nowDate,
      },
      {
        id: "r2",
        policyId: "default",
        code: "ACTIVITY_MISSED",
        name: "Missed Assigned Activity",
        description: "",
        category: "CHECKIN",
        subCategory: null,
        type: "DEDUCTION",
        points: 0.5,
        isPercentage: false,
        isEnabled: true,
        maxDeductionsPerPeriod: null,
        gracePeriodDays: 0,
        effectiveFrom: null,
        effectiveTo: null,
        scheduledDates: "",
        configJson: "{}",
        createdAt: nowDate,
        updatedAt: nowDate,
      },
    ],
  };

  const baseUser = {
    id: "u1",
    year: "III",
    domain: "CSE",
    rewardPoints: 100,
    rewardPointsEnabled: true,
    checkInRecords: [],
    leaveRequests: [],
    worklogs: [],
    extensions: [],
    linkedinPosts: [],
    rewardTransactions: [],
  };

  it("exempts CHECKIN_CHECKOUT_MISSED when active bookings cover >= 360 merged minutes", () => {
    const res = evaluateUserCompliance(
      {
        ...baseUser,
        studentActivityBookings: [
          { date: "2026-12-29", fromTime: "08:45", toTime: "12:30", status: "ACTIVE" },
          { date: "2026-12-29", fromTime: "13:30", toTime: "16:30", status: "ACTIVE" },
        ],
      },
      policy,
      [],
      "2026-12-30",
      new Date("2026-12-30T10:00:00+05:30").getTime()
    );
    const missedCheckIn = res.finalTransactions.filter(
      (t) => t.ruleCode === "CHECKIN_CHECKOUT_MISSED" && t.entityId === "checkin_2026-12-29"
    );
    assert.equal(missedCheckIn.length, 0);
  });

  it("applies CHECKIN_CHECKOUT_MISSED when bookings are cancelled or < 360 minutes", () => {
    const resCancelled = evaluateUserCompliance(
      {
        ...baseUser,
        studentActivityBookings: [
          { date: "2026-12-29", fromTime: "08:45", toTime: "16:30", status: "CANCELLED" },
        ],
      },
      policy,
      [],
      "2026-12-30",
      new Date("2026-12-30T10:00:00+05:30").getTime()
    );
    const missed = resCancelled.finalTransactions.filter(
      (t) => t.ruleCode === "CHECKIN_CHECKOUT_MISSED" && t.entityId === "checkin_2026-12-29"
    );
    assert.equal(missed.length, 1);
  });

  it("excludes lunch (12:15-13:45) and breaks (10:25-10:40, 15:10-15:25) and enforces >15m gap rule", () => {
    // 08:45-12:15 + 13:45-16:30 covers all active studio windows despite lunch & breaks
    assert.equal(
      isFullDayCoveredByBookings([
        { fromTime: "08:45", toTime: "12:15", status: "ACTIVE" },
        { fromTime: "13:45", toTime: "16:30", status: "ACTIVE" },
      ]),
      true
    );

    // 08:45-10:25 + 13:30-16:30 leaves 10:40-12:15 (95 mins > 15 mins) unbooked
    const gap = getUnbookedStudioMinutes([
      { fromTime: "08:45", toTime: "10:25", status: "ACTIVE" },
      { fromTime: "13:30", toTime: "16:30", status: "ACTIVE" },
    ]);
    assert.equal(gap.totalUncoveredMinutes, 95);
    assert.equal(
      isFullDayCoveredByBookings([
        { fromTime: "08:45", toTime: "10:25", status: "ACTIVE" },
        { fromTime: "13:30", toTime: "16:30", status: "ACTIVE" },
      ]),
      false
    );
  });

  it("deducts CHECKIN_CHECKOUT_MISSED when >15m studio time is unbooked and deducts ACTIVITY_MISSED for missed admin activity OTPs", () => {
    const res = evaluateUserCompliance(
      {
        ...baseUser,
        activityAssignments: [
          {
            activity: {
              id: "act-1",
              title: "Mandatory Workshop",
              date: "2026-12-29",
              startTime: "10:00",
              endTime: "12:00",
              status: "ACTIVE",
              startOtpGraceMinutes: 15,
              endOtpGraceMinutes: 15,
              requireBothOtps: true,
              allowLateStart: false,
              rewardDeductionEnabled: true,
            },
          },
        ],
        activityAttendances: [],
        studentActivityBookings: [
          { date: "2026-12-29", fromTime: "08:45", toTime: "10:25", status: "ACTIVE" },
          { date: "2026-12-29", fromTime: "13:30", toTime: "16:30", status: "ACTIVE" },
        ],
      },
      policy,
      [],
      "2026-12-30",
      new Date("2026-12-30T10:00:00+05:30").getTime()
    );
    const activityMissed = res.finalTransactions.filter(
      (t) => t.ruleCode === "ACTIVITY_MISSED"
    );
    const checkInMissed = res.finalTransactions.filter(
      (t) => t.ruleCode === "CHECKIN_CHECKOUT_MISSED" && t.entityId === "checkin_2026-12-29"
    );
    assert.equal(activityMissed.length, 1);
    assert.equal(checkInMissed.length, 1);
  });
});
