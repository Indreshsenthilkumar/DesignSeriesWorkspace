import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  BULK_IMPORT_HEADERS,
  buildBulkExportRowForUser,
  normalizeScholarMode,
  parseSheetRowToUser,
} from "../src/lib/bulk-import-schema";
import { PERMISSIONS, type Permission } from "../src/lib/constants";

describe("Scholar Mode parsing, bulk import, and export", () => {
  it("normalizes DAY SCHOLAR and HOSTELLER values and leaves unknown/blank empty", () => {
    assert.equal(normalizeScholarMode("DAY SCHOLAR"), "DAY SCHOLAR");
    assert.equal(normalizeScholarMode("day  scholar"), "DAY SCHOLAR");
    assert.equal(normalizeScholarMode("HOSTELLER"), "HOSTELLER");
    assert.equal(normalizeScholarMode("hosteler"), "HOSTELLER");
    assert.equal(normalizeScholarMode(""), "");
    assert.equal(normalizeScholarMode("—"), "");
  });

  it("parses the scholar data CSV format (MAIL ID, REG NUMBER, YEAR, SCHOLAR MODE, GENDER) without requiring Role or Name", () => {
    const parsed = parseSheetRowToUser({
      "MAIL ID": "baranisriv.cs24@bitsathy.ac.in",
      "REG NUMBER": "7376241CS140",
      YEAR: "2024 - 2028",
      "SCHOLAR MODE": "DAY SCHOLAR",
      GENDER: "Female",
    });

    assert.ok(parsed, "Row should be parsed");
    assert.equal(parsed.email, "baranisriv.cs24@bitsathy.ac.in");
    assert.equal(parsed.rollNo, "7376241CS140");
    assert.equal(parsed.year, "2024 - 2028");
    assert.equal(parsed.scholarMode, "DAY SCHOLAR");
    assert.equal(parsed.gender, "Female");
    assert.equal(parsed.hasExplicitRole, false);
  });

  it("includes Scholar Mode in bulk import headers and bulk export rows", () => {
    const idx = BULK_IMPORT_HEADERS.indexOf("Scholar Mode");
    assert.ok(idx >= 0, "Scholar Mode should be in BULK_IMPORT_HEADERS");

    const perms = Object.fromEntries(PERMISSIONS.map((p) => [p, false])) as Record<Permission, boolean>;
    const row = buildBulkExportRowForUser({
      role: "STUDENT",
      name: "Indresh S",
      rollNo: "7376242IT181",
      email: "indreshs.it24@bitsathy.ac.in",
      department: "IT",
      year: "2024 - 2028",
      mentorName: "Mentor",
      gender: "Male",
      scholarMode: "HOSTELLER",
      domain: "Full Stack",
      mobile: "9999999999",
      linkedin: "",
      github: "",
      systemStatus: "ACTIVE",
      permissions: perms,
    });

    assert.equal(row[idx], "HOSTELLER");
  });
});
