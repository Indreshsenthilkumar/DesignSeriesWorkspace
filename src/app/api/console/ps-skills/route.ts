import { z } from "zod";
import { audit, fail, handler, ok } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { can, type PermissionSubject } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import {
  buildStudentSkillProfile,
  SKILL_CATEGORIES,
  type ImportedPSkillRecord,
  type SkillCategory,
  type StudentSkillProfile,
} from "@/lib/ps-skills";

function isAuthorized(actor: PermissionSubject): boolean {
  return (
    can(actor, "permActivityApproval") ||
    actor.role === "ADMIN" ||
    actor.role === "SUPER_ADMIN"
  );
}

export type AdminSkillStudentRow = {
  id: string;
  name: string;
  rollNo: string;
  department: string;
  year: string;
  domain: string;
  profile: StudentSkillProfile;
};

export const GET = handler(async (request: Request) => {
  const actor = await requireApiUser();
  if (!isAuthorized(actor as PermissionSubject)) {
    return fail("You do not have permission to view student skills.", 403);
  }

  const { searchParams } = new URL(request.url);
  const studentId = searchParams.get("studentId")?.trim();

  if (studentId) {
    const student = await prisma.user.findUnique({
      where: { id: studentId },
      select: {
        id: true,
        name: true,
        rollNo: true,
        department: true,
        year: true,
        domain: true,
        passes: {
          where: { status: { not: "CANCELLED" } },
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
        },
      },
    });
    if (!student) return fail("Student not found.", 404);

    const imported = prisma.studentPSkillProfile
      ? await prisma.studentPSkillProfile
          .findUnique({
            where: { userId: student.id },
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
      : null;

    const importedRecord: ImportedPSkillRecord | null = imported
      ? { ...imported, importedAt: imported.importedAt.toISOString() }
      : null;

    const profile = buildStudentSkillProfile(
      student.passes.map((p) => ({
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
        id: student.id,
        name: student.name,
        rollNo: student.rollNo,
        department: student.department,
        year: student.year,
        domain: student.domain,
      },
      profile,
    });
  }

  const q = (searchParams.get("q") ?? "").trim().toLowerCase();
  const department = (searchParams.get("department") ?? "ALL").trim();
  const year = (searchParams.get("year") ?? "ALL").trim();
  const status = (searchParams.get("status") ?? "ALL").trim();
  const category = (searchParams.get("category") ?? "ALL").trim();
  const minSkillsRaw = Number(searchParams.get("minSkills") ?? "0");
  const minSkills = Number.isFinite(minSkillsRaw) && minSkillsRaw > 0 ? minSkillsRaw : 0;
  const selectedSkillsRaw = (searchParams.get("skills") ?? "").trim();
  const selectedSkills = selectedSkillsRaw
    ? selectedSkillsRaw
        .split("||")
        .map((s) => s.trim())
        .filter(Boolean)
    : [];
  const skillLevel = (searchParams.get("skillLevel") ?? "ALL").trim();
  const skillMatch = (searchParams.get("skillMatch") ?? "ALL").trim();
  const sort = (searchParams.get("sort") ?? "name_asc").trim();
  const page = Math.max(1, Number(searchParams.get("page") ?? "1") || 1);
  const pageSize = Math.min(50, Math.max(5, Number(searchParams.get("pageSize") ?? "20") || 20));

  const [students, importedProfiles] = await Promise.all([
    prisma.user.findMany({
      where: {
        systemStatus: "ACTIVE",
        role: { in: ["STUDENT", "STUDENT_ADMIN"] },
      },
      orderBy: [{ name: "asc" }],
      select: {
        id: true,
        name: true,
        rollNo: true,
        department: true,
        year: true,
        domain: true,
        passes: {
          where: { status: { not: "CANCELLED" } },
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
        },
      },
    }),
    prisma.studentPSkillProfile
      ? prisma.studentPSkillProfile
          .findMany({
            select: {
              userId: true,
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
          .catch(() => [])
      : Promise.resolve([]),
  ]);

  const importedByUserId = new Map<string, ImportedPSkillRecord>();
  for (const imp of importedProfiles) {
    importedByUserId.set(imp.userId, {
      ...imp,
      importedAt: imp.importedAt.toISOString(),
    });
  }

  const now = new Date();
  const departmentsSet = new Set<string>();
  const yearsSet = new Set<string>();
  const skillCatalogMap = new Map<string, SkillCategory>();

  let completedStudents = 0;
  let pendingStudents = 0;
  let noBookingStudents = 0;
  let totalRecordedSkills = 0;
  const categoryDistribution: Record<SkillCategory, number> = {
    "Software Skills": 0,
    "Hardware Skills": 0,
    "General Skills": 0,
    "Advanced Skills": 0,
    "Beginner Skills": 0,
    "Other Skills": 0,
  };

  const allRows: AdminSkillStudentRow[] = students.map((s) => {
    if (s.department) departmentsSet.add(s.department);
    if (s.year) yearsSet.add(s.year);

    const profile = buildStudentSkillProfile(
      s.passes.map((p) => ({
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
      now,
      importedByUserId.get(s.id) ?? null
    );

    if (profile.assessmentStatus === "COMPLETED") completedStudents++;
    else if (profile.assessmentStatus === "PENDING") pendingStudents++;
    else noBookingStudents++;

    totalRecordedSkills += profile.totalSkills;
    for (const cat of SKILL_CATEGORIES) {
      categoryDistribution[cat] += profile.countsByCategory[cat];
    }
    for (const sk of profile.skills) {
      if (sk.name && !skillCatalogMap.has(sk.name.toLowerCase())) {
        skillCatalogMap.set(sk.name.toLowerCase(), sk.category);
      }
    }

    return {
      id: s.id,
      name: s.name,
      rollNo: s.rollNo,
      department: s.department,
      year: s.year,
      domain: s.domain,
      profile,
    };
  });

  const filtered = allRows.filter((row) => {
    if (department !== "ALL" && row.department !== department) return false;
    if (year !== "ALL" && row.year !== year) return false;
    if (status !== "ALL" && row.profile.assessmentStatus !== status) return false;
    if (
      category !== "ALL" &&
      (row.profile.countsByCategory[category as SkillCategory] ?? 0) === 0
    ) {
      return false;
    }
    if (minSkills > 0 && row.profile.totalSkills < minSkills) return false;
    if (selectedSkills.length > 0 && (skillMatch === "COMPLETED" || skillMatch === "NOT_COMPLETED")) {
      const levelNumMatch = skillLevel.match(/\d+/);
      const targetLevelNum = levelNumMatch ? levelNumMatch[0] : null;
      const matchesAll = selectedSkills.every((targetName) => {
        const lowerTarget = targetName.toLowerCase();
        return row.profile.skills.some((sk) => {
          if (sk.name.toLowerCase() !== lowerTarget) return false;
          if (!targetLevelNum) return true;
          const lvl = (sk.levels ?? []).join(" ").toUpperCase();
          return new RegExp(`(^|[^0-9])${targetLevelNum}([^0-9]|$)`).test(lvl);
        });
      });
      if (skillMatch === "COMPLETED" && !matchesAll) return false;
      if (skillMatch === "NOT_COMPLETED" && matchesAll) return false;
    }
    if (q) {
      const skillHay = row.profile.skills.map((s) => s.name).join(" ");
      const hay = `${row.name} ${row.rollNo} ${row.department} ${row.year} ${skillHay}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (sort === "skills_desc") {
    filtered.sort((a, b) => b.profile.totalSkills - a.profile.totalSkills || a.name.localeCompare(b.name));
  } else if (sort === "skills_asc") {
    filtered.sort((a, b) => a.profile.totalSkills - b.profile.totalSkills || a.name.localeCompare(b.name));
  } else if (sort === "updated_desc") {
    filtered.sort((a, b) =>
      (b.profile.lastAssessmentDate ?? "").localeCompare(a.profile.lastAssessmentDate ?? "") ||
      a.name.localeCompare(b.name)
    );
  }

  const totalFiltered = filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalFiltered / pageSize));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * pageSize;
  const paginatedRows = filtered.slice(start, start + pageSize);

  return ok({
    overview: {
      totalStudents: allRows.length,
      completedStudents,
      pendingStudents,
      noBookingStudents,
      totalRecordedSkills,
      categoryDistribution,
    },
    filters: {
      departments: Array.from(departmentsSet).sort(),
      years: Array.from(yearsSet).sort(),
      availableSkills: Array.from(skillCatalogMap.entries())
        .map(([lower, cat]) => ({
          name:
            allRows
              .flatMap((r) => r.profile.skills)
              .find((s) => s.name.toLowerCase() === lower)?.name ?? lower,
          category: cat,
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    },
    pagination: {
      page: safePage,
      pageSize,
      total: totalFiltered,
      totalPages,
    },
    rows: paginatedRows,
  });
});

const CATEGORY_TO_COUNT_FIELD: Record<
  SkillCategory,
  "softwareCount" | "hardwareCount" | "generalCount" | "advancedCount" | "beginnerCount" | "otherCount"
> = {
  "Software Skills": "softwareCount",
  "Hardware Skills": "hardwareCount",
  "General Skills": "generalCount",
  "Advanced Skills": "advancedCount",
  "Beginner Skills": "beginnerCount",
  "Other Skills": "otherCount",
};

type StoredSkillItem = {
  name: string;
  category: SkillCategory;
  levels: string[];
  rawLine?: string;
};

function parseStoredSkills(skillsJson: string): StoredSkillItem[] {
  try {
    const arr = JSON.parse(skillsJson);
    if (!Array.isArray(arr)) return [];
    return arr.map((s) => ({
      name: String(s?.name ?? "").trim(),
      category: SKILL_CATEGORIES.includes(s?.category) ? s.category : "Other Skills",
      levels: Array.isArray(s?.levels) ? s.levels.map((l: unknown) => String(l).trim()).filter(Boolean) : [],
      rawLine: typeof s?.rawLine === "string" ? s.rawLine : undefined,
    }));
  } catch {
    return [];
  }
}

function countLevelEntries(levels: string[]): number {
  let count = 0;
  for (const entry of levels) {
    const clean = entry.trim();
    if (!clean) continue;
    if (clean.includes(",")) {
      const parts = clean.split(",").map((p) => p.trim()).filter(Boolean);
      count += Math.max(1, parts.length);
    } else {
      count += 1;
    }
  }
  return Math.max(1, count);
}

function recountSkills(skills: StoredSkillItem[]) {
  const counts = {
    softwareCount: 0,
    hardwareCount: 0,
    generalCount: 0,
    advancedCount: 0,
    beginnerCount: 0,
    otherCount: 0,
    totalCount: 0,
  };
  for (const s of skills) {
    const field = CATEGORY_TO_COUNT_FIELD[s.category] ?? "otherCount";
    const lvlCount = countLevelEntries(s.levels ?? []);
    counts[field] += lvlCount;
    counts.totalCount += lvlCount;
  }
  return counts;
}

const addSkillSchema = z.object({
  studentId: z.string().min(1),
  name: z.string().trim().min(1, "Enter skill name.").max(160),
  category: z.enum(SKILL_CATEGORIES),
  levels: z.array(z.string().trim().min(1).max(60)).optional().default([]),
});

export const POST = handler(async (request: Request) => {
  const actor = await requireApiUser();
  if (!isAuthorized(actor as PermissionSubject)) {
    return fail("You do not have permission to add student skills.", 403);
  }
  if (!prisma.studentPSkillProfile) {
    return fail("P-Skill profile table is unavailable.", 503);
  }

  const data = addSkillSchema.parse(await request.json());
  const student = await prisma.user.findUnique({
    where: { id: data.studentId },
    select: { id: true, name: true, rollNo: true, email: true, year: true, department: true },
  });
  if (!student) return fail("Student not found.", 404);

  const existing = await prisma.studentPSkillProfile.findUnique({
    where: { userId: student.id },
  });

  const skills = existing ? parseStoredSkills(existing.skillsJson) : [];
  const nextLevels = data.levels.filter(Boolean);
  const counts = existing
    ? {
        softwareCount: existing.softwareCount,
        hardwareCount: existing.hardwareCount,
        generalCount: existing.generalCount,
        advancedCount: existing.advancedCount,
        beginnerCount: existing.beginnerCount,
        otherCount: existing.otherCount,
        totalCount: existing.totalCount,
      }
    : recountSkills([]);

  const existingSkill = skills.find(
    (s) => s.name.trim().toLowerCase() === data.name.trim().toLowerCase()
  );

  if (existingSkill) {
    const seen = new Set(existingSkill.levels.map((l) => l.trim().toLowerCase()));
    const newlyAdded: string[] = [];
    for (const lvl of nextLevels) {
      if (!seen.has(lvl.trim().toLowerCase())) {
        existingSkill.levels.push(lvl.trim());
        seen.add(lvl.trim().toLowerCase());
        newlyAdded.push(lvl.trim());
      }
    }
    const addedCount = newlyAdded.length > 0 ? countLevelEntries(newlyAdded) : 0;
    if (addedCount > 0) {
      const targetField = CATEGORY_TO_COUNT_FIELD[existingSkill.category] ?? "otherCount";
      counts[targetField] += addedCount;
      counts.totalCount += addedCount;
    }
    existingSkill.rawLine =
      existingSkill.levels.length > 0
        ? `${existingSkill.name} – ${existingSkill.levels.join(", ")}`
        : existingSkill.name;
  } else {
    skills.push({
      name: data.name,
      category: data.category,
      levels: nextLevels,
      rawLine: nextLevels.length > 0 ? `${data.name} – ${nextLevels.join(", ")}` : data.name,
    });
    const addedCount = countLevelEntries(nextLevels);
    const field = CATEGORY_TO_COUNT_FIELD[data.category];
    counts[field] += addedCount;
    counts.totalCount += addedCount;
  }

  const saved = await prisma.studentPSkillProfile.upsert({
    where: { userId: student.id },
    create: {
      userId: student.id,
      regNumber: student.rollNo || student.id,
      studentName: student.name,
      mailId: student.email,
      year: student.year,
      department: student.department,
      ...counts,
      skillsJson: JSON.stringify(skills),
    },
    update: {
      ...counts,
      skillsJson: JSON.stringify(skills),
      importedAt: new Date(),
    },
  });

  await audit(actor.id, "PSKILL_ADMIN_ADD", "StudentPSkillProfile", saved.id, {
    studentId: student.id,
    skill: data.name,
    category: data.category,
  });

  return ok({ profile: saved }, 201);
});

const patchProfileSchema = z.object({
  studentId: z.string().min(1),
  skills: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(160),
        category: z.enum(SKILL_CATEGORIES),
        levels: z.array(z.string().trim().min(1).max(60)).default([]),
      })
    )
    .optional(),
  counts: z
    .object({
      softwareCount: z.number().int().min(0),
      hardwareCount: z.number().int().min(0),
      generalCount: z.number().int().min(0),
      advancedCount: z.number().int().min(0),
      beginnerCount: z.number().int().min(0),
      otherCount: z.number().int().min(0),
      totalCount: z.number().int().min(0),
    })
    .optional(),
});

export const PATCH = handler(async (request: Request) => {
  const actor = await requireApiUser();
  if (!isAuthorized(actor as PermissionSubject)) {
    return fail("You do not have permission to edit student skills.", 403);
  }
  if (!prisma.studentPSkillProfile) {
    return fail("P-Skill profile table is unavailable.", 503);
  }

  const data = patchProfileSchema.parse(await request.json());
  const existing = await prisma.studentPSkillProfile.findUnique({
    where: { userId: data.studentId },
  });
  if (!existing) return fail("Student skill profile not found.", 404);

  const nextSkills: StoredSkillItem[] = data.skills
    ? data.skills.map((s) => ({
        name: s.name,
        category: s.category,
        levels: s.levels,
        rawLine: s.levels.length > 0 ? `${s.name} – ${s.levels.join(", ")}` : s.name,
      }))
    : parseStoredSkills(existing.skillsJson);

  const nextCounts = data.counts ?? (data.skills ? recountSkills(nextSkills) : undefined);

  const updated = await prisma.studentPSkillProfile.update({
    where: { userId: data.studentId },
    data: {
      ...(nextCounts ?? {}),
      skillsJson: JSON.stringify(nextSkills),
      importedAt: new Date(),
    },
  });

  await audit(actor.id, "PSKILL_ADMIN_EDIT", "StudentPSkillProfile", updated.id, {
    studentId: data.studentId,
    totalCount: updated.totalCount,
  });

  return ok({ profile: updated });
});

const deleteSkillSchema = z.object({
  studentId: z.string().min(1),
  skillIndex: z.number().int().min(0).optional(),
  deleteProfile: z.boolean().optional(),
});

export const DELETE = handler(async (request: Request) => {
  const actor = await requireApiUser();
  if (!isAuthorized(actor as PermissionSubject)) {
    return fail("You do not have permission to delete student skills.", 403);
  }
  if (!prisma.studentPSkillProfile) {
    return fail("P-Skill profile table is unavailable.", 503);
  }

  const data = deleteSkillSchema.parse(await request.json());
  const existing = await prisma.studentPSkillProfile.findUnique({
    where: { userId: data.studentId },
  });
  if (!existing) return fail("Student skill profile not found.", 404);

  if (data.deleteProfile) {
    await prisma.studentPSkillProfile.delete({
      where: { userId: data.studentId },
    });
    await audit(actor.id, "PSKILL_ADMIN_DELETE_PROFILE", "StudentPSkillProfile", existing.id, {
      studentId: data.studentId,
    });
    return ok({ deleted: true, studentId: data.studentId });
  }

  if (data.skillIndex === undefined) {
    return fail("Specify skillIndex or deleteProfile.", 400);
  }

  const skills = parseStoredSkills(existing.skillsJson);
  if (data.skillIndex < 0 || data.skillIndex >= skills.length) {
    return fail("Skill index out of range.", 404);
  }

  const [removed] = skills.splice(data.skillIndex, 1);
  const counts = {
    softwareCount: existing.softwareCount,
    hardwareCount: existing.hardwareCount,
    generalCount: existing.generalCount,
    advancedCount: existing.advancedCount,
    beginnerCount: existing.beginnerCount,
    otherCount: existing.otherCount,
    totalCount: existing.totalCount,
  };
  const field = CATEGORY_TO_COUNT_FIELD[removed.category];
  counts[field] = Math.max(0, counts[field] - 1);
  counts.totalCount = Math.max(0, counts.totalCount - 1);

  const updated = await prisma.studentPSkillProfile.update({
    where: { userId: data.studentId },
    data: {
      ...counts,
      skillsJson: JSON.stringify(skills),
      importedAt: new Date(),
    },
  });

  await audit(actor.id, "PSKILL_ADMIN_DELETE_SKILL", "StudentPSkillProfile", updated.id, {
    studentId: data.studentId,
    removedSkill: removed.name,
  });

  return ok({ profile: updated });
});
