import { z } from "zod";

import { fail, handler, ok } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const interactSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("REACT"),
    postId: z.string().min(1),
    type: z.enum(["LIKE", "CELEBRATE", "INSIGHTFUL", "FIRE"]).default("LIKE"),
  }),
  z.object({
    action: z.literal("COMMENT"),
    postId: z.string().min(1),
    body: z.string().trim().min(1, "Comment cannot be empty.").max(1000, "Comment is too long (max 1000 characters)."),
  }),
  z.object({
    action: z.literal("DELETE_COMMENT"),
    commentId: z.string().min(1),
  }),
  z.object({
    action: z.literal("VIEW"),
    postIds: z.array(z.string().min(1)).min(1).max(100),
  }),
]);

async function getReactionSummary(postId: string, viewerId: string) {
  const [grouped, mine] = await Promise.all([
    prisma.linkedinReaction.groupBy({
      by: ["type"],
      where: { postId },
      _count: { _all: true },
    }),
    prisma.linkedinReaction.findUnique({
      where: { postId_userId: { postId, userId: viewerId } },
      select: { type: true },
    }),
  ]);

  const byType: Record<string, number> = {
    LIKE: 0,
    CELEBRATE: 0,
    INSIGHTFUL: 0,
    FIRE: 0,
  };
  let total = 0;
  for (const g of grouped) {
    const count = g._count._all;
    byType[g.type] = (byType[g.type] ?? 0) + count;
    total += count;
  }

  return {
    total,
    byType,
    myReaction: mine?.type ?? null,
  };
}

export const POST = handler(async (request: Request) => {
  const user = await requireApiUser();
  const payload = interactSchema.parse(await request.json());

  if (payload.action === "REACT") {
    const post = await prisma.linkedinPost.findUnique({
      where: { id: payload.postId },
      select: { id: true },
    });
    if (!post) return fail("Post not found.", 404);

    const existing = await prisma.linkedinReaction.findUnique({
      where: { postId_userId: { postId: payload.postId, userId: user.id } },
      select: { id: true, type: true },
    });

    if (existing && existing.type === payload.type) {
      await prisma.linkedinReaction.delete({ where: { id: existing.id } });
    } else if (existing) {
      await prisma.linkedinReaction.update({
        where: { id: existing.id },
        data: { type: payload.type },
      });
    } else {
      await prisma.linkedinReaction.create({
        data: { postId: payload.postId, userId: user.id, type: payload.type },
      });
    }

    const summary = await getReactionSummary(payload.postId, user.id);
    await prisma.linkedinPost.update({
      where: { id: payload.postId },
      data: { reactions: summary.total },
    });

    return ok({ postId: payload.postId, ...summary });
  }

  if (payload.action === "COMMENT") {
    const post = await prisma.linkedinPost.findUnique({
      where: { id: payload.postId },
      select: { id: true },
    });
    if (!post) return fail("Post not found.", 404);

    const comment = await prisma.linkedinComment.create({
      data: {
        postId: payload.postId,
        userId: user.id,
        body: payload.body,
      },
      select: {
        id: true,
        body: true,
        createdAt: true,
        user: { select: { id: true, name: true, rollNo: true, role: true } },
      },
    });

    const commentCount = await prisma.linkedinComment.count({ where: { postId: payload.postId } });
    await prisma.linkedinPost.update({
      where: { id: payload.postId },
      data: { comments: commentCount },
    });

    return ok({
      postId: payload.postId,
      commentCount,
      comment: {
        id: comment.id,
        body: comment.body,
        createdAt: comment.createdAt.toISOString(),
        author: comment.user,
      },
    }, 201);
  }

  if (payload.action === "VIEW") {
    const posts = await prisma.linkedinPost.findMany({
      where: { id: { in: payload.postIds } },
      select: { id: true, userId: true },
    });
    const peerPostIds = posts.filter((p) => p.userId !== user.id).map((p) => p.id);
    if (peerPostIds.length > 0) {
      await prisma.linkedinPostView.createMany({
        data: peerPostIds.map((postId) => ({ postId, userId: user.id })),
        skipDuplicates: true,
      });
    }
    return ok({ recorded: peerPostIds.length });
  }

  // DELETE_COMMENT
  const comment = await prisma.linkedinComment.findUnique({
    where: { id: payload.commentId },
    select: { id: true, postId: true, userId: true },
  });
  if (!comment) return fail("Comment not found.", 404);

  const isOwner = comment.userId === user.id;
  const isModerator = user.role === "SUPER_ADMIN" || user.permLinkedinTracker;
  if (!isOwner && !isModerator) return fail("You cannot delete another user's comment.", 403);

  await prisma.linkedinComment.delete({ where: { id: comment.id } });
  const commentCount = await prisma.linkedinComment.count({ where: { postId: comment.postId } });
  await prisma.linkedinPost.update({
    where: { id: comment.postId },
    data: { comments: commentCount },
  });

  return ok({ deleted: comment.id, postId: comment.postId, commentCount });
});
