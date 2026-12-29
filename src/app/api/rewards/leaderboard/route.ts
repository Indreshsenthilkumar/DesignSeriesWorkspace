import { fail, handler, ok } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { isPortalModuleEnabled } from "@/lib/nav";
import { leaderboard, leaderboardRank } from "@/lib/queries";
import { syncUserRewardsIfDirty } from "@/lib/rewards-engine";

export const GET = handler(async () => {
  const user = await requireApiUser();
  if (!isPortalModuleEnabled(user.portalNavDisabled, "/rewards")) {
    return fail("Reward Points is not enabled for your account.", 403);
  }
  if (user.rewardDirty) {
    await syncUserRewardsIfDirty(user.id).catch(() => {});
  }

  const [rows, rank] = await Promise.all([
    leaderboard(60, user.year),
    leaderboardRank(user.id),
  ]);

  const batchLabel =
    user.year && user.year.trim() && user.year.trim().toLowerCase() !== "staff"
      ? `${user.year} Batch`
      : "All Batches";

  return ok({
    batchLabel,
    rank,
    rows: rows.map((r) => ({
      id: r.id,
      name: r.name,
      rollNo: r.rollNo,
      domain: r.domain,
      year: r.year,
      rewardPoints: r.rewardPoints,
    })),
  });
});
