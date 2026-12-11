import type { Metadata } from "next";

import { PageHeader } from "@/components/shell/PageHeader";
import { requirePortalModule } from "@/lib/auth";
import { CHECKOUT_CUTOFF_MINUTES } from "@/lib/constants";
import { minutesSinceMidnight, toDayKey } from "@/lib/dates";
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
  const afterCheckoutCutoff = minutesSinceMidnight() > CHECKOUT_CUTOFF_MINUTES;
  const sp = (await searchParams) ?? {};
  const initialQr = typeof sp.qr === "string" && sp.qr.trim() ? sp.qr.trim() : null;
  const openScannerInitially = sp.scan === "1" && !initialQr;

  const [records, checkoutExtensions] = await Promise.all([
    prisma.checkInRecord.findMany({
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
    }),
    prisma.extensionRequest.findMany({
      where: { userId: user.id, type: "CHECKOUT" },
      orderBy: { date: "desc" },
      select: { date: true, status: true, remark: true },
    }),
  ]);

  const rows: CheckInRow[] = records.map((r) => ({
    id: r.id,
    date: r.date,
    checkInAt: r.checkInAt?.toISOString() ?? null,
    checkOutAt: r.checkOutAt?.toISOString() ?? null,
    totalMinutes: r.totalMinutes,
    checkoutOverride: r.checkoutOverride,
    checkoutViaExtension: r.checkoutViaExtension,
    checkoutOverrideNote: r.checkoutOverrideNote,
    blockedCheckoutAt: r.blockedCheckoutAt?.toISOString() ?? null,
    rewardPenalty: r.rewardPenalty,
    status: r.status,
  }));

  const extMap = Object.fromEntries(
    checkoutExtensions.map((e) => [e.date, { status: e.status, remark: e.remark }])
  );

  return (
    <div>
      <PageHeader
        title="Check-In / Out"
        description="Scan the studio's dynamic Check-In and Check-Out QR codes before 4:45 PM IST to track daily studio hours."
      />

      <CheckInClient
        today={today}
        initialRecords={rows}
        initialQrToken={initialQr}
        openScannerInitially={openScannerInitially}
        initialAfterCutoff={afterCheckoutCutoff}
        initialCheckoutExtensions={extMap}
      />
    </div>
  );
}
