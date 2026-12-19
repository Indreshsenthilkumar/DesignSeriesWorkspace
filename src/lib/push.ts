import { createHash, timingSafeEqual } from "node:crypto";
import * as webpush from "web-push";

import { prisma } from "@/lib/prisma";
import { doesUserMatchTargets, type NotificationAudienceTargets } from "@/lib/notifications";

export type PushPayload = {
  title: string;
  body: string;
  tag: string;
  url: string;
};

export type PushSender = (
  subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
  payload: string
) => Promise<unknown>;

export const DEFAULT_MAX_ATTEMPTS = 3;
export const DEFAULT_STALE_PENDING_MS = 2 * 60 * 1000;
export const DEFAULT_RETRY_BACKOFF_MS = 30 * 1000;
export const DEFAULT_PUSH_TIMEOUT_MS = 10_000;
export const DEFAULT_RECOVERY_LOOKBACK_MS = 7 * 24 * 60 * 60 * 1000;

export function getVapidPublicKey(): string {
  return (
    process.env.VAPID_PUBLIC_KEY?.trim() ||
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() ||
    ""
  );
}

export function isWebPushConfigured(): boolean {
  const pub = getVapidPublicKey();
  const priv = process.env.VAPID_PRIVATE_KEY?.trim() || "";
  return Boolean(pub && priv);
}

function getConfiguredWebPushSender(): PushSender | null {
  const pub = getVapidPublicKey();
  const priv = process.env.VAPID_PRIVATE_KEY?.trim() || "";
  const subject = process.env.VAPID_SUBJECT?.trim() || "mailto:admin@kreateup.in";
  if (!pub || !priv) return null;

  webpush.setVapidDetails(subject, pub, priv);
  return (sub, payload) =>
    webpush.sendNotification(sub, payload, {
      TTL: 86400,
      urgency: "high",
      timeout: DEFAULT_PUSH_TIMEOUT_MS,
    });
}

function classifyPushError(err: unknown): { expired: boolean; category: string } {
  const statusCode =
    typeof err === "object" && err !== null && "statusCode" in err
      ? Number((err as { statusCode?: unknown }).statusCode)
      : 0;
  if (statusCode === 404 || statusCode === 410) {
    return { expired: true, category: `HTTP_${statusCode}_EXPIRED` };
  }
  if (statusCode === 429) {
    return { expired: false, category: "HTTP_429_RATE_LIMITED" };
  }
  if (statusCode >= 400 && statusCode < 600) {
    return { expired: false, category: `HTTP_${statusCode}` };
  }
  if (
    err instanceof Error &&
    (err.name === "TimeoutError" || /timeout|ETIMEDOUT|ECONNRESET|ENOTFOUND/i.test(err.message))
  ) {
    return { expired: false, category: "NETWORK_TIMEOUT" };
  }
  return { expired: false, category: "NETWORK_OR_UNKNOWN" };
}

export type EligiblePushSubscription = {
  userId: string;
  subscriptionId: string;
  endpoint: string;
  p256dh: string;
  auth: string;
};

/**
 * Resolves exact eligible users for an announcement using the canonical
 * `doesUserMatchTargets` logic, excluding inactive accounts and users who
 * disabled Announcement Push, and returns ONLY their active subscriptions.
 */
export async function resolveAnnouncementPushSubscriptions(
  targets: NotificationAudienceTargets,
  db: Pick<typeof prisma, "user"> = prisma
): Promise<EligiblePushSubscription[]> {
  const activeOptedInUsers = await db.user.findMany({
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
      pushSubscriptions: {
        where: { isActive: true },
        select: {
          id: true,
          endpoint: true,
          p256dh: true,
          auth: true,
        },
      },
    },
  });

  const resolved: EligiblePushSubscription[] = [];
  for (const user of activeOptedInUsers) {
    if (!doesUserMatchTargets(user, targets)) continue;
    for (const sub of user.pushSubscriptions) {
      resolved.push({
        userId: user.id,
        subscriptionId: sub.id,
        endpoint: sub.endpoint,
        p256dh: sub.p256dh,
        auth: sub.auth,
      });
    }
  }
  return resolved;
}

/**
 * Durable outbox pre-seeding: creates `PENDING` `AnnouncementPushDelivery` rows
 * synchronously after announcement persistence so no delivery is lost even if
 * `after()` is interrupted before starting. Never throws.
 */
export async function seedAnnouncementPushOutbox(
  params: {
    announcementId: string;
    targets: NotificationAudienceTargets;
  },
  db: Pick<typeof prisma, "user" | "announcementPushDelivery"> = prisma
): Promise<EligiblePushSubscription[]> {
  try {
    const subscriptions = await resolveAnnouncementPushSubscriptions(params.targets, db);
    if (subscriptions.length === 0) return [];

    await db.announcementPushDelivery.createMany({
      data: subscriptions.map((sub) => ({
        announcementId: params.announcementId,
        userId: sub.userId,
        subscriptionId: sub.subscriptionId,
        status: "PENDING",
        attemptCount: 0,
        lastAttemptAt: null,
        errorCategory: "",
      })),
      skipDuplicates: true,
    });

    return subscriptions;
  } catch {
    return [];
  }
}

export type AnnouncementPushSummary = {
  targetedSubscriptions: number;
  sent: number;
  failed: number;
  expired: number;
  skippedDuplicate: number;
  configured: boolean;
};

/**
 * Atomically claims and delivers pending/retryable push deliveries for a single
 * persisted announcement. Safe against concurrent workers, partial failures,
 * database update errors, and 404/410 expired subscriptions.
 */
export async function sendAnnouncementPush(
  params: {
    announcementId: string;
    title: string;
    targets: NotificationAudienceTargets;
    preseededSubscriptions?: EligiblePushSubscription[];
  },
  deps?: {
    sender?: PushSender | null;
    db?: typeof prisma;
    concurrency?: number;
    nowMs?: number;
    stalePendingMs?: number;
    retryBackoffMs?: number;
    maxAttempts?: number;
  }
): Promise<AnnouncementPushSummary> {
  const db = deps?.db ?? prisma;
  const sender = deps?.sender !== undefined ? deps.sender : getConfiguredWebPushSender();

  if (!sender) {
    return {
      targetedSubscriptions: 0,
      sent: 0,
      failed: 0,
      expired: 0,
      skippedDuplicate: 0,
      configured: false,
    };
  }

  const subscriptions =
    params.preseededSubscriptions ??
    (await seedAnnouncementPushOutbox(
      { announcementId: params.announcementId, targets: params.targets },
      db
    ));

  if (subscriptions.length === 0) {
    return {
      targetedSubscriptions: 0,
      sent: 0,
      failed: 0,
      expired: 0,
      skippedDuplicate: 0,
      configured: true,
    };
  }

  const nowMs = deps?.nowMs ?? Date.now();
  const now = new Date(nowMs);
  const staleCutoff = new Date(nowMs - (deps?.stalePendingMs ?? DEFAULT_STALE_PENDING_MS));
  const retryCutoff = new Date(nowMs - (deps?.retryBackoffMs ?? DEFAULT_RETRY_BACKOFF_MS));
  const maxAttempts = deps?.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;

  const safeTitle = params.title.trim().slice(0, 120) || "New announcement";
  const payloadStr = JSON.stringify({
    title: "DesignSeries WorkSpace",
    body: safeTitle,
    tag: `announcement-${params.announcementId}`,
    url: `/announcements?id=${encodeURIComponent(params.announcementId)}`,
  } satisfies PushPayload);

  const concurrency = Math.max(1, Math.min(25, deps?.concurrency ?? 15));
  let sent = 0;
  let failed = 0;
  let expired = 0;
  let skippedDuplicate = 0;

  for (let i = 0; i < subscriptions.length; i += concurrency) {
    const batch = subscriptions.slice(i, i + concurrency);
    await Promise.allSettled(
      batch.map(async (sub) => {
        let claimed = false;
        try {
          const claim = await db.announcementPushDelivery.updateMany({
            where: {
              announcementId: params.announcementId,
              subscriptionId: sub.subscriptionId,
              OR: [
                { status: "PENDING", lastAttemptAt: null },
                { status: "PENDING", lastAttemptAt: { lt: staleCutoff } },
                {
                  status: "FAILED",
                  attemptCount: { lt: maxAttempts },
                  lastAttemptAt: { lt: retryCutoff },
                },
              ],
            },
            data: {
              status: "PENDING",
              attemptCount: { increment: 1 },
              lastAttemptAt: now,
            },
          });
          claimed = claim.count === 1;
        } catch {
          failed++;
          return;
        }

        if (!claimed) {
          skippedDuplicate++;
          return;
        }

        try {
          await sender(
            {
              endpoint: sub.endpoint,
              keys: { p256dh: sub.p256dh, auth: sub.auth },
            },
            payloadStr
          );
          sent++;
          try {
            await Promise.all([
              db.announcementPushDelivery.updateMany({
                where: {
                  announcementId: params.announcementId,
                  subscriptionId: sub.subscriptionId,
                },
                data: {
                  status: "SENT",
                  sentAt: now,
                  errorCategory: "",
                },
              }),
              db.pushSubscription.update({
                where: { id: sub.subscriptionId },
                data: { lastSuccessfulDeliveryAt: now },
              }),
            ]);
          } catch {
            // Delivery succeeded; ignore non-fatal status write failure
          }
        } catch (err) {
          const info = classifyPushError(err);
          if (info.expired) expired++;
          else failed++;

          try {
            await db.announcementPushDelivery.updateMany({
              where: {
                announcementId: params.announcementId,
                subscriptionId: sub.subscriptionId,
              },
              data: {
                status: info.expired ? "EXPIRED" : "FAILED",
                errorCategory: info.category,
              },
            });

            if (info.expired) {
              await db.pushSubscription.update({
                where: { id: sub.subscriptionId },
                data: { isActive: false },
              });
            }
          } catch {
            // Keep safe without crashing sibling deliveries
          }
        }
      })
    );
  }

  return {
    targetedSubscriptions: subscriptions.length,
    sent,
    failed,
    expired,
    skippedDuplicate,
    configured: true,
  };
}

/**
 * Recovers stale `PENDING` or retryable `FAILED` announcement deliveries within
 * the 7-day recovery window (e.g. if a previous `after()` was interrupted or experienced
 * transient 5xx/429/network errors). Scoped strictly to `AnnouncementPushDelivery`.
 */
export async function recoverPendingAnnouncementPushes(deps?: {
  sender?: PushSender | null;
  db?: typeof prisma;
  nowMs?: number;
  limitAnnouncements?: number;
  stalePendingMs?: number;
  retryBackoffMs?: number;
  maxAttempts?: number;
  recoveryLookbackMs?: number;
}): Promise<{
  recoveredAnnouncements: number;
  processed: number;
  sent: number;
  failed: number;
  skipped: number;
  expired: number;
}> {
  const db = deps?.db ?? prisma;
  const sender = deps?.sender !== undefined ? deps.sender : getConfiguredWebPushSender();
  if (!sender) {
    return {
      recoveredAnnouncements: 0,
      processed: 0,
      sent: 0,
      failed: 0,
      skipped: 0,
      expired: 0,
    };
  }

  const nowMs = deps?.nowMs ?? Date.now();
  const staleCutoff = new Date(nowMs - (deps?.stalePendingMs ?? DEFAULT_STALE_PENDING_MS));
  const retryCutoff = new Date(nowMs - (deps?.retryBackoffMs ?? DEFAULT_RETRY_BACKOFF_MS));
  const maxAttempts = deps?.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
  const lookback = new Date(
    nowMs - (deps?.recoveryLookbackMs ?? DEFAULT_RECOVERY_LOOKBACK_MS)
  );
  const limitAnnouncements = Math.max(1, Math.min(20, deps?.limitAnnouncements ?? 10));

  const pendingRows = await db.announcementPushDelivery.findMany({
    where: {
      createdAt: { gte: lookback },
      subscription: {
        isActive: true,
        user: { systemStatus: "ACTIVE", announcementPushEnabled: true },
      },
      OR: [
        { status: "PENDING", lastAttemptAt: null },
        { status: "PENDING", lastAttemptAt: { lt: staleCutoff } },
        {
          status: "FAILED",
          attemptCount: { lt: maxAttempts },
          lastAttemptAt: { lt: retryCutoff },
        },
      ],
    },
    select: {
      announcementId: true,
      userId: true,
      subscriptionId: true,
      announcement: { select: { id: true, title: true } },
      subscription: { select: { id: true, endpoint: true, p256dh: true, auth: true } },
    },
    take: 200,
  });

  if (pendingRows.length === 0) {
    return {
      recoveredAnnouncements: 0,
      processed: 0,
      sent: 0,
      failed: 0,
      skipped: 0,
      expired: 0,
    };
  }

  const byAnnouncement = new Map<
    string,
    { title: string; subs: EligiblePushSubscription[] }
  >();
  for (const row of pendingRows) {
    let bucket = byAnnouncement.get(row.announcementId);
    if (!bucket) {
      if (byAnnouncement.size >= limitAnnouncements) continue;
      bucket = { title: row.announcement.title, subs: [] };
      byAnnouncement.set(row.announcementId, bucket);
    }
    bucket.subs.push({
      userId: row.userId,
      subscriptionId: row.subscription.id,
      endpoint: row.subscription.endpoint,
      p256dh: row.subscription.p256dh,
      auth: row.subscription.auth,
    });
  }

  let totalSent = 0;
  let totalFailed = 0;
  let totalSkipped = 0;
  let totalExpired = 0;

  for (const [announcementId, entry] of byAnnouncement.entries()) {
    const res = await sendAnnouncementPush(
      {
        announcementId,
        title: entry.title,
        targets: { all: true },
        preseededSubscriptions: entry.subs,
      },
      {
        sender,
        db,
        nowMs,
        stalePendingMs: deps?.stalePendingMs,
        retryBackoffMs: deps?.retryBackoffMs,
        maxAttempts,
      }
    );
    totalSent += res.sent;
    totalFailed += res.failed;
    totalSkipped += res.skippedDuplicate;
    totalExpired += res.expired;
  }

  const processed = totalSent + totalFailed + totalSkipped + totalExpired;

  return {
    recoveredAnnouncements: byAnnouncement.size,
    processed,
    sent: totalSent,
    failed: totalFailed,
    skipped: totalSkipped,
    expired: totalExpired,
  };
}

function sha256(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

export function isAuthorizedCronRequest(
  authHeader: string | null,
  expectedSecret: string | undefined = process.env.CRON_SECRET
): boolean {
  const secret = expectedSecret?.trim() || "";
  if (!secret) return false;
  if (!authHeader || !authHeader.startsWith("Bearer ")) return false;
  const token = authHeader.slice("Bearer ".length).trim();
  if (!token) return false;
  return timingSafeEqual(sha256(token), sha256(secret));
}

export async function executePushRecoveryCron(
  authHeader: string | null,
  deps?: Parameters<typeof recoverPendingAnnouncementPushes>[0] & { cronSecret?: string }
): Promise<
  | { authorized: false }
  | {
      authorized: true;
      summary: {
        processed: number;
        sent: number;
        failed: number;
        skipped: number;
        expired: number;
      };
    }
> {
  const secret = deps?.cronSecret !== undefined ? deps.cronSecret : process.env.CRON_SECRET;
  if (!isAuthorizedCronRequest(authHeader, secret)) {
    return { authorized: false };
  }

  const res = await recoverPendingAnnouncementPushes({
    limitAnnouncements: 10,
    ...deps,
  });

  return {
    authorized: true,
    summary: {
      processed: res.processed,
      sent: res.sent,
      failed: res.failed,
      skipped: res.skipped,
      expired: res.expired,
    },
  };
}

/**
 * Sends a high-priority Web Push notification ONLY to a single specific user's
 * active, opted-in devices (used for reward point transactions and admin
 * help-and-support replies). Never throws into the caller.
 */
export async function sendUserPush(
  params: {
    userId: string;
    title: string;
    body: string;
    tag: string;
    url: string;
  },
  deps?: {
    sender?: PushSender | null;
    db?: typeof prisma;
  }
): Promise<{ targeted: number; sent: number; failed: number; expired: number }> {
  const db = deps?.db ?? prisma;
  const sender = deps?.sender !== undefined ? deps.sender : getConfiguredWebPushSender();
  if (!sender) {
    return { targeted: 0, sent: 0, failed: 0, expired: 0 };
  }

  try {
    const user = await db.user.findUnique({
      where: { id: params.userId },
      select: {
        id: true,
        systemStatus: true,
        announcementPushEnabled: true,
        pushSubscriptions: {
          where: { isActive: true },
          select: { id: true, endpoint: true, p256dh: true, auth: true },
        },
      },
    });

    if (
      !user ||
      user.systemStatus !== "ACTIVE" ||
      !user.announcementPushEnabled ||
      user.pushSubscriptions.length === 0
    ) {
      return { targeted: 0, sent: 0, failed: 0, expired: 0 };
    }

    const payloadStr = JSON.stringify({
      title: params.title.trim().slice(0, 100) || "DesignSeries WorkSpace",
      body: params.body.trim().slice(0, 160),
      tag: params.tag.trim().slice(0, 80) || "ds-alert",
      url: params.url.startsWith("/") ? params.url : "/dashboard",
    } satisfies PushPayload);

    let sent = 0;
    let failed = 0;
    let expired = 0;
    const now = new Date();

    await Promise.allSettled(
      user.pushSubscriptions.map(async (sub) => {
        try {
          await sender(
            {
              endpoint: sub.endpoint,
              keys: { p256dh: sub.p256dh, auth: sub.auth },
            },
            payloadStr
          );
          sent++;
          await db.pushSubscription
            .update({
              where: { id: sub.id },
              data: { lastSuccessfulDeliveryAt: now },
            })
            .catch(() => {});
        } catch (err) {
          const info = classifyPushError(err);
          if (info.expired) {
            expired++;
            await db.pushSubscription
              .update({
                where: { id: sub.id },
                data: { isActive: false },
              })
              .catch(() => {});
          } else {
            failed++;
          }
        }
      })
    );

    return { targeted: user.pushSubscriptions.length, sent, failed, expired };
  } catch {
    return { targeted: 0, sent: 0, failed: 0, expired: 0 };
  }
}
