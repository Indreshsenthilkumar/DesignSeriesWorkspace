import type { Metadata } from "next";

import { PageHeader } from "@/components/shell/PageHeader";
import { StatGrid, StatTile } from "@/components/ui/StatTile";
import { requirePermission } from "@/lib/auth";
import { doesUserMatchTargets, parseAudienceTargets, summarizeAudienceTargets } from "@/lib/notifications";
import { parseAnnouncementFormSchemaWithMeta } from "@/lib/announcement-form";
import { prisma } from "@/lib/prisma";
import { filterOptions } from "@/lib/queries";

import { AnnouncementConsole, type AudienceMember, type PublishedRow } from "./AnnouncementConsole";

export const metadata: Metadata = { title: "Announcements" };
export const dynamic = "force-dynamic";

export default async function ConsoleAnnouncementsPage() {
  await requirePermission("permNotifications");

  const [notifications, options, activeUsers] = await Promise.all([
    prisma.notification.findMany({
      orderBy: [{ createdAt: "desc" }],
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
        formSchemaJson: true,
        allowResponseEdit: true,
        createdAt: true,
        author: { select: { name: true } },
        _count: { select: { reads: true, responses: true } },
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

  const notifIds = notifications.map((n) => n.id);
  const followUps =
    notifIds.length > 0 && prisma.notificationFollowUp
      ? await prisma.notificationFollowUp
          .findMany({
            where: { notificationId: { in: notifIds } },
            orderBy: { createdAt: "asc" },
            select: {
              id: true,
              notificationId: true,
              body: true,
              createdAt: true,
              author: { select: { name: true } },
            },
          })
          .catch(() => [])
      : [];

  const followUpsByNotif = new Map<
    string,
    Array<{ id: string; body: string; createdAt: string; authorName: string }>
  >();
  for (const f of followUps) {
    const arr = followUpsByNotif.get(f.notificationId) ?? [];
    arr.push({
      id: f.id,
      body: f.body,
      createdAt: f.createdAt.toISOString(),
      authorName: f.author.name,
    });
    followUpsByNotif.set(f.notificationId, arr);
  }

  const rows: PublishedRow[] = notifications
    .map((item) => {
      const targets = parseAudienceTargets(item);
      const targetedCount = members.filter((u) => doesUserMatchTargets(u, targets)).length;
      const summaryInfo = summarizeAudienceTargets(targets);
      const threadFollowUps = followUpsByNotif.get(item.id) ?? [];

      const formMeta = parseAnnouncementFormSchemaWithMeta(item.formSchemaJson);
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
        responseCount: item._count.responses,
        formFields: formMeta.fields,
        formDeadline: formMeta.deadline,
        allowResponseEdit: item.allowResponseEdit,
        targetCount: Math.max(targetedCount, item._count.reads),
        attachments: item.attachments,
        followUps: threadFollowUps,
      };
    })
    .sort((a, b) => {
      const aLatest = a.followUps?.[a.followUps.length - 1]?.createdAt ?? a.createdAt;
      const bLatest = b.followUps?.[b.followUps.length - 1]?.createdAt ?? b.createdAt;
      return bLatest.localeCompare(aLatest);
    });

  const audienceSize = members.length;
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

      <StatGrid className="lg:grid-cols-3">
        <StatTile label="Published" value={rows.length} icon="bell" tone="blue" caption="Most recent 80 shown" />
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
