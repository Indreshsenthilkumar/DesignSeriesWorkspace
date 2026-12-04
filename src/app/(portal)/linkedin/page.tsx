import type { Metadata } from "next";

import { StudentLinkedinSection } from "@/components/features/StudentLinkedinSection";
import { PageHeader } from "@/components/shell/PageHeader";
import { Badge } from "@/components/ui/Badge";
import { requireUser } from "@/lib/auth";
import { REWARD_RULES } from "@/lib/constants";
import { getUserLinkedinTrackerData } from "@/lib/linkedin-queries";

export const metadata: Metadata = { title: "LinkedIn Tracker" };
export const dynamic = "force-dynamic";

export default async function LinkedinTrackerPage({
  searchParams,
}: {
  searchParams: Promise<{ week?: string }>;
}) {
  const user = await requireUser();
  const params = await searchParams;

  const data = await getUserLinkedinTrackerData(user.id, params.week);
  const isModerator = user.role === "SUPER_ADMIN" || user.permLinkedinTracker;

  return (
    <div>
      <PageHeader
        title="LinkedIn Tracker"
        description="Explore peers' embedded build-in-public posts, react & comment in the social feed, and track your weekly target (Sun–Sat)."
        actions={
          <Badge tone="green" icon="sparkle">
            +{REWARD_RULES.linkedinVerified} pts per verified post
          </Badge>
        }
      />

      <StudentLinkedinSection
        viewerId={user.id}
        viewerIsModerator={isModerator}
        week={data.week}
        target={data.target}
        weeklyCount={data.weeklyCount}
        weeklyVerifiedCount={data.weeklyVerifiedCount}
        initialMyPosts={data.myPosts}
        initialOthersPosts={data.othersPosts}
      />
    </div>
  );
}
