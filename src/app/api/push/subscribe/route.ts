import { z } from "zod";

import { handler, ok } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const subscribeSchema = z.object({
  endpoint: z.string().url().max(2048),
  keys: z.object({
    p256dh: z.string().min(10).max(512),
    auth: z.string().min(10).max(256),
  }),
  userAgent: z.string().max(256).optional(),
});

export const POST = handler(async (request: Request) => {
  const user = await requireApiUser();
  const data = subscribeSchema.parse(await request.json());

  const ua =
    data.userAgent?.trim() ||
    request.headers.get("user-agent")?.slice(0, 256) ||
    "";

  await prisma.pushSubscription.upsert({
    where: { endpoint: data.endpoint },
    create: {
      userId: user.id,
      endpoint: data.endpoint,
      p256dh: data.keys.p256dh,
      auth: data.keys.auth,
      userAgent: ua,
      isActive: true,
    },
    update: {
      userId: user.id,
      p256dh: data.keys.p256dh,
      auth: data.keys.auth,
      userAgent: ua,
      isActive: true,
    },
  });

  return ok({ subscribed: true });
});
