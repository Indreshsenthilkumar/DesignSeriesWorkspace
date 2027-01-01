import { z } from "zod";

import { audit, fail, handler, ok } from "@/lib/api";
import {
  computePollTallies,
  parseAnnouncementFormSchemaWithMeta,
  parseFormAnswersJson,
  validateAnnouncementFormAnswers,
} from "@/lib/announcement-form";
import { requireApiUser } from "@/lib/auth";
import { doesUserMatchTargets, parseAudienceTargets } from "@/lib/notifications";
import { can, isAdminLike } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";

const submitResponseSchema = z.object({
  notificationId: z.string().min(1),
  answers: z.record(z.string(), z.unknown()),
});

export const GET = handler(async (request: Request) => {
  const user = await requireApiUser();
  const { searchParams } = new URL(request.url);
  const notificationId = searchParams.get("notificationId")?.trim();
  const scope = searchParams.get("scope")?.trim();

  if (!notificationId) return fail("notificationId is required.", 400);

  const notification = await prisma.notification.findUnique({
    where: { id: notificationId },
    select: {
      id: true,
      title: true,
      audience: true,
      audienceValue: true,
      audienceTargets: true,
      formSchemaJson: true,
      allowResponseEdit: true,
      createdAt: true,
    },
  });
  if (!notification) return fail("Announcement not found.", 404);

  const { deadline: formDeadline, fields } = parseAnnouncementFormSchemaWithMeta(
    notification.formSchemaJson
  );
  const targets = parseAudienceTargets(notification);

  const isAdminViewer = isAdminLike(user) || can(user, "permNotifications");
  if (scope === "all") {
    if (!isAdminViewer) return fail("Forbidden", 403);

    const [responses, activeUsers] = await Promise.all([
      prisma.notificationFormResponse.findMany({
        where: { notificationId },
        orderBy: { submittedAt: "desc" },
        select: {
          id: true,
          answersJson: true,
          submittedAt: true,
          updatedAt: true,
          user: {
            select: {
              id: true,
              name: true,
              rollNo: true,
              year: true,
              department: true,
              domain: true,
              email: true,
              role: true,
            },
          },
        },
      }),
      prisma.user.findMany({
        where: { systemStatus: "ACTIVE" },
        select: {
          id: true,
          name: true,
          rollNo: true,
          year: true,
          department: true,
          domain: true,
          email: true,
          role: true,
        },
      }),
    ]);

    const targetedUsers = activeUsers.filter((u) => doesUserMatchTargets(u, targets));
    const targetedCount = targetedUsers.length;
    const respondedUserIds = new Set(responses.map((r) => r.user.id));
    const nonResponders = targetedUsers
      .filter((u) => !respondedUserIds.has(u.id))
      .sort((a, b) => a.year.localeCompare(b.year) || a.name.localeCompare(b.name));
    const pollTallies = computePollTallies(fields, responses);

    return ok({
      notificationId: notification.id,
      title: notification.title,
      formDeadline,
      fields,
      totalResponses: responses.length,
      targetedCount,
      pollTallies,
      nonResponders,
      responses: responses.map((r) => ({
        id: r.id,
        submittedAt: r.submittedAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
        user: r.user,
        answers: parseFormAnswersJson(r.answersJson),
      })),
    });
  }

  // Student / viewer scope
  if (!isAdminViewer && !doesUserMatchTargets(user, targets)) {
    return fail("Forbidden", 403);
  }

  const myResp = await prisma.notificationFormResponse.findUnique({
    where: { notificationId_userId: { notificationId, userId: user.id } },
    select: { answersJson: true, submittedAt: true, updatedAt: true },
  });

  if (isAdminViewer) {
    const allRaw = await prisma.notificationFormResponse.findMany({
      where: { notificationId },
      select: { answersJson: true },
    });
    const pollTallies = computePollTallies(fields, allRaw);
    return ok({
      notificationId: notification.id,
      formDeadline,
      fields,
      allowResponseEdit: notification.allowResponseEdit,
      myAnswers: myResp ? parseFormAnswersJson(myResp.answersJson) : null,
      mySubmittedAt: myResp ? myResp.updatedAt.toISOString() : null,
      totalResponses: allRaw.length,
      pollTallies,
    });
  }

  return ok({
    notificationId: notification.id,
    formDeadline,
    fields,
    allowResponseEdit: notification.allowResponseEdit,
    myAnswers: myResp ? parseFormAnswersJson(myResp.answersJson) : null,
    mySubmittedAt: myResp ? myResp.updatedAt.toISOString() : null,
  });
});

export const POST = handler(async (request: Request) => {
  const user = await requireApiUser();
  const raw = await request.json();
  const data = submitResponseSchema.parse(raw);

  const notification = await prisma.notification.findUnique({
    where: { id: data.notificationId },
    select: {
      id: true,
      audience: true,
      audienceValue: true,
      audienceTargets: true,
      formSchemaJson: true,
      allowResponseEdit: true,
    },
  });
  if (!notification) return fail("Announcement not found.", 404);

  const targets = parseAudienceTargets(notification);
  const isAdminViewer = isAdminLike(user) || can(user, "permNotifications");
  if (!isAdminViewer && !doesUserMatchTargets(user, targets)) {
    return fail("You are not in the target audience for this announcement.", 403);
  }

  const { deadline: postDeadline, fields } = parseAnnouncementFormSchemaWithMeta(
    notification.formSchemaJson
  );
  if (postDeadline) {
    const deadlineMs = new Date(postDeadline).getTime();
    if (Number.isFinite(deadlineMs) && Date.now() > deadlineMs) {
      return fail("Form deadline has passed. Submissions are closed.", 400);
    }
  }
  const validated = validateAnnouncementFormAnswers(fields, data.answers);
  if (!validated.ok) {
    return fail(validated.error, 422);
  }

  if (!notification.allowResponseEdit) {
    const existingResp = await prisma.notificationFormResponse.findUnique({
      where: {
        notificationId_userId: {
          notificationId: notification.id,
          userId: user.id,
        },
      },
      select: { id: true },
    });
    if (existingResp) {
      return fail("Editing responses is disabled by the admin for this announcement.", 403);
    }
  }

  const saved = await prisma.$transaction(async (tx) => {
    const resp = await tx.notificationFormResponse.upsert({
      where: {
        notificationId_userId: {
          notificationId: notification.id,
          userId: user.id,
        },
      },
      create: {
        notificationId: notification.id,
        userId: user.id,
        answersJson: JSON.stringify(validated.answers),
      },
      update: {
        answersJson: JSON.stringify(validated.answers),
      },
      select: { id: true, answersJson: true, updatedAt: true },
    });

    await tx.notificationRead.upsert({
      where: {
        notificationId_userId: {
          notificationId: notification.id,
          userId: user.id,
        },
      },
      create: { notificationId: notification.id, userId: user.id },
      update: {},
    });

    return resp;
  });

  await audit(user.id, "NOTIFICATION_FORM_SUBMIT", "NotificationFormResponse", saved.id, {
    notificationId: notification.id,
  });

  if (isAdminViewer) {
    const allRaw = await prisma.notificationFormResponse.findMany({
      where: { notificationId: notification.id },
      select: { answersJson: true },
    });
    return ok({
      myAnswers: validated.answers,
      mySubmittedAt: saved.updatedAt.toISOString(),
      totalResponses: allRaw.length,
      pollTallies: computePollTallies(fields, allRaw),
    });
  }

  return ok({
    myAnswers: validated.answers,
    mySubmittedAt: saved.updatedAt.toISOString(),
  });
});
