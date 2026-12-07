import { z } from "zod";

import { audit, handler, ok } from "@/lib/api";
import { ApiError, hashPassword, requireApiUser } from "@/lib/auth";
import { defaultConsolePermsForRole, normalizeBulkRole } from "@/lib/bulk-import-schema";
import { PERMISSIONS, type Permission } from "@/lib/constants";
import { prisma } from "@/lib/prisma";
import { can, type PermissionSubject } from "@/lib/permissions";

const permSchemaFields = Object.fromEntries(
  PERMISSIONS.map((p) => [p, z.boolean().optional()])
) as Record<Permission, z.ZodOptional<z.ZodBoolean>>;

const itemSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(160),
  rollNo: z.string().trim().min(1, "Roll number / Faculty ID is required").max(60),
  email: z.string().trim().email("Invalid email address").max(180),
  department: z.string().trim().max(180).default(""),
  year: z.string().trim().max(120).default(""),
  mobile: z.string().trim().max(40).default(""),
  domain: z.string().trim().max(160).default("Data not Feeded"),
  mentorName: z.string().trim().max(160).default(""),
  gender: z.string().trim().max(40).default(""),
  legend: z.string().trim().max(40).default(""),
  designation: z.string().trim().max(160).default(""),
  linkedin: z.string().trim().max(400).default(""),
  github: z.string().trim().max(400).default(""),
  role: z.string().trim().default("STUDENT"),
  password: z.string().trim().optional(),
  systemStatus: z.enum(["ACTIVE", "SUSPENDED"]).optional(),
  rewardPointsEnabled: z.boolean().optional(),
  portalNavDisabled: z.string().max(600).optional(),
  hasExplicitConsolePerms: z.boolean().optional(),
  hasExplicitPortalNav: z.boolean().optional(),
  ...permSchemaFields,
});

const bulkSchema = z.object({
  users: z.array(itemSchema).min(1, "Please provide at least one user to import."),
});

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

  let createdCount = 0;
  let updatedCount = 0;
  const errors: Array<{ row: number; email: string; rollNo: string; error: string }> = [];

  for (let i = 0; i < users.length; i++) {
    const raw = users[i];
    const rowNum = i + 1;
    const normalizedEmail = raw.email.toLowerCase().trim();
    const normalizedRollNo = raw.rollNo.toUpperCase().trim();
    const targetRole = normalizeBulkRole(raw.role);
    const roleDefaults = defaultConsolePermsForRole(targetRole);

    const resolvePermissions = (forCreate: boolean): Partial<Record<Permission, boolean>> => {
      if (targetRole === "STUDENT") {
        return Object.fromEntries(PERMISSIONS.map((p) => [p, false])) as Record<Permission, boolean>;
      }
      if (targetRole === "SUPER_ADMIN") {
        return Object.fromEntries(PERMISSIONS.map((p) => [p, true])) as Record<Permission, boolean>;
      }
      if (!forCreate && !raw.hasExplicitConsolePerms) {
        return {};
      }
      const next: Partial<Record<Permission, boolean>> = {};
      for (const p of PERMISSIONS) {
        next[p] = raw[p] ?? roleDefaults[p];
      }
      return next;
    };

    try {
      const existing = await prisma.user.findFirst({
        where: {
          OR: [{ email: normalizedEmail }, { rollNo: normalizedRollNo }],
        },
      });

      if (existing) {
        const permUpdates = resolvePermissions(false);
        await prisma.user.update({
          where: { id: existing.id },
          data: {
            name: raw.name.trim(),
            rollNo: normalizedRollNo,
            email: normalizedEmail,
            department: raw.department.trim() || existing.department,
            year: raw.year.trim() || existing.year,
            mobile: raw.mobile.trim() || existing.mobile,
            domain: raw.domain.trim() || existing.domain,
            mentorName: raw.mentorName.trim() || existing.mentorName,
            gender: raw.gender.trim() || existing.gender,
            legend: raw.legend.trim() || existing.legend,
            designation: raw.designation.trim() || existing.designation,
            linkedin: raw.linkedin.trim() || existing.linkedin,
            github: raw.github.trim() || existing.github,
            role: targetRole,
            ...(raw.systemStatus ? { systemStatus: raw.systemStatus } : {}),
            ...(raw.rewardPointsEnabled !== undefined ? { rewardPointsEnabled: raw.rewardPointsEnabled } : {}),
            ...(raw.hasExplicitPortalNav && raw.portalNavDisabled !== undefined
              ? { portalNavDisabled: raw.portalNavDisabled }
              : {}),
            ...permUpdates,
            ...(raw.password?.trim()
              ? {
                  passwordHash: await hashPassword(raw.password.trim()),
                  mustChangePassword: true,
                }
              : {}),
          },
        });
        updatedCount++;
      } else {
        const initialPassword = raw.password?.trim() || normalizedRollNo || "designseries@2026";
        const permCreate = resolvePermissions(true);
        await prisma.user.create({
          data: {
            id: normalizedEmail,
            name: raw.name.trim(),
            rollNo: normalizedRollNo,
            email: normalizedEmail,
            department: raw.department.trim(),
            year: raw.year.trim() || (targetRole === "MENTOR" || targetRole === "ADMIN" || targetRole === "SUPER_ADMIN" ? "Staff" : ""),
            mobile: raw.mobile.trim(),
            domain: raw.domain.trim() || (targetRole === "MENTOR" ? raw.designation.trim() || "Staff" : "Data not Feeded"),
            mentorName: raw.mentorName.trim(),
            gender: raw.gender.trim(),
            legend: raw.legend.trim(),
            designation: raw.designation.trim(),
            linkedin: raw.linkedin.trim(),
            github: raw.github.trim(),
            role: targetRole,
            systemStatus: raw.systemStatus ?? "ACTIVE",
            rewardPointsEnabled: raw.rewardPointsEnabled ?? true,
            portalNavDisabled: raw.portalNavDisabled ?? "",
            passwordHash: await hashPassword(initialPassword),
            mustChangePassword: true,
            ...permCreate,
          },
        });
        createdCount++;
      }
    } catch (err: any) {
      errors.push({
        row: rowNum,
        email: normalizedEmail,
        rollNo: normalizedRollNo,
        error: err.message || "Failed to process record",
      });
    }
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
