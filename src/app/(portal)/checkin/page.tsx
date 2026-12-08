import type { Metadata } from "next";

import { PageHeader } from "@/components/shell/PageHeader";
import { requirePortalModule } from "@/lib/auth";
import { toDayKey } from "@/lib/dates";
import { prisma } from "@/lib/prisma";

import { CheckInClient, type CheckInRow } from "./CheckInClient";

export const metadata: Metadata = { title: "Check-In" };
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
      checkoutOverride: true,
      checkoutOverrideNote: true,
      blockedCheckoutAt: true,
      rewardPenalty: true,
      status: true,
    },
  });

  const rows: CheckInRow[] = records.map((r) => ({
    id: r.id,
    date: r.date,
    checkInAt: r.checkInAt?.toISOString() ?? null,
    checkOutAt: r.checkOutAt?.toISOString() ?? null,
    totalMinutes: r.totalMinutes,
    checkoutOverride: r.checkoutOverride,
    checkoutOverrideNote: r.checkoutOverrideNote,
    blockedCheckoutAt: r.blockedCheckoutAt?.toISOString() ?? null,
    rewardPenalty: r.rewardPenalty,
    status: r.status,
  }));

  return (
    <div>
      <PageHeader
        title="Check-In"
        description="Scan the studio's dynamic Check-In and Check-Out QR codes or enter the live 6-digit code to track daily studio hours."
      />

      <CheckInClient
        today={today}
        initialRecords={rows}
        initialQrToken={initialQr}
        openScannerInitially={openScannerInitially}
      />
    </div>
  );
}
