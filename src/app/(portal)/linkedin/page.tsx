import type { Metadata } from "next";

import { StudentLinkedinSection } from "@/components/features/StudentLinkedinSection";
import { PageHeader } from "@/components/shell/PageHeader";
import { Badge } from "@/components/ui/Badge";
import { requireUser } from "@/lib/auth";
import { REWARD_RULES } from "@/lib/constants";
import { prisma } from "@/lib/prisma";

export const metadata: Metadata = { title: "LinkedIn Tracker" };
export const dynamic = "force-dynamic";

export default async function LinkedinTrackerPage() {
  const user = await requireUser();

  const linkedinPosts = await prisma.linkedinPost.findMany({
    where: { userId: user.id },
    orderBy: [{ postedOn: "desc" }, { createdAt: "desc" }],
    select: {
      id: true,
      url: true,
      caption: true,
      postedOn: true,
      reactions: true,
      comments: true,
      verified: true,
      createdAt: true,
    },
  });

  return (
    <div>
      <PageHeader
        title="LinkedIn Tracker"
        description="Submit your build-in-public post links and track mentor verification & reward points."
        actions={
          <Badge tone="green" icon="sparkle">
            +{REWARD_RULES.linkedinVerified} pts per verified post
          </Badge>
        }
      />

      <StudentLinkedinSection
        initialPosts={linkedinPosts.map((p) => ({
          ...p,
          createdAt: p.createdAt.toISOString(),
        }))}
      />
    </div>
  );
}
