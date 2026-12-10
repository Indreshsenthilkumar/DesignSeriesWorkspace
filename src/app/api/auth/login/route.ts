import { z } from "zod";

import { audit, fail, handler, ok } from "@/lib/api";
import { createSession, verifyPassword } from "@/lib/auth";
import { parseUserAgent } from "@/lib/device";
import { prisma } from "@/lib/prisma";

const schema = z.object({
  /** Accepts the registered user email address. */
  identifier: z.string().min(3).max(120),
  password: z.string().min(1).max(200),
  remember: z.boolean().optional(),
});

// Lightweight per-instance sliding window rate limiter for login attempts
const loginAttempts = new Map<string, { count: number; resetAt: number }>();
const LOGIN_WINDOW_MS = 5 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 15;

function checkLoginRateLimit(key: string): boolean {
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (!entry || now > entry.resetAt) {
    loginAttempts.set(key, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
    return true;
  }
  if (entry.count >= LOGIN_MAX_ATTEMPTS) {
    return false;
  }
  entry.count += 1;
  return true;
}

export const POST = handler(async (request: Request) => {
  const { identifier, password } = schema.parse(await request.json());
  const key = identifier.trim();
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (!checkLoginRateLimit(`${ip}:${key.toLowerCase()}`)) {
    return fail("Too many sign-in attempts. Please wait a few minutes and try again.", 429);
  }

  const user = await prisma.user.findUnique({
    where: {
      email: key.toLowerCase(),
    },
    select: {
      id: true,
      name: true,
      email: true,
      rollNo: true,
      role: true,
      passwordHash: true,
      systemStatus: true,
      mustChangePassword: true,
      tokenVersion: true,
    },
  });

  // Same message for "no such account" and "wrong password" so the form cannot
  // be used to enumerate which emails exist.
  const GENERIC = "That email or password is not right. Please check and try again.";

  if (!user) {
    // Constant-ish work so a missing account is not obviously faster.
    await verifyPassword(password, "$2a$10$invalidinvalidinvalidinvalidinvalidinvalidinvalidinv");
    return fail(GENERIC, 401);
  }

  if (user.systemStatus === "SUSPENDED") {
    return fail("This account has been suspended. Please contact the DesignSeries office.", 403);
  }

  // Check 1: Bcrypt password hash match (primary)
  const isHashMatch = await verifyPassword(password, user.passwordHash);

  // Check 2: While still on initial onboarding password (mustChangePassword=true),
  // allow case-insensitive reg-number verification strictly against the stored bcrypt hash.
  const normalizedPassword = password.trim().toUpperCase();
  const isOnboardingCaseMatch =
    !isHashMatch &&
    user.mustChangePassword === true &&
    normalizedPassword !== password &&
    Boolean(user.rollNo) &&
    normalizedPassword === user.rollNo.trim().toUpperCase() &&
    (await verifyPassword(normalizedPassword, user.passwordHash));

  const valid = isHashMatch || isOnboardingCaseMatch;
  const deviceMeta = parseUserAgent(request.headers.get("user-agent"));

  if (!valid) {
    await audit(user.id, "LOGIN_FAILED", "User", user.id, {
      loginMethod: "PASSWORD",
      reason: "INVALID_CREDENTIALS",
      ...deviceMeta,
    });
    return fail(GENERIC, 401);
  }

  await createSession({
    sub: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    tv: user.tokenVersion,
  });

  await prisma.user.update({
    where: { id: user.id },
    data: { lastLoginAt: new Date() },
  });

  await audit(user.id, "LOGIN", "User", user.id, {
    loginMethod: "PASSWORD",
    ...deviceMeta,
  });

  return ok({
    id: user.id,
    name: user.name,
    role: user.role,
    mustChangePassword: user.mustChangePassword,
  });
});
