import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import * as XLSX from "xlsx";

import {
  PSKILL_EXCEL_HEADERS,
  PSKILL_SHEET_NAME,
  parsePSkillWorkbook,
} from "../src/lib/ps-skill-excel";
import { buildStudentSkillProfile } from "../src/lib/ps-skills";

const root = process.cwd();

function buildWorkbookBuffer(
  rows: Array<Record<string, unknown>>,
  sheetName: string = PSKILL_SHEET_NAME
): Uint8Array {
  const aoa: unknown[][] = [Array.from(PSKILL_EXCEL_HEADERS)];
  for (const r of rows) {
    aoa.push(PSKILL_EXCEL_HEADERS.map((h) => r[h] ?? ""));
  }
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName);
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Uint8Array;
}

test("parsePSkillWorkbook reads ALL STUDENTS with exact 19 columns, multiline skills, and LEVEL 1,2,3", () => {
  const buf = buildWorkbookBuffer([
    {
      "S.No": 1,
      Name: "AARAV K",
      "Reg Number": "7376242IT101",
      "Mail ID": "aarav@bitsathy.ac.in",
      Year: "2024 - 2028",
      Department: "IT",
      "SOFTWARE Count": 2,
      "SOFTWARE Skills": "C Programming (LEVEL 1,2,3)\nData Structure - LEVEL 1, 2",
      "HARDWARE Count": 1,
      "HARDWARE Skills": "PCB Design",
      "GENERAL SKILLS Count": 1,
      "GENERAL SKILLS Skills": "Communication (LEVEL 1)",
      "ADVANCED Count": 0,
      "ADVANCED Skills": "—",
      "BEGINNER Count": 0,
      "BEGINNER Skills": "—",
      "OTHER SKILLS Count": 0,
      "OTHER SKILLS Skills": "",
      "TOTAL Count": 4,
    },
    // Non-student footer summary row should be ignored
    {
      "S.No": "Total",
      Name: "",
      "Reg Number": "",
      "TOTAL Count": 4,
    },
  ]);

  const parsed = parsePSkillWorkbook(buf);
  assert.equal(parsed.sheetName, PSKILL_SHEET_NAME);
  assert.equal(parsed.totalRows, 1);
  assert.equal(parsed.validRows, 1);
  assert.equal(parsed.discrepancyRowCount, 0);
  assert.equal(parsed.totalSkillsDetected, 4);

  const row = parsed.rows[0];
  assert.equal(row.regNumber, "7376242IT101");
  assert.equal(row.counts.software, 2);
  assert.equal(row.counts.hardware, 1);
  assert.equal(row.counts.general, 1);
  assert.equal(row.counts.total, 4);

  const cProg = row.skills.find((s) => s.name === "C Programming");
  assert.ok(cProg);
  assert.deepEqual(cProg.levels, ["LEVEL 1,2,3"]);
  assert.equal(cProg.category, "Software Skills");

  const ds = row.skills.find((s) => s.name === "Data Structure");
  assert.ok(ds);
  assert.deepEqual(ds.levels, ["LEVEL 1, 2"]);
});

test("parsePSkillWorkbook preserves original counts and reports discrepancies without overwriting", () => {
  const buf = buildWorkbookBuffer([
    {
      "S.No": 1,
      Name: "PRIYA S",
      "Reg Number": "7376242CS102",
      "SOFTWARE Count": 3,
      "SOFTWARE Skills": "Python\nReact",
      "TOTAL Count": 3,
    },
  ]);

  const parsed = parsePSkillWorkbook(buf);
  assert.equal(parsed.discrepancyRowCount, 1);
  assert.equal(parsed.rows[0].counts.software, 3); // original preserved
  assert.equal(parsed.rows[0].skills.length, 2);
  assert.equal(parsed.rows[0].discrepancies.length, 1);
});

test("parsePSkillWorkbook detects duplicate register numbers and missing sheet/headers", () => {
  const dupBuf = buildWorkbookBuffer([
    { "S.No": 1, Name: "A", "Reg Number": "7376242IT101", "TOTAL Count": 0 },
    { "S.No": 2, Name: "B", "Reg Number": "7376242it101", "TOTAL Count": 0 },
  ]);
  const dupParsed = parsePSkillWorkbook(dupBuf);
  assert.deepEqual(dupParsed.duplicateRegNumbers, ["7376242IT101"]);

  const wrongSheet = buildWorkbookBuffer([], "Sheet1");
  assert.throws(() => parsePSkillWorkbook(wrongSheet), /ALL STUDENTS/);
});

test("buildStudentSkillProfile uses imported Excel profile faithfully when present", () => {
  const profile = buildStudentSkillProfile([], new Date(), {
    softwareCount: 2,
    hardwareCount: 1,
    generalCount: 1,
    advancedCount: 0,
    beginnerCount: 0,
    otherCount: 0,
    totalCount: 4,
    skillsJson: JSON.stringify([
      { name: "C Programming", category: "Software Skills", levels: ["LEVEL 1,2,3"] },
      { name: "React", category: "Software Skills", levels: ["LEVEL 1"] },
      { name: "PCB Design", category: "Hardware Skills", levels: [] },
      { name: "Communication", category: "General Skills", levels: ["LEVEL 1"] },
    ]),
    importedAt: "2026-12-21T09:00:00.000Z",
  });

  assert.equal(profile.source, "EXCEL_IMPORT");
  assert.equal(profile.assessmentStatus, "COMPLETED");
  assert.equal(profile.totalSkills, 4);
  assert.equal(profile.countsByCategory["Software Skills"], 2);
  assert.equal(profile.skills[0].levels[0], "LEVEL 1,2,3");
});

test("Import API enforces RBAC, overwrite confirmation, and audit logging", () => {
  const route = fs.readFileSync(
    path.join(root, "src/app/api/console/ps-skills/import/route.ts"),
    "utf8"
  );
  assert.equal(route.includes("permActivityApproval"), true);
  assert.equal(route.includes("confirmOverwrite"), true);
  assert.equal(route.includes("PSKILL_EXCEL_IMPORT"), true);
});

test("parsePSkillWorkbook handles newline headers, en-dash levels, 23* totals, and NOTES footer rows", () => {
  const newlineHeaders = PSKILL_EXCEL_HEADERS.map((h) =>
    h.replace(/ (Count|Skills)$/, "\n$1")
  );
  const aoa: unknown[][] = [
    newlineHeaders,
    [
      1,
      "YOGAVARSHINI SK",
      "7376242IT349",
      "yogavarshinisk.it24@bitsathy.ac.in",
      "2024 - 2028",
      "Information Technology",
      "9",
      "C PROGRAMMING – LEVEL 1,2,3\nPROGRAMMING PYTHON – LEVEL 1\nPROGRAMMING JAVA – LEVEL 1\nPROGRAMMING C++ – LEVEL 1\nHTML / CSS – LEVEL 1\nUI UX – LEVEL 1,2",
      "4",
      "PROTOTYPE - GURUGULAM ASSESSMENT – LEVEL 1\nWELDING - GURUGULAM ASSESSMENT – LEVEL 1\nSYSTEM ADMINISTRATION – LEVEL 1,2",
      "7",
      "COMMUNICATION – LEVEL 1A\nPHYSICAL FITNESS – LEVEL 1\nALGEBRA – LEVEL 1\nAUTONOMY AFFAIRS - REGULATIONS\nIPR - PATENT SEARCH – LEVEL 1,2\nPHYSICAL FITNESS - YOGA – LEVEL 1",
      "1",
      "VERSION CONTROL - GIT, GITHUB – LEVEL 1",
      "2",
      "DATA STRUCTURE - CORE CONCEPTS (PS-CSE) – LEVEL 1\nDBMS - CORE CONCEPT (PS-CSE) – LEVEL 1",
      "0",
      "—",
      "23*",
    ],
    ["", "NOTES / COUNTING RULES:", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", ""],
    ["", "• COUNT = number of levels listed", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", ""],
  ];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, PSKILL_SHEET_NAME);
  const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Uint8Array;

  const parsed = parsePSkillWorkbook(buf);
  assert.equal(parsed.totalRows, 1);
  assert.equal(parsed.validRows, 1);
  assert.equal(parsed.discrepancyRowCount, 0);
  assert.equal(parsed.rows[0].counts.total, 23);
  assert.equal(parsed.rows[0].skills[0].name, "C PROGRAMMING");
  assert.deepEqual(parsed.rows[0].skills[0].levels, ["LEVEL 1,2,3"]);
});

test("buildStudentSkillProfile merges completed PS Slots into imported Excel categories", () => {
  const profile = buildStudentSkillProfile(
    [
      {
        id: "slot-new-1",
        date: "2026-12-23",
        fromTime: "09:00",
        toTime: "11:00",
        destination: "Materials and Manufacturing — Level 2C",
        status: "COMPLETED",
        remark: "Completed",
      },
      {
        id: "slot-existing-1",
        date: "2026-12-24",
        fromTime: "09:00",
        toTime: "11:00",
        destination: "C Programming — Level 3J",
        status: "COMPLETED",
        remark: "Completed",
      },
    ],
    new Date("2026-12-24T12:00:00+05:30"),
    {
      softwareCount: 1,
      hardwareCount: 0,
      generalCount: 0,
      advancedCount: 0,
      beginnerCount: 0,
      otherCount: 0,
      totalCount: 1,
      skillsJson: JSON.stringify([
        { name: "C Programming", category: "Software Skills", levels: ["LEVEL 1,2,3"] },
      ]),
      importedAt: "2026-12-21T09:00:00.000Z",
    }
  );

  assert.equal(profile.totalSkills, 3);
  assert.equal(profile.countsByCategory["Beginner Skills"], 1);
  assert.equal(profile.countsByCategory["Software Skills"], 2);
  const cProg = profile.skills.find((s) => s.name === "C Programming");
  assert.deepEqual(cProg?.levels, ["LEVEL 1,2,3", "Level 3J"]);
  const mat = profile.skills.find((s) => s.name === "Materials and Manufacturing");
  assert.equal(mat?.category, "Beginner Skills");
  assert.deepEqual(mat?.levels, ["Level 2C"]);
});

test("PS_LEVEL_OPTIONS includes Level 0-10, 1A-1M, 2A-2J, and 3A-3J", async () => {
  const { PS_LEVEL_OPTIONS } = await import("../src/lib/ps-slot");
  assert.equal(PS_LEVEL_OPTIONS.includes("Level 0"), true);
  assert.equal(PS_LEVEL_OPTIONS.includes("Level 10"), true);
  assert.equal(PS_LEVEL_OPTIONS.includes("Level 1A"), true);
  assert.equal(PS_LEVEL_OPTIONS.includes("Level 1M"), true);
  assert.equal(PS_LEVEL_OPTIONS.includes("Level 1N"), false);
  assert.equal(PS_LEVEL_OPTIONS.includes("Level 2A"), true);
  assert.equal(PS_LEVEL_OPTIONS.includes("Level 2J"), true);
  assert.equal(PS_LEVEL_OPTIONS.includes("Level 2K"), false);
  assert.equal(PS_LEVEL_OPTIONS.includes("Level 3A"), true);
  assert.equal(PS_LEVEL_OPTIONS.includes("Level 3J"), true);
  assert.equal(PS_LEVEL_OPTIONS.includes("Level 3K"), false);
  assert.equal(PS_LEVEL_OPTIONS.length, 44);
});
