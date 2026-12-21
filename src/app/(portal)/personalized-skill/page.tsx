import type { Metadata } from "next";

import { PageHeader } from "@/components/shell/PageHeader";
import { requirePortalModule } from "@/lib/auth";
import { markSectionViewed } from "@/lib/badge-tracking";
import { prisma } from "@/lib/prisma";
import type { ImportedPSkillRecord } from "@/lib/ps-skills";

import { PassesClient, type PassRow } from "./PassesClient";

export const metadata: Metadata = { title: "Personalized Skill" };
export const dynamic = "force-dynamic";

export default async function PassesPage() {
  const user = await requirePortalModule("/personalized-skill");
  await markSectionViewed(user.id, "passes");

  const [passes, imported] = await Promise.all([
    prisma.activityPass.findMany({
      where: { userId: user.id, status: { not: "CANCELLED" } },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      select: {
        id: true,
        date: true,
        fromTime: true,
        toTime: true,
        destination: true,
        reason: true,
        category: true,
        status: true,
        passCode: true,
        remark: true,
        reviewedAt: true,
        createdAt: true,
        reviewer: { select: { name: true } },
      },
    }),
    prisma.studentPSkillProfile
      ? prisma.studentPSkillProfile
          .findUnique({
            where: { userId: user.id },
            select: {
              softwareCount: true,
              hardwareCount: true,
              generalCount: true,
              advancedCount: true,
              beginnerCount: true,
              otherCount: true,
              totalCount: true,
              skillsJson: true,
              hasDiscrepancy: true,
              discrepancyNote: true,
              importedAt: true,
            },
          })
          .catch(() => null)
      : Promise.resolve(null),
  ]);

  const importedProfile: ImportedPSkillRecord | null = imported
    ? { ...imported, importedAt: imported.importedAt.toISOString() }
    : null;

  const rows: PassRow[] = passes.map((pass) => ({
    id: pass.id,
    date: pass.date,
    fromTime: pass.fromTime,
    toTime: pass.toTime,
    destination: pass.destination,
    reason: pass.reason,
    category: pass.category,
    status: pass.status,
    passCode: pass.passCode,
    remark: pass.remark,
    reviewerName: pass.reviewer?.name ?? null,
    reviewedAt: pass.reviewedAt?.toISOString() ?? null,
    createdAt: pass.createdAt.toISOString(),
  }));

  return (
    <div>
      <PageHeader title="Personalized Skill" />

      <PassesClient
        passes={rows}
        importedProfile={importedProfile}
        holder={{
          name: user.name,
          rollNo: user.rollNo,
          department: user.department,
          year: user.year,
          domain: user.domain,
          mentorName: user.mentorName,
        }}
      />
    </div>
  );
}
