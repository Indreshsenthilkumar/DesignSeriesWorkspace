import { z } from "zod";

import { fail, handler, ok } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const unsubscribeSchema = z.object({
  endpoint: z.string().url().max(2048).optional(),
  allDevices: z.boolean().optional(),
});

export const POST = handler(async (request: Request) => {
  const user = await requireApiUser();
  let body: unknown = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const data = unsubscribeSchema.parse(body);

  if (!data.endpoint && !data.allDevices) {
    return fail("Provide a device endpoint or allDevices: true.", 422);
  }

  const result = await prisma.pushSubscription.updateMany({
    where: {
      userId: user.id,
      ...(data.endpoint ? { endpoint: data.endpoint } : {}),
      isActive: true,
    },
    data: { isActive: false },
  });

  return ok({ unsubscribed: result.count });
});
