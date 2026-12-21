import * as XLSX from "xlsx";
import type { SkillCategory } from "@/lib/ps-skills";

export const PSKILL_SHEET_NAME = "ALL STUDENTS";

export const PSKILL_EXCEL_HEADERS = [
  "S.No",
  "Name",
  "Reg Number",
  "Mail ID",
  "Year",
  "Department",
  "SOFTWARE Count",
  "SOFTWARE Skills",
  "HARDWARE Count",
  "HARDWARE Skills",
  "GENERAL SKILLS Count",
  "GENERAL SKILLS Skills",
  "ADVANCED Count",
  "ADVANCED Skills",
  "BEGINNER Count",
  "BEGINNER Skills",
  "OTHER SKILLS Count",
  "OTHER SKILLS Skills",
  "TOTAL Count",
] as const;

export type PSkillExcelHeader = (typeof PSKILL_EXCEL_HEADERS)[number];

export type ParsedExcelSkillItem = {
  name: string;
  category: SkillCategory;
  levels: string[];
  rawLine: string;
};

export type ParsedExcelStudentRow = {
  rowNumber: number;
  sNo: string;
  name: string;
  regNumber: string;
  normalizedRegNumber: string;
  mailId: string;
  year: string;
  department: string;
  counts: {
    software: number;
    hardware: number;
    general: number;
    advanced: number;
    beginner: number;
    other: number;
    total: number;
  };
  skills: ParsedExcelSkillItem[];
  rawCells: Record<PSkillExcelHeader, string>;
  discrepancies: string[];
  isValid: boolean;
  validationError: string | null;
};

export type ParsedPSkillWorkbook = {
  sheetName: string;
  headers: string[];
  totalRows: number;
  validRows: number;
  invalidRows: number;
  duplicateRegNumbers: string[];
  discrepancyRowCount: number;
  totalSkillsDetected: number;
  rows: ParsedExcelStudentRow[];
};

const EMPTY_CELL_MARKERS = new Set(["", "—", "–", "-", "nil", "none", "n/a", "na"]);

const CATEGORY_COLUMN_MAP: Array<{
  category: SkillCategory;
  countHeader: PSkillExcelHeader;
  skillsHeader: PSkillExcelHeader;
  countKey: keyof ParsedExcelStudentRow["counts"];
}> = [
  {
    category: "Software Skills",
    countHeader: "SOFTWARE Count",
    skillsHeader: "SOFTWARE Skills",
    countKey: "software",
  },
  {
    category: "Hardware Skills",
    countHeader: "HARDWARE Count",
    skillsHeader: "HARDWARE Skills",
    countKey: "hardware",
  },
  {
    category: "General Skills",
    countHeader: "GENERAL SKILLS Count",
    skillsHeader: "GENERAL SKILLS Skills",
    countKey: "general",
  },
  {
    category: "Advanced Skills",
    countHeader: "ADVANCED Count",
    skillsHeader: "ADVANCED Skills",
    countKey: "advanced",
  },
  {
    category: "Beginner Skills",
    countHeader: "BEGINNER Count",
    skillsHeader: "BEGINNER Skills",
    countKey: "beginner",
  },
  {
    category: "Other Skills",
    countHeader: "OTHER SKILLS Count",
    skillsHeader: "OTHER SKILLS Skills",
    countKey: "other",
  },
];

function cleanCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value).replace(/\r\n/g, "\n").trim();
}

function normalizeHeader(value: unknown): string {
  return cleanCell(value).replace(/\s+/g, " ");
}

function isEmptySkillCell(text: string): boolean {
  return EMPTY_CELL_MARKERS.has(text.trim().toLowerCase());
}

function parseOriginalCount(text: string): { value: number; invalid: boolean } {
  // Handle Excel formatted totals like "23*" by stripping trailing asterisks
  const trimmed = text.replace(/\*+$/g, "").trim();
  if (isEmptySkillCell(trimmed)) return { value: 0, invalid: false };
  const n = Number(trimmed);
  if (!Number.isFinite(n) || n < 0 || !Number.isInteger(n)) {
    return { value: 0, invalid: true };
  }
  return { value: n, invalid: false };
}

/**
 * Parses a single skill line while preserving original skill name, punctuation,
 * spelling, and level string (e.g. `LEVEL 1,2,3`, `LEVEL 1A,1B`, `LEVEL 0,1A,2.0`)
 * without splitting or losing levels.
 */
export function parseSkillLine(
  rawLine: string,
  category: SkillCategory
): ParsedExcelSkillItem | null {
  const trimmed = rawLine.trim();
  if (!trimmed || isEmptySkillCell(trimmed)) return null;

  // Pattern 1: "Skill Name (LEVEL 1,2,3)" or "Skill Name (L1, L2)"
  const parenMatch = trimmed.match(/^(.*?)\s*\(([^)]*(?:level|lvl|l\d)[^)]*)\)\s*$/i);
  if (parenMatch && parenMatch[1].trim()) {
    return {
      name: parenMatch[1].trim(),
      category,
      levels: [parenMatch[2].trim()],
      rawLine: trimmed,
    };
  }

  // Pattern 2: "Skill Name – LEVEL 1,2,3" / "Skill Name - LEVEL 1A,1B" / "Skill Name — LEVEL 1,2.0" / "| LEVEL ..." / ": LEVEL ..."
  const sepMatch = trimmed.match(
    /^(.*?)\s*(?:[-–—|:]\s*)((?:level|lvl)\s*[a-z0-9.,\s&-]+|l\d[a-z0-9.,\s&-]*)\s*$/i
  );
  if (sepMatch && sepMatch[1].trim()) {
    return {
      name: sepMatch[1].trim(),
      category,
      levels: [sepMatch[2].trim()],
      rawLine: trimmed,
    };
  }

  // Pattern 3: Preserve exact line as skill name with no separate level token
  return {
    name: trimmed,
    category,
    levels: [],
    rawLine: trimmed,
  };
}

export function parseMultilineSkillsCell(
  cellText: string,
  category: SkillCategory
): ParsedExcelSkillItem[] {
  if (isEmptySkillCell(cellText)) return [];
  const lines = cellText.split(/\r?\n/);
  const items: ParsedExcelSkillItem[] = [];
  for (const line of lines) {
    const parsed = parseSkillLine(line, category);
    if (parsed) items.push(parsed);
  }
  return items;
}

export function parsePSkillWorkbook(buffer: ArrayBuffer | Uint8Array): ParsedPSkillWorkbook {
  const workbook = XLSX.read(buffer, { type: "array" });

  const matchedSheetName =
    workbook.SheetNames.find((s) => s === PSKILL_SHEET_NAME) ??
    workbook.SheetNames.find((s) => s.trim().toLowerCase() === PSKILL_SHEET_NAME.toLowerCase());

  if (!matchedSheetName) {
    throw new Error(
      `Required sheet "${PSKILL_SHEET_NAME}" was not found. Found sheets: ${workbook.SheetNames.join(", ") || "none"}.`
    );
  }

  const sheet = workbook.Sheets[matchedSheetName];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: "",
    raw: false,
  });

  // Locate header row (must contain "Reg Number" and "Name")
  let headerRowIdx = -1;
  for (let i = 0; i < Math.min(matrix.length, 10); i++) {
    const row = (matrix[i] ?? []).map(normalizeHeader);
    if (row.includes("Reg Number") && row.includes("Name")) {
      headerRowIdx = i;
      break;
    }
  }

  if (headerRowIdx === -1) {
    throw new Error(
      `Could not find the required header row in "${matchedSheetName}". Expected exact columns starting with S.No, Name, Reg Number.`
    );
  }

  const headerRow = (matrix[headerRowIdx] ?? []).map(normalizeHeader);
  const headerIndex = new Map<string, number>();
  headerRow.forEach((h, idx) => {
    if (h && !headerIndex.has(h)) headerIndex.set(h, idx);
  });

  const missingHeaders = PSKILL_EXCEL_HEADERS.filter((h) => !headerIndex.has(h));
  if (missingHeaders.length > 0) {
    throw new Error(
      `Missing required Excel column(s) in "${matchedSheetName}": ${missingHeaders.join(", ")}.`
    );
  }

  const rows: ParsedExcelStudentRow[] = [];
  const regOccurrences = new Map<string, number>();
  let validRows = 0;
  let invalidRows = 0;
  let discrepancyRowCount = 0;
  let totalSkillsDetected = 0;

  for (let r = headerRowIdx + 1; r < matrix.length; r++) {
    const rawArr = matrix[r] ?? [];
    const rawCells = {} as Record<PSkillExcelHeader, string>;
    let anyNonEmpty = false;

    for (const h of PSKILL_EXCEL_HEADERS) {
      const idx = headerIndex.get(h)!;
      const val = cleanCell(rawArr[idx]);
      rawCells[h] = val;
      if (val !== "") anyNonEmpty = true;
    }

    if (!anyNonEmpty) continue;

    const sNo = rawCells["S.No"];
    const name = rawCells["Name"];
    const regNumber = rawCells["Reg Number"];
    const mailId = rawCells["Mail ID"];
    const year = rawCells["Year"];
    const department = rawCells["Department"];

    // Ignore non-student footer/notes/summary rows (e.g. "NOTES / COUNTING RULES:", "• ...", "Total" with empty Reg Number)
    if (!regNumber && !name) continue;
    if (!regNumber && (!sNo || !/^\d+$/.test(sNo))) continue;

    const normalizedRegNumber = regNumber.trim().toUpperCase();
    if (normalizedRegNumber) {
      regOccurrences.set(
        normalizedRegNumber,
        (regOccurrences.get(normalizedRegNumber) ?? 0) + 1
      );
    }

    const counts: ParsedExcelStudentRow["counts"] = {
      software: 0,
      hardware: 0,
      general: 0,
      advanced: 0,
      beginner: 0,
      other: 0,
      total: 0,
    };

    const skills: ParsedExcelSkillItem[] = [];
    const discrepancies: string[] = [];
    let invalidCountField: string | null = null;

    for (const mapping of CATEGORY_COLUMN_MAP) {
      const parsedCount = parseOriginalCount(rawCells[mapping.countHeader]);
      if (parsedCount.invalid && !invalidCountField) {
        invalidCountField = mapping.countHeader;
      }
      counts[mapping.countKey] = parsedCount.value;

      const parsedSkills = parseMultilineSkillsCell(
        rawCells[mapping.skillsHeader],
        mapping.category
      );
      skills.push(...parsedSkills);

      // Sheet counting rule: each listed level counts as 1; a skill without levels counts as 1.
      const parsedLevelCount = parsedSkills.reduce((acc, s) => {
        if (s.levels.length === 0) return acc + 1;
        const tokenCount = s.levels[0]
          .replace(/^(?:level|lvl)\s*/i, "")
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean).length;
        return acc + Math.max(1, tokenCount);
      }, 0);

      if (parsedCount.value !== parsedSkills.length && parsedCount.value !== parsedLevelCount) {
        discrepancies.push(
          `${mapping.countHeader}: sheet=${parsedCount.value}, parsed=${parsedLevelCount}`
        );
      }
    }

    const parsedTotal = parseOriginalCount(rawCells["TOTAL Count"]);
    if (parsedTotal.invalid && !invalidCountField) {
      invalidCountField = "TOTAL Count";
    }
    counts.total = parsedTotal.value;

    const categorySum =
      counts.software +
      counts.hardware +
      counts.general +
      counts.advanced +
      counts.beginner +
      counts.other;

    if (counts.total !== categorySum) {
      discrepancies.push(`TOTAL Count: sheet=${counts.total}, sum=${categorySum}`);
    }

    let validationError: string | null = null;
    if (!regNumber) validationError = "Missing Reg Number";
    else if (!name) validationError = "Missing Name";
    else if (invalidCountField) validationError = `Invalid count in ${invalidCountField}`;

    const isValid = validationError === null;
    if (isValid) {
      validRows++;
      totalSkillsDetected += counts.total;
    } else {
      invalidRows++;
    }

    if (discrepancies.length > 0) discrepancyRowCount++;

    rows.push({
      rowNumber: r + 1,
      sNo,
      name,
      regNumber,
      normalizedRegNumber,
      mailId,
      year,
      department,
      counts,
      skills,
      rawCells,
      discrepancies,
      isValid,
      validationError,
    });
  }

  const duplicateRegNumbers = Array.from(regOccurrences.entries())
    .filter(([, count]) => count > 1)
    .map(([reg]) => reg);

  return {
    sheetName: matchedSheetName,
    headers: headerRow,
    totalRows: rows.length,
    validRows,
    invalidRows,
    duplicateRegNumbers,
    discrepancyRowCount,
    totalSkillsDetected,
    rows,
  };
}
