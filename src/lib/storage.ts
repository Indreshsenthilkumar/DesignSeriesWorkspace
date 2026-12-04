import "server-only";

import crypto from "node:crypto";
import { DeleteObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

function getStorageConfig() {
  const endpoint = process.env.AWS_ENDPOINT_URL_S3?.trim();
  const accessKeyId = process.env.AWS_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.AWS_SECRET_ACCESS_KEY?.trim();
  const region = process.env.AWS_REGION?.trim() || "us-east-2";
  const bucket = process.env.NEON_AVATARS_BUCKET?.trim() || "avatars";

  return { endpoint, accessKeyId, secretAccessKey, region, bucket };
}

export function isObjectStorageConfigured(): boolean {
  const cfg = getStorageConfig();
  return Boolean(cfg.endpoint && cfg.accessKeyId && cfg.secretAccessKey);
}

let cachedClient: S3Client | null = null;

function s3Client(): S3Client {
  if (cachedClient) return cachedClient;
  const cfg = getStorageConfig();
  if (!cfg.endpoint || !cfg.accessKeyId || !cfg.secretAccessKey) {
    throw new Error("Object storage credentials (AWS_ENDPOINT_URL_S3, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY) are not configured.");
  }
  cachedClient = new S3Client({
    region: cfg.region,
    endpoint: cfg.endpoint,
    forcePathStyle: true,
    credentials: {
      accessKeyId: cfg.accessKeyId,
      secretAccessKey: cfg.secretAccessKey,
    },
  });
  return cachedClient;
}

export async function uploadAvatarObject(
  userId: string,
  buffer: Buffer,
  contentType: string,
  ext: string
): Promise<{ key: string; publicUrl: string }> {
  const cfg = getStorageConfig();
  const safeUser = userId.replace(/[^a-zA-Z0-9_-]/g, "_");
  const key = `users/${safeUser}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`;

  await s3Client().send(
    new PutObjectCommand({
      Bucket: cfg.bucket,
      Key: key,
      Body: buffer,
      ContentType: contentType,
      CacheControl: "public, max-age=31536000, immutable",
    })
  );

  const publicUrl = `${cfg.endpoint!.replace(/\/$/, "")}/${cfg.bucket}/${key}`;
  return { key, publicUrl };
}

export async function deleteAvatarObjectByUrl(url: string): Promise<void> {
  if (!url) return;
  const cfg = getStorageConfig();
  if (!cfg.endpoint) return;

  const prefix = `${cfg.endpoint.replace(/\/$/, "")}/${cfg.bucket}/`;
  if (!url.startsWith(prefix)) return;

  const key = url.slice(prefix.length);
  if (!key) return;

  try {
    await s3Client().send(
      new DeleteObjectCommand({
        Bucket: cfg.bucket,
        Key: key,
      })
    );
  } catch {
    /* best-effort cleanup of old avatar object */
  }
}
