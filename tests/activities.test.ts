import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import {
  buildActivityQrPayload,
  calculateActivityDurationMinutes,
  canEndActivity,
  canStartActivity,
  evaluateActivityMissedDeductions,
  extractActivityOtpFromInput,
  formatActivityDuration,
  generateActivityOtpCode,
  hashActivityOtp,
  parseActivityDateTimeIST,
  parseStringArrayJson,
  resolveActivityParticipationStatus,
  verifyActivityOtpHash,
  type ActivityTimingConfig,
} from "../src/lib/activities";
import { CORE_REWARD_RULES } from "../src/lib/rewards-engine";

const baseActivity: ActivityTimingConfig = {
  date: "2026-12-22",
  startTime: "17:00",
  endTime: "19:00",
  status: "ACTIVE",
  startOtpGraceMinutes: 15,
  endOtpGraceMinutes: 15,
  requireBothOtps: true,
  allowLateStart: false,
};

describe("Activity OTP & Duration Helpers", () => {
  it("generates 6-digit OTPs and verifies SHA-256 hashes in constant time", () => {
    const code = generateActivityOtpCode();
    assert.match(code, /^\d{6}$/);
    const hash = hashActivityOtp(code);
    assert.equal(verifyActivityOtpHash(code, hash), true);
    assert.equal(verifyActivityOtpHash(` ${code} `, hash), true);
    assert.equal(verifyActivityOtpHash("000000", hash), code === "000000");

    const qr = buildActivityQrPayload("act_1", "START", code);
    assert.equal(extractActivityOtpFromInput(qr, "act_1", "START").code, code);
    assert.equal(extractActivityOtpFromInput(qr, "act_2", "START").code, null);
    assert.equal(extractActivityOtpFromInput(qr, "act_1", "END").code, null);
    assert.equal(Boolean(CORE_REWARD_RULES.ACTIVITY_MISSED), true);
  });

  it("calculates and formats activity duration strictly from startAt and endAt", () => {
    const start = parseActivityDateTimeIST("2026-12-22", "17:05")!;
    const end = parseActivityDateTimeIST("2026-12-22", "18:35")!;
    assert.ok(start && end);
    const mins = calculateActivityDurationMinutes(start, end);
    assert.equal(mins, 90);
    assert.equal(formatActivityDuration(mins), "1h 30m");
    assert.equal(formatActivityDuration(45), "45m");
    assert.equal(formatActivityDuration(0), "0m");
  });

  it("parses JSON target arrays safely", () => {
    assert.deepEqual(parseStringArrayJson('["2024 - 2028", " 2025 - 2029 "]'), [
      "2024 - 2028",
      "2025 - 2029",
    ]);
    assert.deepEqual(parseStringArrayJson("invalid-json"), []);
    assert.deepEqual(parseStringArrayJson(null), []);
  });
});

describe("Activity Start / End Window & Grace Enforcement", () => {
  it("allows start within 15m before startTime through startOtpGraceMinutes", () => {
    const early = parseActivityDateTimeIST("2026-12-22", "16:40")!;
    assert.equal(canStartActivity({ activity: baseActivity, now: early }).allowed, false);

    const onOpen = parseActivityDateTimeIST("2026-12-22", "16:45")!;
    const resOpen = canStartActivity({ activity: baseActivity, now: onOpen });
    assert.equal(resOpen.allowed, true);
    assert.equal(resOpen.isLateStart, false);

    const withinGrace = parseActivityDateTimeIST("2026-12-22", "17:15")!;
    assert.equal(
      canStartActivity({ activity: baseActivity, now: withinGrace }).allowed,
      true
    );
  });

  it("blocks start after grace window unless allowLateStart is enabled", () => {
    const afterGrace = parseActivityDateTimeIST("2026-12-22", "17:20")!;
    assert.equal(
      canStartActivity({ activity: baseActivity, now: afterGrace }).allowed,
      false
    );

    const lateAllowed = canStartActivity({
      activity: { ...baseActivity, allowLateStart: true },
      now: afterGrace,
    });
    assert.equal(lateAllowed.allowed, true);
    assert.equal(lateAllowed.isLateStart, true);

    const afterEnd = parseActivityDateTimeIST("2026-12-22", "19:01")!;
    assert.equal(
      canStartActivity({
        activity: { ...baseActivity, allowLateStart: true },
        now: afterEnd,
      }).allowed,
      false
    );
  });

  it("enforces requireBothOtps, rate-limit locks, and end grace window", () => {
    const midSession = parseActivityDateTimeIST("2026-12-22", "18:30")!;
    assert.equal(
      canEndActivity({ activity: baseActivity, attendance: null, now: midSession }).allowed,
      false
    );

    assert.equal(
      canEndActivity({
        activity: { ...baseActivity, requireBothOtps: false },
        attendance: null,
        now: midSession,
      }).allowed,
      true
    );

    const startAt = parseActivityDateTimeIST("2026-12-22", "17:02")!;
    assert.equal(
      canEndActivity({
        activity: baseActivity,
        attendance: { startAt, endAt: null },
        now: midSession,
      }).allowed,
      true
    );

    const afterEndGrace = parseActivityDateTimeIST("2026-12-22", "19:16")!;
    assert.equal(
      canEndActivity({
        activity: baseActivity,
        attendance: { startAt, endAt: null },
        now: afterEndGrace,
      }).allowed,
      false
    );

    const lockedUntil = new Date(midSession.getTime() + 5 * 60000);
    assert.equal(
      canStartActivity({
        activity: baseActivity,
        attendance: { startAt: null, endAt: null, lockedUntil },
        now: midSession,
      }).allowed,
      false
    );
  });

  it("blocks start and end when activity is cancelled or student has approved leave", () => {
    const during = parseActivityDateTimeIST("2026-12-22", "17:05")!;
    assert.equal(
      canStartActivity({
        activity: { ...baseActivity, status: "CANCELLED" },
        now: during,
      }).allowed,
      false
    );
    assert.equal(
      canStartActivity({
        activity: baseActivity,
        leave: { status: "APPROVED" },
        now: during,
      }).allowed,
      false
    );
  });
});

describe("Participation Status & Idempotent Reward Deductions", () => {
  it("resolves all participation statuses accurately", () => {
    const during = parseActivityDateTimeIST("2026-12-22", "18:00")!;
    const afterEnd = parseActivityDateTimeIST("2026-12-22", "19:20")!;
    const startAt = parseActivityDateTimeIST("2026-12-22", "17:00")!;
    const endAt = parseActivityDateTimeIST("2026-12-22", "19:00")!;

    assert.equal(
      resolveActivityParticipationStatus({
        activity: { ...baseActivity, status: "CANCELLED" },
        now: during,
      }),
      "CANCELLED"
    );
    assert.equal(
      resolveActivityParticipationStatus({
        activity: baseActivity,
        leave: { status: "APPROVED" },
        now: afterEnd,
      }),
      "APPROVED_LEAVE"
    );
    assert.equal(
      resolveActivityParticipationStatus({
        activity: baseActivity,
        attendance: { startAt, endAt },
        now: afterEnd,
      }),
      "COMPLETED"
    );
    assert.equal(
      resolveActivityParticipationStatus({
        activity: baseActivity,
        attendance: { startAt, endAt: null },
        now: during,
      }),
      "IN_PROGRESS"
    );
    assert.equal(
      resolveActivityParticipationStatus({
        activity: baseActivity,
        attendance: { startAt, endAt: null },
        now: afterEnd,
      }),
      "MISSED"
    );
    assert.equal(
      resolveActivityParticipationStatus({
        activity: baseActivity,
        leave: { status: "PENDING" },
        now: during,
      }),
      "PENDING_LEAVE"
    );
    assert.equal(
      resolveActivityParticipationStatus({
        activity: baseActivity,
        now: afterEnd,
      }),
      "MISSED"
    );
  });

  it("evaluates missed deductions idempotently and exempts approved leaves", () => {
    const afterEnd = parseActivityDateTimeIST("2026-12-22", "19:20")!;
    const startAt = parseActivityDateTimeIST("2026-12-22", "17:00")!;
    const endAt = parseActivityDateTimeIST("2026-12-22", "19:00")!;

    const candidates = evaluateActivityMissedDeductions({
      activity: {
        ...baseActivity,
        id: "act_1",
        title: "Evening C Class",
        rewardDeductionEnabled: true,
        rewardDeductionPoints: 15,
      },
      assignedUserIds: ["u_completed", "u_leave", "u_already_deducted", "u_missed"],
      attendanceByUserId: new Map([
        ["u_completed", { startAt, endAt }],
      ]),
      leaveByUserId: new Map([["u_leave", { status: "APPROVED" }]]),
      existingTxnUserIds: new Set(["u_already_deducted"]),
      now: afterEnd,
    });

    assert.equal(candidates.length, 1);
    assert.equal(candidates[0].userId, "u_missed");
    assert.equal(candidates[0].pointsDelta, -15);
  });
});

describe("Strict Isolation from Regular Attendance", () => {
  it("keeps activity APIs 100% isolated from CheckInRecord, CheckInSession, CheckInQrSession, and LeaveRequest", () => {
    const activityFiles = [
      "src/lib/activities.ts",
      "src/app/api/activities/route.ts",
      "src/app/api/activities/[id]/start/route.ts",
      "src/app/api/activities/[id]/end/route.ts",
      "src/app/api/activities/[id]/leave/route.ts",
      "src/app/api/console/activities/route.ts",
      "src/app/api/console/activities/[id]/route.ts",
      "src/app/api/console/activities/[id]/otp/route.ts",
      "src/app/api/console/activities/[id]/rewards/route.ts",
      "src/app/api/console/activities/leaves/route.ts",
    ];

    for (const rel of activityFiles) {
      const content = fs.readFileSync(path.join(process.cwd(), rel), "utf8");
      assert.equal(
        /checkInRecord|checkInSession|checkInQrSession|leaveRequest/i.test(content),
        false,
        `${rel} must never reference regular attendance or regular leave tables`
      );
    }
  });
});
