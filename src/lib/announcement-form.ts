export type AnnouncementFieldType =
  | "POLL"
  | "SINGLE_CHOICE"
  | "MULTI_CHOICE"
  | "TEXT"
  | "TEXTAREA"
  | "NUMBER";

export type AnnouncementFormField = {
  id: string;
  label: string;
  type: AnnouncementFieldType;
  required: boolean;
  options: string[];
  placeholder: string;
};

const VALID_TYPES = new Set<AnnouncementFieldType>([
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

      const isChoice = type === "POLL" || type === "SINGLE_CHOICE" || type === "MULTI_CHOICE";
      const rawOptions = Array.isArray(item.options)
        ? item.options
            .map((o: unknown) => (typeof o === "string" ? o.trim().slice(0, 120) : ""))
            .filter(Boolean)
        : [];
      const options = Array.from(new Set(rawOptions)) as string[];
      if (isChoice && options.length < 2) continue;

      fields.push({
        id,
        label,
        type,
        required: Boolean(item.required),
        options: isChoice ? options : [],
        placeholder: typeof item.placeholder === "string" ? item.placeholder.trim().slice(0, 120) : "",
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

export function validateAnnouncementFormAnswers(
  fields: AnnouncementFormField[],
  rawAnswers: Record<string, unknown>
):
  | { ok: true; answers: Record<string, string | string[] | number> }
  | { ok: false; error: string } {
  if (fields.length === 0) {
    return { ok: false, error: "This announcement has no form or poll attached." };
  }

  const clean: Record<string, string | string[] | number> = {};

  for (const field of fields) {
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
