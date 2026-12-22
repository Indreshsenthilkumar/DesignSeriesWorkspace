import { revalidateTag } from "next/cache";
import { NextRequest } from "next/server";
import { z } from "zod";

import { audit, fail, handler, ok } from "@/lib/api";
import {
  generateActivityOtpCode,
  hashActivityOtp,
  parseActivityDateTimeIST,
} from "@/lib/activities";
import { requireApiPermission } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const otpActionSchema = z.object({
  kind: z.enum(["START", "END"]),
  action: z.enum(["GENERATE", "EXPIRE"]).default("GENERATE"),
  validityMinutes: z.number().int().min(30).max(360).optional().default(30),
});

export const POST = handler(
  async (req: NextRequest, context: { params: Promise<{ id: string }> }) => {
    const actor = await requireApiPermission("permCheckIn");
    const { id } = await context.params;
    const body = await req.json();
    const parsed = otpActionSchema.safeParse(body);
    if (!parsed.success) {
      return fail(parsed.error.issues[0]?.message ?? "Invalid OTP request", 400);
    }

    const activity = await prisma.activity.findUnique({ where: { id } });
    if (!activity) return fail("Activity not found.", 404);
    if (activity.status === "CANCELLED" || activity.status === "COMPLETED") {
      return fail(
        `Cannot manage OTPs for a ${activity.status.toLowerCase()} activity.`,
        400
      );
    }

    const { kind, action, validityMinutes } = parsed.data;
    const now = new Date();

    if (action === "EXPIRE") {
      await prisma.activityOtp.updateMany({
        where: { activityId: id, kind, isActive: true },
        data: { isActive: false, expiredAt: now },
      });

      await audit(actor.id, "ACTIVITY_OTP_EXPIRED", "Activity", id, { kind });
      revalidateTag("activity-otps", { expire: 0 });
      return ok({ expired: true, kind });
    }

    // Enforce >=30m before start through end time window for OTP generation
    const scheduledStart = parseActivityDateTimeIST(activity.date, activity.startTime);
    const scheduledEnd = parseActivityDateTimeIST(activity.date, activity.endTime);
    if (scheduledStart && scheduledEnd) {
      const openWindowMs = scheduledStart.getTime() - 30 * 60000;
      const closeWindowMs = scheduledEnd.getTime();
      if (now.getTime() < openWindowMs || now.getTime() > closeWindowMs) {
        return fail(
          `OTP can only be generated during the activity window (${activity.date} ${activity.startTime}–${activity.endTime} IST, up to 30 min before start).`,
          400
        );
      }
    }

    // Enforce Start OTP before End OTP
    if (kind === "END") {
      const startOtpExists = await prisma.activityOtp.findFirst({
        where: { activityId: id, kind: "START" },
        select: { id: true },
      });
      if (!startOtpExists) {
        return fail("Generate Start OTP before generating End OTP.", 400);
      }
    }

    const code = generateActivityOtpCode();
    const codeHash = hashActivityOtp(code);
    const expiresAt = new Date(now.getTime() + validityMinutes * 60000);

    const created = await prisma.$transaction(async (tx) => {
      await tx.activityOtp.updateMany({
        where: { activityId: id, kind, isActive: true },
        data: { isActive: false, expiredAt: now },
      });

      const otp = await tx.activityOtp.create({
        data: {
          activityId: id,
          kind,
          codeHash,
          codeDisplay: code,
          isActive: true,
          expiresAt,
          createdById: actor.id,
        },
      });

      if (kind === "START" && activity.status === "SCHEDULED") {
        await tx.activity.update({
          where: { id },
          data: { status: "ACTIVE" },
        });
      }

      return otp;
    });

    await audit(actor.id, "ACTIVITY_OTP_GENERATED", "Activity", id, {
      kind,
      otpId: created.id,
      validityMinutes,
      expiresAt: created.expiresAt.toISOString(),
    });
    revalidateTag("activity-otps", { expire: 0 });

    return ok({
      otp: {
        id: created.id,
        kind: created.kind,
        codeDisplay: created.codeDisplay,
        expiresAt: created.expiresAt,
        isActive: created.isActive,
      },
    });
  }
);
