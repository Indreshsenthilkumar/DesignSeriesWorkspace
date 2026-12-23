import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { doesApprovedLeaveCoverActivity } from "../src/lib/rewards-engine";

describe("Activity reward deduction exemption for overlapping approved leaves", () => {
  const activity = {
    id: "act_1",
    date: "2026-12-23",
    startTime: "16:30",
    endTime: "18:30",
  };

  it("exempts any approved leave type whose time overlaps or is within 60m of the activity window", () => {
    // Full-day leave (date-only)
    assert.equal(
      doesApprovedLeaveCoverActivity(
        { status: "APPROVED", fromDate: "2026-12-23", toDate: "2026-12-23" },
        activity
      ),
      true
    );

    // Regular day OD / Leave ending at 16:00 (within 60m of 16:30 activity start)
    assert.equal(
      doesApprovedLeaveCoverActivity(
        { status: "APPROVED", fromDate: "2026-12-23T08:45", toDate: "2026-12-23T16:00" },
        activity
      ),
      true
    );

    // Gate pass / leave starting at 19:00 (within 60m of 18:30 activity end)
    assert.equal(
      doesApprovedLeaveCoverActivity(
        { status: "APPROVED", fromDate: "2026-12-23T19:00", toDate: "2026-12-23T20:00" },
        activity
      ),
      true
    );
  });

  it("does not exempt unapproved leaves or leaves on unrelated dates/times", () => {
    assert.equal(
      doesApprovedLeaveCoverActivity(
        { status: "PENDING", fromDate: "2026-12-23", toDate: "2026-12-23" },
        activity
      ),
      false
    );

    assert.equal(
      doesApprovedLeaveCoverActivity(
        { status: "APPROVED", fromDate: "2026-12-23T09:00", toDate: "2026-12-23T12:00" },
        activity
      ),
      false
    );

    assert.equal(
      doesApprovedLeaveCoverActivity(
        { status: "APPROVED", fromDate: "2026-12-22", toDate: "2026-12-22" },
        activity
      ),
      false
    );
  });
});
