import "server-only";

import { prisma } from "./prisma";
import { toDayKey } from "./dates";
import { getSundayWeekWindow, parseEmbedSubmission, WEEKLY_LINKEDIN_TARGET } from "./linkedin";

export type FeedReactionSummary = {
  total: number;
  byType: Record<string, number>;
  myReaction: string | null;
};

export type FeedCommentItem = {
  id: string;
  body: string;
  createdAt: string;
  author: { id: string; name: string; rollNo: string; role: string };
};

export type FeedPostItem = {
  id: string;
  userId: string;
  url: string;
  embedUrl: string;
  caption: string;
  postedOn: string;
  verified: boolean;
  reviewStatus: string;
  adminRemark: string;
  reviewerName: string | null;
  reviewedAt: string | null;
  createdAt: string;
  author: {
    id: string;
    name: string;
    rollNo: string;
    department: string;
    domain: string;
    year: string;
  };
  authorWeeklyCount: number;
  reactions: FeedReactionSummary;
  comments: FeedCommentItem[];
};

const postSelect = {
  id: true,
  userId: true,
  url: true,
  embedUrl: true,
  caption: true,
  postedOn: true,
  verified: true,
  reviewStatus: true,
  adminRemark: true,
  reviewedAt: true,
  createdAt: true,
  user: {
    select: {
      id: true,
      name: true,
      rollNo: true,
      department: true,
      domain: true,
      year: true,
    },
  },
  reviewer: { select: { id: true, name: true } },
  portalReactions: { select: { userId: true, type: true } },
  portalComments: {
    orderBy: { createdAt: "asc" as const },
    select: {
      id: true,
      body: true,
      createdAt: true,
      user: { select: { id: true, name: true, rollNo: true, role: true } },
    },
  },
};

function hydratePost(
  row: Awaited<ReturnType<typeof fetchRawPosts>>[number],
  viewerId: string,
  weeklyCountsByUser: Map<string, number>
): FeedPostItem {
  const byType: Record<string, number> = {
    LIKE: 0,
    CELEBRATE: 0,
    INSIGHTFUL: 0,
    FIRE: 0,
  };
  let myReaction: string | null = null;
  for (const r of row.portalReactions) {
    byType[r.type] = (byType[r.type] ?? 0) + 1;
    if (r.userId === viewerId) myReaction = r.type;
  }

  const parsedFallback = row.embedUrl ? null : parseEmbedSubmission(row.url);
  const resolvedEmbedUrl = row.embedUrl || parsedFallback?.embedUrl || row.url;
  const resolvedStatus = row.verified ? "APPROVED" : row.reviewStatus || "PENDING";

  return {
    id: row.id,
    userId: row.userId,
    url: row.url,
    embedUrl: resolvedEmbedUrl,
    caption: row.caption,
    postedOn: row.postedOn,
    verified: row.verified,
    reviewStatus: resolvedStatus,
    adminRemark: row.adminRemark || "",
    reviewerName: row.reviewer?.name ?? null,
    reviewedAt: row.reviewedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    author: row.user,
    authorWeeklyCount: weeklyCountsByUser.get(row.userId) ?? 0,
    reactions: {
      total: row.portalReactions.length,
      byType,
      myReaction,
    },
    comments: row.portalComments.map((c) => ({
      id: c.id,
      body: c.body,
      createdAt: c.createdAt.toISOString(),
      author: c.user,
    })),
  };
}

async function fetchRawPosts(where: Record<string, unknown>, take = 200) {
  return prisma.linkedinPost.findMany({
    where,
    orderBy: [{ postedOn: "desc" }, { createdAt: "desc" }],
    take,
    select: postSelect,
  });
}

export async function getUserLinkedinTrackerData(userId: string, weekAnchor?: string) {
  const week = getSundayWeekWindow(weekAnchor || toDayKey());

  const [myRaw, othersRaw, weekPosts] = await Promise.all([
    fetchRawPosts({ userId }, 150),
    fetchRawPosts({ userId: { not: userId } }, 150),
    prisma.linkedinPost.findMany({
      where: { postedOn: { gte: week.sunday, lte: week.saturday } },
      select: { userId: true, verified: true, reviewStatus: true },
    }),
  ]);

  const weeklyCountsByUser = new Map<string, number>();
  let myWeeklyCount = 0;
  let myWeeklyVerified = 0;

  for (const wp of weekPosts) {
    weeklyCountsByUser.set(wp.userId, (weeklyCountsByUser.get(wp.userId) ?? 0) + 1);
    if (wp.userId === userId) {
      myWeeklyCount += 1;
      if (wp.verified || wp.reviewStatus === "APPROVED") myWeeklyVerified += 1;
    }
  }

  return {
    week,
    target: WEEKLY_LINKEDIN_TARGET,
    weeklyCount: myWeeklyCount,
    weeklyVerifiedCount: myWeeklyVerified,
    myPosts: myRaw.map((r) => hydratePost(r, userId, weeklyCountsByUser)),
    othersPosts: othersRaw.map((r) => hydratePost(r, userId, weeklyCountsByUser)),
  };
}

export type WeeklyStudentSummary = {
  id: string;
  name: string;
  rollNo: string;
  department: string;
  domain: string;
  year: string;
  submittedCount: number;
  approvedCount: number;
  flaggedCount: number;
};

export async function getAdminLinkedinConsoleData(filters: {
  viewerId: string;
  weekAnchor?: string;
  scope?: string; // "WEEK" | "ALL"
  status?: string; // "PENDING" | "APPROVED" | "FLAGGED" | "ALL"
  domain?: string;
  year?: string;
}) {
  const week = getSundayWeekWindow(filters.weekAnchor || toDayKey());
  const scope = filters.scope === "ALL" ? "ALL" : "WEEK";
  const status = filters.status || "ALL";

  const userWhere: Record<string, unknown> = {};
  if (filters.domain && filters.domain !== "ALL") userWhere.domain = filters.domain;
  if (filters.year && filters.year !== "ALL") userWhere.year = filters.year;

  const postWhere: Record<string, unknown> = {};
  if (Object.keys(userWhere).length > 0) {
    postWhere.user = userWhere;
  }
  if (scope === "WEEK") {
    postWhere.postedOn = { gte: week.sunday, lte: week.saturday };
  }
  if (status === "APPROVED" || status === "VERIFIED") {
    postWhere.verified = true;
  } else if (status === "FLAGGED") {
    postWhere.reviewStatus = "FLAGGED";
    postWhere.verified = false;
  } else if (status === "PENDING") {
    postWhere.verified = false;
    postWhere.reviewStatus = { not: "FLAGGED" };
  }

  const studentWhere: Record<string, unknown> = {
    role: { in: ["STUDENT", "STUDENT_ADMIN"] },
    systemStatus: "ACTIVE",
    ...userWhere,
  };

  const [rawPosts, students, weekPostsAll, pendingTotal, approvedTotal, flaggedTotal] = await Promise.all([
    fetchRawPosts(postWhere, 250),
    prisma.user.findMany({
      where: studentWhere,
      orderBy: [{ name: "asc" }],
      select: { id: true, name: true, rollNo: true, department: true, domain: true, year: true },
    }),
    prisma.linkedinPost.findMany({
      where: {
        postedOn: { gte: week.sunday, lte: week.saturday },
        ...(Object.keys(userWhere).length > 0 ? { user: userWhere } : {}),
      },
      select: { userId: true, verified: true, reviewStatus: true },
    }),
    prisma.linkedinPost.count({ where: { verified: false, reviewStatus: { not: "FLAGGED" } } }),
    prisma.linkedinPost.count({ where: { verified: true } }),
    prisma.linkedinPost.count({ where: { reviewStatus: "FLAGGED", verified: false } }),
  ]);

  const weeklyCountsByUser = new Map<string, { submitted: number; approved: number; flagged: number }>();
  for (const wp of weekPostsAll) {
    const cur = weeklyCountsByUser.get(wp.userId) ?? { submitted: 0, approved: 0, flagged: 0 };
    cur.submitted += 1;
    if (wp.verified || wp.reviewStatus === "APPROVED") cur.approved += 1;
    else if (wp.reviewStatus === "FLAGGED") cur.flagged += 1;
    weeklyCountsByUser.set(wp.userId, cur);
  }

  const submittedMap = new Map<string, number>();
  for (const [uid, c] of weeklyCountsByUser.entries()) {
    submittedMap.set(uid, c.submitted);
  }

  const weeklyRoster: WeeklyStudentSummary[] = students.map((s) => {
    const c = weeklyCountsByUser.get(s.id) ?? { submitted: 0, approved: 0, flagged: 0 };
    return {
      ...s,
      submittedCount: c.submitted,
      approvedCount: c.approved,
      flaggedCount: c.flagged,
    };
  });

  const targetMetCount = weeklyRoster.filter((s) => s.submittedCount >= WEEKLY_LINKEDIN_TARGET).length;

  return {
    week,
    scope,
    target: WEEKLY_LINKEDIN_TARGET,
    posts: rawPosts.map((r) => hydratePost(r, filters.viewerId, submittedMap)),
    weeklyRoster,
    stats: {
      totalStudents: weeklyRoster.length,
      targetMetCount,
      weekPostCount: weekPostsAll.length,
      pendingTotal,
      approvedTotal,
      flaggedTotal,
    },
  };
}
