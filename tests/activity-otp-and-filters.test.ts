import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  EARLY_START_BUFFER_MINUTES,
  canStartActivity,
  parseActivityDateTimeIST,
} from "../src/lib/activities";

describe("Activity Start OTP fix, audience filters, and permanent delete", () => {
  it("preserves EARLY_START_BUFFER_MINUTES (15m) and allows late start when allowLateStart is true", () => {
    assert.equal(EARLY_START_BUFFER_MINUTES, 15);

    const activity = {
      date: "2026-12-23",
      startTime: "16:30",
      endTime: "18:30",
      status: "ACTIVE",
      startOtpGraceMinutes: 15,
      endOtpGraceMinutes: 15,
      requireBothOtps: true,
      allowLateStart: true,
    };

    const early10m = new Date(
      parseActivityDateTimeIST("2026-12-23", "16:30")!.getTime() - 10 * 60000
    );
    const earlyCheck = canStartActivity({ activity, now: early10m });
    assert.equal(earlyCheck.allowed, true);

    const late30m = new Date(
      parseActivityDateTimeIST("2026-12-23", "16:30")!.getTime() + 30 * 60000
    );
    const lateCheck = canStartActivity({ activity, now: late30m });
    assert.equal(lateCheck.allowed, true);
    assert.equal(lateCheck.isLateStart, true);
  });

  it("queries active Activity OTPs directly without stale unstable_cache", () => {
    const src = readFileSync(
      join(process.cwd(), "src/lib/activity-scan.ts"),
      "utf8"
    );
    assert.equal(src.includes("unstable_cache"), false);
  });

  it("supports permanent deletion and audience sub-filters in activity console APIs", () => {
    const listCreateSrc = readFileSync(
      join(process.cwd(), "src/app/api/console/activities/route.ts"),
      "utf8"
    );
    const detailSrc = readFileSync(
      join(process.cwd(), "src/app/api/console/activities/[id]/route.ts"),
      "utf8"
    );

    assert.ok(listCreateSrc.includes("targetScholarModes"));
    assert.ok(listCreateSrc.includes("targetGenders"));
    assert.ok(listCreateSrc.includes("targetDomains"));
    assert.ok(detailSrc.includes("ACTIVITY_DELETED") && detailSrc.includes("prisma.activity.delete"));
  });
});
