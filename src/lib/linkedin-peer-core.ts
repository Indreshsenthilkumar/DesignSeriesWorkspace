import { addDays } from "./dates";

export type PeerCriterion = {
  id: string;
  name: string;
  description: string;
  maxPoints: number;
};

export const DEFAULT_PEER_CRITERIA: PeerCriterion[] = [
  {
    id: "content",
    name: "Content & Relevance",
    description: "Clarity, originality, and relevance of the post",
    maxPoints: 4,
  },
  {
    id: "technical",
    name: "Technical / Design Depth",
    description: "Depth of learning, visuals, or build-in-public insight",
    maxPoints: 3,
  },
  {
    id: "presentation",
    name: "Formatting & Presentation",
    description: "Structure, readability, and professional tone",
    maxPoints: 3,
  },
];

export function parseStringArrayJson(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => (typeof item === "string" ? item.trim() : ""))
      .filter(Boolean);
  } catch {
    return [];
  }
}

export function parsePeerCriteria(raw: string | null | undefined): PeerCriterion[] {
  if (!raw) return DEFAULT_PEER_CRITERIA;
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return DEFAULT_PEER_CRITERIA;
    const valid: PeerCriterion[] = [];
    const seenIds = new Set<string>();
    for (let i = 0; i < parsed.length; i++) {
      const item = parsed[i];
      if (!item || typeof item !== "object") continue;
      const name = typeof item.name === "string" ? item.name.trim() : "";
      const description = typeof item.description === "string" ? item.description.trim() : "";
      const maxPoints = Number(item.maxPoints);
      if (!name || !Number.isFinite(maxPoints) || maxPoints <= 0) continue;
      let id = typeof item.id === "string" && item.id.trim() ? item.id.trim() : `crit_${i + 1}`;
      if (seenIds.has(id)) id = `${id}_${i + 1}`;
      seenIds.add(id);
      valid.push({
        id,
        name: name.slice(0, 80),
        description: description.slice(0, 200),
        maxPoints: Math.round(maxPoints * 100) / 100,
      });
    }
    return valid.length > 0 ? valid : DEFAULT_PEER_CRITERIA;
  } catch {
    return DEFAULT_PEER_CRITERIA;
  }
}

export function computeMaxCriteriaScore(criteria: PeerCriterion[]): number {
  const sum = criteria.reduce((acc, c) => acc + Math.max(0, Number(c.maxPoints) || 0), 0);
  return Math.round(sum * 100) / 100;
}

export function validatePeerScores(
  criteria: PeerCriterion[],
  rawScores: Record<string, unknown>
):
  | {
      ok: true;
      scores: Record<string, number>;
      totalScore: number;
      maxScore: number;
      scorePct: number;
    }
  | { ok: false; error: string } {
  if (criteria.length === 0) {
    return { ok: false, error: "No evaluation criteria configured." };
  }
  const scores: Record<string, number> = {};
  let totalScore = 0;
  let maxScore = 0;

  for (const c of criteria) {
    const val = Number(rawScores?.[c.id]);
    if (!Number.isFinite(val) || val < 0 || val > c.maxPoints) {
      return {
        ok: false,
        error: `Score for "${c.name}" must be between 0 and ${c.maxPoints}.`,
      };
    }
    const rounded = Math.round(val * 100) / 100;
    scores[c.id] = rounded;
    totalScore += rounded;
    maxScore += c.maxPoints;
  }

  totalScore = Math.round(totalScore * 100) / 100;
  maxScore = Math.round(maxScore * 100) / 100;
  const scorePct = maxScore > 0 ? Math.round((totalScore / maxScore) * 10000) / 100 : 0;

  return { ok: true, scores, totalScore, maxScore, scorePct };
}

function normalizeTimeHHmm(raw: string | null | undefined, fallback: string): string {
  const trimmed = (raw || "").trim();
  if (/^([01]\d|2[0-3]):[0-5]\d$/.test(trimmed)) return trimmed;
  return fallback;
}

export function computeCycleWindowIst(
  evalWeekSunday: string,
  opts: {
    evalStartOffsetDays: number;
    evalStartTime: string;
    evalEndOffsetDays: number;
    evalEndTime: string;
  }
): { startsAt: Date; deadlineAt: Date } {
  const startOffset = Math.max(0, Math.min(6, Math.trunc(opts.evalStartOffsetDays)));
  const endOffset = Math.max(0, Math.min(6, Math.trunc(opts.evalEndOffsetDays)));
  const startTime = normalizeTimeHHmm(opts.evalStartTime, "09:00");
  const endTime = normalizeTimeHHmm(opts.evalEndTime, "23:59");

  const startDay = addDays(evalWeekSunday, startOffset);
  const endDay = addDays(evalWeekSunday, endOffset);

  const startsAt = new Date(`${startDay}T${startTime}:00+05:30`);
  let deadlineAt = new Date(`${endDay}T${endTime}:59+05:30`);

  if (deadlineAt.getTime() <= startsAt.getTime()) {
    deadlineAt = new Date(startsAt.getTime() + 24 * 60 * 60 * 1000);
  }
  return { startsAt, deadlineAt };
}

export function isPeerEvalWindowOpen(
  cycle: { status: string; startsAt: Date | string; deadlineAt: Date | string },
  nowMs: number = Date.now()
): boolean {
  if (cycle.status !== "ACTIVE") return false;
  const startMs = new Date(cycle.startsAt).getTime();
  const endMs = new Date(cycle.deadlineAt).getTime();
  return nowMs >= startMs && nowMs <= endMs;
}

function shuffleInPlace<T>(arr: T[], rng: () => number): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

/**
 * Randomly and fairly assigns posts to evaluators:
 * - Never assigns an author's own post to themselves
 * - Never assigns the same post twice to the same evaluator
 * - Prefers distinct authors per evaluator within the same cycle
 * - Avoids repeating author->evaluator pairs from recent cycles when alternatives exist
 * - Balances total reviews across all submitted posts
 */
export function assignPeerEvaluationsBalanced(params: {
  posts: Array<{ id: string; userId: string }>;
  evaluators: Array<{ id: string }>;
  postsPerEvaluator: number;
  recentAuthorEvaluatorPairs?: Set<string>;
  rng?: () => number;
}): Array<{ postId: string; evaluatorId: string }> {
  const rng = params.rng ?? Math.random;
  const targetPerEvaluator = Math.max(1, Math.trunc(params.postsPerEvaluator));
  const recentPairs = params.recentAuthorEvaluatorPairs ?? new Set<string>();

  if (params.posts.length === 0 || params.evaluators.length === 0) {
    return [];
  }

  const shuffledEvaluators = shuffleInPlace([...params.evaluators], rng);
  const shuffledPosts = shuffleInPlace([...params.posts], rng);
  const assignedCountByPost = new Map<string, number>();
  for (const p of shuffledPosts) assignedCountByPost.set(p.id, 0);

  const assignedPostsByEval = new Map<string, Set<string>>();
  const assignedAuthorsByEval = new Map<string, Set<string>>();
  for (const e of shuffledEvaluators) {
    assignedPostsByEval.set(e.id, new Set<string>());
    assignedAuthorsByEval.set(e.id, new Set<string>());
  }

  const results: Array<{ postId: string; evaluatorId: string }> = [];

  for (let slot = 0; slot < targetPerEvaluator; slot++) {
    for (const evaluator of shuffledEvaluators) {
      const assignedPostIds = assignedPostsByEval.get(evaluator.id)!;
      const assignedAuthorIds = assignedAuthorsByEval.get(evaluator.id)!;

      const candidates = shuffledPosts.filter(
        (p) => p.userId !== evaluator.id && !assignedPostIds.has(p.id)
      );
      if (candidates.length === 0) continue;

      const distinctAuthorCandidates = candidates.filter(
        (p) => !assignedAuthorIds.has(p.userId)
      );
      const pool = distinctAuthorCandidates.length > 0 ? distinctAuthorCandidates : candidates;

      // Balance total reviews across all posts first, then prefer non-recent author->evaluator pairs
      let bestScore = Infinity;
      let bestPool: typeof pool = [];
      for (const p of pool) {
        const count = assignedCountByPost.get(p.id) ?? 0;
        const recentPenalty = recentPairs.has(`${p.userId}:${evaluator.id}`) ? 0.1 : 0;
        const score = count + recentPenalty;
        if (score < bestScore) {
          bestScore = score;
          bestPool = [p];
        } else if (score === bestScore) {
          bestPool.push(p);
        }
      }
      const chosen = bestPool[Math.floor(rng() * bestPool.length)];

      results.push({ postId: chosen.id, evaluatorId: evaluator.id });
      assignedPostIds.add(chosen.id);
      assignedAuthorIds.add(chosen.userId);
      assignedCountByPost.set(chosen.id, (assignedCountByPost.get(chosen.id) ?? 0) + 1);
    }
  }

  return results;
}

export function summarizePostPeerScores(
  assignments: Array<{
    status: string;
    totalScore: number | null;
    maxScore: number | null;
    scorePct: number | null;
  }>
): {
  totalAssigned: number;
  completedCount: number;
  averageScore: number | null;
  averageMaxScore: number | null;
  averagePct: number | null;
} {
  const totalAssigned = assignments.length;
  const completed = assignments.filter(
    (a) => a.status === "COMPLETED" && typeof a.totalScore === "number" && typeof a.scorePct === "number"
  );
  if (completed.length === 0) {
    return {
      totalAssigned,
      completedCount: 0,
      averageScore: null,
      averageMaxScore: null,
      averagePct: null,
    };
  }
  const sumScore = completed.reduce((s, a) => s + (a.totalScore ?? 0), 0);
  const sumMax = completed.reduce((s, a) => s + (a.maxScore ?? 0), 0);
  const sumPct = completed.reduce((s, a) => s + (a.scorePct ?? 0), 0);
  return {
    totalAssigned,
    completedCount: completed.length,
    averageScore: Math.round((sumScore / completed.length) * 100) / 100,
    averageMaxScore: Math.round((sumMax / completed.length) * 100) / 100,
    averagePct: Math.round((sumPct / completed.length) * 100) / 100,
  };
}
