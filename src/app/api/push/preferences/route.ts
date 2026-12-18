import { z } from "zod";

import { handler, ok } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const prefSchema = z.object({
  announcementPushEnabled: z.boolean(),
});

export const PATCH = handler(async (request: Request) => {
  const user = await requireApiUser();
  const data = prefSchema.parse(await request.json());

  await prisma.user.update({
    where: { id: user.id },
    data: { announcementPushEnabled: data.announcementPushEnabled },
    select: { id: true },
  });

  return ok({ announcementPushEnabled: data.announcementPushEnabled });
});
