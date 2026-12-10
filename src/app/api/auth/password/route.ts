import { z } from "zod";

import { audit, fail, handler, ok } from "@/lib/api";
import { createSession, hashPassword, requireApiUser, verifyPassword } from "@/lib/auth";
import { parseUserAgent } from "@/lib/device";
import { prisma } from "@/lib/prisma";

const schema = z
  .object({
    currentPassword: z.string().min(1, "Enter your current password."),
    newPassword: z
      .string()
      .min(10, "Use at least 10 characters.")
      .max(200)
      .refine((v) => /[a-z]/.test(v), "Include at least one lower-case letter.")
      .refine((v) => /[A-Z0-9]/.test(v), "Include at least one capital letter or number."),
    confirmPassword: z.string(),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "The two new passwords do not match.",
    path: ["confirmPassword"],
  });

export const POST = handler(async (request: Request) => {
  const user = await requireApiUser();
  const { currentPassword, newPassword } = schema.parse(await request.json());

  const record = await prisma.user.findUniqueOrThrow({
    where: { id: user.id },
    select: { passwordHash: true, role: true, rollNo: true, mustChangePassword: true },
  });

  const matchesHash = await verifyPassword(currentPassword, record.passwordHash);
  const matchesOnboardingRoll =
    !matchesHash &&
    record.role === "STUDENT" &&
    record.mustChangePassword === true &&
    Boolean(record.rollNo) &&
    currentPassword.trim().toUpperCase() === record.rollNo.trim().toUpperCase();

  if (!matchesHash && !matchesOnboardingRoll) {
    return fail("Your current password is not right.", 401);
  }

  if (await verifyPassword(newPassword, record.passwordHash)) {
    return fail("Choose a password you have not used before.", 422);
  }

  const updated = await prisma.user.update({
    where: { id: user.id },
    data: {
      passwordHash: await hashPassword(newPassword),
      mustChangePassword: false,
      tokenVersion: { increment: 1 },
    },
    select: { tokenVersion: true },
  });

  // Keep the current browser signed in with the new tokenVersion while invalidating all prior sessions
  await createSession({
    sub: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    tv: updated.tokenVersion,
  });

  await audit(user.id, "PASSWORD_CHANGE", "User", user.id, {
    initiatedBy: "USER",
    actorRole: user.role,
    ...parseUserAgent(request.headers.get("user-agent")),
  });

  return ok({ changed: true });
});
