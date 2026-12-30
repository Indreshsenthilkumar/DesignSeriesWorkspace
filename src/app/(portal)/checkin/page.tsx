import type { Metadata } from "next";

import { serializeCheckInRecord } from "@/app/api/checkin/route";
import { PageHeader } from "@/components/shell/PageHeader";
import { requirePortalModule } from "@/lib/auth";
import { CHECKIN_OPEN_MINUTES, CHECKOUT_CUTOFF_MINUTES } from "@/lib/constants";
import { addDays, isSundayDayKey, toDayKey } from "@/lib/dates";
import { doesHolidayApplyToUser } from "@/lib/holidays";
import { prisma } from "@/lib/prisma";
import { resolvePolicyForYear } from "@/lib/rewards-engine";

import { CheckInClient, type CheckInRow } from "./CheckInClient";
import { CheckInTabs } from "./CheckInTabs";

export const metadata: Metadata = { title: "Check-In / Out" };
export const dynamic = "force-dynamic";

const DAILY_EXPECTED_MINUTES = CHECKOUT_CUTOFF_MINUTES - CHECKIN_OPEN_MINUTES; // 465 mins (8:45 AM - 4:30 PM)

function extractTxDate(tx: { entityId: string; meta: string }): string | null {
  if (tx.entityId.startsWith("checkin_")) {
    const candidate = tx.entityId.slice("checkin_".length);
    if (/^\d{4}-\d{2}-\d{2}$/.test(candidate)) return candidate;
  }
  if (tx.meta) {
    try {
      const parsed = JSON.parse(tx.meta) as { date?: string };
      if (parsed?.date && /^\d{4}-\d{2}-\d{2}$/.test(parsed.date)) return parsed.date;
    } catch {
      /* ignore */
    }
  }
  return null;
}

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

  const [records, scheduledHolidays, checkinDeductions, activePolicy] = await Promise.all([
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
    }),
    prisma.scheduledHoliday.findMany({
      where: { date: { lte: today } },
      select: {
        date: true,
        targetType: true,
        targetYears: true,
        targetDomains: true,
        targetUserIds: true,
      },
    }),
    prisma.rewardTransaction.findMany({
      where: {
        userId: user.id,
        category: "CHECKIN",
        points: { lt: 0 },
      },
      orderBy: { createdAt: "desc" },
      take: 180,
      select: {
        entityId: true,
        meta: true,
        points: true,
        reason: true,
      },
    }),
    prisma.rewardPolicy.findFirst({
      where: { isActive: true },
      orderBy: { updatedAt: "desc" },
      include: { rules: true, yearConfigs: true },
    }),
  ]);

  const deductionByDate = new Map<string, { points: number; reason: string }>();
  for (const tx of checkinDeductions) {
    const d = extractTxDate(tx);
    if (!d) continue;
    const prev = deductionByDate.get(d);
    const absPts = Math.abs(tx.points);
    deductionByDate.set(d, {
      points: (prev?.points ?? 0) + absPts,
      reason: prev?.reason ? prev.reason : tx.reason,
    });
  }

  const serializedRows: CheckInRow[] = records.map((r) => {
    const base = serializeCheckInRecord(r);
    const ded = deductionByDate.get(r.date);
    const deductedPoints = ded?.points ?? (r.rewardPenalty && r.rewardPenalty > 0 ? r.rewardPenalty : null);
    return {
      ...base,
      deductedPoints,
      deductionReason: ded?.reason ?? null,
    };
  });

  // Include missed dates that had a CHECKIN reward deduction even if no CheckInRecord was created
  const existingDateSet = new Set(serializedRows.map((r) => r.date));
  for (const [date, ded] of deductionByDate.entries()) {
    if (!existingDateSet.has(date)) {
      serializedRows.push({
        id: `missed-${date}`,
        date,
        checkInAt: null,
        checkOutAt: null,
        totalMinutes: 0,
        completedSessionCount: 0,
        hasOpenSession: false,
        isMultiSession: false,
        checkoutOverride: false,
        checkoutViaExtension: false,
        checkoutOverrideNote: "",
        blockedCheckoutAt: null,
        rewardPenalty: ded.points,
        status: "MISSED",
        sessions: [],
        deductedPoints: ded.points,
        deductionReason: ded.reason,
      });
    }
  }
  serializedRows.sort((a, b) => b.date.localeCompare(a.date));

  // Attendance % calculation:
  // (total present hours / total expected hours from 8:45 AM to 4:30 PM except Sundays & scheduled holidays) * 100
  const holidayDateSet = new Set(
    scheduledHolidays
      .filter((h) => doesHolidayApplyToUser(h, { id: user.id, year: user.year, domain: user.domain }))
      .map((h) => h.date)
  );

  const effectivePolicy = activePolicy ? resolvePolicyForYear(activePolicy, user.year) : null;
  const earliestRecordDate =
    serializedRows.length > 0 ? serializedRows[serializedRows.length - 1].date : today;
  const calcStartDate = effectivePolicy?.startDate || earliestRecordDate;

  let workingDays = 0;
  let cursor = calcStartDate;
  let safety = 0;
  while (cursor <= today && safety < 400) {
    safety += 1;
    if (!isSundayDayKey(cursor) && !holidayDateSet.has(cursor)) {
      workingDays += 1;
    }
    cursor = addDays(cursor, 1);
  }

  const expectedMinutes = workingDays * DAILY_EXPECTED_MINUTES;
  const presentMinutes = records.reduce(
    (sum, r) =>
      r.date >= calcStartDate && r.date <= today && typeof r.totalMinutes === "number" && r.totalMinutes > 0
        ? sum + r.totalMinutes
        : sum,
    0
  );
  const percentage =
    expectedMinutes > 0
      ? Math.min(100, Math.round((presentMinutes / expectedMinutes) * 1000) / 10)
      : 100;

  if (openScannerInitially) {
    return (
      <div>
        <PageHeader
          title="QR Scanner"
          description="Scan Check-In / Check-Out or Activity QR, or enter 6-digit OTP."
        />
        <CheckInClient
          today={today}
          serverNow={Date.now()}
          initialRecords={serializedRows}
          initialQrToken={initialQr}
          openScannerInitially
          scannerOnly
          attendanceSummary={{
            percentage,
            presentMinutes,
            expectedMinutes,
            workingDays,
          }}
        />
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Check-In / Out"
        description="Multi-session studio attendance · 8:45 AM – 4:30 PM IST."
      />

      <CheckInTabs
        regularView={
          <CheckInClient
            today={today}
            serverNow={Date.now()}
            initialRecords={serializedRows}
            initialQrToken={initialQr}
            openScannerInitially={openScannerInitially}
            attendanceSummary={{
              percentage,
              presentMinutes,
              expectedMinutes,
              workingDays,
            }}
          />
        }
      />
    </div>
  );
}
