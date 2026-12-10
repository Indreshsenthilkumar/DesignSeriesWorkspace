import { revalidateTag } from "next/cache";
import { NextResponse } from "next/server";

import { audit, fail, handler, ok } from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import {
  MAX_NOTIFICATION_ATTACHMENTS,
  MAX_NOTIFICATION_ATTACHMENT_BYTES,
  resolveSafeMimeType,
} from "@/lib/notification-attachments";
import { prisma } from "@/lib/prisma";

export const POST = handler(async (request: Request) => {
  const author = await requireApiPermission("permNotifications");

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return fail("Invalid multipart form payload.", 400);
  }

  const notificationId = String(formData.get("notificationId") ?? "").trim();
  const file = formData.get("file");

  if (!notificationId) return fail("Missing notificationId.", 400);
  if (!(file instanceof File)) return fail("No file provided.", 400);

  if (file.size <= 0) return fail("Attached file is empty.", 400);
  if (file.size > MAX_NOTIFICATION_ATTACHMENT_BYTES) {
    return fail("File exceeds 4 MB limit per attachment.", 413);
  }

  const safeName = file.name.trim().slice(0, 180) || "attachment";
  const safeMime = resolveSafeMimeType(safeName, file.type || "");
  if (!safeMime) {
    return fail(
      "Unsupported file type. Allowed: images (PNG, JPG, WebP, GIF), PDF, Office docs, TXT, CSV, ZIP.",
      415
    );
  }

  const notification = await prisma.notification.findUnique({
    where: { id: notificationId },
    select: { id: true, _count: { select: { attachments: true } } },
  });
  if (!notification) return fail("Announcement not found.", 404);
  if (notification._count.attachments >= MAX_NOTIFICATION_ATTACHMENTS) {
    return fail(`Maximum ${MAX_NOTIFICATION_ATTACHMENTS} attachments allowed per announcement.`, 422);
  }

  const bytes = new Uint8Array(await file.arrayBuffer());

  const created = await prisma.notificationAttachment.create({
    data: {
      notificationId,
      fileName: safeName,
      mimeType: safeMime,
      sizeBytes: file.size,
      data: bytes,
    },
    select: {
      id: true,
      fileName: true,
      mimeType: true,
      sizeBytes: true,
    },
  });

  await audit(author.id, "NOTIFICATION_ATTACHMENT_ADD", "Notification", notificationId, {
    attachmentId: created.id,
    fileName: created.fileName,
    sizeBytes: created.sizeBytes,
  });

  revalidateTag("notifications", { expire: 0 });
  return ok(created, 201);
});

export async function OPTIONS() {
  return NextResponse.json({}, { status: 204 });
}
