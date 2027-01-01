import { revalidateTag } from "next/cache";
import { after } from "next/server";
import { z } from "zod";

import { audit, fail, handler, ok } from "@/lib/api";
import { requireApiPermission, requireApiUser } from "@/lib/auth";
import { NOTIFICATION_AUDIENCE, NOTIFICATION_CATEGORY } from "@/lib/constants";
import {
  doesUserMatchTargets,
  normalizeAudienceTargets,
  parseAudienceTargets,
  summarizeAudienceTargets,
  type NotificationAudienceTargets,
} from "@/lib/notifications";
import {
  parseAnnouncementFormSchema,
  serializeAnnouncementFormSchema,
} from "@/lib/announcement-form";
import { prisma } from "@/lib/prisma";
import {
  recoverPendingAnnouncementPushes,
  seedAnnouncementPushOutbox,
  sendAnnouncementPush,
} from "@/lib/push";
import { visibleNotifications } from "@/lib/queries";

const targetsSchema = z
  .object({
    all: z.boolean().optional(),
    years: z.array(z.string()).optional(),
    domains: z.array(z.string()).optional(),
    roles: z.array(z.string()).optional(),
    userIds: z.array(z.string()).optional(),
  })
  .optional();

const basePayloadSchema = z.object({
  title: z.string().trim().min(4, "Give the announcement a title.").max(160),
  body: z.string().trim().min(10, "Write the announcement body.").max(4000),
  category: z.enum(NOTIFICATION_CATEGORY).default("GENERAL"),
  audience: z.enum(NOTIFICATION_AUDIENCE).optional(),
  audienceValue: z.string().trim().max(120).optional(),
  audienceTargets: targetsSchema,
  pinned: z.boolean().default(false),
  link: z.string().trim().max(400).default(""),
  allowResponseEdit: z.boolean().default(false),
  formDeadline: z.string().trim().max(40).nullable().optional(),
  formFields: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(40),
        label: z.string().trim().min(1).max(200),
        type: z.enum(["SECTION", "POLL", "SINGLE_CHOICE", "MULTI_CHOICE", "TEXT", "TEXTAREA", "NUMBER"]),
        required: z.boolean().default(false),
        options: z.array(z.string().trim()).default([]),
        placeholder: z.string().trim().max(120).default(""),
        description: z.string().trim().max(300).optional(),
        nextSectionId: z.string().trim().max(60).nullable().optional(),
        optionRoutes: z.record(z.string(), z.string()).optional(),
        condition: z
          .object({
            fieldId: z.string().trim().min(1).max(40),
            operator: z.enum(["equals", "not_equals"]),
            value: z.string().trim().max(200),
          })
          .nullable()
          .optional(),
      })
    )
    .max(40)
    .optional(),
});

function resolveTargetsFromPayload(data: z.infer<typeof basePayloadSchema>): NotificationAudienceTargets {
  if (data.audienceTargets) {
    return normalizeAudienceTargets(data.audienceTargets);
  }
  const aud = data.audience ?? "ALL";
  const val = data.audienceValue ?? "";
  return parseAudienceTargets({ audience: aud, audienceValue: val });
}

/**
 * Admin-only: fetch targeted Read & Unread user lists for a specific notification.
 */
export const GET = handler(async (request: Request) => {
  await requireApiPermission("permNotifications");
  const { searchParams } = new URL(request.url);
  const infoId = searchParams.get("infoId")?.trim();
  if (!infoId) return fail("Missing infoId query parameter.", 400);

  const notification = await prisma.notification.findUnique({
    where: { id: infoId },
    select: {
      id: true,
      title: true,
      audience: true,
      audienceValue: true,
      audienceTargets: true,
      createdAt: true,
      reads: {
        orderBy: { readAt: "desc" },
        select: {
          userId: true,
          readAt: true,
          user: {
            select: {
              id: true,
              name: true,
              rollNo: true,
              department: true,
              year: true,
              domain: true,
              role: true,
            },
          },
        },
      },
    },
  });

  if (!notification) return fail("Announcement not found.", 404);

  const targets = parseAudienceTargets(notification);
  const activeUsers = await prisma.user.findMany({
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
  });

  const targetedUsers = activeUsers.filter((u) => doesUserMatchTargets(u, targets));
  const readByUserId = new Map(notification.reads.map((r) => [r.userId, r]));

  const readUsers: Array<{
    id: string;
    name: string;
    rollNo: string;
    department: string;
    year: string;
    domain: string;
    role: string;
    readAt: string;
  }> = [];

  const unreadUsers: Array<{
    id: string;
    name: string;
    rollNo: string;
    department: string;
    year: string;
    domain: string;
    role: string;
  }> = [];

  for (const u of targetedUsers) {
    const readRec = readByUserId.get(u.id);
    if (readRec) {
      readUsers.push({ ...u, readAt: readRec.readAt.toISOString() });
    } else {
      unreadUsers.push(u);
    }
  }

  // Also include any reader who might no longer match current audience filter
  for (const r of notification.reads) {
    if (!targetedUsers.some((u) => u.id === r.userId) && r.user) {
      readUsers.push({ ...r.user, readAt: r.readAt.toISOString() });
    }
  }

  readUsers.sort((a, b) => b.readAt.localeCompare(a.readAt));

  const totalTargeted = Math.max(targetedUsers.length, readUsers.length);
  const readRate = totalTargeted > 0 ? Math.round((readUsers.length / totalTargeted) * 100) : 0;

  return ok({
    id: notification.id,
    title: notification.title,
    createdAt: notification.createdAt.toISOString(),
    audienceSummary: summarizeAudienceTargets(targets).summary,
    totalTargeted,
    readCount: readUsers.length,
    unreadCount: unreadUsers.length,
    readRate,
    readUsers,
    unreadUsers,
  });
});

export const POST = handler(async (request: Request) => {
  const author = await requireApiPermission("permNotifications");
  const data = basePayloadSchema.parse(await request.json());

  const targets = resolveTargetsFromPayload(data);
  if (
    !targets.all &&
    !targets.years?.length &&
    !targets.domains?.length &&
    !targets.roles?.length &&
    !targets.userIds?.length
  ) {
    return fail("Select Every Student or at least one cohort/student recipient.", 422);
  }

  const { audience, audienceValue, summary } = summarizeAudienceTargets(targets);

  const parsedFields = data.formFields
    ? parseAnnouncementFormSchema(JSON.stringify(data.formFields))
    : [];
  const formSchemaJson = serializeAnnouncementFormSchema({
    deadline: data.formDeadline ?? null,
    fields: parsedFields,
  });

  const notification = await prisma.notification.create({
    data: {
      title: data.title,
      body: data.body,
      category: data.category,
      audience,
      audienceValue,
      audienceTargets: JSON.stringify(targets),
      pinned: false,
      link: data.link,
      formSchemaJson,
      allowResponseEdit: data.allowResponseEdit,
      authorId: author.id,
    },
    select: { id: true, title: true },
  });

  await audit(author.id, "NOTIFICATION_PUBLISH", "Notification", notification.id, {
    audience,
    audienceValue,
    summary,
    targets,
  });

  revalidateTag("notifications", { expire: 0 });

  const preseededSubscriptions = await seedAnnouncementPushOutbox({
    announcementId: notification.id,
    targets,
  });

  await Promise.race([
    sendAnnouncementPush({
      announcementId: notification.id,
      title: notification.title,
      targets,
      preseededSubscriptions,
    }).catch(() => {}),
    new Promise<void>((resolve) => setTimeout(resolve, 6000)),
  ]);

  after(async () => {
    await recoverPendingAnnouncementPushes({ limitAnnouncements: 5 }).catch(() => {});
  });

  return ok(notification, 201);
});

const editSchema = basePayloadSchema.extend({
  id: z.string().min(1),
  keepAttachmentIds: z.array(z.string()).optional(),
});

export const PUT = handler(async (request: Request) => {
  const editor = await requireApiPermission("permNotifications");
  const data = editSchema.parse(await request.json());

  const existing = await prisma.notification.findUnique({
    where: { id: data.id },
    select: { id: true, title: true, audience: true, audienceValue: true, audienceTargets: true },
  });
  if (!existing) return fail("Announcement not found.", 404);

  const targets = resolveTargetsFromPayload(data);
  const { audience, audienceValue, summary } = summarizeAudienceTargets(targets);

  const parsedFields = data.formFields
    ? parseAnnouncementFormSchema(JSON.stringify(data.formFields))
    : undefined;
  const formSchemaJson =
    parsedFields !== undefined
      ? serializeAnnouncementFormSchema({
          deadline: data.formDeadline ?? null,
          fields: parsedFields,
        })
      : undefined;

  const updated = await prisma.notification.update({
    where: { id: data.id },
    data: {
      title: data.title,
      body: data.body,
      category: data.category,
      audience,
      audienceValue,
      audienceTargets: JSON.stringify(targets),
      pinned: false,
      link: data.link,
      ...(formSchemaJson !== undefined ? { formSchemaJson } : {}),
      allowResponseEdit: data.allowResponseEdit,
    },
    select: { id: true, title: true },
  });

  if (data.keepAttachmentIds !== undefined) {
    await prisma.notificationAttachment.deleteMany({
      where: {
        notificationId: data.id,
        ...(data.keepAttachmentIds.length > 0 ? { id: { notIn: data.keepAttachmentIds } } : {}),
      },
    });
  }

  await audit(editor.id, "NOTIFICATION_EDIT", "Notification", data.id, {
    previousTitle: existing.title,
    newTitle: data.title,
    summary,
    targets,
  });

  revalidateTag("notifications", { expire: 0 });
  return ok(updated);
});

// ---------------------------------------------------------------------------

/** Marks one announcement — or everything visible — as read. */
export const PATCH = handler(async (request: Request) => {
  const user = await requireApiUser();
  const { id, all } = z
    .object({ id: z.string().optional(), all: z.boolean().optional() })
    .parse(await request.json());

  if (all) {
    const visible = await visibleNotifications(user);
    const fresh = visible.filter((n) => !n.read);

    if (fresh.length > 0) {
      await prisma.notificationRead.createMany({
        data: fresh.map((n) => ({ notificationId: n.id, userId: user.id })),
        skipDuplicates: true,
      });
    }

    return ok({ read: fresh.length });
  }

  if (!id) return fail("Pass either an announcement id or all: true.", 422);

  await prisma.notificationRead.upsert({
    where: { notificationId_userId: { notificationId: id, userId: user.id } },
    create: { notificationId: id, userId: user.id },
    update: {},
  });

  return ok({ read: 1 });
});

// ---------------------------------------------------------------------------

export const DELETE = handler(async (request: Request) => {
  const author = await requireApiPermission("permNotifications");
  const { id } = z.object({ id: z.string().min(1) }).parse(await request.json());

  await prisma.notification.delete({ where: { id } });
  await audit(author.id, "NOTIFICATION_DELETE", "Notification", id);

  revalidateTag("notifications", { expire: 0 });
  return ok({ deleted: id });
});
