import { revalidateTag } from "next/cache";
import { z } from "zod";

import { audit, fail, handler, ok } from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { generateDynamicQrToken } from "@/lib/checkin";
import { toDayKey } from "@/lib/dates";
import { prisma } from "@/lib/prisma";
import { withRotatingSecret } from "@/lib/qr-rotation-server";

async function allocateUniqueActiveCode(): Promise<string> {
  for (let i = 0; i < 12; i++) {
    const candidate = generateDynamicQrToken();
    const clash = await prisma.checkInQrSession.findFirst({
      where: {
        isActive: true,
        OR: [{ token: candidate }, { previousToken: candidate }],
      },
      select: { id: true },
    });
    if (!clash) return candidate;
  }
  return generateDynamicQrToken();
}

export const GET = handler(async (request: Request) => {
  await requireApiPermission("permCheckIn");
  const { searchParams } = new URL(request.url);
  const date = searchParams.get("date") || toDayKey();

  const sessions = await prisma.checkInQrSession.findMany({
    where: { date },
    orderBy: [{ isActive: "desc" }, { updatedAt: "desc" }],
    include: {
      createdBy: { select: { id: true, name: true } },
    },
  });

  return ok({ date, sessions: sessions.map(withRotatingSecret), serverTime: Date.now() });
});

const createQrSchema = z.object({
  type: z.enum(["CHECK_IN", "CHECK_OUT"]),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  autoRotateSec: z.number().int().min(0).max(300).optional().default(0),
});

export const POST = handler(async (request: Request) => {
  const admin = await requireApiPermission("permCheckIn");
  const data = createQrSchema.parse(await request.json());
  const date = data.date || toDayKey();
  const token = await allocateUniqueActiveCode();

  // Deactivate older sessions of the same type & date so only one live QR of that type is active
  await prisma.checkInQrSession.updateMany({
    where: { date, type: data.type, isActive: true },
    data: { isActive: false },
  });

  const session = await prisma.checkInQrSession.create({
    data: {
      date,
      type: data.type,
      token,
      label: "",
      isActive: true,
      autoRotateSec: 0,
      rotatedAt: new Date(),
      createdById: admin.id,
    },
    include: {
      createdBy: { select: { id: true, name: true } },
    },
  });

  revalidateTag("checkin-qr", { expire: 0 });
  await audit(admin.id, "CHECKIN_QR_CREATE", "CheckInQrSession", session.id, {
    date,
    type: data.type,
    autoRotateSec: data.autoRotateSec,
  });

  return ok({ session: withRotatingSecret(session), serverTime: Date.now() }, 201);
});

const updateQrSchema = z.object({
  id: z.string().min(1),
  action: z.enum(["ROTATE", "TOGGLE_ACTIVE", "SET_AUTO_ROTATE"]),
  isActive: z.boolean().optional(),
  autoRotateSec: z.number().int().min(0).max(300).optional(),
});

export const PATCH = handler(async (request: Request) => {
  const admin = await requireApiPermission("permCheckIn");
  const body = updateQrSchema.parse(await request.json());

  const existing = await prisma.checkInQrSession.findUnique({ where: { id: body.id } });
  if (!existing) return fail("QR session not found.", 404);

  if (body.action === "ROTATE") {
    const newToken = await allocateUniqueActiveCode();
    const updated = await prisma.checkInQrSession.update({
      where: { id: existing.id },
      data: {
        previousToken: null,
        token: newToken,
        rotatedAt: new Date(),
        autoRotateSec: 0,
        isActive: true,
      },
      include: { createdBy: { select: { id: true, name: true } } },
    });
    revalidateTag("checkin-qr", { expire: 0 });
    return ok({ session: withRotatingSecret(updated), serverTime: Date.now() });
  }

  if (body.action === "TOGGLE_ACTIVE") {
    const nextActive = body.isActive ?? !existing.isActive;
    if (nextActive) {
      await prisma.checkInQrSession.updateMany({
        where: { date: existing.date, type: existing.type, isActive: true, id: { not: existing.id } },
        data: { isActive: false },
      });
    }
    const updated = await prisma.checkInQrSession.update({
      where: { id: existing.id },
      data: {
        isActive: nextActive,
        ...(nextActive ? { rotatedAt: new Date(), autoRotateSec: 0 } : {}),
      },
      include: { createdBy: { select: { id: true, name: true } } },
    });
    revalidateTag("checkin-qr", { expire: 0 });
    await audit(admin.id, "CHECKIN_QR_TOGGLE", "CheckInQrSession", existing.id, {
      isActive: nextActive,
    });
    return ok({ session: withRotatingSecret(updated), serverTime: Date.now() });
  }

  if (body.action === "SET_AUTO_ROTATE") {
    const updated = await prisma.checkInQrSession.update({
      where: { id: existing.id },
      data: { autoRotateSec: body.autoRotateSec ?? 0 },
      include: { createdBy: { select: { id: true, name: true } } },
    });
    revalidateTag("checkin-qr", { expire: 0 });
    return ok({ session: withRotatingSecret(updated), serverTime: Date.now() });
  }

  return fail("Invalid action.", 400);
});
