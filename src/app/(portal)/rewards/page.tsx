import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { requirePortalModule } from "@/lib/auth";
import { getUserRewardSummary, syncUserRewardsIfDirty } from "@/lib/rewards-engine";
import { RewardsClient } from "./RewardsClient";

export const metadata: Metadata = { title: "Reward Points" };
export const dynamic = "force-dynamic";

export default async function RewardsPage({
  searchParams,
}: {
  searchParams: Promise<{ leaderboard?: string }>;
}) {
  const user = await requirePortalModule("/rewards");
  const params = await searchParams;

  // Check if disabled via portalNavDisabled
  const disabledList = (user.portalNavDisabled || "")
    .split(",")
    .map((s) => s.trim().toLowerCase());

  if (disabledList.includes("rewards") || user.rewardPointsEnabled === false) {
    return (
      <div className="mx-auto max-w-xl py-16 text-center">
        <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-slate-100 text-slate-500">
          <span className="text-2xl">🏆</span>
        </div>
        <h1 className="text-xl font-bold text-slate-800">Reward Points Disabled</h1>
        <p className="mt-2 text-sm text-slate-500">
          Reward Points access is currently not enabled for your account. Please reach out to your mentor or programme administrator if you believe this is in error.
        </p>
      </div>
    );
  }

  let initialSummary;
  if (user.rewardDirty) {
    await syncUserRewardsIfDirty(user.id);
    initialSummary = await getUserRewardSummary(user.id);
  } else {
    initialSummary = await getUserRewardSummary(user.id, user);
  }

  return (
    <RewardsClient
      user={user}
      initialSummary={initialSummary}
      openLeaderboardInitially={params.leaderboard === "1"}
    />
  );
}
