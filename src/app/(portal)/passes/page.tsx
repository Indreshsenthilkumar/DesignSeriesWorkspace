import type { Metadata } from "next";

import { PageHeader } from "@/components/shell/PageHeader";
import { requireUser } from "@/lib/auth";
import { markSectionViewed } from "@/lib/badge-tracking";
import { prisma } from "@/lib/prisma";

import { PassesClient, type PassRow } from "./PassesClient";

export const metadata: Metadata = { title: "PS Slot" };
export const dynamic = "force-dynamic";

export default async function PassesPage() {
  const user = await requireUser();
  await markSectionViewed(user.id, "passes");

  const passes = await prisma.activityPass.findMany({
    where: { userId: user.id, status: { not: "CANCELLED" } },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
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
      reviewedAt: true,
      createdAt: true,
      reviewer: { select: { name: true } },
    },
  });

  const rows: PassRow[] = passes.map((pass) => ({
    id: pass.id,
    date: pass.date,
    fromTime: pass.fromTime,
    toTime: pass.toTime,
    destination: pass.destination,
    reason: pass.reason,
    category: pass.category,
    status: pass.status,
    passCode: pass.passCode,
    remark: pass.remark,
    reviewerName: pass.reviewer?.name ?? null,
    reviewedAt: pass.reviewedAt?.toISOString() ?? null,
    createdAt: pass.createdAt.toISOString(),
  }));

  return (
    <div>
      <PageHeader
        title="PS Slot"
        description="Book PS course slots with course name, level, date, and timing. Once a slot's To time ends, record whether you completed the course."
      />

      <PassesClient
        passes={rows}
        holder={{
          name: user.name,
          rollNo: user.rollNo,
          department: user.department,
          year: user.year,
          domain: user.domain,
          mentorName: user.mentorName,
        }}
      />
    </div>
  );
}
