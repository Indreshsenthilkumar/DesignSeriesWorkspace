import "server-only";

import { addDays, toDayKey } from "./dates";
import { getSundayWeekWindow } from "./linkedin";
import {
  assignPeerEvaluationsBalanced,
  computeCycleWindowIst,
  computeMaxCriteriaScore,
  DEFAULT_PEER_CRITERIA,
  isPeerEvalWindowOpen,
  parsePeerCriteria,
  parseStringArrayJson,
  summarizePostPeerScores,
  type PeerCriterion,
} from "./linkedin-peer-core";
import { prisma } from "./prisma";

export type PeerConfigDTO = {
  enabled: boolean;
  postsPerEvaluator: number;
  eligibleRoles: string[];
  eligibleYears: string[];
  eligibleDomains: string[];
  excludedUserIds: string[];
  postSourceUserIds: string[];
  criteria: PeerCriterion[];
  maxScore: number;
  minPassingScorePct: number;
  lowScorePenaltyPoints: number;
  missedEvalPenaltyPoints: number;
  evalStartOffsetDays: number;
  evalStartTime: string;
  evalEndOffsetDays: number;
  evalEndTime: string;
  updatedAt: string;
};

export async function getOrCreatePeerConfig(): Promise<PeerConfigDTO> {
  const row = await prisma.linkedinPeerConfig.upsert({
    where: { id: "default" },
    create: { id: "default" },
    update: {},
  });

  const criteria = parsePeerCriteria(row.criteriaJson);
  return {
    enabled: row.enabled,
    postsPerEvaluator: row.postsPerEvaluator,
    eligibleRoles: parseStringArrayJson(row.eligibleRoles),
    eligibleYears: parseStringArrayJson(row.eligibleYears),
    eligibleDomains: parseStringArrayJson(row.eligibleDomains),
    excludedUserIds: parseStringArrayJson(row.excludedUserIds),
    postSourceUserIds: parseStringArrayJson(row.postSourceUserIds),
    criteria,
    maxScore: computeMaxCriteriaScore(criteria),
    minPassingScorePct: row.minPassingScorePct,
    lowScorePenaltyPoints: row.lowScorePenaltyPoints,
    missedEvalPenaltyPoints: row.missedEvalPenaltyPoints,
    evalStartOffsetDays: row.evalStartOffsetDays,
    evalStartTime: row.evalStartTime,
    evalEndOffsetDays: row.evalEndOffsetDays,
    evalEndTime: row.evalEndTime,
    updatedAt: row.updatedAt.toISOString(),
  };
}

function buildTargetCohortWhere(config: PeerConfigDTO) {
  const roles =
    config.eligibleRoles.length > 0 ? config.eligibleRoles : ["STUDENT", "STUDENT_ADMIN"];
  return {
    systemStatus: "ACTIVE" as const,
    role: { in: roles },
    ...(config.eligibleYears.length > 0 ? { year: { in: config.eligibleYears } } : {}),
    ...(config.eligibleDomains.length > 0 ? { domain: { in: config.eligibleDomains } } : {}),
    ...(config.excludedUserIds.length > 0 ? { id: { notIn: config.excludedUserIds } } : {}),
  };
}

export async function generatePeerCycleForWeek(params: {
  sourceWeekSunday: string;
  actorId?: string | null;
  forceRegenerate?: boolean;
}) {
  const config = await getOrCreatePeerConfig();
  const sourceWin = getSundayWeekWindow(params.sourceWeekSunday);
  const evalWin = getSundayWeekWindow(sourceWin.nextSunday);

  const existing = await prisma.linkedinPeerCycle.findUnique({
    where: { sourceWeekSunday: sourceWin.sunday },
    include: { _count: { select: { assignments: true } } },
  });

  if (existing && !params.forceRegenerate) {
    return { cycle: existing, created: false, assignedCount: existing._count.assignments };
  }

  const targetCohortWhere = buildTargetCohortWhere(config);

  // Fetch non-flagged posts authored ONLY by target cohort users (and optionally specific selected authors)
  const posts = await prisma.linkedinPost.findMany({
    where: {
      postedOn: { gte: sourceWin.sunday, lte: sourceWin.saturday },
      reviewStatus: { not: "FLAGGED" },
      user: targetCohortWhere,
      ...(config.postSourceUserIds.length > 0
        ? { userId: { in: config.postSourceUserIds } }
        : {}),
    },
    select: { id: true, userId: true },
  });

  const evaluators = await prisma.user.findMany({
    where: targetCohortWhere,
    select: { id: true },
  });

  // Avoid repeating recent author -> evaluator pairs from the previous 2 cycles
  const prevCycleWeeks = [addDays(sourceWin.sunday, -7), addDays(sourceWin.sunday, -14)];
  const recentAssignments = await prisma.linkedinPeerAssignment.findMany({
    where: {
      cycle: { sourceWeekSunday: { in: prevCycleWeeks } },
    },
    select: {
      evaluatorId: true,
      post: { select: { userId: true } },
    },
  });
  const recentPairs = new Set<string>(
    recentAssignments.map((a) => `${a.post.userId}:${a.evaluatorId}`)
  );

  const pairs = assignPeerEvaluationsBalanced({
    posts,
    evaluators,
    postsPerEvaluator: config.postsPerEvaluator,
    recentAuthorEvaluatorPairs: recentPairs,
  });

  const { startsAt, deadlineAt } = computeCycleWindowIst(evalWin.sunday, config);
  const criteriaSnapshotJson = JSON.stringify(
    config.criteria.length > 0 ? config.criteria : DEFAULT_PEER_CRITERIA
  );

  const affectedUserIds = Array.from(
    new Set([...posts.map((p) => p.userId), ...pairs.map((p) => p.evaluatorId)])
  );

  const cycle = await prisma.$transaction(async (tx) => {
    if (existing) {
      await tx.linkedinPeerCycle.delete({ where: { id: existing.id } });
    }
    const created = await tx.linkedinPeerCycle.create({
      data: {
        sourceWeekSunday: sourceWin.sunday,
        sourceWeekSaturday: sourceWin.saturday,
        evalWeekSunday: evalWin.sunday,
        evalWeekSaturday: evalWin.saturday,
        startsAt,
        deadlineAt,
        status: "ACTIVE",
        criteriaSnapshotJson,
        minPassingScorePct: config.minPassingScorePct,
        lowScorePenaltyPoints: config.lowScorePenaltyPoints,
        missedEvalPenaltyPoints: config.missedEvalPenaltyPoints,
        createdById: params.actorId ?? null,
        assignments: {
          create: pairs.map((p) => ({
            postId: p.postId,
            evaluatorId: p.evaluatorId,
            status: "PENDING",
          })),
        },
      },
    });
    if (affectedUserIds.length > 0) {
      await tx.user.updateMany({
        where: { id: { in: affectedUserIds } },
        data: { rewardDirty: true },
      });
    }
    return created;
  });

  return { cycle, created: true, assignedCount: pairs.length };
}

export async function ensureCurrentWeekPeerCycleIfEnabled() {
  const config = await getOrCreatePeerConfig();
  if (!config.enabled) return null;

  const currentSunday = getSundayWeekWindow(toDayKey()).sunday;
  const sourceWeekSunday = addDays(currentSunday, -7);

  const existing = await prisma.linkedinPeerCycle.findUnique({
    where: { sourceWeekSunday },
    select: { id: true },
  });
  if (existing) return existing;

  const { startsAt } = computeCycleWindowIst(currentSunday, config);
  if (Date.now() < startsAt.getTime()) return null;

  try {
    const res = await generatePeerCycleForWeek({ sourceWeekSunday, actorId: null });
    return res.cycle;
  } catch {
    // Handle concurrent unique constraint race gracefully
    return prisma.linkedinPeerCycle.findUnique({
      where: { sourceWeekSunday },
      select: { id: true },
    });
  }
}

export type StudentPeerAssignmentItem = {
  assignmentId: string;
  postId: string;
  url: string;
  embedUrl: string;
  caption: string;
  postedOn: string;
  status: "PENDING" | "COMPLETED";
  scores: Record<string, number>;
  totalScore: number | null;
  maxScore: number | null;
  scorePct: number | null;
  feedback: string;
  submittedAt: string | null;
  cycle: {
    id: string;
    sourceWeekSunday: string;
    sourceWeekSaturday: string;
    sourceWeekLabel: string;
    evalWeekSunday: string;
    evalWeekSaturday: string;
    evalWeekLabel: string;
    startsAt: string;
    deadlineAt: string;
    status: string;
    isOpen: boolean;
    criteria: PeerCriterion[];
    minPassingScorePct: number;
    missedEvalPenaltyPoints: number;
  };
};

export type StudentOwnPostPeerSummary = {
  postId: string;
  postedOn: string;
  url: string;
  caption: string;
  totalAssigned: number;
  completedCount: number;
  averageScore: number | null;
  averageMaxScore: number | null;
  averagePct: number | null;
  minPassingScorePct: number;
  deadlineAt: string | null;
  feedbacks: Array<{ scorePct: number | null; totalScore: number | null; maxScore: number | null; feedback: string }>;
};

export async function getStudentPeerEvaluationData(userId: string): Promise<{
  enabled: boolean;
  assignments: StudentPeerAssignmentItem[];
  myPostSummaries: StudentOwnPostPeerSummary[];
  pendingCount: number;
}> {
  const config = await getOrCreatePeerConfig();
  await ensureCurrentWeekPeerCycleIfEnabled();

  const nowMs = Date.now();

  // STRICT ANONYMITY: Never select post.userId or post.user here!
  const rows = await prisma.linkedinPeerAssignment.findMany({
    where: { evaluatorId: userId },
    orderBy: [{ cycle: { evalWeekSunday: "desc" } }, { status: "asc" }, { createdAt: "asc" }],
    select: {
      id: true,
      postId: true,
      status: true,
      scoresJson: true,
      totalScore: true,
      maxScore: true,
      scorePct: true,
      feedback: true,
      submittedAt: true,
      post: {
        select: {
          id: true,
          url: true,
          embedUrl: true,
          caption: true,
          postedOn: true,
        },
      },
      cycle: {
        select: {
          id: true,
          sourceWeekSunday: true,
          sourceWeekSaturday: true,
          evalWeekSunday: true,
          evalWeekSaturday: true,
          startsAt: true,
          deadlineAt: true,
          status: true,
          criteriaSnapshotJson: true,
          minPassingScorePct: true,
          missedEvalPenaltyPoints: true,
        },
      },
    },
  });

  const assignments: StudentPeerAssignmentItem[] = rows.map((r) => {
    let scores: Record<string, number> = {};
    try {
      const parsed = JSON.parse(r.scoresJson || "{}");
      if (parsed && typeof parsed === "object") scores = parsed;
    } catch {
      scores = {};
    }
    const sourceWin = getSundayWeekWindow(r.cycle.sourceWeekSunday);
    const evalWin = getSundayWeekWindow(r.cycle.evalWeekSunday);
    const criteria = parsePeerCriteria(r.cycle.criteriaSnapshotJson);
    return {
      assignmentId: r.id,
      postId: r.post.id,
      url: r.post.url,
      embedUrl: r.post.embedUrl,
      caption: r.post.caption,
      postedOn: r.post.postedOn,
      status: r.status === "COMPLETED" ? "COMPLETED" : "PENDING",
      scores,
      totalScore: r.totalScore,
      maxScore: r.maxScore,
      scorePct: r.scorePct,
      feedback: r.feedback,
      submittedAt: r.submittedAt ? r.submittedAt.toISOString() : null,
      cycle: {
        id: r.cycle.id,
        sourceWeekSunday: r.cycle.sourceWeekSunday,
        sourceWeekSaturday: r.cycle.sourceWeekSaturday,
        sourceWeekLabel: sourceWin.label,
        evalWeekSunday: r.cycle.evalWeekSunday,
        evalWeekSaturday: r.cycle.evalWeekSaturday,
        evalWeekLabel: evalWin.label,
        startsAt: r.cycle.startsAt.toISOString(),
        deadlineAt: r.cycle.deadlineAt.toISOString(),
        status: r.cycle.status,
        isOpen: isPeerEvalWindowOpen(r.cycle, nowMs),
        criteria,
        minPassingScorePct: r.cycle.minPassingScorePct,
        missedEvalPenaltyPoints: r.cycle.missedEvalPenaltyPoints,
      },
    };
  });

  // Also fetch peer evaluation summaries for the student's own posts (anonymized evaluator feedback)
  const myPostsWithReviews = await prisma.linkedinPost.findMany({
    where: {
      userId,
      peerAssignments: { some: {} },
    },
    orderBy: [{ postedOn: "desc" }, { createdAt: "desc" }],
    take: 20,
    select: {
      id: true,
      postedOn: true,
      url: true,
      caption: true,
      peerAssignments: {
        select: {
          status: true,
          totalScore: true,
          maxScore: true,
          scorePct: true,
          feedback: true,
          cycle: {
            select: {
              minPassingScorePct: true,
              deadlineAt: true,
            },
          },
        },
      },
    },
  });

  const myPostSummaries: StudentOwnPostPeerSummary[] = myPostsWithReviews.map((p) => {
    const summary = summarizePostPeerScores(p.peerAssignments);
    const firstCycle = p.peerAssignments[0]?.cycle;
    return {
      postId: p.id,
      postedOn: p.postedOn,
      url: p.url,
      caption: p.caption,
      ...summary,
      minPassingScorePct: firstCycle?.minPassingScorePct ?? config.minPassingScorePct,
      deadlineAt: firstCycle ? firstCycle.deadlineAt.toISOString() : null,
      feedbacks: p.peerAssignments
        .filter((a) => a.status === "COMPLETED")
        .map((a) => ({
          scorePct: a.scorePct,
          totalScore: a.totalScore,
          maxScore: a.maxScore,
          feedback: a.feedback,
        })),
    };
  });

  const pendingCount = assignments.filter((a) => a.status === "PENDING" && a.cycle.isOpen).length;

  return {
    enabled: config.enabled,
    assignments,
    myPostSummaries,
    pendingCount,
  };
}

export async function getAdminPeerEvaluationOverview(sourceWeekSunday?: string) {
  const config = await getOrCreatePeerConfig();
  const currentWin = getSundayWeekWindow(toDayKey());
  const defaultSourceSunday = addDays(currentWin.sunday, -7);
  const targetSourceSunday = sourceWeekSunday
    ? getSundayWeekWindow(sourceWeekSunday).sunday
    : defaultSourceSunday;

  const sourceWin = getSundayWeekWindow(targetSourceSunday);
  const evalWin = getSundayWeekWindow(sourceWin.nextSunday);

  const [cycles, selectedCycle, sourcePostCount, availableUsers] = await Promise.all([
    prisma.linkedinPeerCycle.findMany({
      orderBy: { sourceWeekSunday: "desc" },
      take: 16,
      include: { _count: { select: { assignments: true } } },
    }),
    prisma.linkedinPeerCycle.findUnique({
      where: { sourceWeekSunday: targetSourceSunday },
      include: {
        assignments: {
          orderBy: { createdAt: "asc" },
          include: {
            post: {
              select: {
                id: true,
                url: true,
                embedUrl: true,
                caption: true,
                postedOn: true,
                user: {
                  select: { id: true, name: true, rollNo: true, domain: true, year: true },
                },
              },
            },
            evaluator: {
              select: { id: true, name: true, rollNo: true, domain: true, year: true },
            },
          },
        },
      },
    }),
    prisma.linkedinPost.count({
      where: {
        postedOn: { gte: sourceWin.sunday, lte: sourceWin.saturday },
        reviewStatus: { not: "FLAGGED" },
        user: buildTargetCohortWhere(config),
        ...(config.postSourceUserIds.length > 0
          ? { userId: { in: config.postSourceUserIds } }
          : {}),
      },
    }),
    prisma.user.findMany({
      where: {
        systemStatus: "ACTIVE",
        role: { in: ["STUDENT", "STUDENT_ADMIN"] },
      },
      orderBy: [{ name: "asc" }],
      select: { id: true, name: true, rollNo: true, domain: true, year: true },
    }),
  ]);

  let cycleView = null;
  if (selectedCycle) {
    const byPost = new Map<
      string,
      {
        postId: string;
        url: string;
        caption: string;
        postedOn: string;
        author: { id: string; name: string; rollNo: string; domain: string; year: string };
        reviews: Array<{
          assignmentId: string;
          evaluator: { id: string; name: string; rollNo: string; domain: string; year: string };
          status: string;
          totalScore: number | null;
          maxScore: number | null;
          scorePct: number | null;
          feedback: string;
          submittedAt: string | null;
        }>;
      }
    >();

    const evaluatorPending = new Map<
      string,
      {
        id: string;
        name: string;
        rollNo: string;
        domain: string;
        year: string;
        pending: number;
        completed: number;
        reviews: Array<{
          assignmentId: string;
          postId: string;
          postUrl: string;
          postedOn: string;
          postAuthor: { id: string; name: string; rollNo: string; domain: string; year: string };
          status: string;
          scores: Record<string, number>;
          totalScore: number | null;
          maxScore: number | null;
          scorePct: number | null;
          feedback: string;
          submittedAt: string | null;
        }>;
      }
    >();

    for (const a of selectedCycle.assignments) {
      let entry = byPost.get(a.postId);
      if (!entry) {
        entry = {
          postId: a.post.id,
          url: a.post.url,
          caption: a.post.caption,
          postedOn: a.post.postedOn,
          author: a.post.user,
          reviews: [],
        };
        byPost.set(a.postId, entry);
      }
      entry.reviews.push({
        assignmentId: a.id,
        evaluator: a.evaluator,
        status: a.status,
        totalScore: a.totalScore,
        maxScore: a.maxScore,
        scorePct: a.scorePct,
        feedback: a.feedback,
        submittedAt: a.submittedAt ? a.submittedAt.toISOString() : null,
      });

      const ev = evaluatorPending.get(a.evaluatorId) ?? {
        ...a.evaluator,
        pending: 0,
        completed: 0,
        reviews: [],
      };
      if (a.status === "COMPLETED") ev.completed += 1;
      else ev.pending += 1;
      let parsedScores: Record<string, number> = {};
      try {
        const s = JSON.parse(a.scoresJson || "{}");
        if (s && typeof s === "object") parsedScores = s;
      } catch {
        parsedScores = {};
      }
      ev.reviews.push({
        assignmentId: a.id,
        postId: a.post.id,
        postUrl: a.post.url,
        postedOn: a.post.postedOn,
        postAuthor: a.post.user,
        status: a.status,
        scores: parsedScores,
        totalScore: a.totalScore,
        maxScore: a.maxScore,
        scorePct: a.scorePct,
        feedback: a.feedback,
        submittedAt: a.submittedAt ? a.submittedAt.toISOString() : null,
      });
      evaluatorPending.set(a.evaluatorId, ev);
    }

    const postSummaries = Array.from(byPost.values()).map((p) => {
      const s = summarizePostPeerScores(p.reviews);
      const isLowScore =
        s.completedCount > 0 &&
        s.averagePct !== null &&
        s.averagePct < selectedCycle.minPassingScorePct;
      return { ...p, ...s, isLowScore };
    });

    const evaluators = Array.from(evaluatorPending.values()).sort((a, b) => b.pending - a.pending);

    cycleView = {
      id: selectedCycle.id,
      sourceWeekSunday: selectedCycle.sourceWeekSunday,
      sourceWeekSaturday: selectedCycle.sourceWeekSaturday,
      sourceWeekLabel: sourceWin.label,
      evalWeekSunday: selectedCycle.evalWeekSunday,
      evalWeekSaturday: selectedCycle.evalWeekSaturday,
      evalWeekLabel: evalWin.label,
      startsAt: selectedCycle.startsAt.toISOString(),
      deadlineAt: selectedCycle.deadlineAt.toISOString(),
      status: selectedCycle.status,
      isOpen: isPeerEvalWindowOpen(selectedCycle),
      isPastDeadline: Date.now() > selectedCycle.deadlineAt.getTime(),
      criteria: parsePeerCriteria(selectedCycle.criteriaSnapshotJson),
      minPassingScorePct: selectedCycle.minPassingScorePct,
      lowScorePenaltyPoints: selectedCycle.lowScorePenaltyPoints,
      missedEvalPenaltyPoints: selectedCycle.missedEvalPenaltyPoints,
      totalAssignments: selectedCycle.assignments.length,
      completedAssignments: selectedCycle.assignments.filter((a) => a.status === "COMPLETED").length,
      postSummaries,
      evaluators,
    };
  }

  return {
    config,
    sourceWin,
    evalWin,
    sourcePostCount,
    availableUsers,
    cycles: cycles.map((c) => ({
      id: c.id,
      sourceWeekSunday: c.sourceWeekSunday,
      evalWeekSunday: c.evalWeekSunday,
      startsAt: c.startsAt.toISOString(),
      deadlineAt: c.deadlineAt.toISOString(),
      status: c.status,
      assignedCount: c._count.assignments,
    })),
    selectedCycle: cycleView,
  };
}
