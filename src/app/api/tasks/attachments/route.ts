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
  const author = await requireApiPermission("permMentorTasks");

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return fail("Invalid multipart form payload.", 400);
  }

  const singleId = String(formData.get("taskId") ?? "").trim();
  const multiRaw = String(formData.get("taskIds") ?? "").trim();
  let taskIds: string[] = [];

  if (multiRaw) {
    try {
      const parsed = JSON.parse(multiRaw);
      if (Array.isArray(parsed)) {
        taskIds = parsed.map((v) => String(v).trim()).filter(Boolean);
      }
    } catch {
      taskIds = multiRaw.split(",").map((s) => s.trim()).filter(Boolean);
    }
  }
  if (singleId && !taskIds.includes(singleId)) {
    taskIds.unshift(singleId);
  }
  taskIds = Array.from(new Set(taskIds));

  const file = formData.get("file");
  if (taskIds.length === 0) return fail("Missing taskId or taskIds.", 400);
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

  const tasks = await prisma.task.findMany({
    where: { id: { in: taskIds } },
    select: { id: true, _count: { select: { attachments: true } } },
  });
  if (tasks.length === 0) return fail("Task not found.", 404);

  const overLimit = tasks.find((t) => t._count.attachments >= MAX_NOTIFICATION_ATTACHMENTS);
  if (overLimit) {
    return fail(`Maximum ${MAX_NOTIFICATION_ATTACHMENTS} attachments allowed per task.`, 422);
  }

  const bytes = new Uint8Array(await file.arrayBuffer());

  const createdList = await prisma.$transaction(
    tasks.map((t) =>
      prisma.taskAttachment.create({
        data: {
          taskId: t.id,
          fileName: safeName,
          mimeType: safeMime,
          sizeBytes: file.size,
          data: bytes,
        },
        select: {
          id: true,
          taskId: true,
          fileName: true,
          mimeType: true,
          sizeBytes: true,
        },
      })
    )
  );

  await audit(author.id, "TASK_ATTACHMENT_ADD", "Task", tasks[0].id, {
    taskCount: tasks.length,
    fileName: safeName,
    sizeBytes: file.size,
  });

  return ok({ attachments: createdList }, 201);
});

export async function OPTIONS() {
  return NextResponse.json({}, { status: 204 });
}
