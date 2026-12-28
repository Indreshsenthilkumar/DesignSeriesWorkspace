import type { Metadata } from "next";

import { StudentLinkedinSection } from "@/components/features/StudentLinkedinSection";
import { PageHeader } from "@/components/shell/PageHeader";
import { requireUser } from "@/lib/auth";
import { getUserLinkedinTrackerData } from "@/lib/linkedin-queries";
import { getStudentPeerEvaluationData } from "@/lib/linkedin-peer";

export const metadata: Metadata = { title: "LinkedIn Tracker" };
export const dynamic = "force-dynamic";

export default async function LinkedinTrackerPage({
  searchParams,
}: {
  searchParams: Promise<{ week?: string }>;
}) {
  const user = await requireUser();
  const params = await searchParams;

  const [data, peerData] = await Promise.all([
    getUserLinkedinTrackerData(user.id, params.week),
    getStudentPeerEvaluationData(user.id),
  ]);
  const isModerator = user.role === "SUPER_ADMIN" || user.permLinkedinTracker;

  return (
    <div>
      <PageHeader title="LinkedIn Tracker" />

      <StudentLinkedinSection
        viewerId={user.id}
        viewerIsModerator={isModerator}
        week={data.week}
        target={data.target}
        weeklyCount={data.weeklyCount}
        weeklyVerifiedCount={data.weeklyVerifiedCount}
        initialMyPosts={data.myPosts}
        initialOthersPosts={data.othersPosts}
        initialHasMoreOthers={data.hasMoreOthers}
        analytics={data.analytics}
        peerEvaluation={peerData}
      />
    </div>
  );
}
