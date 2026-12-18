import { handler, ok } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getVapidPublicKey, isWebPushConfigured } from "@/lib/push";

export const GET = handler(async () => {
  const user = await requireApiUser();

  const [dbUser, activeSubscriptionCount] = await Promise.all([
    prisma.user.findUnique({
      where: { id: user.id },
      select: { announcementPushEnabled: true },
    }),
    prisma.pushSubscription.count({
      where: { userId: user.id, isActive: true },
    }),
  ]);

  return ok({
    announcementPushEnabled: dbUser?.announcementPushEnabled ?? true,
    activeSubscriptionCount,
    hasActiveSubscription: activeSubscriptionCount > 0,
    configured: isWebPushConfigured(),
    vapidPublicKey: getVapidPublicKey() || null,
  });
});
