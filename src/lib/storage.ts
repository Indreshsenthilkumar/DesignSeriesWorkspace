import "server-only";

import crypto from "node:crypto";
import { DeleteObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

function deriveNeonS3Endpoint(): string | undefined {
  const explicit =
    process.env.AWS_ENDPOINT_URL_S3?.trim() ||
    process.env.S3_ENDPOINT?.trim();
  if (explicit) return explicit;

  const branch = process.env.NEON_BRANCH?.trim();
  const dbUrl = process.env.DATABASE_URL?.trim();
  if (branch && dbUrl) {
    // e.g. ep-snowy-leaf-xxx-pooler.c-6.us-east-2.aws.neon.tech -> c-6.us-east-2.aws.neon.tech
    const match = dbUrl.match(/@[^/]*?\.(c-\d+\.[a-z0-9-]+\.aws\.neon\.tech)/i);
    if (match?.[1]) {
      return `https://${branch}.storage.${match[1]}`;
    }
  }
  return undefined;
}

function getStorageConfig() {
  const endpoint = deriveNeonS3Endpoint();
  const accessKeyId =
    process.env.AWS_ACCESS_KEY_ID?.trim() ||
    process.env.S3_ACCESS_KEY_ID?.trim();
  const secretAccessKey =
    process.env.AWS_SECRET_ACCESS_KEY?.trim() ||
    process.env.S3_SECRET_ACCESS_KEY?.trim();
  const region = process.env.AWS_REGION?.trim() || "us-east-2";
  const bucket = process.env.NEON_AVATARS_BUCKET?.trim() || "avatars";
  const vercelBlobToken = process.env.BLOB_READ_WRITE_TOKEN?.trim();

  return { endpoint, accessKeyId, secretAccessKey, region, bucket, vercelBlobToken };
}

export function isObjectStorageConfigured(): boolean {
  const cfg = getStorageConfig();
  return Boolean((cfg.endpoint && cfg.accessKeyId && cfg.secretAccessKey) || cfg.vercelBlobToken);
}

let cachedClient: S3Client | null = null;

function s3Client(): S3Client {
  if (cachedClient) return cachedClient;
  const cfg = getStorageConfig();
  if (!cfg.endpoint || !cfg.accessKeyId || !cfg.secretAccessKey) {
    throw new Error(
      "Object storage credentials (AWS_ENDPOINT_URL_S3, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY) are not configured."
    );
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

  // Option A: Neon Object Storage / S3-compatible bucket
  if (cfg.endpoint && cfg.accessKeyId && cfg.secretAccessKey) {
    await s3Client().send(
      new PutObjectCommand({
        Bucket: cfg.bucket,
        Key: key,
        Body: buffer,
        ContentType: contentType,
        CacheControl: "public, max-age=31536000, immutable",
      })
    );

    const publicUrl = `${cfg.endpoint.replace(/\/$/, "")}/${cfg.bucket}/${key}`;
    return { key, publicUrl };
  }

  // Option B: Vercel Blob (zero-SDK REST fallback if BLOB_READ_WRITE_TOKEN is connected)
  if (cfg.vercelBlobToken) {
    const res = await fetch(`https://blob.vercel-storage.com/avatars/${key}`, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${cfg.vercelBlobToken}`,
        "x-content-type": contentType,
        "x-cache-control-max-age": "31536000",
        "x-add-random-suffix": "0",
      },
      body: new Uint8Array(buffer),
    });
    if (!res.ok) {
      throw new Error(`Vercel Blob upload failed (${res.status}).`);
    }
    const data = (await res.json()) as { url?: string };
    if (!data.url) throw new Error("Vercel Blob did not return a public URL.");
    return { key, publicUrl: data.url };
  }

  throw new Error("Object storage is not configured.");
}

export async function deleteAvatarObjectByUrl(url: string): Promise<void> {
  if (!url) return;
  const cfg = getStorageConfig();

  if (cfg.vercelBlobToken && url.includes("blob.vercel-storage.com")) {
    try {
      await fetch("https://blob.vercel-storage.com/delete", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${cfg.vercelBlobToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ urls: [url] }),
      });
    } catch {
      /* best-effort cleanup */
    }
    return;
  }

  if (!cfg.endpoint || !cfg.accessKeyId || !cfg.secretAccessKey) return;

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
