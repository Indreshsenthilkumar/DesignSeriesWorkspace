import "server-only";

import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SignJWT, jwtVerify } from "jose";
import bcrypt from "bcryptjs";

import { prisma } from "./prisma";
import { can, canOpenConsole, type PermissionSubject } from "./permissions";
import type { Permission } from "./constants";
import { SESSION_COOKIE } from "./auth-shared";
import { firstEnabledPortalHref, isPortalModuleEnabled } from "./nav";

export { SESSION_COOKIE };

const SESSION_DAYS = Number(process.env.SESSION_DAYS ?? 7);

function secretKey(): Uint8Array {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error(
      "AUTH_SECRET is missing or shorter than 32 characters. Copy .env.example to .env and set it."
    );
  }
  return new TextEncoder().encode(secret);
}

export type SessionPayload = {
  sub: string;
  email: string;
  name: string;
  role: string;
  tv?: number;
};

// ---------------------------------------------------------------------------
// Passwords
// ---------------------------------------------------------------------------

export function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, 10);
}

export function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

// ---------------------------------------------------------------------------
// Session cookie
// ---------------------------------------------------------------------------

export async function createSession(payload: SessionPayload): Promise<void> {
  const expires = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  const tv = typeof payload.tv === "number" ? payload.tv : 1;

  const token = await new SignJWT({ ...payload, tv })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_DAYS}d`)
    .setSubject(payload.sub)
    .sign(secretKey());

  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires,
  });
}

export async function destroySession(): Promise<void> {
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
}

export async function readSession(): Promise<SessionPayload | null> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secretKey());
    return {
      sub: String(payload.sub),
      email: String(payload.email ?? ""),
      name: String(payload.name ?? ""),
      role: String(payload.role ?? "STUDENT"),
      tv: typeof payload.tv === "number" ? payload.tv : undefined,
    };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Current user
// ---------------------------------------------------------------------------

/** Everything the shell and pages need about the signed-in user. */
export type CurrentUser = NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>;

function isTransientDbError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const name = (err as { name?: string }).name ?? "";
  const code = (err as { errorCode?: string; code?: string }).errorCode ?? (err as { code?: string }).code ?? "";
  const msg = (err as { message?: string }).message ?? "";
  return (
    name === "PrismaClientInitializationError" ||
    code === "P1001" ||
    code === "P1002" ||
    code === "P1017" ||
    /Can't reach database server|Connection terminated|ECONNRESET|ETIMEDOUT/i.test(msg)
  );
}

async function withDbRetry<T>(fn: () => Promise<T>): Promise<T> {
  const delays = [400, 1000];
  let lastErr: unknown;
  for (let attempt = 0; attempt <= delays.length; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt < delays.length && isTransientDbError(err)) {
        await new Promise((r) => setTimeout(r, delays[attempt]));
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

export const getCurrentUser = cache(async () => {
  const session = await readSession();
  if (!session) return null;

  const user = await withDbRetry(() =>
    prisma.user.findUnique({
    where: { id: session.sub },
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
      rewardPointsEnabled: true,
      rewardDirty: true,
      avatarSeed: true,
      mustChangePassword: true,
      tokenVersion: true,
      lastLoginAt: true,
      createdAt: true,
      permOverview: true,
      permLeaveRequests: true,
      permUserManagement: true,
      permMentorTasks: true,
      permLinkedinTracker: true,
      permWorklogs: true,
      permNotifications: true,
      permAttendanceLogs: true,
      permExtensionRequest: true,
      permAdminDatabase: true,
      permActivityApproval: true,
      permRewardManagement: true,
      permCheckIn: true,
      portalNavDisabled: true,
    },
  }));

  if (!user || user.systemStatus === "SUSPENDED") return null;
  const validTokenVersion =
    session.tv !== undefined ? session.tv === user.tokenVersion : user.tokenVersion === 1;
  if (!validTokenVersion) return null;
  return user;
});

/** Server-component guard: bounce anonymous visitors to the sign-in page. */
export async function requireUser() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

/**
 * Ensures the signed-in user has access to the requested My Portal section
 * (e.g. "/notes", "/rewards"). Redirects to the first enabled section (or
 * "/console" if only Admin Console is enabled) when disabled by an admin.
 */
export async function requirePortalModule(href: string) {
  const user = await requireUser();
  if (isPortalModuleEnabled(user.portalNavDisabled, href)) {
    return user;
  }
  const fallback = firstEnabledPortalHref(user.portalNavDisabled);
  if (fallback && fallback !== href) {
    redirect(`${fallback}?denied=1`);
  }
  if (canOpenConsole(user)) {
    redirect("/console?denied=1");
  }
  if (href !== "/dashboard") {
    redirect("/dashboard?denied=1");
  }
  return user;
}

export async function requirePermission(permission: Permission) {
  const user = await requireUser();
  if (!can(user as PermissionSubject, permission)) redirect("/dashboard?denied=1");
  return user;
}

export async function requireConsole() {
  const user = await requireUser();
  if (!canOpenConsole(user as PermissionSubject)) redirect("/dashboard?denied=1");
  return user;
}

// ---------------------------------------------------------------------------
// Route-handler helpers (these throw a Response instead of redirecting)
// ---------------------------------------------------------------------------

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export async function requireApiUser() {
  const user = await getCurrentUser();
  if (!user) throw new ApiError(401, "You need to sign in to do that.");
  return user;
}

export async function requireApiPermission(permission: Permission) {
  const user = await requireApiUser();
  if (!can(user as PermissionSubject, permission)) {
    throw new ApiError(403, "You do not have permission to do that.");
  }
  return user;
}
