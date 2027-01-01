import type { Metadata } from "next";
import { after } from "next/server";

import { PageHeader } from "@/components/shell/PageHeader";
import { requirePortalModule } from "@/lib/auth";
import { markSectionViewed } from "@/lib/badge-tracking";
import { parseAnnouncementFormSchemaWithMeta } from "@/lib/announcement-form";
import { visibleNotifications } from "@/lib/queries";

import { AnnouncementsClient, type AnnouncementRow } from "./AnnouncementsClient";

export const metadata: Metadata = { title: "Announcements" };
export const dynamic = "force-dynamic";

export default async function AnnouncementsPage({
  searchParams,
}: {
  searchParams: Promise<{ open?: string }>;
}) {
  const user = await requirePortalModule("/announcements");
  const [items, params] = await Promise.all([visibleNotifications(user), searchParams]);

  after(async () => {
    await markSectionViewed(user.id, "announcements");
  });

  const rows: AnnouncementRow[] = items.map((item) => {
    const formMeta = parseAnnouncementFormSchemaWithMeta(item.formSchemaJson);
    return {
      id: item.id,
      title: item.title,
      body: item.body,
      category: item.category,
      pinned: item.pinned,
      link: item.link,
      formFields: formMeta.fields,
      formDeadline: formMeta.deadline,
      allowResponseEdit: item.allowResponseEdit,
      createdAt: item.createdAt.toISOString(),
      read: item.read,
      attachments: item.attachments,
      followUps: item.followUps ?? [],
    };
  });

  const unread = rows.filter((row) => !row.read).length;

  return (
    <div>
      <PageHeader
        title="Announcements"
        description={
          unread > 0
            ? `${unread} unread ${unread === 1 ? "notice" : "notices"} waiting for you. Open any notice to mark it read.`
            : "You are all caught up on programme announcements."
        }
      />
      <AnnouncementsClient items={rows} initialOpenId={params.open ?? null} />
    </div>
  );
}
