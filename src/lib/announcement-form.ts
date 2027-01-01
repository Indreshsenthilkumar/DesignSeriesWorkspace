export type AnnouncementFieldType =
  | "SECTION"
  | "POLL"
  | "SINGLE_CHOICE"
  | "MULTI_CHOICE"
  | "TEXT"
  | "TEXTAREA"
  | "NUMBER";

export type AnnouncementFieldCondition = {
  fieldId: string;
  operator: "equals" | "not_equals";
  value: string;
};

export const FORM_SUBMIT_ROUTE = "__SUBMIT__";

export type AnnouncementFormField = {
  id: string;
  label: string;
  type: AnnouncementFieldType;
  required: boolean;
  options: string[];
  placeholder: string;
  description?: string;
  condition?: AnnouncementFieldCondition | null;
  /** On SECTION: target sectionId, "__SUBMIT__", or ""/null for next sequential section. */
  nextSectionId?: string | null;
  /** On POLL / SINGLE_CHOICE: map option text -> target sectionId or "__SUBMIT__". */
  optionRoutes?: Record<string, string>;
};

export type AnnouncementFormSectionGroup = {
  id: string;
  title: string;
  description?: string;
  nextSectionId?: string | null;
  condition?: AnnouncementFieldCondition | null;
  questions: AnnouncementFormField[];
};

const VALID_TYPES = new Set<AnnouncementFieldType>([
  "SECTION",
  "POLL",
  "SINGLE_CHOICE",
  "MULTI_CHOICE",
  "TEXT",
  "TEXTAREA",
  "NUMBER",
]);

function normalizeFieldsList(rawList: unknown[]): AnnouncementFormField[] {
  const fields: AnnouncementFormField[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < rawList.length; i++) {
    const item = rawList[i] as Record<string, unknown> | null;
    if (!item || typeof item !== "object") continue;
    const label = typeof item.label === "string" ? item.label.trim().slice(0, 200) : "";
    const type = VALID_TYPES.has(item.type as AnnouncementFieldType)
      ? (item.type as AnnouncementFieldType)
      : "TEXT";
    if (!label) continue;
    let id = typeof item.id === "string" && item.id.trim() ? item.id.trim() : `q_${i + 1}`;
    if (seen.has(id)) id = `${id}_${i + 1}`;
    seen.add(id);

    const isSection = type === "SECTION";
    const isChoice = type === "POLL" || type === "SINGLE_CHOICE" || type === "MULTI_CHOICE";
    const rawOptions = Array.isArray(item.options)
      ? item.options
          .map((o: unknown) => (typeof o === "string" ? o.trim().slice(0, 120) : ""))
          .filter(Boolean)
      : [];
    const options = Array.from(new Set(rawOptions)) as string[];
    if (isChoice && options.length < 2) continue;

    let condition: AnnouncementFieldCondition | null = null;
    const rawCond = item.condition as Record<string, unknown> | null | undefined;
    if (
      rawCond &&
      typeof rawCond === "object" &&
      typeof rawCond.fieldId === "string" &&
      rawCond.fieldId.trim()
    ) {
      condition = {
        fieldId: rawCond.fieldId.trim().slice(0, 40),
        operator: rawCond.operator === "not_equals" ? "not_equals" : "equals",
        value: typeof rawCond.value === "string" ? rawCond.value.trim().slice(0, 200) : "",
      };
    }

    let optionRoutes: Record<string, string> | undefined;
    if (
      (type === "POLL" || type === "SINGLE_CHOICE") &&
      item.optionRoutes &&
      typeof item.optionRoutes === "object" &&
      !Array.isArray(item.optionRoutes)
    ) {
      const cleanRoutes: Record<string, string> = {};
      for (const [opt, target] of Object.entries(item.optionRoutes as Record<string, unknown>)) {
        if (options.includes(opt) && typeof target === "string" && target.trim()) {
          cleanRoutes[opt] = target.trim().slice(0, 60);
        }
      }
      if (Object.keys(cleanRoutes).length > 0) optionRoutes = cleanRoutes;
    }

    const nextSectionId =
      isSection && typeof item.nextSectionId === "string" && item.nextSectionId.trim()
        ? item.nextSectionId.trim().slice(0, 60)
        : null;

    fields.push({
      id,
      label,
      type,
      required: isSection ? false : Boolean(item.required),
      options: isChoice ? options : [],
      placeholder: isSection
        ? ""
        : typeof item.placeholder === "string"
          ? item.placeholder.trim().slice(0, 120)
          : "",
      description:
        typeof item.description === "string" && item.description.trim()
          ? item.description.trim().slice(0, 300)
          : undefined,
      condition,
      nextSectionId,
      optionRoutes,
    });
  }
  return fields;
}

export function parseAnnouncementFormSchemaWithMeta(raw: string | null | undefined): {
  deadline: string | null;
  fields: AnnouncementFormField[];
} {
  if (!raw || !raw.trim()) return { deadline: null, fields: [] };
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return { deadline: null, fields: normalizeFieldsList(parsed) };
    }
    if (parsed && typeof parsed === "object") {
      const obj = parsed as { deadline?: unknown; items?: unknown };
      const deadline =
        typeof obj.deadline === "string" && obj.deadline.trim() ? obj.deadline.trim() : null;
      const fields = Array.isArray(obj.items) ? normalizeFieldsList(obj.items) : [];
      return { deadline, fields };
    }
    return { deadline: null, fields: [] };
  } catch {
    return { deadline: null, fields: [] };
  }
}

export function serializeAnnouncementFormSchema(params: {
  deadline?: string | null;
  fields: AnnouncementFormField[];
}): string {
  const cleanFields = params.fields.filter((f) => f.label.trim());
  if (cleanFields.length === 0) return "";
  const deadline = params.deadline && params.deadline.trim() ? params.deadline.trim() : null;
  if (!deadline) {
    return JSON.stringify(cleanFields);
  }
  return JSON.stringify({ deadline, items: cleanFields });
}

export function parseAnnouncementFormSchema(raw: string | null | undefined): AnnouncementFormField[] {
  return parseAnnouncementFormSchemaWithMeta(raw).fields;
}

export function parseFormAnswersJson(raw: string | null | undefined): Record<string, unknown> {
  if (!raw || !raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export function evaluateAnnouncementCondition(
  condition: AnnouncementFieldCondition | null | undefined,
  answers: Record<string, unknown>
): boolean {
  if (!condition || !condition.fieldId) return true;
  const raw = answers?.[condition.fieldId];
  const target = condition.value.trim();

  let matches = false;
  if (Array.isArray(raw)) {
    matches = raw.some((v) => String(v).trim() === target);
  } else if (raw !== undefined && raw !== null) {
    matches = String(raw).trim() === target;
  }

  return condition.operator === "not_equals" ? !matches : matches;
}

export function isAnnouncementFieldVisible(
  fieldId: string,
  fields: AnnouncementFormField[],
  answers: Record<string, unknown>
): boolean {
  let activeSectionCondition: AnnouncementFieldCondition | null | undefined = null;
  for (const item of fields) {
    if (item.type === "SECTION") {
      activeSectionCondition = item.condition ?? null;
      if (item.id === fieldId) {
        return evaluateAnnouncementCondition(item.condition, answers);
      }
      continue;
    }
    if (item.id === fieldId) {
      if (activeSectionCondition && !evaluateAnnouncementCondition(activeSectionCondition, answers)) {
        return false;
      }
      return evaluateAnnouncementCondition(item.condition, answers);
    }
  }
  return true;
}

export function groupFormSections(fields: AnnouncementFormField[]): AnnouncementFormSectionGroup[] {
  const groups: AnnouncementFormSectionGroup[] = [];
  let current: AnnouncementFormSectionGroup | null = null;

  for (const item of fields) {
    if (item.type === "SECTION") {
      current = {
        id: item.id,
        title: item.label,
        description: item.description,
        nextSectionId: item.nextSectionId ?? null,
        condition: item.condition ?? null,
        questions: [],
      };
      groups.push(current);
    } else {
      if (!current) {
        current = {
          id: "sec_default",
          title: "Section 1",
          questions: [],
        };
        groups.push(current);
      }
      current.questions.push(item);
    }
  }

  return groups;
}

/**
 * Resolves the next section ID (or "__SUBMIT__") after completing `currentSectionId`,
 * following Google Forms branching precedence:
 * 1. Any POLL/SINGLE_CHOICE question in the section whose selected answer has a route
 * 2. The section's explicit `nextSectionId`
 * 3. Next sequential section whose condition (if any) evaluates true, else "__SUBMIT__".
 */
export function resolveNextSectionId(
  currentSectionId: string,
  sections: AnnouncementFormSectionGroup[],
  answers: Record<string, unknown>
): string {
  const idx = sections.findIndex((s) => s.id === currentSectionId);
  if (idx === -1) return FORM_SUBMIT_ROUTE;
  const current = sections[idx];

  for (const q of current.questions) {
    if ((q.type === "POLL" || q.type === "SINGLE_CHOICE") && q.optionRoutes) {
      const val = typeof answers?.[q.id] === "string" ? (answers[q.id] as string).trim() : "";
      const route = val ? q.optionRoutes[val] : "";
      if (route) return route;
    }
  }

  if (current.nextSectionId) {
    return current.nextSectionId;
  }

  for (let i = idx + 1; i < sections.length; i++) {
    const candidate = sections[i];
    if (evaluateAnnouncementCondition(candidate.condition, answers)) {
      return candidate.id;
    }
  }

  return FORM_SUBMIT_ROUTE;
}

export function validateSectionAnswers(
  questions: AnnouncementFormField[],
  rawAnswers: Record<string, unknown>
):
  | { ok: true; answers: Record<string, string | string[] | number> }
  | { ok: false; error: string } {
  const clean: Record<string, string | string[] | number> = {};

  for (const field of questions) {
    if (!evaluateAnnouncementCondition(field.condition, rawAnswers)) continue;
    const val = rawAnswers?.[field.id];

    if (field.type === "POLL" || field.type === "SINGLE_CHOICE") {
      const str = typeof val === "string" ? val.trim() : "";
      if (!str) {
        if (field.required) return { ok: false, error: `Please answer "${field.label}".` };
        continue;
      }
      if (!field.options.includes(str)) {
        return { ok: false, error: `Invalid option selected for "${field.label}".` };
      }
      clean[field.id] = str;
    } else if (field.type === "MULTI_CHOICE") {
      const arr = Array.isArray(val)
        ? Array.from(
            new Set(
              val
                .map((x) => (typeof x === "string" ? x.trim() : ""))
                .filter((x) => field.options.includes(x))
            )
          )
        : [];
      if (arr.length === 0) {
        if (field.required) return { ok: false, error: `Select at least one option for "${field.label}".` };
        continue;
      }
      clean[field.id] = arr;
    } else if (field.type === "NUMBER") {
      if (val === undefined || val === null || val === "") {
        if (field.required) return { ok: false, error: `Please enter a number for "${field.label}".` };
        continue;
      }
      const num = Number(val);
      if (!Number.isFinite(num)) {
        return { ok: false, error: `Enter a valid number for "${field.label}".` };
      }
      clean[field.id] = num;
    } else {
      const str = typeof val === "string" ? val.trim().slice(0, 1000) : "";
      if (!str) {
        if (field.required) return { ok: false, error: `Please fill in "${field.label}".` };
        continue;
      }
      clean[field.id] = str;
    }
  }

  return { ok: true, answers: clean };
}

export function validateAnnouncementFormAnswers(
  fields: AnnouncementFormField[],
  rawAnswers: Record<string, unknown>
):
  | { ok: true; answers: Record<string, string | string[] | number> }
  | { ok: false; error: string } {
  const sections = groupFormSections(fields);
  if (sections.every((s) => s.questions.length === 0)) {
    return { ok: false, error: "This announcement has no form or poll attached." };
  }

  const clean: Record<string, string | string[] | number> = {};
  const visited = new Set<string>();
  let currentId: string | null = sections[0]?.id ?? null;

  while (currentId && currentId !== FORM_SUBMIT_ROUTE && !visited.has(currentId)) {
    visited.add(currentId);
    const sec = sections.find((s) => s.id === currentId);
    if (!sec) break;

    const secResult = validateSectionAnswers(sec.questions, rawAnswers);
    if (!secResult.ok) return secResult;
    Object.assign(clean, secResult.answers);

    currentId = resolveNextSectionId(sec.id, sections, rawAnswers);
  }

  return { ok: true, answers: clean };
}

export type PollFieldTally = {
  fieldId: string;
  totalVotes: number;
  counts: Record<string, number>;
};

export function computePollTallies(
  fields: AnnouncementFormField[],
  responses: Array<{ answersJson: string }>
): Record<string, PollFieldTally> {
  const tallies: Record<string, PollFieldTally> = {};
  const choiceFields = fields.filter(
    (f) => f.type === "POLL" || f.type === "SINGLE_CHOICE" || f.type === "MULTI_CHOICE"
  );
  for (const f of choiceFields) {
    const counts: Record<string, number> = {};
    for (const opt of f.options) counts[opt] = 0;
    tallies[f.id] = { fieldId: f.id, totalVotes: 0, counts };
  }

  for (const r of responses) {
    const answers = parseFormAnswersJson(r.answersJson);
    for (const f of choiceFields) {
      const val = answers[f.id];
      const tally = tallies[f.id];
      if (!tally) continue;
      if (typeof val === "string" && val in tally.counts) {
        tally.counts[val] += 1;
        tally.totalVotes += 1;
      } else if (Array.isArray(val)) {
        let counted = false;
        for (const item of val) {
          if (typeof item === "string" && item in tally.counts) {
            tally.counts[item] += 1;
            counted = true;
          }
        }
        if (counted) tally.totalVotes += 1;
      }
    }
  }

  return tallies;
}

export function formatAnswerForExport(val: unknown): string {
  if (val === null || val === undefined) return "";
  if (Array.isArray(val)) return val.join(", ");
  return String(val);
}
