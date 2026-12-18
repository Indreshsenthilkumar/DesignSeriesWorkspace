import { z } from "zod";

import { fail, handler, ok } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const deleteSchema = z
  .object({
    id: z.string().min(1).optional(),
    endpoint: z.string().url().max(2048).optional(),
  })
  .refine((v) => Boolean(v.id || v.endpoint), {
    message: "Provide subscription id or endpoint.",
  });

export const DELETE = handler(async (request: Request) => {
  const user = await requireApiUser();
  const data = deleteSchema.parse(await request.json());

  const result = await prisma.pushSubscription.updateMany({
    where: {
      userId: user.id,
      ...(data.id ? { id: data.id } : {}),
      ...(data.endpoint ? { endpoint: data.endpoint } : {}),
    },
    data: { isActive: false },
  });

  if (result.count === 0) {
    return fail("Subscription not found.", 404);
  }

  return ok({ removed: result.count });
});
