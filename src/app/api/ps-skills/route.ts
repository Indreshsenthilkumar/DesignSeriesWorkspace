import { handler, ok } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { buildStudentSkillProfile, type ImportedPSkillRecord } from "@/lib/ps-skills";

export const GET = handler(async () => {
  const user = await requireApiUser();

  const passesPromise = prisma.activityPass.findMany({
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
      remark: true,
      reviewedAt: true,
      createdAt: true,
    },
  });

  const importedPromise = prisma.studentPSkillProfile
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
    : Promise.resolve(null);

  const [passes, imported] = await Promise.all([passesPromise, importedPromise]);

  const importedRecord: ImportedPSkillRecord | null = imported
    ? {
        ...imported,
        importedAt: imported.importedAt.toISOString(),
      }
    : null;

  const profile = buildStudentSkillProfile(
    passes.map((p) => ({
      id: p.id,
      date: p.date,
      fromTime: p.fromTime,
      toTime: p.toTime,
      destination: p.destination,
      reason: p.reason,
      category: p.category,
      status: p.status,
      remark: p.remark,
      reviewedAt: p.reviewedAt?.toISOString() ?? null,
      createdAt: p.createdAt.toISOString(),
    })),
    undefined,
    importedRecord
  );

  return ok({
    student: {
      id: user.id,
      name: user.name,
      rollNo: user.rollNo,
      department: user.department,
      year: user.year,
    },
    profile,
  });
});
