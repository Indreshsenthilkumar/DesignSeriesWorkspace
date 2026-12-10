import { fail, handler, ok } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { getUserRewardSummary, syncUserRewardsIfDirty } from "@/lib/rewards-engine";

export const GET = handler(async () => {
  const user = await requireApiUser();
  if (user.systemStatus === "SUSPENDED") {
    return fail("Account is suspended.", 403);
  }

  // Check if reward points is disabled for this user via portalNavDisabled
  const disabledList = (user.portalNavDisabled || "")
    .split(",")
    .map((s) => s.trim().toLowerCase());
  if (disabledList.includes("rewards") || user.rewardPointsEnabled === false) {
    return fail("Reward Points feature is not enabled for your account.", 403);
  }

  if (user.rewardDirty) {
    await syncUserRewardsIfDirty(user.id);
    const summary = await getUserRewardSummary(user.id);
    return ok(summary);
  }
  const summary = await getUserRewardSummary(user.id, user);
  return ok(summary);
});
