import type { Metadata } from "next";

import { PageHeader } from "@/components/shell/PageHeader";
import { LinkButton } from "@/components/ui/Button";
import { StatGrid, StatTile } from "@/components/ui/StatTile";
import { requirePermission, requireUser } from "@/lib/auth";
import { markSectionViewed } from "@/lib/badge-tracking";
import { prisma } from "@/lib/prisma";
import { getPsSlotDisplayState } from "@/lib/ps-slot";

import { ApprovalsClient, type ApprovalRow } from "./ApprovalsClient";

export const metadata: Metadata = { title: "PS Slots" };
export const dynamic = "force-dynamic";

export default async function ConsolePassesPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  await requirePermission("permActivityApproval");
  const user = await requireUser();
  await markSectionViewed(user.id, "console_passes");
  const params = await searchParams;
  const filter = params.status ?? "ALL";

  const passes = await prisma.activityPass.findMany({
    where: { status: { not: "CANCELLED" } },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    take: 250,
    select: {
      id: true,
      date: true,
      fromTime: true,
      toTime: true,
      destination: true,
      reason: true,
      category: true,
      status: true,
      passCode: true,
      remark: true,
      createdAt: true,
      reviewer: { select: { name: true } },
      user: { select: { id: true, name: true, rollNo: true, department: true, domain: true, year: true, mobile: true } },
    },
  });

  const now = new Date();
  let scheduledCount = 0;
  let awaitingCount = 0;
  let completedCount = 0;
  let notCompletedCount = 0;

  const rows: ApprovalRow[] = passes.map((pass) => {
    const displayState = getPsSlotDisplayState(pass.status, pass.date, pass.toTime, now);
    if (displayState === "COMPLETED") completedCount++;
    else if (displayState === "NOT_COMPLETED") notCompletedCount++;
    else if (displayState === "AWAITING_STATUS") awaitingCount++;
    else scheduledCount++;

    return {
      id: pass.id,
      date: pass.date,
      fromTime: pass.fromTime,
      toTime: pass.toTime,
      destination: pass.destination,
      reason: pass.reason,
      category: pass.category,
      status: pass.status,
      displayState,
      passCode: pass.passCode,
      remark: pass.remark,
      createdAt: pass.createdAt.toISOString(),
      reviewerName: pass.reviewer?.name ?? null,
      student: pass.user,
    };
  });

  return (
    <div>
      <PageHeader
        title="PS Slots"
        description="List view of all student PS course slot bookings, timings, and post-slot course completion statuses."
        actions={
          <LinkButton href="/api/export?table=passes" variant="secondary" icon="download" size="sm">
            Export CSV
          </LinkButton>
        }
      />

      <StatGrid>
        <StatTile label="Total PS Slots" value={rows.length} icon="ticket" tone="blue" caption="Recent slot bookings" />
        <StatTile label="Scheduled" value={scheduledCount} icon="calendar" tone="slate" caption="Upcoming or in progress" />
        <StatTile label="Completed" value={completedCount} icon="check-circle" tone="green" caption="Course finished" />
        <StatTile
          label="Not Completed / Awaiting"
          value={notCompletedCount + awaitingCount}
          icon="clock"
          tone={awaitingCount + notCompletedCount > 0 ? "amber" : "slate"}
          caption={`${notCompletedCount} not completed · ${awaitingCount} awaiting status`}
        />
      </StatGrid>

      <ApprovalsClient passes={rows} filter={filter} />
    </div>
  );
}
