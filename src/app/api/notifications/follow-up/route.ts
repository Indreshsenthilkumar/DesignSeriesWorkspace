import { revalidateTag } from "next/cache";
import { z } from "zod";

import { audit, fail, handler, ok } from "@/lib/api";
import { stripAnnouncementFormatting } from "@/lib/announcement-format";
import { requirePermission } from "@/lib/auth";
import { doesUserMatchTargets, parseAudienceTargets } from "@/lib/notifications";
import { prisma } from "@/lib/prisma";
import { sendUserPush } from "@/lib/push";

const createFollowUpSchema = z.object({
  notificationId: z.string().min(1),
  body: z.string().trim().min(2, "Write the follow-up message.").max(4000),
});

export const POST = handler(async (request: Request) => {
  const author = await requirePermission("permNotifications");
  const data = createFollowUpSchema.parse(await request.json());

  if (!prisma.notificationFollowUp) {
    return fail("Follow-up table is not migrated yet. Apply the pending migration.", 503);
  }

  const notification = await prisma.notification.findUnique({
    where: { id: data.notificationId },
    select: {
      id: true,
      title: true,
      audience: true,
      audienceValue: true,
      audienceTargets: true,
    },
  });

  if (!notification) {
    return fail("Announcement not found.", 404);
  }

  const followUp = await prisma.$transaction(async (tx) => {
    const created = await tx.notificationFollowUp.create({
      data: {
        notificationId: notification.id,
        authorId: author.id,
        body: data.body,
      },
      select: {
        id: true,
        notificationId: true,
        body: true,
        createdAt: true,
        author: { select: { name: true } },
      },
    });

    // Mark the thread unread again for recipients so the follow-up surfaces like a Gmail reply.
    await tx.notificationRead.deleteMany({
      where: { notificationId: notification.id },
    });

    return created;
  });

  await audit(author.id, "NOTIFICATION_FOLLOWUP", "Notification", notification.id, {
    followUpId: followUp.id,
  });

  revalidateTag("notifications", { expire: 0 });

  const targets = parseAudienceTargets(notification);
  const preview = stripAnnouncementFormatting(data.body).replace(/\s+/g, " ").trim().slice(0, 140);

  const sendFollowUpPushes = async () => {
    const candidates = await prisma.user.findMany({
      where: {
        systemStatus: "ACTIVE",
        announcementPushEnabled: true,
        pushSubscriptions: { some: { isActive: true } },
      },
      select: {
        id: true,
        year: true,
        domain: true,
        role: true,
      },
    });

    const eligible = candidates.filter((u) => doesUserMatchTargets(u, targets));
    const BATCH = 15;
    for (let i = 0; i < eligible.length; i += BATCH) {
      const slice = eligible.slice(i, i + BATCH);
      await Promise.allSettled(
        slice.map((u) =>
          sendUserPush({
            userId: u.id,
            title: `Follow-up · ${notification.title}`,
            body: preview || "New follow-up update posted.",
            tag: `announcement-followup-${followUp.id}`,
            url: `/announcements?open=${encodeURIComponent(notification.id)}`,
          }).catch(() => {})
        )
      );
    }
  };

  await Promise.race([
    sendFollowUpPushes().catch(() => {}),
    new Promise<void>((resolve) => setTimeout(resolve, 6000)),
  ]);

  return ok(
    {
      id: followUp.id,
      notificationId: followUp.notificationId,
      body: followUp.body,
      createdAt: followUp.createdAt.toISOString(),
      authorName: followUp.author.name,
    },
    201
  );
});

export const DELETE = handler(async (request: Request) => {
  const actor = await requirePermission("permNotifications");
  const { id } = z.object({ id: z.string().min(1) }).parse(await request.json());

  if (!prisma.notificationFollowUp) {
    return fail("Follow-up table is not migrated yet.", 503);
  }

  const existing = await prisma.notificationFollowUp.findUnique({
    where: { id },
    select: { id: true, notificationId: true },
  });
  if (!existing) return fail("Follow-up not found.", 404);

  await prisma.notificationFollowUp.delete({ where: { id } });
  await audit(actor.id, "NOTIFICATION_FOLLOWUP_DELETE", "Notification", existing.notificationId, {
    followUpId: id,
  });

  revalidateTag("notifications", { expire: 0 });
  return ok({ deleted: true, id });
});
