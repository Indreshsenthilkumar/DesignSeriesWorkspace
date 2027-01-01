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

export type AnnouncementFormField = {
  id: string;
  label: string;
  type: AnnouncementFieldType;
  required: boolean;
  options: string[];
  placeholder: string;
  description?: string;
  condition?: AnnouncementFieldCondition | null;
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

export function parseAnnouncementFormSchema(raw: string | null | undefined): AnnouncementFormField[] {
  if (!raw || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const fields: AnnouncementFormField[] = [];
    const seen = new Set<string>();
    for (let i = 0; i < parsed.length; i++) {
      const item = parsed[i];
      if (!item || typeof item !== "object") continue;
      const label = typeof item.label === "string" ? item.label.trim().slice(0, 200) : "";
      const type = VALID_TYPES.has(item.type) ? (item.type as AnnouncementFieldType) : "TEXT";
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
      if (
        item.condition &&
        typeof item.condition === "object" &&
        typeof item.condition.fieldId === "string" &&
        item.condition.fieldId.trim()
      ) {
        condition = {
          fieldId: item.condition.fieldId.trim().slice(0, 40),
          operator: item.condition.operator === "not_equals" ? "not_equals" : "equals",
          value: typeof item.condition.value === "string" ? item.condition.value.trim().slice(0, 200) : "",
        };
      }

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
      });
    }
    return fields;
  } catch {
    return [];
  }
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

/**
 * Computes whether a field or section is currently visible given answers.
 * Questions inside a conditional SECTION inherit that section's visibility.
 */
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

export function validateAnnouncementFormAnswers(
  fields: AnnouncementFormField[],
  rawAnswers: Record<string, unknown>
):
  | { ok: true; answers: Record<string, string | string[] | number> }
  | { ok: false; error: string } {
  const questionFields = fields.filter((f) => f.type !== "SECTION");
  if (questionFields.length === 0) {
    return { ok: false, error: "This announcement has no form or poll attached." };
  }

  const clean: Record<string, string | string[] | number> = {};

  for (const field of fields) {
    if (field.type === "SECTION") continue;
    if (!isAnnouncementFieldVisible(field.id, fields, rawAnswers)) continue;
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
      const t = tallies[f.id];
      const val = answers[f.id];
      if (typeof val === "string" && val in t.counts) {
        t.counts[val] += 1;
        t.totalVotes += 1;
      } else if (Array.isArray(val)) {
        let voted = false;
        for (const opt of val) {
          if (typeof opt === "string" && opt in t.counts) {
            t.counts[opt] += 1;
            voted = true;
          }
        }
        if (voted) t.totalVotes += 1;
      }
    }
  }

  return tallies;
}

export function formatAnswerForExport(val: unknown): string {
  if (val === undefined || val === null) return "";
  if (Array.isArray(val)) return val.join(", ");
  return String(val);
}
