import type { Metadata } from "next";

import { PageHeader } from "@/components/shell/PageHeader";
import { requirePortalModule } from "@/lib/auth";
import { serializeCheckInRecord } from "@/app/api/checkin/route";
import { toDayKey } from "@/lib/dates";
import { prisma } from "@/lib/prisma";

import { CheckInClient, type CheckInRow } from "./CheckInClient";

export const metadata: Metadata = { title: "Check-In / Out" };
export const dynamic = "force-dynamic";

export default async function CheckInPage({
  searchParams,
}: {
  searchParams?: Promise<{ qr?: string; scan?: string }>;
}) {
  const user = await requirePortalModule("/checkin");
  const today = toDayKey();
  const sp = (await searchParams) ?? {};
  const initialQr = typeof sp.qr === "string" && sp.qr.trim() ? sp.qr.trim() : null;
  const openScannerInitially = sp.scan === "1" && !initialQr;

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
      completedSessionCount: true,
      hasOpenSession: true,
      isMultiSession: true,
      checkoutOverride: true,
      checkoutViaExtension: true,
      checkoutOverrideNote: true,
      blockedCheckoutAt: true,
      rewardPenalty: true,
      status: true,
      sessions: {
        orderBy: { sessionNumber: "asc" },
        select: {
          id: true,
          sessionNumber: true,
          checkInAt: true,
          checkOutAt: true,
          durationMinutes: true,
          status: true,
          source: true,
          correctionReason: true,
          correctedBy: true,
          correctedAt: true,
        },
      },
    },
  });

  const rows: CheckInRow[] = records.map(serializeCheckInRecord);

  return (
    <div>
      <PageHeader
        title="Check-In / Out"
        description="Scan the dynamic Check-In and Check-Out QR codes (8:40 AM – 4:40 PM IST) to log multiple campus sessions."
      />

      <CheckInClient
        today={today}
        serverNow={Date.now()}
        initialRecords={rows}
        initialQrToken={initialQr}
        openScannerInitially={openScannerInitially}
      />
    </div>
  );
}
