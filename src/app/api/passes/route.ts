import { z } from "zod";

import { audit, fail, handler, ok } from "@/lib/api";
import { requireApiPermission, requireApiUser } from "@/lib/auth";
import { PASS_CATEGORY } from "@/lib/constants";
import { prisma } from "@/lib/prisma";
import { generatePassCode } from "@/lib/utils";

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const createSchema = z
  .object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    fromTime: z.string().regex(TIME, "Use a 24-hour time like 14:30."),
    toTime: z.string().regex(TIME, "Use a 24-hour time like 16:00."),
    destination: z.string().trim().min(3, "Where are you going?").max(160),
    reason: z.string().trim().min(10, "Give a real reason (at least 10 characters).").max(600),
    category: z.enum(PASS_CATEGORY).default("ACTIVITY"),
  })
  .refine((data) => data.toTime > data.fromTime, {
    message: "The return time has to be after the departure time.",
    path: ["toTime"],
  });

/**
 * Activity passes are self-issued freely without mentor approval,
 * daily clash limits, or active/expired restrictions.
 */
export const POST = handler(async (request: Request) => {
  const user = await requireApiUser();
  const data = createSchema.parse(await request.json());

  const pass = await prisma.activityPass.create({
    data: { ...data, userId: user.id, status: "APPROVED", passCode: generatePassCode() },
    select: { id: true, passCode: true, status: true },
  });

  await audit(user.id, "PASS_CREATE", "ActivityPass", pass.id, { date: data.date });

  return ok(pass, 201);
});

// ---------------------------------------------------------------------------

const decideSchema = z.object({
  id: z.string().min(1),
  status: z.enum(["APPROVED", "REJECTED"]),
  remark: z.string().trim().max(400).default(""),
});

export const PATCH = handler(async (request: Request) => {
  const reviewer = await requireApiPermission("permActivityApproval");
  const { id, status, remark } = decideSchema.parse(await request.json());

  const pass = await prisma.activityPass.findUnique({
    where: { id },
    select: { id: true, status: true, userId: true },
  });
  if (!pass) return fail("That pass no longer exists.", 404);

  if (status === "REJECTED" && remark.trim().length < 4) {
    return fail("Give the student a reason when you reject a pass.", 422);
  }

  await prisma.activityPass.update({
    where: { id },
    data: { status, remark, reviewerId: reviewer.id, reviewedAt: new Date() },
  });

  await audit(reviewer.id, `PASS_${status}`, "ActivityPass", id, { student: pass.userId });

  return ok({ id, status });
});

// ---------------------------------------------------------------------------

/** Owner can remove any of their own activity passes. */
export const DELETE = handler(async (request: Request) => {
  const user = await requireApiUser();
  const { id } = z.object({ id: z.string().min(1) }).parse(await request.json());

  const pass = await prisma.activityPass.findUnique({
    where: { id },
    select: { id: true, userId: true },
  });
  if (!pass || pass.userId !== user.id) return fail("That pass is not yours.", 403);

  await prisma.activityPass.delete({ where: { id } });
  await audit(user.id, "PASS_DELETE", "ActivityPass", id);

  return ok({ id, deleted: true });
});
