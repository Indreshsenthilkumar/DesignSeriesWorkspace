import { revalidateTag } from "next/cache";
import { z } from "zod";

import { audit, handler, ok } from "@/lib/api";
import { ApiError, hashPassword, requireApiUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { can, type PermissionSubject } from "@/lib/permissions";
import { toDayKey } from "@/lib/dates";

const itemSchema = z.object({
  date: z.string().trim().min(1, "Date is required"),
  rollNo: z.string().trim().min(1, "Roll number is required").max(60),
  name: z.string().trim().max(160).optional().default(""),
  email: z.string().trim().max(180).optional().default(""),
  hour: z.coerce.number().int().min(1).max(7),
  reason: z.string().trim().max(400).optional().default("Missed OTP Attendance Log"),
  timestamp: z.string().trim().optional(),
});

const bulkSchema = z.object({
  records: z.array(itemSchema).min(1, "Please provide at least one attendance record."),
});

/**
 * Standardize dates like '2026-10-09', '09-10-2026', '09/10/2026', '2026/10/09' to 'YYYY-MM-DD'.
 */
function normalizeDateStr(raw: string): string | null {
  const clean = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) return clean;
  if (/^\d{4}\/\d{2}\/\d{2}$/.test(clean)) return clean.replace(/\//g, "-");

  const dmyMatch = clean.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmyMatch) {
    const day = dmyMatch[1].padStart(2, "0");
    const month = dmyMatch[2].padStart(2, "0");
    const year = dmyMatch[3];
    return `${year}-${month}-${day}`;
  }

  const parsed = new Date(clean);
  if (!isNaN(parsed.getTime())) {
    return toDayKey(parsed);
  }
  return null;
}

/**
 * Parse optional timestamp like '2026-10-09 19:40:49'.
 */
function parseTimestamp(raw?: string): Date | null {
  if (!raw) return null;
  const parsed = new Date(raw.trim());
  if (!isNaN(parsed.getTime())) return parsed;
  return null;
}

function sanitizeAttendanceError(err: unknown): string {
  const code = (err as { code?: string } | null)?.code;
  if (code === "P2002") return "Duplicate attendance slot conflict.";
  return "Failed to save attendance record.";
}

async function mapInBatches<T, R>(
  items: T[],
  batchSize: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = [];
  for (let i = 0; i < items.length; i += batchSize) {
    const chunk = items.slice(i, i + batchSize);
    results.push(...(await Promise.all(chunk.map(fn))));
  }
  return results;
}

export const POST = handler(async (request: Request) => {
  const admin = await requireApiUser();
  const subject = admin as PermissionSubject;
  const allowed =
    subject.role === "SUPER_ADMIN" ||
    subject.role === "ADMIN" ||
    subject.role === "MENTOR" ||
    subject.role === "STUDENT_ADMIN" ||
    can(subject, "permAttendanceLogs");

  if (!allowed) {
    throw new ApiError(403, "You do not have permission to import attendance logs.");
  }

  const { records } = bulkSchema.parse(await request.json());

  let successCount = 0;
  let createdUsersCount = 0;
  const errors: Array<{ row: number; rollNo: string; date: string; hour: number; error: string }> = [];

  type ValidatedRow = {
    rowNum: number;
    normalizedRoll: string;
    normalizedEmail: string;
    normalizedDate: string;
    hour: number;
    name: string;
    reason: string;
    createdAt: Date;
  };

  const validRows: ValidatedRow[] = [];

  for (let i = 0; i < records.length; i++) {
    const raw = records[i];
    const rowNum = i + 1;
    const normalizedRoll = raw.rollNo.toUpperCase().trim();
    const normalizedEmail = (raw.email || "").toLowerCase().trim();
    const normalizedDate = normalizeDateStr(raw.date);

    if (!normalizedDate) {
      errors.push({
        row: rowNum,
        rollNo: raw.rollNo,
        date: raw.date,
        hour: raw.hour,
        error: `Invalid date format: "${raw.date}". Use YYYY-MM-DD.`,
      });
      continue;
    }

    if (raw.hour < 1 || raw.hour > 7) {
      errors.push({
        row: rowNum,
        rollNo: raw.rollNo,
        date: raw.date,
        hour: raw.hour,
        error: `Hour must be between 1 and 7 (received: ${raw.hour}).`,
      });
      continue;
    }

    validRows.push({
      rowNum,
      normalizedRoll,
      normalizedEmail,
      normalizedDate,
      hour: raw.hour,
      name: raw.name?.trim() || "",
      reason: raw.reason?.trim() || "Missed OTP Attendance Log",
      createdAt: parseTimestamp(raw.timestamp) || new Date(),
    });
  }

  if (validRows.length === 0) {
    await audit(admin.id, "ATTENDANCE_BULK_IMPORT", "Attendance", "imported:0", {
      totalRequested: records.length,
      successCount: 0,
      createdUsersCount: 0,
      errorCount: errors.length,
    });
    return ok({ total: records.length, imported: 0, createdUsers: 0, errors });
  }

  // 1. Resolve all existing users in ONE batch query
  const uniqueRolls = Array.from(new Set(validRows.map((r) => r.normalizedRoll)));
  const uniqueEmails = Array.from(
    new Set(validRows.map((r) => r.normalizedEmail).filter(Boolean))
  );

  type UserLookup = {
    id: string;
    name: string;
    rollNo: string;
    email: string;
    department: string;
    year: string;
  };

  const existingUsers = await prisma.user.findMany({
    where: {
      OR: [
        { rollNo: { in: uniqueRolls } },
        ...(uniqueEmails.length > 0 ? [{ email: { in: uniqueEmails } }] : []),
      ],
    },
    select: { id: true, name: true, rollNo: true, email: true, department: true, year: true },
  });

  const userByKey = new Map<string, UserLookup>();
  for (const u of existingUsers) {
    if (u.rollNo) userByKey.set(u.rollNo.toUpperCase().trim(), u);
    if (u.email) userByKey.set(u.email.toLowerCase().trim(), u);
  }

  // 2. Auto-create missing student profiles cleanly in a batch (no N+1 sequential hashes/creates)
  const missingByRoll = new Map<string, ValidatedRow>();
  for (const row of validRows) {
    const found =
      userByKey.get(row.normalizedRoll) ||
      (row.normalizedEmail ? userByKey.get(row.normalizedEmail) : undefined);
    if (!found && !missingByRoll.has(row.normalizedRoll)) {
      missingByRoll.set(row.normalizedRoll, row);
    }
  }

  if (missingByRoll.size > 0) {
    const missingPayloads = await mapInBatches(Array.from(missingByRoll.values()), 8, async (row) => {
      const defaultPassword = row.normalizedRoll;
      const fallbackEmail =
        row.normalizedEmail || `${row.normalizedRoll.toLowerCase()}@bitsathy.ac.in`;
      return {
        id: fallbackEmail,
        rollNo: row.normalizedRoll,
        email: fallbackEmail,
        name: row.name || row.normalizedRoll,
        department: "",
        year: "",
        role: "STUDENT" as const,
        passwordHash: await hashPassword(defaultPassword),
        mustChangePassword: true,
      };
    });

    for (let i = 0; i < missingPayloads.length; i += 250) {
      const chunk = missingPayloads.slice(i, i + 250);
      const res = await prisma.user.createMany({ data: chunk, skipDuplicates: true });
      createdUsersCount += res.count;
    }

    const newlyFetched = await prisma.user.findMany({
      where: { rollNo: { in: Array.from(missingByRoll.keys()) } },
      select: { id: true, name: true, rollNo: true, email: true, department: true, year: true },
    });
    for (const u of newlyFetched) {
      if (u.rollNo) userByKey.set(u.rollNo.toUpperCase().trim(), u);
      if (u.email) userByKey.set(u.email.toLowerCase().trim(), u);
    }
  }

  // 3. Map rows -> users & deduplicate composite keys (userId, date, hour) preserving last write
  const resolvedList: Array<{ row: ValidatedRow; user: UserLookup }> = [];
  for (const row of validRows) {
    const user =
      userByKey.get(row.normalizedRoll) ||
      (row.normalizedEmail ? userByKey.get(row.normalizedEmail) : undefined);
    if (!user) {
      errors.push({
        row: row.rowNum,
        rollNo: row.normalizedRoll,
        date: row.normalizedDate,
        hour: row.hour,
        error: "Could not resolve or create student profile for attendance.",
      });
      continue;
    }
    resolvedList.push({ row, user });
  }

  const dedupedByKey = new Map<string, { row: ValidatedRow; user: UserLookup }>();
  for (const item of resolvedList) {
    const key = `${item.user.id}__${item.row.normalizedDate}__${item.row.hour}`;
    dedupedByKey.set(key, item);
  }
  const uniqueItems = Array.from(dedupedByKey.values());
  const duplicateOverwriteCount = resolvedList.length - uniqueItems.length;

  // 4. Pre-fetch existing Attendance slots in ONE query & split into createMany + parallel updates
  const targetUserIds = Array.from(new Set(uniqueItems.map((it) => it.user.id)));
  const targetDates = Array.from(new Set(uniqueItems.map((it) => it.row.normalizedDate)));

  const existingAttendance = await prisma.attendance.findMany({
    where: {
      userId: { in: targetUserIds },
      date: { in: targetDates },
    },
    select: { id: true, userId: true, date: true, hour: true },
  });

  const existingAttIdByKey = new Map<string, string>();
  for (const ea of existingAttendance) {
    existingAttIdByKey.set(`${ea.userId}__${ea.date}__${ea.hour}`, ea.id);
  }

  const toCreate: typeof uniqueItems = [];
  const toUpdate: Array<{ id: string; item: (typeof uniqueItems)[number] }> = [];
  for (const item of uniqueItems) {
    const key = `${item.user.id}__${item.row.normalizedDate}__${item.row.hour}`;
    const existingId = existingAttIdByKey.get(key);
    if (existingId) {
      toUpdate.push({ id: existingId, item });
    } else {
      toCreate.push(item);
    }
  }

  if (toCreate.length > 0) {
    for (let i = 0; i < toCreate.length; i += 250) {
      const chunk = toCreate.slice(i, i + 250);
      try {
        const res = await prisma.attendance.createMany({
          data: chunk.map(({ row, user }) => ({
            userId: user.id,
            rollNo: user.rollNo || row.normalizedRoll,
            name: user.name || row.name || "",
            email: user.email || row.normalizedEmail || "",
            department: user.department || "",
            year: user.year || "",
            date: row.normalizedDate,
            hour: row.hour,
            reason: row.reason,
            status: "PRESENT",
            source: "ADMIN_BULK",
            markedBy: admin.id,
            createdAt: row.createdAt,
          })),
          skipDuplicates: true,
        });
        successCount += res.count;
      } catch {
        for (const { row, user } of chunk) {
          try {
            await prisma.attendance.upsert({
              where: {
                userId_date_hour: { userId: user.id, date: row.normalizedDate, hour: row.hour },
              },
              update: {
                reason: row.reason,
                status: "PRESENT",
                source: "ADMIN_BULK",
                markedBy: admin.id,
                createdAt: row.createdAt,
              },
              create: {
                userId: user.id,
                rollNo: user.rollNo || row.normalizedRoll,
                name: user.name || row.name || "",
                email: user.email || row.normalizedEmail || "",
                department: user.department || "",
                year: user.year || "",
                date: row.normalizedDate,
                hour: row.hour,
                reason: row.reason,
                status: "PRESENT",
                source: "ADMIN_BULK",
                markedBy: admin.id,
                createdAt: row.createdAt,
              },
            });
            successCount++;
          } catch (rowErr) {
            errors.push({
              row: row.rowNum,
              rollNo: row.normalizedRoll,
              date: row.normalizedDate,
              hour: row.hour,
              error: sanitizeAttendanceError(rowErr),
            });
          }
        }
      }
    }
  }

  if (toUpdate.length > 0) {
    await mapInBatches(toUpdate, 12, async ({ id, item: { row } }) => {
      try {
        await prisma.attendance.update({
          where: { id },
          data: {
            reason: row.reason,
            status: "PRESENT",
            source: "ADMIN_BULK",
            markedBy: admin.id,
            createdAt: row.createdAt,
          },
        });
        successCount++;
      } catch (rowErr) {
        errors.push({
          row: row.rowNum,
          rollNo: row.normalizedRoll,
          date: row.normalizedDate,
          hour: row.hour,
          error: sanitizeAttendanceError(rowErr),
        });
      }
    });
  }

  successCount += duplicateOverwriteCount;

  await audit(admin.id, "ATTENDANCE_BULK_IMPORT", "Attendance", `imported:${successCount}`, {
    totalRequested: records.length,
    successCount,
    createdUsersCount,
    errorCount: errors.length,
  });

  if (createdUsersCount > 0) {
    revalidateTag("roster-options", { expire: 0 });
  }

  return ok({
    total: records.length,
    imported: successCount,
    createdUsers: createdUsersCount,
    errors,
  });
});
