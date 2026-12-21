import crypto from "node:crypto";
import { audit, fail, handler, ok } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { can, type PermissionSubject } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { parsePSkillWorkbook } from "@/lib/ps-skill-excel";

function isAuthorized(actor: PermissionSubject): boolean {
  return (
    can(actor, "permActivityApproval") ||
    actor.role === "ADMIN" ||
    actor.role === "SUPER_ADMIN"
  );
}

function isMissingTableError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes("does not exist") || msg.includes("P2021");
}

export const GET = handler(async () => {
  const actor = await requireApiUser();
  if (!isAuthorized(actor as PermissionSubject)) {
    return fail("You do not have permission to view P-Skill import history.", 403);
  }

  if (!prisma.pSkillImportBatch) {
    return ok({ batches: [], migrationPending: true });
  }
  try {
    const batches = await prisma.pSkillImportBatch.findMany({
      orderBy: { createdAt: "desc" },
      take: 25,
      select: {
        id: true,
        fileName: true,
        sheetName: true,
        totalRows: true,
        matchedRows: true,
        unmatchedRows: true,
        createdProfiles: true,
        updatedProfiles: true,
        totalSkillsImported: true,
        discrepancyCount: true,
        createdAt: true,
        importedBy: { select: { name: true, rollNo: true } },
      },
    });

    return ok({
      batches: batches.map((b) => ({
        ...b,
        createdAt: b.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    if (isMissingTableError(err)) {
      return ok({ batches: [], migrationPending: true });
    }
    throw err;
  }
});

export const POST = handler(async (request: Request) => {
  const actor = await requireApiUser();
  if (!isAuthorized(actor as PermissionSubject)) {
    return fail("You do not have permission to import P-Skill workbooks.", 403);
  }

  const formData = await request.formData();
  const file = formData.get("file");
  const mode = String(formData.get("mode") ?? "preview").toLowerCase();
  const confirmOverwrite = String(formData.get("confirmOverwrite") ?? "false") === "true";

  if (!(file instanceof File)) {
    return fail("Please upload an Excel workbook (.xlsx or .xls).", 400);
  }

  const fileName = file.name || "pskill-upload.xlsx";
  if (!/\.(xlsx|xls)$/i.test(fileName)) {
    return fail("Only Excel files (.xlsx, .xls) are supported.", 400);
  }
  if (file.size === 0) {
    return fail("The uploaded file is empty.", 400);
  }
  if (file.size > 10 * 1024 * 1024) {
    return fail("Workbook exceeds the 10 MB size limit.", 400);
  }

  const arrayBuffer = await file.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  const fileHash = crypto.createHash("sha256").update(buffer).digest("hex");

  let parsed;
  try {
    parsed = parsePSkillWorkbook(new Uint8Array(buffer));
  } catch (err) {
    return fail(err instanceof Error ? err.message : "Could not parse Excel workbook.", 422);
  }

  const users = await prisma.user.findMany({
    where: { systemStatus: "ACTIVE" },
    select: {
      id: true,
      name: true,
      rollNo: true,
      email: true,
      department: true,
      year: true,
    },
  });

  const userByReg = new Map<string, (typeof users)[number]>();
  for (const u of users) {
    const key = u.rollNo.trim().toUpperCase();
    if (key && !userByReg.has(key)) userByReg.set(key, u);
  }

  let existingProfiles: Array<{
    userId: string;
    totalCount: number;
    softwareCount: number;
    hardwareCount: number;
    generalCount: number;
    advancedCount: number;
    beginnerCount: number;
    otherCount: number;
    skillsJson: string;
  }> = [];
  let duplicateFile = false;

  if (!prisma.studentPSkillProfile || !prisma.pSkillImportBatch) {
    return fail(
      "P-Skill import database tables are not ready yet. Restart the dev server or apply the pending migration.",
      503
    );
  }
  try {
    const [profiles, existingBatch] = await Promise.all([
      prisma.studentPSkillProfile.findMany({
        select: {
          userId: true,
          totalCount: true,
          softwareCount: true,
          hardwareCount: true,
          generalCount: true,
          advancedCount: true,
          beginnerCount: true,
          otherCount: true,
          skillsJson: true,
        },
      }),
      prisma.pSkillImportBatch.findFirst({
        where: { fileHash },
        select: { id: true, fileName: true, createdAt: true },
      }),
    ]);
    existingProfiles = profiles;
    duplicateFile = Boolean(existingBatch);
  } catch (err) {
    if (isMissingTableError(err)) {
      return fail(
        "P-Skill import database tables are not migrated yet. Apply the pending migration before importing.",
        503
      );
    }
    throw err;
  }

  const existingByUserId = new Map(existingProfiles.map((p) => [p.userId, p]));
  const duplicateRegSet = new Set(parsed.duplicateRegNumbers);

  let matchedCount = 0;
  let unmatchedCount = 0;
  let newCount = 0;
  let updatedCount = 0;
  let unchangedCount = 0;

  const previewRows = parsed.rows.map((row) => {
    const matchedUser = row.normalizedRegNumber
      ? userByReg.get(row.normalizedRegNumber) ?? null
      : null;
    const isDuplicateInFile = duplicateRegSet.has(row.normalizedRegNumber);

    let status: "NEW" | "UPDATED" | "UNCHANGED" | "UNMATCHED" | "INVALID" | "DUPLICATE" = "NEW";
    let diffSummary = "";

    if (!row.isValid) {
      status = "INVALID";
    } else if (isDuplicateInFile) {
      status = "DUPLICATE";
    } else if (!matchedUser) {
      status = "UNMATCHED";
      unmatchedCount++;
    } else {
      matchedCount++;
      const existing = existingByUserId.get(matchedUser.id);
      const nextSkillsJson = JSON.stringify(row.skills);

      if (!existing) {
        status = "NEW";
        newCount++;
      } else {
        const changed =
          existing.totalCount !== row.counts.total ||
          existing.softwareCount !== row.counts.software ||
          existing.hardwareCount !== row.counts.hardware ||
          existing.generalCount !== row.counts.general ||
          existing.advancedCount !== row.counts.advanced ||
          existing.beginnerCount !== row.counts.beginner ||
          existing.otherCount !== row.counts.other ||
          existing.skillsJson !== nextSkillsJson;

        if (changed) {
          status = "UPDATED";
          updatedCount++;
          diffSummary = `Total: ${existing.totalCount} → ${row.counts.total}`;
        } else {
          status = "UNCHANGED";
          unchangedCount++;
        }
      }
    }

    return {
      rowNumber: row.rowNumber,
      sNo: row.sNo,
      name: row.name,
      regNumber: row.regNumber,
      mailId: row.mailId,
      year: row.year,
      department: row.department,
      counts: row.counts,
      skillsCountParsed: row.skills.length,
      discrepancies: row.discrepancies,
      validationError: row.validationError,
      status,
      diffSummary,
      matchedUserId: matchedUser?.id ?? null,
      matchedUserName: matchedUser?.name ?? null,
      rawCells: row.rawCells,
    };
  });

  const requiresConfirmation = updatedCount > 0 || duplicateFile;

  if (mode === "preview") {
    return ok({
      sheetName: parsed.sheetName,
      fileName,
      fileHash,
      duplicateFile,
      requiresConfirmation,
      summary: {
        totalRows: parsed.totalRows,
        validRows: parsed.validRows,
        invalidRows: parsed.invalidRows,
        matchedStudents: matchedCount,
        unmatchedStudents: unmatchedCount,
        duplicateRegNumbers: parsed.duplicateRegNumbers,
        discrepancyRowCount: parsed.discrepancyRowCount,
        totalSkillsDetected: parsed.totalSkillsDetected,
        newProfiles: newCount,
        updatedProfiles: updatedCount,
        unchangedProfiles: unchangedCount,
      },
      rows: previewRows,
    });
  }

  // Commit mode
  if (matchedCount === 0) {
    return fail("No matched valid student records found to import.", 422);
  }
  if (requiresConfirmation && !confirmOverwrite) {
    return fail(
      "Existing student records or a duplicate workbook were detected. Please confirm overwrite to proceed.",
      409
    );
  }

  const importableRows = parsed.rows.filter(
    (r) =>
      r.isValid &&
      !duplicateRegSet.has(r.normalizedRegNumber) &&
      userByReg.has(r.normalizedRegNumber)
  );

  const result = await prisma.$transaction(async (tx) => {
    const batch = await tx.pSkillImportBatch.create({
      data: {
        fileName,
        fileHash,
        sheetName: parsed.sheetName,
        importedById: actor.id,
        totalRows: parsed.totalRows,
        matchedRows: matchedCount,
        unmatchedRows: unmatchedCount,
        createdProfiles: newCount,
        updatedProfiles: updatedCount,
        totalSkillsImported: importableRows.reduce((acc, r) => acc + r.counts.total, 0),
        discrepancyCount: parsed.discrepancyRowCount,
        summaryJson: JSON.stringify({
          duplicateRegNumbers: parsed.duplicateRegNumbers,
          unmatchedRegNumbers: previewRows
            .filter((p) => p.status === "UNMATCHED")
            .map((p) => p.regNumber),
        }),
      },
    });

    for (const row of importableRows) {
      const matchedUser = userByReg.get(row.normalizedRegNumber)!;
      const skillsJson = JSON.stringify(row.skills);
      const rawRowJson = JSON.stringify(row.rawCells);
      const discrepancyNote = row.discrepancies.join("; ");

      await tx.studentPSkillProfile.upsert({
        where: { userId: matchedUser.id },
        create: {
          userId: matchedUser.id,
          importBatchId: batch.id,
          regNumber: row.regNumber,
          studentName: row.name,
          mailId: row.mailId,
          year: row.year,
          department: row.department,
          softwareCount: row.counts.software,
          hardwareCount: row.counts.hardware,
          generalCount: row.counts.general,
          advancedCount: row.counts.advanced,
          beginnerCount: row.counts.beginner,
          otherCount: row.counts.other,
          totalCount: row.counts.total,
          skillsJson,
          rawRowJson,
          hasDiscrepancy: row.discrepancies.length > 0,
          discrepancyNote,
        },
        update: {
          importBatchId: batch.id,
          regNumber: row.regNumber,
          studentName: row.name,
          mailId: row.mailId,
          year: row.year,
          department: row.department,
          softwareCount: row.counts.software,
          hardwareCount: row.counts.hardware,
          generalCount: row.counts.general,
          advancedCount: row.counts.advanced,
          beginnerCount: row.counts.beginner,
          otherCount: row.counts.other,
          totalCount: row.counts.total,
          skillsJson,
          rawRowJson,
          hasDiscrepancy: row.discrepancies.length > 0,
          discrepancyNote,
          importedAt: new Date(),
        },
      });
    }

    return batch;
  });

  await audit(actor.id, "PSKILL_EXCEL_IMPORT", "PSkillImportBatch", result.id, {
    fileName,
    matchedRows: matchedCount,
    createdProfiles: newCount,
    updatedProfiles: updatedCount,
    totalSkillsImported: result.totalSkillsImported,
  });

  return ok({
    batchId: result.id,
    createdProfiles: newCount,
    updatedProfiles: updatedCount,
    unchangedProfiles: unchangedCount,
    unmatchedCount,
    totalSkillsImported: result.totalSkillsImported,
  });
});
