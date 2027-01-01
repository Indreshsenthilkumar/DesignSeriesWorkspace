import { z } from "zod";

import { fail, handler, ok } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const interactSchema = z.object({
  action: z.literal("VIEW"),
  postIds: z.array(z.string().min(1)).min(1).max(100),
});

export const POST = handler(async (request: Request) => {
  const user = await requireApiUser();
  const payload = interactSchema.parse(await request.json());

  if (payload.action === "VIEW") {
    const existingPosts = await prisma.linkedinPost.findMany({
      where: { id: { in: payload.postIds } },
      select: { id: true },
    });
    if (existingPosts.length === 0) return ok({ recorded: 0 });

    await prisma.linkedinPostView.createMany({
      data: existingPosts.map((p) => ({ postId: p.id, userId: user.id })),
      skipDuplicates: true,
    });

    return ok({ recorded: existingPosts.length });
  }

  return fail("Unsupported interaction.", 400);
});
