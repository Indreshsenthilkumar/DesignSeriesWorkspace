import { audit, fail, handler, ok } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { deleteAvatarObjectByUrl, isObjectStorageConfigured, uploadAvatarObject } from "@/lib/storage";

const MAX_AVATAR_BYTES = 500 * 1024; // 500 KB strict limit

const EXT_FOR_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

function detectImageType(buf: Buffer): { mime: string; ext: string } | null {
  if (buf.length < 12) return null;
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { mime: "image/jpeg", ext: "jpg" };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { mime: "image/png", ext: "png" };
  }
  // WEBP: RIFF....WEBP
  if (
    buf.toString("ascii", 0, 4) === "RIFF" &&
    buf.toString("ascii", 8, 12) === "WEBP"
  ) {
    return { mime: "image/webp", ext: "webp" };
  }
  // GIF: GIF87a / GIF89a
  const gifSig = buf.toString("ascii", 0, 6);
  if (gifSig === "GIF87a" || gifSig === "GIF89a") {
    return { mime: "image/gif", ext: "gif" };
  }
  return null;
}

export const POST = handler(async (request: Request) => {
  const user = await requireApiUser();

  if (!isObjectStorageConfigured()) {
    return fail(
      "Storage is not configured on this host yet. Add AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY (or BLOB_READ_WRITE_TOKEN) to your hosting Environment Variables.",
      503
    );
  }

  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File)) {
    return fail("Select an image file to upload.", 400);
  }

  if (file.size === 0) return fail("Uploaded image is empty.", 400);
  if (file.size > MAX_AVATAR_BYTES) {
    return fail("Image must be 500 KB or smaller.", 413);
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const detected = detectImageType(buffer);
  if (!detected || !EXT_FOR_MIME[detected.mime]) {
    return fail("Unsupported image format. Use JPG, PNG, WebP, or GIF.", 415);
  }

  const prev = await prisma.user.findUnique({
    where: { id: user.id },
    select: { avatarUrl: true },
  });

  const { publicUrl } = await uploadAvatarObject(user.id, buffer, detected.mime, detected.ext);

  await prisma.user.update({
    where: { id: user.id },
    data: { avatarUrl: publicUrl },
  });

  if (prev?.avatarUrl && prev.avatarUrl !== publicUrl) {
    await deleteAvatarObjectByUrl(prev.avatarUrl);
  }

  await audit(user.id, "AVATAR_UPDATE", "User", user.id, {
    previousAvatarUrl: prev?.avatarUrl || null,
    newAvatarUrl: publicUrl,
    bytes: buffer.length,
    mime: detected.mime,
  });

  return ok({ avatarUrl: publicUrl });
});

export const DELETE = handler(async () => {
  const user = await requireApiUser();

  const prev = await prisma.user.findUnique({
    where: { id: user.id },
    select: { avatarUrl: true },
  });

  await prisma.user.update({
    where: { id: user.id },
    data: { avatarUrl: "" },
  });

  if (prev?.avatarUrl) {
    await deleteAvatarObjectByUrl(prev.avatarUrl);
  }

  await audit(user.id, "AVATAR_REMOVE", "User", user.id, {
    previousAvatarUrl: prev?.avatarUrl || null,
  });

  return ok({ avatarUrl: "" });
});
