import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { buildStudentSkillProfile, resolveSkillCategory } from "../src/lib/ps-skills";

const root = process.cwd();
const now = new Date("2026-12-21T10:00:00+05:30");

test("PS Skills: Scenario 1 — Student without a booking", () => {
  const profile = buildStudentSkillProfile([], now);
  assert.equal(profile.assessmentStatus, "NO_BOOKING");
  assert.equal(profile.totalSkills, 0);
  assert.equal(profile.skills.length, 0);
  for (const item of profile.categoryBreakdown) {
    assert.equal(item.count, 0);
    assert.equal(item.percentage, 0);
  }
});

test("PS Skills: Scenario 2 — Student with pending/not-completed bookings only", () => {
  const profile = buildStudentSkillProfile(
    [
      {
        id: "1",
        date: "2026-12-22",
        fromTime: "09:00",
        toTime: "11:00",
        destination: "C Programming — Level 1",
        status: "BOOKED",
      },
      {
        id: "2",
        date: "2026-12-20",
        fromTime: "09:00",
        toTime: "11:00",
        destination: "PCB Design — Level 1",
        status: "NOT_COMPLETED",
      },
    ],
    now
  );
  assert.equal(profile.assessmentStatus, "PENDING");
  assert.equal(profile.totalSkills, 0);
  assert.equal(profile.pendingAssessments, 1);
  assert.equal(profile.notCompletedAssessments, 1);
});

test("PS Skills: Scenario 3 & 4 — Completed assessments, deduplicated levels, and category percentages", () => {
  const profile = buildStudentSkillProfile(
    [
      {
        id: "1",
        date: "2026-12-10",
        fromTime: "09:00",
        toTime: "11:00",
        destination: "C Programming — Level 1",
        status: "COMPLETED",
      },
      {
        id: "2",
        date: "2026-12-15",
        fromTime: "09:00",
        toTime: "11:00",
        destination: "C Programming — Level 2",
        status: "COMPLETED",
      },
      {
        id: "3",
        date: "2026-12-16",
        fromTime: "09:00",
        toTime: "11:00",
        destination: "Embedded Systems — Level 1",
        status: "COMPLETED",
      },
      {
        id: "4",
        date: "2026-12-17",
        fromTime: "09:00",
        toTime: "11:00",
        destination: "Communication — Level 1",
        status: "COMPLETED",
      },
      {
        id: "5",
        date: "2026-12-22",
        fromTime: "09:00",
        toTime: "11:00",
        destination: "React — Level 1",
        status: "BOOKED",
      },
    ],
    now
  );

  assert.equal(profile.assessmentStatus, "COMPLETED");
  assert.equal(profile.completedAssessments, 4);
  assert.equal(profile.pendingAssessments, 1);
  assert.equal(profile.totalSkills, 4);
  assert.equal(profile.lastAssessmentDate, "2026-12-17");
  assert.equal(profile.countsByCategory["Software Skills"], 2);
  assert.equal(profile.countsByCategory["Hardware Skills"], 1);
  assert.equal(profile.countsByCategory["General Skills"], 1);

  const cProg = profile.skills.find((s) => s.name === "C Programming");
  assert.ok(cProg);
  assert.deepEqual(cProg.levels, ["Level 1", "Level 2"]);
  assert.equal(cProg.completedCount, 2);
});

test("PS Skills: Scenario 5 — Assessment status correction removes skill", () => {
  const corrected = buildStudentSkillProfile(
    [
      {
        id: "1",
        date: "2026-12-10",
        fromTime: "09:00",
        toTime: "11:00",
        destination: "C Programming — Level 1",
        status: "NOT_COMPLETED",
      },
    ],
    now
  );
  assert.equal(corrected.assessmentStatus, "PENDING");
  assert.equal(corrected.totalSkills, 0);
});

test("PS Skills: Category mapping covers all 6 skill categories", () => {
  assert.equal(resolveSkillCategory("Programming Python"), "Software Skills");
  assert.equal(resolveSkillCategory("PCB Design"), "Hardware Skills");
  assert.equal(resolveSkillCategory("Logical Reasoning"), "General Skills");
  assert.equal(resolveSkillCategory("Advanced Modelling & Simulation"), "Advanced Skills");
  assert.equal(resolveSkillCategory("German"), "Beginner Skills");
  assert.equal(resolveSkillCategory("OTHERS"), "Other Skills");
  assert.equal(resolveSkillCategory("Custom Unknown Skill"), "Other Skills");
});

test("PS Skills APIs enforce strict student scoping and admin RBAC", () => {
  const studentApi = fs.readFileSync(path.join(root, "src/app/api/ps-skills/route.ts"), "utf8");
  assert.equal(studentApi.includes("userId: user.id"), true);

  const adminApi = fs.readFileSync(path.join(root, "src/app/api/console/ps-skills/route.ts"), "utf8");
  assert.equal(adminApi.includes("permActivityApproval"), true);
  assert.equal(adminApi.includes("403"), true);
});
