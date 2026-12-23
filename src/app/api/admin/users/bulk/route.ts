import { revalidateTag } from "next/cache";
import { z } from "zod";

import { audit, handler, ok } from "@/lib/api";
import { ApiError, hashPassword, requireApiUser } from "@/lib/auth";
import { defaultConsolePermsForRole, normalizeBulkRole, normalizeScholarMode } from "@/lib/bulk-import-schema";
import { PERMISSIONS, type Permission } from "@/lib/constants";
import { prisma } from "@/lib/prisma";
import { can, canManageAccountRole, isAdminLike, type PermissionSubject } from "@/lib/permissions";

const permSchemaFields = Object.fromEntries(
  PERMISSIONS.map((p) => [p, z.boolean().optional()])
) as Record<Permission, z.ZodOptional<z.ZodBoolean>>;

const itemSchema = z.object({
  name: z.string().trim().max(160).default(""),
  rollNo: z.string().trim().min(1, "Roll number / Faculty ID is required").max(60),
  email: z.string().trim().email("Invalid email address").max(180),
  department: z.string().trim().max(180).default(""),
  year: z.string().trim().max(120).default(""),
  mobile: z.string().trim().max(40).default(""),
  domain: z.string().trim().max(160).default("Data not Feeded"),
  mentorName: z.string().trim().max(160).default(""),
  gender: z.string().trim().max(40).default(""),
  scholarMode: z.string().trim().max(40).default(""),
  legend: z.string().trim().max(40).default(""),
  designation: z.string().trim().max(160).default(""),
  linkedin: z.string().trim().max(400).default(""),
  github: z.string().trim().max(400).default(""),
  role: z.string().trim().default("STUDENT"),
  password: z.string().trim().optional(),
  systemStatus: z.enum(["ACTIVE", "SUSPENDED"]).optional(),
  rewardPointsEnabled: z.boolean().optional(),
  portalNavDisabled: z.string().max(600).optional(),
  hasExplicitRole: z.boolean().optional(),
  hasExplicitConsolePerms: z.boolean().optional(),
  hasExplicitPortalNav: z.boolean().optional(),
  ...permSchemaFields,
});

const bulkSchema = z.object({
  users: z.array(itemSchema).min(1, "Please provide at least one user to import."),
});

function sanitizeBulkUserError(err: unknown): string {
  const code = (err as { code?: string } | null)?.code;
  if (code === "P2002") return "Duplicate email or registration number conflict.";
  if (code === "P2025") return "Target account no longer exists.";
  return "Failed to process record.";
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
    can(subject, "permUserManagement");

  if (!allowed) {
    throw new ApiError(403, "You do not have permission to import users.");
  }

  const { users } = bulkSchema.parse(await request.json());

  const errors: Array<{ row: number; email: string; rollNo: string; error: string }> = [];

  // 1. Pre-fetch all potentially matching users in one SQL query
  const allEmails = Array.from(new Set(users.map((u) => u.email.toLowerCase().trim())));
  const allRollNos = Array.from(new Set(users.map((u) => u.rollNo.toUpperCase().trim())));

  const existingList = await prisma.user.findMany({
    where: {
      OR: [{ email: { in: allEmails } }, { rollNo: { in: allRollNos } }],
    },
    select: {
      id: true,
      name: true,
      email: true,
      rollNo: true,
      role: true,
      department: true,
      year: true,
      mobile: true,
      domain: true,
      mentorName: true,
      gender: true,
      scholarMode: true,
      legend: true,
      designation: true,
      linkedin: true,
      github: true,
    },
  });

  const existingByEmail = new Map<string, (typeof existingList)[number]>();
  const existingByRoll = new Map<string, (typeof existingList)[number]>();
  for (const ex of existingList) {
    existingByEmail.set(ex.email.toLowerCase().trim(), ex);
    existingByRoll.set(ex.rollNo.toUpperCase().trim(), ex);
  }

  type NormalizedRow = {
    rowNum: number;
    raw: z.infer<typeof itemSchema>;
    normalizedEmail: string;
    normalizedRollNo: string;
    targetRole: ReturnType<typeof normalizeBulkRole>;
    roleDefaults: ReturnType<typeof defaultConsolePermsForRole>;
    existingId: string | null;
    existingSnapshot: (typeof existingList)[number] | null;
  };

  const toCreate: NormalizedRow[] = [];
  const toUpdate: NormalizedRow[] = [];
  const pendingCreateEmails = new Set<string>();
  const pendingCreateRolls = new Set<string>();

  for (let i = 0; i < users.length; i++) {
    const raw = users[i];
    const rowNum = i + 1;
    const normalizedEmail = raw.email.toLowerCase().trim();
    const normalizedRollNo = raw.rollNo.toUpperCase().trim();
    const targetRole = normalizeBulkRole(raw.role);
    const roleDefaults = defaultConsolePermsForRole(targetRole);

    if (!canManageAccountRole(subject.role, targetRole)) {
      errors.push({
        row: rowNum,
        email: normalizedEmail,
        rollNo: normalizedRollNo,
        error: `You do not have permission to assign the ${targetRole} role.`,
      });
      continue;
    }
    if (raw.permAdminDatabase === true && !isAdminLike(subject)) {
      errors.push({
        row: rowNum,
        email: normalizedEmail,
        rollNo: normalizedRollNo,
        error: "Only an Admin, Student+ Admin, or Super Admin can grant Database permission.",
      });
      continue;
    }

    const existing =
      existingByEmail.get(normalizedEmail) ?? existingByRoll.get(normalizedRollNo) ?? null;

    if (existing) {
      if (!canManageAccountRole(subject.role, existing.role)) {
        errors.push({
          row: rowNum,
          email: normalizedEmail,
          rollNo: normalizedRollNo,
          error: `You do not have permission to modify ${existing.role} accounts.`,
        });
        continue;
      }
      toUpdate.push({
        rowNum,
        raw,
        normalizedEmail,
        normalizedRollNo,
        targetRole,
        roleDefaults,
        existingId: existing.id,
        existingSnapshot: existing,
      });
    } else if (
      pendingCreateEmails.has(normalizedEmail) ||
      pendingCreateRolls.has(normalizedRollNo)
    ) {
      errors.push({
        row: rowNum,
        email: normalizedEmail,
        rollNo: normalizedRollNo,
        error: "Duplicate email or registration number within the same import batch.",
      });
    } else if (!raw.name.trim()) {
      errors.push({
        row: rowNum,
        email: normalizedEmail,
        rollNo: normalizedRollNo,
        error: "Name is required to create a new account (no matching existing account found).",
      });
    } else {
      pendingCreateEmails.add(normalizedEmail);
      pendingCreateRolls.add(normalizedRollNo);
      toCreate.push({
        rowNum,
        raw,
        normalizedEmail,
        normalizedRollNo,
        targetRole,
        roleDefaults,
        existingId: null,
        existingSnapshot: null,
      });
    }
  }

  const resolvePermissions = (
    row: NormalizedRow,
    forCreate: boolean
  ): Partial<Record<Permission, boolean>> => {
    if (row.targetRole === "STUDENT") {
      return Object.fromEntries(PERMISSIONS.map((p) => [p, false])) as Record<Permission, boolean>;
    }
    if (row.targetRole === "SUPER_ADMIN") {
      return Object.fromEntries(PERMISSIONS.map((p) => [p, true])) as Record<Permission, boolean>;
    }
    if (!forCreate && !row.raw.hasExplicitConsolePerms) {
      return {};
    }
    const next: Partial<Record<Permission, boolean>> = {};
    for (const p of PERMISSIONS) {
      if (p === "permAdminDatabase" && !isAdminLike(subject)) continue;
      next[p] = row.raw[p] ?? row.roleDefaults[p];
    }
    return next;
  };

  let createdCount = 0;
  let updatedCount = 0;

  // 2. Hash passwords & bulk create new accounts in chunks
  if (toCreate.length > 0) {
    const hashedCreates = await mapInBatches(toCreate, 8, async (item) => {
      const initialPassword =
        item.raw.password?.trim() ||
        item.normalizedRollNo;
      const passwordHash = await hashPassword(initialPassword);
      const permCreate = resolvePermissions(item, true);
      return {
        item,
        data: {
          id: item.normalizedEmail,
          name: item.raw.name.trim(),
          rollNo: item.normalizedRollNo,
          email: item.normalizedEmail,
          department: item.raw.department.trim(),
          year:
            item.raw.year.trim() ||
            (item.targetRole === "MENTOR" ||
            item.targetRole === "ADMIN" ||
            item.targetRole === "SUPER_ADMIN"
              ? "Staff"
              : ""),
          mobile: item.raw.mobile.trim(),
          domain:
            item.raw.domain.trim() ||
            (item.targetRole === "MENTOR"
              ? item.raw.designation.trim() || "Staff"
              : "Data not Feeded"),
          mentorName: item.raw.mentorName.trim(),
          gender: item.raw.gender.trim(),
          scholarMode: normalizeScholarMode(item.raw.scholarMode),
          legend: item.raw.legend.trim(),
          designation: item.raw.designation.trim(),
          linkedin: item.raw.linkedin.trim(),
          github: item.raw.github.trim(),
          role: item.targetRole,
          systemStatus: item.raw.systemStatus ?? "ACTIVE",
          rewardPointsEnabled: item.raw.rewardPointsEnabled ?? true,
          portalNavDisabled: item.raw.portalNavDisabled ?? "",
          passwordHash,
          mustChangePassword: true,
          ...permCreate,
        },
      };
    });

    for (let i = 0; i < hashedCreates.length; i += 250) {
      const chunk = hashedCreates.slice(i, i + 250);
      try {
        const res = await prisma.user.createMany({
          data: chunk.map((c) => c.data),
          skipDuplicates: true,
        });
        createdCount += res.count;
      } catch {
        // Fallback per-row only if a batch hits an unexpected constraint error
        for (const row of chunk) {
          try {
            await prisma.user.create({ data: row.data });
            createdCount++;
          } catch (rowErr) {
            errors.push({
              row: row.item.rowNum,
              email: row.item.normalizedEmail,
              rollNo: row.item.normalizedRollNo,
              error: sanitizeBulkUserError(rowErr),
            });
          }
        }
      }
    }
  }

  // 3. Apply updates concurrently in bounded batches (preserving partial error tracking & tokenVersion invalidation)
  if (toUpdate.length > 0) {
    await mapInBatches(toUpdate, 10, async (item) => {
      const ex = item.existingSnapshot!;
      const permUpdates = resolvePermissions(item, false);
      const resetPw = item.raw.password?.trim();
      try {
        await prisma.user.update({
          where: { id: ex.id },
          data: {
            name: item.raw.name.trim() || ex.name,
            rollNo: item.normalizedRollNo,
            email: item.normalizedEmail,
            department: item.raw.department.trim() || ex.department,
            year: item.raw.year.trim() || ex.year,
            mobile: item.raw.mobile.trim() || ex.mobile,
            domain: item.raw.domain.trim() || ex.domain,
            mentorName: item.raw.mentorName.trim() || ex.mentorName,
            gender: item.raw.gender.trim() || ex.gender,
            scholarMode: normalizeScholarMode(item.raw.scholarMode) || ex.scholarMode,
            legend: item.raw.legend.trim() || ex.legend,
            designation: item.raw.designation.trim() || ex.designation,
            linkedin: item.raw.linkedin.trim() || ex.linkedin,
            github: item.raw.github.trim() || ex.github,
            role: item.raw.hasExplicitRole ? item.targetRole : ex.role,
            ...(item.raw.systemStatus ? { systemStatus: item.raw.systemStatus } : {}),
            ...(item.raw.rewardPointsEnabled !== undefined
              ? { rewardPointsEnabled: item.raw.rewardPointsEnabled }
              : {}),
            ...(item.raw.hasExplicitPortalNav && item.raw.portalNavDisabled !== undefined
              ? { portalNavDisabled: item.raw.portalNavDisabled }
              : {}),
            ...permUpdates,
            ...(resetPw
              ? {
                  passwordHash: await hashPassword(resetPw),
                  mustChangePassword: true,
                  tokenVersion: { increment: 1 },
                }
              : {}),
          },
        });
        updatedCount++;
      } catch (rowErr) {
        errors.push({
          row: item.rowNum,
          email: item.normalizedEmail,
          rollNo: item.normalizedRollNo,
          error: sanitizeBulkUserError(rowErr),
        });
      }
    });
  }

  if (createdCount > 0 || updatedCount > 0) {
    revalidateTag("roster-options", { expire: 0 });
  }

  await audit(admin.id, "USER_BULK_IMPORT", "User", "", {
    total: users.length,
    created: createdCount,
    updated: updatedCount,
    errorsCount: errors.length,
  });

  return ok({
    total: users.length,
    created: createdCount,
    updated: updatedCount,
    errors,
  });
});
