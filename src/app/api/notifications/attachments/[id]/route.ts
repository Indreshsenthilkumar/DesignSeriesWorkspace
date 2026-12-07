import { NextResponse } from "next/server";

import { ApiError, requireApiUser } from "@/lib/auth";
import { canPreviewInline } from "@/lib/notification-attachments";
import { doesUserMatchTargets, parseAudienceTargets } from "@/lib/notifications";
import { can, type PermissionSubject } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";

function encodeRFC5987(name: string): string {
  return encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireApiUser();
    const { id } = await context.params;
    const { searchParams } = new URL(request.url);
    const forceDownload = searchParams.get("download") === "1";

    const attachment = await prisma.notificationAttachment.findUnique({
      where: { id },
      select: {
        id: true,
        fileName: true,
        mimeType: true,
        sizeBytes: true,
        data: true,
        notification: {
          select: {
            audience: true,
            audienceValue: true,
            audienceTargets: true,
          },
        },
      },
    });

    if (!attachment) {
      return NextResponse.json({ ok: false, error: "Attachment not found." }, { status: 404 });
    }

    const canModerate = can(user as PermissionSubject, "permNotifications");
    const matchesAudience = doesUserMatchTargets(
      user,
      parseAudienceTargets(attachment.notification)
    );
    if (!canModerate && !matchesAudience) {
      return NextResponse.json({ ok: false, error: "You do not have access to this attachment." }, { status: 403 });
    }

    const disposition =
      !forceDownload && canPreviewInline(attachment.mimeType) ? "inline" : "attachment";
    const asciiFallback = attachment.fileName.replace(/[^\x20-\x7E]+/g, "_").replace(/["\\]/g, "_");

    return new NextResponse(new Uint8Array(attachment.data), {
      status: 200,
      headers: {
        "Content-Type": attachment.mimeType,
        "Content-Length": String(attachment.sizeBytes),
        "Content-Disposition": `${disposition}; filename="${asciiFallback}"; filename*=UTF-8''${encodeRFC5987(attachment.fileName)}`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, max-age=86400, immutable",
      },
    });
  } catch (err) {
    if (err instanceof ApiError) {
      return NextResponse.json({ ok: false, error: err.message }, { status: err.status });
    }
    return NextResponse.json({ ok: false, error: "Could not load attachment." }, { status: 500 });
  }
}
