import type { Metadata } from "next";

import { PageHeader } from "@/components/shell/PageHeader";
import { StatGrid, StatTile } from "@/components/ui/StatTile";
import { requirePermission } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

import { ExtensionsClient, type ExtensionRow } from "./ExtensionsClient";

export const metadata: Metadata = { title: "Extension requests" };
export const dynamic = "force-dynamic";

export default async function ExtensionsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  await requirePermission("permExtensionRequest");
  const status = (await searchParams).status ?? "PENDING";

  const [rows, counts, userCounts] = await Promise.all([
    prisma.extensionRequest.findMany({
      where: status === "ALL" ? {} : { status },
      orderBy: status === "PENDING" ? { createdAt: "asc" } : { createdAt: "desc" },
      take: 500,
      select: {
        id: true, date: true, type: true, reason: true, status: true, remark: true, createdAt: true,
        reviewer: { select: { name: true } },
        user: { select: { id: true, name: true, rollNo: true, domain: true, year: true } },
      },
    }),
    Promise.all([
      prisma.extensionRequest.count({ where: { status: "PENDING" } }),
      prisma.extensionRequest.count({ where: { status: "APPROVED" } }),
      prisma.extensionRequest.count({ where: { status: "REJECTED" } }),
    ]),
    prisma.extensionRequest.groupBy({
      by: ["userId"],
      _count: { id: true },
    }),
  ]);

  const [pending, approved, rejected] = counts;
  const countByUser = new Map<string, number>(
    userCounts.map((c) => [c.userId, c._count.id])
  );

  const requests: ExtensionRow[] = rows.map((row) => ({
    id: row.id,
    date: row.date,
    type: row.type || "WORKLOG",
    reason: row.reason,
    status: row.status,
    remark: row.remark,
    createdAt: row.createdAt.toISOString(),
    reviewerName: row.reviewer?.name ?? null,
    extensionCount: countByUser.get(row.user.id) ?? 1,
    student: row.user,
  }));

  return (
    <div>
      <PageHeader
        title="Extension requests"
        description="Review worklog reopen requests (closed after 8:00 PM) and late check-out requests (closed after 4:45 PM IST). Approving a Check-Out extension marks the student checked out automatically."
      />

      <StatGrid className="sm:grid-cols-3 lg:grid-cols-3">
        <StatTile
          label="Waiting on you"
          value={pending}
          icon="clock"
          tone={pending > 0 ? "amber" : "green"}
          caption={pending === 0 ? "Queue is clear" : "Dates stay locked until decided"}
        />
        <StatTile label="Granted" value={approved} icon="check-circle" tone="green" caption="All time" />
        <StatTile label="Rejected" value={rejected} icon="close" tone="slate" />
      </StatGrid>

      <ExtensionsClient requests={requests} filter={status} />
    </div>
  );
}
