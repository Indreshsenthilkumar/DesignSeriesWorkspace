import "server-only";
import { Prisma } from "@prisma/client";

import { ROLE_LABEL, type Role } from "./constants";
import { addDays, toDayKey } from "./dates";
import { getSundayWeekWindow, parseEmbedSubmission, WEEKLY_LINKEDIN_TARGET } from "./linkedin";
import { prisma } from "./prisma";
import { shortYear } from "./utils";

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
  seenByMe: boolean;
  viewCount: number;
  reactions: FeedReactionSummary;
  comments: FeedCommentItem[];
};

export type DemographicsBucket = {
  label: string;
  views: number;
  engagements: number;
  pct: number;
};

export type OwnerLinkedinAnalytics = {
  totalPosts: number;
  totalViews: number;
  uniqueViewers: number;
  totalReactions: number;
  totalComments: number;
  engagementRate: number;
  byDomain: DemographicsBucket[];
  byYear: DemographicsBucket[];
  byRole: DemographicsBucket[];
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
  views: {
    select: {
      userId: true,
      viewedAt: true,
      user: { select: { id: true, domain: true, year: true, role: true } },
    },
  },
  portalReactions: {
    select: {
      userId: true,
      type: true,
      user: { select: { id: true, domain: true, year: true, role: true } },
    },
  },
  portalComments: {
    orderBy: { createdAt: "asc" as const },
    select: {
      id: true,
      body: true,
      createdAt: true,
      user: { select: { id: true, name: true, rollNo: true, role: true, domain: true, year: true } },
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

  const peerViews = row.views.filter((v) => v.userId !== row.userId);
  const seenByMe = row.userId === viewerId || row.views.some((v) => v.userId === viewerId);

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
    seenByMe,
    viewCount: peerViews.length,
    reactions: {
      total: row.portalReactions.length,
      byType,
      myReaction,
    },
    comments: row.portalComments.map((c) => ({
      id: c.id,
      body: c.body,
      createdAt: c.createdAt.toISOString(),
      author: {
        id: c.user.id,
        name: c.user.name,
        rollNo: c.user.rollNo,
        role: c.user.role,
      },
    })),
  };
}

function buildDemographics(
  myRaw: Awaited<ReturnType<typeof fetchRawPosts>>,
  ownerId: string
): OwnerLinkedinAnalytics {
  const uniqueViewerIds = new Set<string>();
  let totalViews = 0;
  let totalReactions = 0;
  let totalComments = 0;

  type DemoUser = { id: string; domain: string; year: string; role: string };
  const domainCounts = new Map<string, { views: number; engagements: number }>();
  const yearCounts = new Map<string, { views: number; engagements: number }>();
  const roleCounts = new Map<string, { views: number; engagements: number }>();

  const bump = (u: DemoUser, kind: "views" | "engagements") => {
    const dom = u.domain?.trim() || "Unspecified";
    const yr = u.year?.trim() ? shortYear(u.year.trim()) : "Unspecified";
    const rl = ROLE_LABEL[u.role as Role] || "Student";

    for (const [map, key] of [
      [domainCounts, dom],
      [yearCounts, yr],
      [roleCounts, rl],
    ] as const) {
      const cur = map.get(key) ?? { views: 0, engagements: 0 };
      cur[kind] += 1;
      map.set(key, cur);
    }
  };

  for (const post of myRaw) {
    for (const v of post.views) {
      if (v.userId === ownerId) continue;
      totalViews += 1;
      uniqueViewerIds.add(v.userId);
      bump(v.user, "views");
    }
    for (const r of post.portalReactions) {
      totalReactions += 1;
      if (r.userId !== ownerId) bump(r.user, "engagements");
    }
    for (const c of post.portalComments) {
      totalComments += 1;
      if (c.user.id !== ownerId) bump(c.user, "engagements");
    }
  }

  const toBuckets = (map: Map<string, { views: number; engagements: number }>): DemographicsBucket[] => {
    const entries = Array.from(map.entries()).map(([label, counts]) => ({
      label,
      views: counts.views,
      engagements: counts.engagements,
      weight: counts.views > 0 ? counts.views : counts.engagements,
    }));
    const grand = entries.reduce((acc, e) => acc + e.weight, 0);
    return entries
      .sort((a, b) => b.weight - a.weight || b.engagements - a.engagements)
      .slice(0, 6)
      .map((e) => ({
        label: e.label,
        views: e.views,
        engagements: e.engagements,
        pct: grand > 0 ? Math.round((e.weight / grand) * 100) : 0,
      }));
  };

  const totalEngagements = totalReactions + totalComments;
  const engagementRate =
    totalViews > 0 ? Math.min(100, Math.round((totalEngagements / totalViews) * 100)) : 0;

  return {
    totalPosts: myRaw.length,
    totalViews,
    uniqueViewers: uniqueViewerIds.size,
    totalReactions,
    totalComments,
    engagementRate,
    byDomain: toBuckets(domainCounts),
    byYear: toBuckets(yearCounts),
    byRole: toBuckets(roleCounts),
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

const PEER_FEED_INITIAL_TAKE = 40;

async function fetchPeerFeedRows(
  viewerId: string,
  take: number,
  skip = 0,
  weekWindow?: ReturnType<typeof getSundayWeekWindow>
): Promise<{ items: FeedPostItem[]; hasMore: boolean; weeklyCountsByUser: Map<string, number> }> {
  const rows = await prisma.linkedinPost.findMany({
    where: { userId: { not: viewerId } },
    orderBy: [{ postedOn: "desc" }, { createdAt: "desc" }],
    skip,
    take: take + 1,
    select: {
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
      user: postSelect.user,
      reviewer: postSelect.reviewer,
      views: {
        where: { userId: viewerId },
        select: { userId: true },
        take: 1,
      },
      portalReactions: {
        where: { userId: viewerId },
        select: { type: true },
        take: 1,
      },
      portalComments: postSelect.portalComments,
    },
  });

  const hasMore = rows.length > take;
  const pageRows = hasMore ? rows.slice(0, take) : rows;
  const postIds = pageRows.map((r) => r.id);

  if (postIds.length === 0) {
    return { items: [], hasMore: false, weeklyCountsByUser: new Map() };
  }

  const week = weekWindow ?? getSundayWeekWindow(toDayKey());
  const authorIds = Array.from(new Set(pageRows.map((r) => r.userId)));

  const [peerViewRows, reactionGroups, authorWeekGroups] = await Promise.all([
    prisma.$queryRaw<Array<{ postId: string; cnt: number }>>`
      SELECT v."postId", COUNT(*)::int AS cnt
      FROM "LinkedinPostView" v
      INNER JOIN "LinkedinPost" p ON p.id = v."postId"
      WHERE v."postId" IN (${Prisma.join(postIds)})
        AND v."userId" <> p."userId"
      GROUP BY v."postId"
    `,
    prisma.linkedinReaction.groupBy({
      by: ["postId", "type"],
      where: { postId: { in: postIds } },
      _count: { _all: true },
    }),
    prisma.linkedinPost.groupBy({
      by: ["userId"],
      where: {
        userId: { in: authorIds },
        postedOn: { gte: week.sunday, lte: week.saturday },
      },
      _count: { _all: true },
    }),
  ]);

  const viewCountMap = new Map(peerViewRows.map((v) => [v.postId, Number(v.cnt)]));
  const reactionMap = new Map<string, { total: number; byType: Record<string, number> }>();
  for (const g of reactionGroups) {
    const cur = reactionMap.get(g.postId) ?? {
      total: 0,
      byType: { LIKE: 0, CELEBRATE: 0, INSIGHTFUL: 0, FIRE: 0 },
    };
    const count = g._count._all;
    cur.byType[g.type] = (cur.byType[g.type] ?? 0) + count;
    cur.total += count;
    reactionMap.set(g.postId, cur);
  }
  const weeklyCountsByUser = new Map(authorWeekGroups.map((w) => [w.userId, w._count._all]));

  const items: FeedPostItem[] = pageRows.map((row) => {
    const reactSummary = reactionMap.get(row.id) ?? {
      total: 0,
      byType: { LIKE: 0, CELEBRATE: 0, INSIGHTFUL: 0, FIRE: 0 },
    };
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
      seenByMe: row.views.length > 0,
      viewCount: viewCountMap.get(row.id) ?? 0,
      reactions: {
        total: reactSummary.total,
        byType: reactSummary.byType,
        myReaction: row.portalReactions[0]?.type ?? null,
      },
      comments: row.portalComments.map((c) => ({
        id: c.id,
        body: c.body,
        createdAt: c.createdAt.toISOString(),
        author: {
          id: c.user.id,
          name: c.user.name,
          rollNo: c.user.rollNo,
          role: c.user.role,
        },
      })),
    };
  });

  return { items, hasMore, weeklyCountsByUser };
}

export async function getPeerLinkedinFeedBatch(
  viewerId: string,
  skip = 0,
  take = PEER_FEED_INITIAL_TAKE,
  weekAnchor?: string
) {
  const week = getSundayWeekWindow(weekAnchor || toDayKey());
  const { items, hasMore } = await fetchPeerFeedRows(viewerId, take, skip, week);
  items.sort((a, b) => {
    if (a.seenByMe !== b.seenByMe) return a.seenByMe ? 1 : -1;
    const cmpDate = b.postedOn.localeCompare(a.postedOn);
    if (cmpDate !== 0) return cmpDate;
    return b.createdAt.localeCompare(a.createdAt);
  });
  return { items, hasMore };
}

export async function getUserLinkedinTrackerData(userId: string, weekAnchor?: string) {
  const week = getSundayWeekWindow(weekAnchor || toDayKey());

  const [myRaw, peerFeed, myWeekPosts] = await Promise.all([
    fetchRawPosts({ userId }, 150),
    fetchPeerFeedRows(userId, PEER_FEED_INITIAL_TAKE, 0, week),
    prisma.linkedinPost.findMany({
      where: { userId, postedOn: { gte: week.sunday, lte: week.saturday } },
      select: { verified: true, reviewStatus: true },
    }),
  ]);

  const weeklyCountsByUser = new Map(peerFeed.weeklyCountsByUser);
  weeklyCountsByUser.set(userId, myWeekPosts.length);

  let myWeeklyCount = 0;
  let myWeeklyVerified = 0;

  for (const wp of myWeekPosts) {
    myWeeklyCount += 1;
    if (wp.verified || wp.reviewStatus === "APPROVED") myWeeklyVerified += 1;
  }

  const othersPosts = [...peerFeed.items].sort((a, b) => {
    if (a.seenByMe !== b.seenByMe) return a.seenByMe ? 1 : -1;
    const cmpDate = b.postedOn.localeCompare(a.postedOn);
    if (cmpDate !== 0) return cmpDate;
    return b.createdAt.localeCompare(a.createdAt);
  });

  return {
    week,
    target: WEEKLY_LINKEDIN_TARGET,
    weeklyCount: myWeeklyCount,
    weeklyVerifiedCount: myWeeklyVerified,
    myPosts: myRaw.map((r) => hydratePost(r, userId, weeklyCountsByUser)),
    othersPosts,
    hasMoreOthers: peerFeed.hasMore,
    analytics: buildDemographics(myRaw, userId),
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
  missedWeeksStreak: number;
  totalPostsCount: number;
  lastPostedOn: string | null;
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

  // Trailing 8 Sun–Sat week windows for consecutive overdue detection
  const trailingWeeks = Array.from({ length: 8 }, (_, idx) => ({
    sunday: addDays(week.sunday, -7 * idx),
    saturday: addDays(week.saturday, -7 * idx),
  }));
  const earliestWindowStart = trailingWeeks[trailingWeeks.length - 1].sunday;

  const [rawPosts, students, windowPostsAll, allTimeByUser, pendingTotal, approvedTotal, flaggedTotal] =
    await Promise.all([
      fetchRawPosts(postWhere, 250),
      prisma.user.findMany({
        where: studentWhere,
        orderBy: [{ name: "asc" }],
        select: { id: true, name: true, rollNo: true, department: true, domain: true, year: true },
      }),
      prisma.linkedinPost.findMany({
        where: {
          postedOn: { gte: earliestWindowStart, lte: week.saturday },
          ...(Object.keys(userWhere).length > 0 ? { user: userWhere } : {}),
        },
        select: { userId: true, postedOn: true, verified: true, reviewStatus: true },
      }),
      prisma.linkedinPost.groupBy({
        by: ["userId"],
        _max: { postedOn: true },
        _count: { _all: true },
      }),
      prisma.linkedinPost.count({ where: { verified: false, reviewStatus: { not: "FLAGGED" } } }),
      prisma.linkedinPost.count({ where: { verified: true } }),
      prisma.linkedinPost.count({ where: { reviewStatus: "FLAGGED", verified: false } }),
    ]);

  const weeklyCountsByUser = new Map<string, { submitted: number; approved: number; flagged: number }>();
  const trailingWeekCountsByUser = new Map<string, number[]>();

  for (const wp of windowPostsAll) {
    // Selected week counters
    if (wp.postedOn >= week.sunday && wp.postedOn <= week.saturday) {
      const cur = weeklyCountsByUser.get(wp.userId) ?? { submitted: 0, approved: 0, flagged: 0 };
      cur.submitted += 1;
      if (wp.verified || wp.reviewStatus === "APPROVED") cur.approved += 1;
      else if (wp.reviewStatus === "FLAGGED") cur.flagged += 1;
      weeklyCountsByUser.set(wp.userId, cur);
    }

    // Track per-week counts across the trailing 8 weeks
    let arr = trailingWeekCountsByUser.get(wp.userId);
    if (!arr) {
      arr = new Array(8).fill(0);
      trailingWeekCountsByUser.set(wp.userId, arr);
    }
    for (let idx = 0; idx < trailingWeeks.length; idx++) {
      if (wp.postedOn >= trailingWeeks[idx].sunday && wp.postedOn <= trailingWeeks[idx].saturday) {
        arr[idx] += 1;
        break;
      }
    }
  }

  const allTimeMap = new Map<string, { total: number; lastPostedOn: string | null }>();
  for (const row of allTimeByUser) {
    allTimeMap.set(row.userId, {
      total: row._count._all,
      lastPostedOn: row._max.postedOn ?? null,
    });
  }

  const submittedMap = new Map<string, number>();
  let weekPostCount = 0;
  for (const [uid, c] of weeklyCountsByUser.entries()) {
    submittedMap.set(uid, c.submitted);
    weekPostCount += c.submitted;
  }

  const streakStartIdx = week.isCurrentWeek ? 1 : 0;

  const weeklyRoster: WeeklyStudentSummary[] = students.map((s) => {
    const c = weeklyCountsByUser.get(s.id) ?? { submitted: 0, approved: 0, flagged: 0 };
    const counts = trailingWeekCountsByUser.get(s.id);
    const meta = allTimeMap.get(s.id);

    let missedWeeksStreak = 0;
    if (c.submitted === 0) {
      for (let idx = streakStartIdx; idx < trailingWeeks.length; idx++) {
        if (!counts || counts[idx] === 0) missedWeeksStreak += 1;
        else break;
      }
    }

    return {
      ...s,
      submittedCount: c.submitted,
      approvedCount: c.approved,
      flaggedCount: c.flagged,
      missedWeeksStreak,
      totalPostsCount: meta?.total ?? 0,
      lastPostedOn: meta?.lastPostedOn ?? null,
    };
  });

  const targetMetCount = weeklyRoster.filter((s) => s.submittedCount >= WEEKLY_LINKEDIN_TARGET).length;
  const partialCount = weeklyRoster.filter((s) => s.submittedCount > 0 && s.submittedCount < WEEKLY_LINKEDIN_TARGET).length;
  const notCompletedCount = weeklyRoster.filter((s) => s.submittedCount === 0).length;
  const overdueCount = weeklyRoster.filter((s) => s.missedWeeksStreak >= 2).length;

  return {
    week,
    scope,
    target: WEEKLY_LINKEDIN_TARGET,
    posts: rawPosts.map((r) => hydratePost(r, filters.viewerId, submittedMap)),
    weeklyRoster,
    stats: {
      totalStudents: weeklyRoster.length,
      targetMetCount,
      partialCount,
      notCompletedCount,
      overdueCount,
      weekPostCount,
      pendingTotal,
      approvedTotal,
      flaggedTotal,
    },
  };
}
