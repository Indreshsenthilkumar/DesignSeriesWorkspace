import { z } from "zod";

import { audit, fail, handler, ok } from "@/lib/api";
import { requireApiPermission, requireApiUser } from "@/lib/auth";
import { toDayKey } from "@/lib/dates";
import { parseEmbedSubmission } from "@/lib/linkedin";
import { getPeerLinkedinFeedBatch } from "@/lib/linkedin-queries";
import { prisma } from "@/lib/prisma";
import { markUserRewardDirtyOp } from "@/lib/rewards-engine";

const submitSchema = z.object({
  url: z.string().trim().min(1, "Please enter a post link or embed URL."),
  caption: z.string().trim().max(600).default(""),
  postedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export const GET = handler(async (request: Request) => {
  const user = await requireApiUser();
  const { searchParams } = new URL(request.url);
  if (searchParams.get("feed") === "1") {
    const skip = Math.max(0, Number(searchParams.get("skip") || "0") || 0);
    const take = Math.min(60, Math.max(10, Number(searchParams.get("take") || "40") || 40));
    const week = searchParams.get("week")?.trim() || undefined;
    const batch = await getPeerLinkedinFeedBatch(user.id, skip, take, week);
    return ok(batch);
  }
  const posts = await prisma.linkedinPost.findMany({
    where: { userId: user.id },
    orderBy: [{ postedOn: "desc" }, { createdAt: "desc" }],
    select: {
      id: true,
      url: true,
      embedUrl: true,
      caption: true,
      postedOn: true,
      verified: true,
      reviewStatus: true,
      adminRemark: true,
      reviewedAt: true,
      reviewer: { select: { id: true, name: true } },
      reactions: true,
      comments: true,
      createdAt: true,
    },
  });
  return ok(posts);
});

export const POST = handler(async (request: Request) => {
  const user = await requireApiUser();
  const raw = await request.json();
  const data = submitSchema.parse(raw);

  const parsed = parseEmbedSubmission(data.url);
  if (!parsed) {
    return fail("Please enter a valid post link or LinkedIn embed URL / <iframe> code.", 422);
  }

  if (data.postedOn > toDayKey()) {
    return fail("The post date cannot be in the future.", 422);
  }

  const duplicate = await prisma.linkedinPost.findFirst({
    where: {
      userId: user.id,
      OR: [{ url: parsed.url }, { embedUrl: parsed.embedUrl }],
    },
    select: { id: true },
  });
  if (duplicate) {
    return fail("You have already submitted this post.", 409);
  }

  const [post] = await prisma.$transaction([
    prisma.linkedinPost.create({
      data: {
        userId: user.id,
        url: parsed.url,
        embedUrl: parsed.embedUrl,
        caption: data.caption,
        postedOn: data.postedOn,
        reviewStatus: "PENDING",
        verified: false,
      },
      select: {
        id: true,
        url: true,
        embedUrl: true,
        caption: true,
        postedOn: true,
        verified: true,
        reviewStatus: true,
        adminRemark: true,
        reviewedAt: true,
        reactions: true,
        comments: true,
        createdAt: true,
      },
    }),
    markUserRewardDirtyOp(user.id),
  ]);

  await audit(user.id, "LINKEDIN_SUBMIT", "LinkedinPost", post.id, {
    url: post.url,
    embedUrl: post.embedUrl,
    postedOn: post.postedOn,
  });

  return ok(post, 201);
});

// ---------------------------------------------------------------------------

const reviewSchema = z.object({
  id: z.string().min(1),
  reviewStatus: z.enum(["PENDING", "APPROVED", "FLAGGED"]).optional(),
  verified: z.boolean().optional(),
  adminRemark: z.string().trim().max(1000).optional(),
  reactions: z.number().int().min(0).max(1_000_000).optional(),
  comments: z.number().int().min(0).max(1_000_000).optional(),
});

export const PATCH = handler(async (request: Request) => {
  const reviewer = await requireApiPermission("permLinkedinTracker");
  const body = reviewSchema.parse(await request.json());

  const post = await prisma.linkedinPost.findUnique({
    where: { id: body.id },
    select: {
      id: true,
      userId: true,
      verified: true,
      reviewStatus: true,
      adminRemark: true,
    },
  });
  if (!post) return fail("That submission no longer exists.", 404);

  const nextStatus =
    body.reviewStatus ??
    (body.verified === true
      ? "APPROVED"
      : body.verified === false
        ? "PENDING"
        : post.verified
          ? "APPROVED"
          : post.reviewStatus || "PENDING");

  if (nextStatus === "FLAGGED" && body.adminRemark !== undefined && !body.adminRemark.trim() && !post.adminRemark.trim()) {
    return fail("Please write a short remark so the student knows what to fix.", 422);
  }

  const nextVerified = nextStatus === "APPROVED";
  const nextRemark = body.adminRemark !== undefined ? body.adminRemark : post.adminRemark;

  await prisma.$transaction([
    prisma.linkedinPost.update({
      where: { id: body.id },
      data: {
        reviewStatus: nextStatus,
        verified: nextVerified,
        adminRemark: nextRemark,
        reviewedById: reviewer.id,
        reviewedAt: new Date(),
        ...(body.reactions !== undefined ? { reactions: body.reactions } : {}),
        ...(body.comments !== undefined ? { comments: body.comments } : {}),
      },
    }),
    markUserRewardDirtyOp(post.userId),
  ]);

  await audit(reviewer.id, "LINKEDIN_REVIEW", "LinkedinPost", body.id, {
    previousStatus: post.reviewStatus,
    reviewStatus: nextStatus,
    previousVerified: post.verified,
    verified: nextVerified,
    previousRemark: post.adminRemark,
    adminRemark: nextRemark,
    reviewerRole: reviewer.role,
  });

  return ok({
    id: body.id,
    reviewStatus: nextStatus,
    verified: nextVerified,
    adminRemark: nextRemark,
    reviewedByName: reviewer.name,
    reviewedAt: new Date().toISOString(),
  });
});

const editSchema = z.object({
  id: z.string().min(1),
  url: z.string().trim().min(1, "Please enter a post link or embed URL."),
  caption: z.string().trim().max(600).default(""),
  postedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export const PUT = handler(async (request: Request) => {
  const user = await requireApiUser();
  const data = editSchema.parse(await request.json());

  const existing = await prisma.linkedinPost.findUnique({
    where: { id: data.id },
    select: {
      id: true,
      userId: true,
      verified: true,
      reviewStatus: true,
      url: true,
      postedOn: true,
      caption: true,
    },
  });
  if (!existing) return fail("That post submission no longer exists.", 404);
  if (existing.userId !== user.id) return fail("You can only edit your own LinkedIn posts.", 403);
  if (existing.verified || existing.reviewStatus === "APPROVED") {
    return fail("Approved posts cannot be modified.", 403);
  }

  const parsed = parseEmbedSubmission(data.url);
  if (!parsed) {
    return fail("Please enter a valid post link or LinkedIn embed URL / <iframe> code.", 422);
  }

  if (data.postedOn > toDayKey()) {
    return fail("The post date cannot be in the future.", 422);
  }

  const duplicate = await prisma.linkedinPost.findFirst({
    where: {
      id: { not: data.id },
      userId: user.id,
      OR: [{ url: parsed.url }, { embedUrl: parsed.embedUrl }],
    },
    select: { id: true },
  });
  if (duplicate) {
    return fail("You have already submitted that LinkedIn URL on another entry.", 409);
  }

  const [updated] = await prisma.$transaction([
    prisma.linkedinPost.update({
      where: { id: data.id },
      data: {
        url: parsed.url,
        embedUrl: parsed.embedUrl,
        caption: data.caption,
        postedOn: data.postedOn,
        reviewStatus: "PENDING",
        verified: false,
        adminRemark: "",
        reviewedById: null,
        reviewedAt: null,
      },
      select: {
        id: true,
        url: true,
        embedUrl: true,
        caption: true,
        postedOn: true,
        verified: true,
        reviewStatus: true,
        adminRemark: true,
        reviewedAt: true,
        reactions: true,
        comments: true,
        createdAt: true,
      },
    }),
    markUserRewardDirtyOp(user.id),
  ]);

  await audit(user.id, "LINKEDIN_RESUBMIT", "LinkedinPost", updated.id, {
    previousStatus: existing.reviewStatus,
    newStatus: "PENDING",
    url: updated.url,
    postedOn: updated.postedOn,
  });

  return ok(updated);
});

export const DELETE = handler(async (request: Request) => {
  const user = await requireApiUser();
  const { id } = z.object({ id: z.string().min(1) }).parse(await request.json());

  const post = await prisma.linkedinPost.findUnique({
    where: { id },
    select: { userId: true, verified: true, reviewStatus: true },
  });
  if (!post) return fail("That submission no longer exists.", 404);

  const isOwner = post.userId === user.id;
  const isReviewer = user.role === "SUPER_ADMIN" || user.permLinkedinTracker;
  if (!isOwner && !isReviewer) return fail("That submission is not yours.", 403);
  if (isOwner && !isReviewer && (post.verified || post.reviewStatus === "APPROVED")) {
    return fail("Approved posts cannot be deleted.", 403);
  }

  await prisma.$transaction([
    prisma.linkedinPost.delete({ where: { id } }),
    markUserRewardDirtyOp(post.userId),
  ]);
  await audit(user.id, "LINKEDIN_DELETE", "LinkedinPost", id);
  return ok({ deleted: id });
});
