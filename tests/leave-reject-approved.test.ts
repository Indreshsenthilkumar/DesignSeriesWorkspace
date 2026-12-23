import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

describe("Rejecting approved leave requests & push notification", () => {
  it("allows admins to reject an APPROVED leave in PATCH /api/leaves, marks rewardDirty, and sends user push", () => {
    const src = readFileSync(
      join(process.cwd(), "src/app/api/leaves/route.ts"),
      "utf8"
    );

    assert.ok(
      src.includes('const wasApproved = leave.status === "APPROVED";'),
      "Should track whether the leave was previously APPROVED"
    );
    assert.ok(
      src.includes('const canRejectApproved = wasApproved && status === "REJECTED";'),
      "Should allow rejecting an APPROVED leave"
    );
    assert.ok(
      src.includes('if (leave.status !== "PENDING" && !canRejectApproved)'),
      "Should only block non-PENDING leaves when not rejecting an APPROVED leave"
    );
    assert.ok(
      src.includes('if (status === "APPROVED" || wasApproved || leave.activityId)'),
      "Should mark rewardDirty when an approved leave is rejected"
    );
    assert.ok(
      src.includes('if (status === "REJECTED")') && src.includes("sendUserPush({"),
      "Should send push notification to the leave owner when rejected"
    );
  });

  it("sends user push and marks rewardDirty when an activity leave is rejected", () => {
    const src = readFileSync(
      join(process.cwd(), "src/app/api/console/activities/leaves/route.ts"),
      "utf8"
    );

    assert.ok(
      src.includes('const wasApproved = existing.status === "APPROVED";'),
      "Should track whether the activity leave was previously APPROVED"
    );
    assert.ok(
      src.includes('if (parsed.data.status === "REJECTED")') && src.includes("sendUserPush({"),
      "Should send push notification to the student when activity leave is rejected"
    );
  });

  it("exposes Reject Approved Leave action in LeaveDetailsModal and LeaveDetailClient", () => {
    const modalSrc = readFileSync(
      join(process.cwd(), "src/components/leaves/LeaveDetailsModal.tsx"),
      "utf8"
    );
    const detailSrc = readFileSync(
      join(process.cwd(), "src/app/(portal)/leaves/[id]/LeaveDetailClient.tsx"),
      "utf8"
    );

    assert.ok(
      modalSrc.includes('leave.status === "PENDING" || leave.status === "APPROVED"') &&
        modalSrc.includes("Reject Approved Leave"),
      "LeaveDetailsModal should allow rejecting an approved leave"
    );
    assert.ok(
      detailSrc.includes('leave.status === "PENDING" || leave.status === "APPROVED"') &&
        detailSrc.includes("Reject Approved Leave"),
      "LeaveDetailClient should allow rejecting an approved leave"
    );
  });
});
