import { revalidateTag } from "next/cache";
import { NextResponse } from "next/server";
import { z } from "zod";

import { audit, fail, handler, ok } from "@/lib/api";
import { ApiError, hashPassword, requireApiUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { PERMISSIONS, ROLES } from "@/lib/constants";
import { normalizeScholarMode } from "@/lib/bulk-import-schema";
import { toDayKey } from "@/lib/dates";
import { can, canManageAccountRole, isAdminLike, type PermissionSubject } from "@/lib/permissions";
import { ALL_CATEGORY_KEYS, buildUserDataExport } from "@/lib/user-export";
import { serializeExportPackage } from "@/lib/user-export-formatters";

const permissionShape = Object.fromEntries(
  PERMISSIONS.map((p) => [p, z.boolean().optional()])
) as Record<(typeof PERMISSIONS)[number], z.ZodOptional<z.ZodBoolean>>;

const createSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(120),
  rollNo: z.string().trim().min(2, "Roll number must be at least 2 characters").max(40),
  email: z.string().trim().email("Invalid email address").max(160),
  department: z.string().trim().max(160).default(""),
  year: z.string().trim().max(80).default(""),
  mobile: z.string().trim().max(20).default(""),
  domain: z.string().trim().max(120).default("Data not Feeded"),
  mentorName: z.string().trim().max(120).default(""),
  gender: z.string().trim().max(40).default(""),
  scholarMode: z.string().trim().max(40).default(""),
  legend: z.string().trim().max(40).default(""),
  designation: z.string().trim().max(160).default(""),
  linkedin: z.string().trim().max(300).default(""),
  github: z.string().trim().max(300).default(""),
  role: z.enum(ROLES).default("STUDENT"),
  password: z.string().min(3).max(200).optional(),
  portalNavDisabled: z.string().max(500).optional().default(""),
  rewardPointsEnabled: z.boolean().optional().default(true),
  ...permissionShape,
});

async function requireCanManageUsers() {
  const user = await requireApiUser();
  const subject = user as PermissionSubject;
  const allowed =
    subject.role === "SUPER_ADMIN" ||
    subject.role === "ADMIN" ||
    subject.role === "MENTOR" ||
    subject.role === "STUDENT_ADMIN" ||
    can(subject, "permUserManagement");
  if (!allowed) {
    throw new ApiError(403, "You do not have permission to manage accounts.");
  }
  return user;
}

export const GET = handler(async (request: Request) => {
  const admin = await requireCanManageUsers();
  const { searchParams } = new URL(request.url);
  const exportUserId = searchParams.get("exportUserId")?.trim();

  if (!exportUserId) {
    return fail("Missing exportUserId query parameter.", 400);
  }

  const target = await prisma.user.findUnique({
    where: { id: exportUserId },
    select: { id: true, name: true, rollNo: true, email: true, role: true },
  });
  if (!target) {
    return fail("That account does not exist.", 404);
  }
  if (!canManageAccountRole(admin.role, target.role)) {
    return fail(`You do not have permission to export ${target.role} accounts.`, 403);
  }

  const pkg = await buildUserDataExport(exportUserId, {
    categories: ALL_CATEGORY_KEYS,
    format: "ZIP",
  });
  const { buffer, contentType, extension } = serializeExportPackage(pkg, "ZIP");
  const safeRoll = (target.rollNo || target.id).replace(/[^a-zA-Z0-9_-]/g, "_");
  const filename = `designseries-user-backup-${safeRoll}-${toDayKey()}.${extension}`;

  await audit(admin.id, "USER_DATA_BACKUP_EXPORT", "User", target.id, {
    targetName: target.name,
    targetEmail: target.email,
    recordCount: pkg.metadata.totalRecords,
  });

  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
});

export const POST = handler(async (request: Request) => {
  const admin = await requireCanManageUsers();
  const { password, ...data } = createSchema.parse(await request.json());

  if (!canManageAccountRole(admin.role, data.role)) {
    return fail(`Only authorized administrators can create ${data.role} accounts.`, 403);
  }
  if (data.permAdminDatabase && !isAdminLike(admin as PermissionSubject)) {
    return fail("Only an Admin, Student+ Admin, or Super Admin can grant Database permission.", 403);
  }

  const normalizedEmail = data.email.toLowerCase().trim();
  const normalizedRollNo = data.rollNo.toUpperCase().trim();

  const clash = await prisma.user.findFirst({
    where: { OR: [{ email: normalizedEmail }, { rollNo: normalizedRollNo }] },
    select: { id: true, email: true, rollNo: true },
  });
  if (clash) {
    if (clash.email.toLowerCase() === normalizedEmail) {
      return fail("An account already exists with that email address.", 409);
    }
    return fail("An account already exists with that roll number.", 409);
  }

  const initialPassword = password?.trim() || normalizedRollNo;
  const user = await prisma.user.create({
    data: {
      ...data,
      scholarMode: normalizeScholarMode(data.scholarMode),
      id: normalizedEmail,
      email: normalizedEmail,
      rollNo: normalizedRollNo,
      passwordHash: await hashPassword(initialPassword),
      mustChangePassword: true,
    },
    select: {
      id: true,
      name: true,
      email: true,
      rollNo: true,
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
      role: true,
      systemStatus: true,
      rewardPoints: true,
      lastLoginAt: true,
    },
  });

  await audit(admin.id, "USER_CREATE", "User", user.id, { role: user.role, email: user.email });
  revalidateTag("roster-options", { expire: 0 });

  return ok(user, 201);
});

// ---------------------------------------------------------------------------

const updateSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(2).max(120).optional(),
  rollNo: z.string().trim().min(2, "Reg number must be at least 2 characters").max(40).optional(),
  email: z.string().trim().email("Invalid email address").max(160).optional(),
  department: z.string().trim().max(160).optional(),
  year: z.string().trim().max(80).optional(),
  mobile: z.string().trim().max(20).optional(),
  domain: z.string().trim().max(120).optional(),
  mentorName: z.string().trim().max(120).optional(),
  gender: z.string().trim().max(40).optional(),
  scholarMode: z.string().trim().max(40).optional(),
  legend: z.string().trim().max(40).optional(),
  designation: z.string().trim().max(160).optional(),
  linkedin: z.string().trim().max(300).optional(),
  github: z.string().trim().max(300).optional(),
  role: z.enum(ROLES).optional(),
  systemStatus: z.enum(["ACTIVE", "SUSPENDED"]).optional(),
  resetPassword: z.string().min(10).max(200).optional(),
  portalNavDisabled: z.string().max(500).optional(),
  rewardPointsEnabled: z.boolean().optional(),
  ...permissionShape,
});

export const PATCH = handler(async (request: Request) => {
  const admin = await requireCanManageUsers();
  const { id, resetPassword, email, rollNo, ...changes } = updateSchema.parse(await request.json());

  const target = await prisma.user.findUnique({
    where: { id },
    select: {
      id: true, name: true, rollNo: true, email: true, department: true, year: true,
      mobile: true, domain: true, mentorName: true, gender: true, scholarMode: true, legend: true,
      designation: true, linkedin: true, github: true, role: true, systemStatus: true,
      portalNavDisabled: true, rewardPointsEnabled: true,
    },
  });
  if (!target) return fail("That account no longer exists.", 404);
  if (!canManageAccountRole(admin.role, target.role)) {
    return fail(`You do not have permission to modify ${target.role} accounts.`, 403);
  }
  if (changes.role !== undefined && !canManageAccountRole(admin.role, changes.role)) {
    return fail(`You do not have permission to assign the ${changes.role} role.`, 403);
  }
  if (changes.permAdminDatabase === true && !isAdminLike(admin as PermissionSubject)) {
    return fail("Only an Admin, Student+ Admin, or Super Admin can grant Database permission.", 403);
  }

  const data: Record<string, unknown> = { ...changes };
  if (changes.scholarMode !== undefined) {
    data.scholarMode = normalizeScholarMode(changes.scholarMode);
  }
  if (rollNo !== undefined) {
    const normalizedRollNo = rollNo.toUpperCase().trim();
    if (normalizedRollNo !== target.rollNo.toUpperCase()) {
      const rollClash = await prisma.user.findFirst({
        where: {
          rollNo: { equals: normalizedRollNo, mode: "insensitive" },
          id: { not: id },
        },
        select: { id: true },
      });
      if (rollClash) {
        return fail("Another account already uses that registration number.", 409);
      }
    }
    data.rollNo = normalizedRollNo;
  }
  if (email !== undefined) {
    const normalizedEmail = email.toLowerCase().trim();
    if (normalizedEmail !== target.email.toLowerCase()) {
      const clash = await prisma.user.findFirst({
        where: {
          email: { equals: normalizedEmail, mode: "insensitive" },
          id: { not: id },
        },
        select: { id: true },
      });
      if (clash) {
        return fail("Another account already uses that email address.", 409);
      }
    }
    data.email = normalizedEmail;
  }

  const previousValues: Record<string, unknown> = {};
  const newValues: Record<string, unknown> = {};
  const changedFields: string[] = [];

  for (const [k, nextVal] of Object.entries(data)) {
    const prevVal = target[k as keyof typeof target];
    if (prevVal !== undefined && prevVal !== nextVal) {
      changedFields.push(k);
      previousValues[k] = prevVal;
      newValues[k] = nextVal;
    }
  }

  if (resetPassword) {
    data.passwordHash = await hashPassword(resetPassword);
    data.mustChangePassword = true;
    data.tokenVersion = { increment: 1 };
    changedFields.push("password");
  }

  await prisma.user.update({ where: { id }, data });
  revalidateTag("roster-options", { expire: 0 });
  await audit(admin.id, "USER_UPDATE", "User", id, {
    initiatedBy: admin.id === id ? "SELF_ADMIN" : "ADMIN",
    actorRole: admin.role,
    fields: Object.keys(data).filter((k) => k !== "passwordHash"),
    changedFields,
    previousValues,
    newValues,
    passwordReset: Boolean(resetPassword),
  });

  return ok({ id, updated: Object.keys(data) });
});

// ---------------------------------------------------------------------------

/**
 * Suspend (default) OR permanently delete a user account (`permanent: true`).
 * When permanently deleting, cleans up non-cascading nullable FK references first
 * inside a transaction so relational integrity stays intact.
 */
export const DELETE = handler(async (request: Request) => {
  const admin = await requireCanManageUsers();
  const { id, permanent } = z
    .object({ id: z.string().min(1), permanent: z.boolean().optional().default(false) })
    .parse(await request.json());

  if (id === admin.id) {
    return fail(
      permanent ? "You cannot delete your own account." : "You cannot suspend your own account.",
      403
    );
  }

  const target = await prisma.user.findUnique({
    where: { id },
    select: { id: true, name: true, email: true, rollNo: true, role: true },
  });
  if (!target) return fail("That account no longer exists.", 404);
  if (!canManageAccountRole(admin.role, target.role)) {
    return fail(`You do not have permission to suspend or delete ${target.role} accounts.`, 403);
  }

  if (!permanent) {
    await prisma.user.update({
      where: { id },
      data: { systemStatus: "SUSPENDED", tokenVersion: { increment: 1 } },
    });
    revalidateTag("roster-options", { expire: 0 });
    await audit(admin.id, "USER_SUSPEND", "User", id);
    return ok({ id, systemStatus: "SUSPENDED" });
  }

  if (target.role === "SUPER_ADMIN") {
    if (admin.role !== "SUPER_ADMIN") {
      return fail("Only a Super Admin can delete another Super Admin account.", 403);
    }
    const superAdminCount = await prisma.user.count({ where: { role: "SUPER_ADMIN" } });
    if (superAdminCount <= 1) {
      return fail("Cannot delete the last remaining Super Admin account.", 409);
    }
  }

  await prisma.$transaction(
    async (tx) => {
      await Promise.all([
        tx.task.updateMany({ where: { assigneeId: id }, data: { assigneeId: null } }),
        tx.activityPass.updateMany({ where: { reviewerId: id }, data: { reviewerId: null } }),
        tx.extensionRequest.updateMany({ where: { reviewerId: id }, data: { reviewerId: null } }),
        tx.leaveRequest.updateMany({ where: { reviewerId: id }, data: { reviewerId: null } }),
        tx.auditLog.updateMany({ where: { actorId: id }, data: { actorId: null } }),
        tx.supportTicket.updateMany({ where: { assignedToId: id }, data: { assignedToId: null } }),
      ]);
      await tx.user.delete({ where: { id } });
    },
    { maxWait: 10000, timeout: 30000 }
  );

  revalidateTag("roster-options", { expire: 0 });
  await audit(admin.id, "USER_DELETE_PERMANENT", "User", id, {
    deletedName: target.name,
    deletedEmail: target.email,
    deletedRollNo: target.rollNo,
    deletedRole: target.role,
  });

  return ok({ id, deleted: true });
});
