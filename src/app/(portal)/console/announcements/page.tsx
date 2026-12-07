import type { Metadata } from "next";

import { PageHeader } from "@/components/shell/PageHeader";
import { StatGrid, StatTile } from "@/components/ui/StatTile";
import { requirePermission } from "@/lib/auth";
import { doesUserMatchTargets, parseAudienceTargets, summarizeAudienceTargets } from "@/lib/notifications";
import { prisma } from "@/lib/prisma";
import { filterOptions } from "@/lib/queries";

import { AnnouncementConsole, type AudienceMember, type PublishedRow } from "./AnnouncementConsole";

export const metadata: Metadata = { title: "Announcements" };
export const dynamic = "force-dynamic";

export default async function ConsoleAnnouncementsPage() {
  await requirePermission("permNotifications");

  const [notifications, options, activeUsers] = await Promise.all([
    prisma.notification.findMany({
      orderBy: [{ pinned: "desc" }, { createdAt: "desc" }],
      take: 80,
      select: {
        id: true,
        title: true,
        body: true,
        category: true,
        audience: true,
        audienceValue: true,
        audienceTargets: true,
        pinned: true,
        link: true,
        createdAt: true,
        author: { select: { name: true } },
        _count: { select: { reads: true } },
        attachments: {
          orderBy: { createdAt: "asc" },
          select: { id: true, fileName: true, mimeType: true, sizeBytes: true },
        },
      },
    }),
    filterOptions(),
    prisma.user.findMany({
      where: { systemStatus: "ACTIVE" },
      orderBy: [{ name: "asc" }],
      select: {
        id: true,
        name: true,
        rollNo: true,
        department: true,
        year: true,
        domain: true,
        role: true,
      },
    }),
  ]);

  const members: AudienceMember[] = activeUsers;

  const rows: PublishedRow[] = notifications.map((item) => {
    const targets = parseAudienceTargets(item);
    const targetedCount = members.filter((u) => doesUserMatchTargets(u, targets)).length;
    const summaryInfo = summarizeAudienceTargets(targets);

    return {
      id: item.id,
      title: item.title,
      body: item.body,
      category: item.category,
      audience: item.audience,
      audienceValue: item.audienceValue,
      audienceTargets: targets,
      audienceSummary: summaryInfo.summary,
      pinned: item.pinned,
      link: item.link,
      createdAt: item.createdAt.toISOString(),
      authorName: item.author.name,
      readCount: item._count.reads,
      targetCount: Math.max(targetedCount, item._count.reads),
      attachments: item.attachments,
    };
  });

  const audienceSize = members.length;
  const pinned = rows.filter((r) => r.pinned).length;
  const totalTargeted = rows.reduce((sum, r) => sum + r.targetCount, 0);
  const totalReads = rows.reduce((sum, r) => sum + r.readCount, 0);
  const avgReadRate =
    totalTargeted > 0 ? Math.min(100, Math.round((totalReads / totalTargeted) * 100)) : 0;

  return (
    <div>
      <PageHeader
        title="Announcements"
        description="Publish notices to everyone, combine multiple years, domains, or roles, or target specific students — and inspect live read & unread receipts."
      />

      <StatGrid>
        <StatTile label="Published" value={rows.length} icon="bell" tone="blue" caption="Most recent 80 shown" />
        <StatTile label="Pinned" value={pinned} icon="pin" tone={pinned > 3 ? "amber" : "green"} caption={pinned > 3 ? "Consider unpinning some" : "Held at the top"} />
        <StatTile label="Audience" value={audienceSize} icon="users" tone="slate" caption="Active accounts" />
        <StatTile
          label="Average read rate"
          value={`${avgReadRate}%`}
          icon="eye"
          tone={avgReadRate >= 60 ? "green" : avgReadRate >= 30 ? "amber" : "red"}
          caption="Across targeted recipients"
        />
      </StatGrid>

      <AnnouncementConsole
        published={rows}
        options={{ years: options.years, domains: options.domains }}
        members={members}
        audienceSize={audienceSize}
      />
    </div>
  );
}
