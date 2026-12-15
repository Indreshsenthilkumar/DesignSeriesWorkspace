import { unstable_cache } from "next/cache";
import { z } from "zod";

import { audit, fail, handler, ok } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { computeDurationMinutes, extractQrTokenFromScan, formatIstTime } from "@/lib/checkin";
import { CHECKOUT_CUTOFF_MINUTES } from "@/lib/constants";
import { addDays, minutesSinceMidnight, toDayKey } from "@/lib/dates";
import { findQrSessionForScan } from "@/lib/qr-rotation-server";
import { isPortalModuleEnabled } from "@/lib/nav";
import { prisma } from "@/lib/prisma";
import { markUserRewardDirtyOp } from "@/lib/rewards-engine";

type ActiveQrSession = {
  id: string;
  date: string;
  type: string;
  token: string;
  previousToken: string | null;
  rotatedAt: Date | string | null;
  autoRotateSec: number;
};

// Only today's and yesterday's sessions can match (yesterday's exist solely to give a
// clear "wrong date" message). Older sessions are never left active forever in the scan path.
function loadActiveQrSessions(today: string): Promise<ActiveQrSession[]> {
  return prisma.checkInQrSession.findMany({
    where: { isActive: true, date: { gte: addDays(today, -1) } },
    orderBy: { updatedAt: "desc" },
    select: {
      id: true,
      date: true,
      type: true,
      token: true,
      previousToken: true,
      rotatedAt: true,
      autoRotateSec: true,
    },
  });
}

// Keyed by `today` (function argument), so the cache naturally rolls over each day.
const getCachedActiveQrSessions = unstable_cache(loadActiveQrSessions, ["active-checkin-qr-v2"], {
  revalidate: 5,
  tags: ["checkin-qr"],
});

export const GET = handler(async () => {
  const user = await requireApiUser();
  if (!isPortalModuleEnabled(user.portalNavDisabled, "/checkin")) {
    return fail("Check-In section is disabled for your account.", 403);
  }

  const today = toDayKey();
  const records = await prisma.checkInRecord.findMany({
    where: { userId: user.id },
    orderBy: { date: "desc" },
    take: 180,
    select: {
      id: true,
      date: true,
      checkInAt: true,
      checkOutAt: true,
      totalMinutes: true,
      checkoutOverride: true,
      checkoutViaExtension: true,
      checkoutOverrideNote: true,
      blockedCheckoutAt: true,
      rewardPenalty: true,
      status: true,
    },
  });

  return ok({
    today,
    records: records.map((r) => ({
      ...r,
      checkInAt: r.checkInAt?.toISOString() ?? null,
      checkOutAt: r.checkOutAt?.toISOString() ?? null,
      blockedCheckoutAt: r.blockedCheckoutAt?.toISOString() ?? null,
    })),
  });
});

const scanSchema = z.object({
  token: z.string().trim().min(4, "Scan or enter a valid QR code."),
});

export const POST = handler(async (request: Request) => {
  const user = await requireApiUser();
  if (!isPortalModuleEnabled(user.portalNavDisabled, "/checkin")) {
    return fail("Check-In section is disabled for your account.", 403);
  }

  const body = scanSchema.parse(await request.json());
  const token = extractQrTokenFromScan(body.token);
  if (!token) {
    return fail("Invalid QR code scanned.", 400);
  }

  const today = toDayKey();
  const now = new Date();

  // Match against the short-lived cache first; on a miss (e.g. a QR created seconds ago),
  // re-check once against the live DB.
  const qrSession =
    (await findQrSessionForScan(await getCachedActiveQrSessions(today), token, today, now.getTime())) ??
    (await findQrSessionForScan(await loadActiveQrSessions(today), token, today, now.getTime()));

  if (!qrSession) {
    return fail(
      "This QR code is expired, inactive, or invalid. Scan the live QR shown by your admin.",
      400
    );
  }

  if (qrSession.date !== today) {
    return fail(
      `This QR session is for ${qrSession.date}, not today (${today}). Ask admin to generate today's QR.`,
      400
    );
  }

  if (qrSession.type === "CHECK_IN") {
    let record = null as Awaited<ReturnType<typeof prisma.checkInRecord.findUnique>>;
    let auditedInline = false;

    const claimExisting = async (row: NonNullable<typeof record>) => {
      const [updated] = await prisma.$transaction([
        prisma.checkInRecord.updateMany({
          where: { id: row.id, checkInAt: null },
          data: {
            checkInAt: now,
            checkInQrId: qrSession.id,
            status: row.checkOutAt ? "CHECKED_OUT" : "CHECKED_IN",
            totalMinutes: row.checkOutAt
              ? computeDurationMinutes(now, row.checkOutAt)
              : null,
          },
        }),
        markUserRewardDirtyOp(user.id),
      ]);
      if (updated.count === 0) {
        const latest = await prisma.checkInRecord.findUnique({
          where: { userId_date: { userId: user.id, date: today } },
        });
        return {
          duplicate: true as const,
          checkInAt: latest?.checkInAt ?? now,
          record: null,
        };
      }
      const saved = await prisma.checkInRecord.findUniqueOrThrow({
        where: { id: row.id },
      });
      return { duplicate: false as const, record: saved };
    };

    const optimisticId = crypto.randomUUID();
    try {
      const [created] = await prisma.$transaction([
        prisma.checkInRecord.create({
          data: {
            id: optimisticId,
            userId: user.id,
            date: today,
            checkInAt: now,
            checkInQrId: qrSession.id,
            status: "CHECKED_IN",
          },
        }),
        markUserRewardDirtyOp(user.id),
        prisma.auditLog.create({
          data: {
            actorId: user.id,
            action: "QR_CHECKIN",
            entity: "CheckInRecord",
            entityId: optimisticId,
            meta: JSON.stringify({
              date: today,
              qrId: qrSession.id,
              time: now.toISOString(),
            }),
          },
        }),
      ]);
      record = created;
      auditedInline = true;
    } catch (err: unknown) {
      const code = (err as { code?: string } | null)?.code;
      if (code !== "P2002") throw err;
      const raced = await prisma.checkInRecord.findUnique({
        where: { userId_date: { userId: user.id, date: today } },
      });
      if (raced?.checkInAt) {
        return fail(
          `You already checked in today at ${formatIstTime(raced.checkInAt)}.`,
          409
        );
      }
      if (raced) {
        const res = await claimExisting(raced);
        if (res.duplicate) {
          return fail(
            `You already checked in today at ${formatIstTime(res.checkInAt)}.`,
            409
          );
        }
        record = res.record;
      }
    }

    if (!record) {
      return fail("Unable to save check-in. Please retry.", 500);
    }

    if (!auditedInline) {
      await audit(user.id, "QR_CHECKIN", "CheckInRecord", record.id, {
        date: today,
        qrId: qrSession.id,
        time: now.toISOString(),
      });
    }

    return ok({
      action: "CHECK_IN",
      message: `Checked in at ${formatIstTime(now)}.`,
      record: {
        ...record,
        checkInAt: record.checkInAt?.toISOString() ?? null,
        checkOutAt: record.checkOutAt?.toISOString() ?? null,
        blockedCheckoutAt: record.blockedCheckoutAt?.toISOString() ?? null,
      },
    });
  }

  // ── CHECK_OUT flow ────────────────────────────────────────────────────────
  if (qrSession.type === "CHECK_OUT") {
    const existing = await prisma.checkInRecord.findUnique({
      where: { userId_date: { userId: user.id, date: today } },
    });

    if (existing?.checkOutAt) {
      return fail(
        `You already checked out today at ${formatIstTime(existing.checkOutAt)}.`,
        409
      );
    }

    const hasCheckIn = Boolean(existing?.checkInAt);
    const hasAdminOverride = Boolean(existing?.checkoutOverride);

    if (!hasCheckIn && !hasAdminOverride) {
      let existingId = existing?.id ?? "";
      if (existing) {
        await prisma.checkInRecord.updateMany({
          where: { id: existing.id, checkInAt: null },
          data: { blockedCheckoutAt: now },
        });
      } else {
        try {
          const created = await prisma.checkInRecord.create({
            data: {
              userId: user.id,
              date: today,
              status: "BLOCKED_CHECKOUT",
              blockedCheckoutAt: now,
            },
            select: { id: true },
          });
          existingId = created.id;
        } catch (err: unknown) {
          if ((err as { code?: string } | null)?.code !== "P2002") throw err;
        }
      }
      await audit(user.id, "QR_CHECKOUT_BLOCKED", "CheckInRecord", existingId, {
        date: today,
        reason: "Missing Check-In for date",
      });
      return fail(
        "Check-in missing for today! Without checking in, check-out is blocked. Ask an admin to revoke this lock so you can check out.",
        403
      );
    }

    if (!hasAdminOverride && minutesSinceMidnight(now) > CHECKOUT_CUTOFF_MINUTES) {
      await audit(user.id, "QR_CHECKOUT_AFTER_CUTOFF", "CheckInRecord", existing?.id ?? "", {
        date: today,
        time: now.toISOString(),
      });
      return fail(
        "Check-out QR window closed at 4:45 PM IST. Raise a Check-Out Extension Request from Check-In so an admin can mark your check-out.",
        403
      );
    }

    const totalMinutes = existing?.checkInAt
      ? computeDurationMinutes(existing.checkInAt, now)
      : null;
    const viaOverride = !hasCheckIn && hasAdminOverride;

    const [updated] = await prisma.$transaction([
      prisma.checkInRecord.updateMany({
        where: { id: existing!.id, checkOutAt: null },
        data: {
          checkOutAt: now,
          checkOutQrId: qrSession.id,
          totalMinutes,
          status: "CHECKED_OUT",
        },
      }),
      markUserRewardDirtyOp(user.id),
    ]);

    if (updated.count === 0) {
      const latest = await prisma.checkInRecord.findUnique({
        where: { userId_date: { userId: user.id, date: today } },
      });
      return fail(
        `You already checked out today at ${formatIstTime(latest?.checkOutAt ?? now)}.`,
        409
      );
    }

    const record = await prisma.checkInRecord.findUniqueOrThrow({
      where: { id: existing!.id },
    });

    await audit(user.id, "QR_CHECKOUT", "CheckInRecord", record.id, {
      date: today,
      qrId: qrSession.id,
      totalMinutes,
      viaOverride,
    });

    return ok({
      action: "CHECK_OUT",
      message: `Checked out at ${formatIstTime(now)}.`,
      record: {
        ...record,
        checkInAt: record.checkInAt?.toISOString() ?? null,
        checkOutAt: record.checkOutAt?.toISOString() ?? null,
        blockedCheckoutAt: record.blockedCheckoutAt?.toISOString() ?? null,
      },
    });
  }

  return fail("Unsupported QR session type.", 400);
});
