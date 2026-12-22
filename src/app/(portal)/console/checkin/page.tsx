import type { Metadata } from "next";

import { PageHeader } from "@/components/shell/PageHeader";
import { requirePermission } from "@/lib/auth";
import { toDayKey } from "@/lib/dates";
import { prisma } from "@/lib/prisma";
import { filterOptions } from "@/lib/queries";
import { rotatingSecretFor } from "@/lib/qr-rotation-server";

import {
  AdminCheckInConsole,
  type AdminCheckInRosterRow,
  type AdminQrSession,
} from "./AdminCheckInConsole";
import { ConsoleCheckInTabs } from "./ConsoleCheckInTabs";

export const metadata: Metadata = { title: "Check-In/Out QR & log" };
export const dynamic = "force-dynamic";

export default async function ConsoleCheckInPage() {
  await requirePermission("permCheckIn");
  const today = toDayKey();

  const [sessions, students, records, options] = await Promise.all([
    prisma.checkInQrSession.findMany({
      where: { date: today },
      orderBy: [{ isActive: "desc" }, { updatedAt: "desc" }],
      include: { createdBy: { select: { id: true, name: true } } },
    }),
    prisma.user.findMany({
      where: {
        role: { in: ["STUDENT", "STUDENT_ADMIN"] },
        systemStatus: "ACTIVE",
      },
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        rollNo: true,
        domain: true,
        year: true,
      },
    }),
    prisma.checkInRecord.findMany({
      where: { date: today },
      include: {
        unlocker: { select: { id: true, name: true } },
        sessions: {
          orderBy: { sessionNumber: "asc" },
          include: { corrector: { select: { id: true, name: true } } },
        },
      },
    }),
    filterOptions(),
  ]);

  const byUser = new Map(records.map((r) => [r.userId, r]));

  const initialRows: AdminCheckInRosterRow[] = students.map((s) => {
    const rec = byUser.get(s.id) ?? null;
    return {
      student: s,
      record: rec
        ? {
            id: rec.id,
            date: rec.date,
            checkInAt: rec.checkInAt?.toISOString() ?? null,
            checkOutAt: rec.checkOutAt?.toISOString() ?? null,
            totalMinutes: rec.totalMinutes,
            completedSessionCount: rec.completedSessionCount,
            hasOpenSession: rec.hasOpenSession,
            isMultiSession: rec.isMultiSession,
            checkoutOverride: rec.checkoutOverride,
            checkoutOverrideNote: rec.checkoutOverrideNote,
            checkoutOverrideAt: rec.checkoutOverrideAt?.toISOString() ?? null,
            unlockerName: rec.unlocker?.name ?? null,
            blockedCheckoutAt: rec.blockedCheckoutAt?.toISOString() ?? null,
            rewardPenalty: rec.rewardPenalty,
            status: rec.status,
            sessions: rec.sessions.map((sess) => ({
              id: sess.id,
              sessionNumber: sess.sessionNumber,
              checkInAt: sess.checkInAt.toISOString(),
              checkOutAt: sess.checkOutAt?.toISOString() ?? null,
              durationMinutes: sess.durationMinutes,
              status: sess.status,
              source: sess.source,
              correctionReason: sess.correctionReason,
              correctedBy: sess.correctedBy,
              correctedByName: sess.corrector?.name ?? null,
              correctedAt: sess.correctedAt?.toISOString() ?? null,
            })),
          }
        : null,
    };
  });

  const initialSessions: AdminQrSession[] = sessions.map((s) => ({
    id: s.id,
    date: s.date,
    type: s.type as "CHECK_IN" | "CHECK_OUT",
    token: s.token,
    label: s.label,
    isActive: s.isActive,
    autoRotateSec: s.autoRotateSec,
    rotatingSecret: s.autoRotateSec > 0 ? rotatingSecretFor(s) : null,
    createdByName: s.createdBy.name,
    updatedAt: s.updatedAt.toISOString(),
  }));

  return (
    <div>
      <PageHeader
        title="Check-In/Out QR & log"
        description="Generate dynamic Check-In/Out QR codes (8:45 AM – 4:30 PM IST), review multi-session logs, and edit session timestamps."
      />

      <ConsoleCheckInTabs
        regularView={
          <AdminCheckInConsole
            today={today}
            serverNow={Date.now()}
            initialSessions={initialSessions}
            initialRows={initialRows}
            options={options}
          />
        }
      />
    </div>
  );
}
