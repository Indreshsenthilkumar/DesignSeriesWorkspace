import {
  getPsSlotDisplayState,
  PS_COURSES,
  splitCourseAndLevel,
  type PsCourseCategory,
  type PsSlotDisplayState,
} from "@/lib/ps-slot";

export const SKILL_CATEGORIES = [
  "Software Skills",
  "Hardware Skills",
  "General Skills",
  "Advanced Skills",
  "Beginner Skills",
  "Other Skills",
] as const;

export type SkillCategory = (typeof SKILL_CATEGORIES)[number];

export type PsSlotRecord = {
  id: string;
  date: string;
  fromTime: string;
  toTime: string;
  destination: string;
  reason?: string;
  category?: string;
  status: string;
  remark?: string;
  reviewedAt?: string | null;
  createdAt?: string;
};

export type SkillEntry = {
  name: string;
  category: SkillCategory;
  levels: string[];
  completedCount: number;
  latestDate: string;
  latestRemark: string;
};

export type CategoryBreakdownItem = {
  category: SkillCategory;
  count: number;
  percentage: number;
};

export type AssessmentStatusSummary = "NO_BOOKING" | "PENDING" | "COMPLETED";

export type AssessmentHistoryItem = {
  id: string;
  courseName: string;
  level: string;
  skillCategory: SkillCategory;
  date: string;
  fromTime: string;
  toTime: string;
  status: string;
  displayState: PsSlotDisplayState;
  remark: string;
};

export type StudentSkillProfile = {
  source?: "EXCEL_IMPORT" | "PS_SLOTS";
  assessmentStatus: AssessmentStatusSummary;
  totalBookings: number;
  completedAssessments: number;
  pendingAssessments: number;
  notCompletedAssessments: number;
  lastAssessmentDate: string | null;
  totalSkills: number;
  countsByCategory: Record<SkillCategory, number>;
  categoryBreakdown: CategoryBreakdownItem[];
  skills: SkillEntry[];
  assessments: AssessmentHistoryItem[];
  hasDiscrepancy?: boolean;
  discrepancyNote?: string;
};

export type ImportedPSkillRecord = {
  softwareCount: number;
  hardwareCount: number;
  generalCount: number;
  advancedCount: number;
  beginnerCount: number;
  otherCount: number;
  totalCount: number;
  skillsJson: string;
  hasDiscrepancy?: boolean;
  discrepancyNote?: string;
  importedAt: string;
};

const COURSE_CATEGORY_LOOKUP = new Map<string, PsCourseCategory>(
  PS_COURSES.map((c) => [c.name.trim().toLowerCase(), c.category])
);

const COURSE_TO_SKILL_CATEGORY: Record<PsCourseCategory, SkillCategory> = {
  Software: "Software Skills",
  Hardware: "Hardware Skills",
  "GENERAL Skill": "General Skills",
  Advanced: "Advanced Skills",
  Beginner: "Beginner Skills",
};

/**
 * Maps a PS Slot course name to one of the 6 canonical My Skills categories.
 * "OTHERS" and unrecognized/custom courses map to "Other Skills".
 */
export function resolveSkillCategory(courseName: string): SkillCategory {
  const normalized = courseName.trim().toLowerCase();
  if (!normalized || normalized === "others") return "Other Skills";
  const courseCategory = COURSE_CATEGORY_LOOKUP.get(normalized);
  if (!courseCategory) return "Other Skills";
  return COURSE_TO_SKILL_CATEGORY[courseCategory] ?? "Other Skills";
}

function emptyCategoryCounts(): Record<SkillCategory, number> {
  return {
    "Software Skills": 0,
    "Hardware Skills": 0,
    "General Skills": 0,
    "Advanced Skills": 0,
    "Beginner Skills": 0,
    "Other Skills": 0,
  };
}

/**
 * Computes a student's authoritative My Skills profile from their PS Slot
 * (`ActivityPass`) records.
 *
 * - Only `COMPLETED` assessments contribute to recorded skills.
 * - Duplicate completions of the same course merge their levels (e.g. Level 1 | Level 2)
 *   without creating duplicate skill rows.
 * - Pending / scheduled / not-completed slots never inflate skill counts.
 */
export function buildStudentSkillProfile(
  passes: PsSlotRecord[],
  now?: Date,
  importedProfile?: ImportedPSkillRecord | null
): StudentSkillProfile {
  if (importedProfile) {
    return buildProfileFromImportedRecord(importedProfile, passes, now);
  }
  const activePasses = passes.filter((p) => p.status !== "CANCELLED");

  let completedAssessments = 0;
  let pendingAssessments = 0;
  let notCompletedAssessments = 0;
  let lastAssessmentDate: string | null = null;

  const skillMap = new Map<
    string,
    {
      name: string;
      category: SkillCategory;
      levelsSet: Set<string>;
      completedCount: number;
      latestDate: string;
      latestRemark: string;
    }
  >();

  const assessments: AssessmentHistoryItem[] = [];

  for (const pass of activePasses) {
    const displayState = getPsSlotDisplayState(pass.status, pass.date, pass.toTime, now);
    const { courseName, level } = splitCourseAndLevel(pass.destination);
    const cleanName = courseName.trim() || pass.destination.trim();
    const skillCategory = resolveSkillCategory(cleanName);

    assessments.push({
      id: pass.id,
      courseName: cleanName,
      level: level.trim(),
      skillCategory,
      date: pass.date,
      fromTime: pass.fromTime,
      toTime: pass.toTime,
      status: pass.status,
      displayState,
      remark: (pass.remark ?? "").trim(),
    });

    if (displayState === "COMPLETED") {
      completedAssessments++;
      if (!lastAssessmentDate || pass.date > lastAssessmentDate) {
        lastAssessmentDate = pass.date;
      }

      const key = cleanName.toLowerCase();
      const existing = skillMap.get(key);
      if (existing) {
        existing.completedCount++;
        if (level.trim()) existing.levelsSet.add(level.trim());
        if (pass.date >= existing.latestDate) {
          existing.latestDate = pass.date;
          existing.latestRemark = (pass.remark ?? "").trim();
        }
      } else {
        const levelsSet = new Set<string>();
        if (level.trim()) levelsSet.add(level.trim());
        skillMap.set(key, {
          name: cleanName,
          category: skillCategory,
          levelsSet,
          completedCount: 1,
          latestDate: pass.date,
          latestRemark: (pass.remark ?? "").trim(),
        });
      }
    } else if (displayState === "NOT_COMPLETED") {
      notCompletedAssessments++;
    } else {
      pendingAssessments++;
    }
  }

  const countsByCategory = emptyCategoryCounts();
  let totalSkills = 0;
  const skills: SkillEntry[] = Array.from(skillMap.values())
    .map((item) => {
      const levels = Array.from(item.levelsSet).sort((a, b) =>
        a.localeCompare(b, undefined, { numeric: true })
      );
      const levelCount = Math.max(1, levels.length);
      countsByCategory[item.category] += levelCount;
      totalSkills += levelCount;
      return {
        name: item.name,
        category: item.category,
        levels,
        completedCount: item.completedCount,
        latestDate: item.latestDate,
        latestRemark: item.latestRemark,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  const categoryBreakdown: CategoryBreakdownItem[] = SKILL_CATEGORIES.map((category) => {
    const count = countsByCategory[category];
    const percentage = totalSkills > 0 ? Math.round((count / totalSkills) * 1000) / 10 : 0;
    return { category, count, percentage };
  });

  const assessmentStatus: AssessmentStatusSummary =
    activePasses.length === 0
      ? "NO_BOOKING"
      : completedAssessments === 0
      ? "PENDING"
      : "COMPLETED";

  assessments.sort((a, b) => b.date.localeCompare(a.date));

  return {
    source: "PS_SLOTS",
    assessmentStatus,
    totalBookings: activePasses.length,
    completedAssessments,
    pendingAssessments,
    notCompletedAssessments,
    lastAssessmentDate,
    totalSkills,
    countsByCategory,
    categoryBreakdown,
    skills,
    assessments,
  };
}

/**
 * Builds a StudentSkillProfile directly from an admin-imported Excel record,
 * preserving original category counts, total count, skill names, and levels.
 */
export function buildProfileFromImportedRecord(
  imported: ImportedPSkillRecord,
  passes: PsSlotRecord[] = [],
  now?: Date
): StudentSkillProfile {
  const slotProfile = buildStudentSkillProfile(passes, now, null);
  const importedDate = imported.importedAt.slice(0, 10);

  let parsedSkills: Array<{
    name: string;
    category: SkillCategory;
    levels?: string[];
    rawLine?: string;
  }> = [];
  try {
    const raw = JSON.parse(imported.skillsJson);
    if (Array.isArray(raw)) parsedSkills = raw;
  } catch {
    parsedSkills = [];
  }

  const skills: SkillEntry[] = parsedSkills.map((item) => ({
    name: item.name,
    category: SKILL_CATEGORIES.includes(item.category) ? item.category : "Other Skills",
    levels: Array.isArray(item.levels) ? item.levels : [],
    completedCount: 1,
    latestDate: importedDate,
    latestRemark: "",
  }));

  const countsByCategory: Record<SkillCategory, number> = {
    "Software Skills": imported.softwareCount,
    "Hardware Skills": imported.hardwareCount,
    "General Skills": imported.generalCount,
    "Advanced Skills": imported.advancedCount,
    "Beginner Skills": imported.beginnerCount,
    "Other Skills": imported.otherCount,
  };

  let totalSkills = imported.totalCount;

  // Merge any completed PS Slot bookings into the imported profile so newly completed
  // slots immediately appear under their specific My Skills category.
  for (const slotSkill of slotProfile.skills) {
    const existing = skills.find(
      (s) => s.name.trim().toLowerCase() === slotSkill.name.trim().toLowerCase()
    );
    if (existing) {
      const seenLevels = new Set(existing.levels.map((l) => l.trim().toLowerCase()));
      let addedLevels = 0;
      for (const lvl of slotSkill.levels) {
        const clean = lvl.trim();
        if (clean && !seenLevels.has(clean.toLowerCase())) {
          existing.levels.push(clean);
          seenLevels.add(clean.toLowerCase());
          addedLevels += 1;
        }
      }
      if (addedLevels > 0) {
        countsByCategory[existing.category] = (countsByCategory[existing.category] ?? 0) + addedLevels;
        totalSkills += addedLevels;
      }
      if (slotSkill.latestDate && (!existing.latestDate || slotSkill.latestDate > existing.latestDate)) {
        existing.latestDate = slotSkill.latestDate;
      }
      existing.completedCount = Math.max(existing.completedCount, slotSkill.completedCount);
      if (slotSkill.latestRemark) {
        existing.latestRemark = slotSkill.latestRemark;
      }
    } else {
      const addedCount = Math.max(1, slotSkill.levels.length);
      skills.push({
        ...slotSkill,
        levels: [...slotSkill.levels],
      });
      countsByCategory[slotSkill.category] = (countsByCategory[slotSkill.category] ?? 0) + addedCount;
      totalSkills += addedCount;
    }
  }

  const categoryBreakdown: CategoryBreakdownItem[] = SKILL_CATEGORIES.map((category) => {
    const count = countsByCategory[category];
    const percentage = totalSkills > 0 ? Math.round((count / totalSkills) * 1000) / 10 : 0;
    return { category, count, percentage };
  });

  return {
    source: "EXCEL_IMPORT",
    assessmentStatus: "COMPLETED",
    totalBookings: slotProfile.totalBookings,
    completedAssessments: Math.max(1, slotProfile.completedAssessments),
    pendingAssessments: slotProfile.pendingAssessments,
    notCompletedAssessments: slotProfile.notCompletedAssessments,
    lastAssessmentDate: importedDate || slotProfile.lastAssessmentDate,
    totalSkills,
    countsByCategory,
    categoryBreakdown,
    skills,
    assessments: slotProfile.assessments,
    hasDiscrepancy: imported.hasDiscrepancy,
    discrepancyNote: imported.discrepancyNote,
  };
}
