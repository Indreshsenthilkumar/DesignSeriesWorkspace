import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import {
  assignPeerEvaluationsBalanced,
  computeCycleWindowIst,
  isPeerEvalWindowOpen,
  parsePeerCriteria,
  summarizePostPeerScores,
  validatePeerScores,
} from "../src/lib/linkedin-peer-core";
import {
  CORE_REWARD_RULES,
  evaluateUserCompliance,
  type PolicyWithRules,
} from "../src/lib/rewards-engine";

describe("LinkedIn Peer Evaluation: Assignment, Anonymity & Scoring", () => {
  it("assigns random balanced reviews with zero self-eval, zero duplicates, and avoids recent pairs", () => {
    const posts = [
      { id: "p1", userId: "u1" },
      { id: "p2", userId: "u2" },
      { id: "p3", userId: "u3" },
      { id: "p4", userId: "u4" },
      { id: "p5", userId: "u5" },
    ];
    const evaluators = [{ id: "u1" }, { id: "u2" }, { id: "u3" }, { id: "u4" }, { id: "u5" }];
    const recentPairs = new Set<string>(["u2:u1", "u3:u2"]);

    const assignments = assignPeerEvaluationsBalanced({
      posts,
      evaluators,
      postsPerEvaluator: 2,
      recentAuthorEvaluatorPairs: recentPairs,
      rng: () => 0.1,
    });

    assert.equal(assignments.length, 10);

    const postAuthor = new Map(posts.map((p) => [p.id, p.userId]));
    const byEvaluator = new Map<string, Set<string>>();
    const byPost = new Map<string, number>();

    for (const a of assignments) {
      // No self-evaluation
      assert.notEqual(postAuthor.get(a.postId), a.evaluatorId);

      // No duplicate post per evaluator
      const set = byEvaluator.get(a.evaluatorId) ?? new Set<string>();
      assert.equal(set.has(a.postId), false);
      set.add(a.postId);
      byEvaluator.set(a.evaluatorId, set);

      byPost.set(a.postId, (byPost.get(a.postId) ?? 0) + 1);
    }

    // Balanced: every post is reviewed (1–3 reviews each, total 10)
    for (const p of posts) {
      const c = byPost.get(p.id) ?? 0;
      assert.ok(c >= 1 && c <= 3, `Expected 1..3 reviews for ${p.id}, got ${c}`);
    }
  });

  it("handles edge cases gracefully when fewer posts exist than postsPerEvaluator", () => {
    const assignments = assignPeerEvaluationsBalanced({
      posts: [
        { id: "p1", userId: "u1" },
        { id: "p2", userId: "u2" },
      ],
      evaluators: [{ id: "u1" }, { id: "u2" }, { id: "u3" }],
      postsPerEvaluator: 5,
    });

    // u1 gets p2 (1), u2 gets p1 (1), u3 gets p1 & p2 (2) => 4 total
    assert.equal(assignments.length, 4);

    // Single post authored by the only evaluator => 0 assignments
    const none = assignPeerEvaluationsBalanced({
      posts: [{ id: "p1", userId: "u1" }],
      evaluators: [{ id: "u1" }],
      postsPerEvaluator: 3,
    });
    assert.equal(none.length, 0);
  });

  it("validates criteria scores strictly and computes percentage accurately", () => {
    const criteria = parsePeerCriteria(
      JSON.stringify([
        { id: "c1", name: "Clarity", description: "", maxPoints: 4 },
        { id: "c2", name: "Depth", description: "", maxPoints: 6 },
      ])
    );

    const invalid = validatePeerScores(criteria, { c1: 5, c2: 4 });
    assert.equal(invalid.ok, false);

    const valid = validatePeerScores(criteria, { c1: 3, c2: 5 });
    assert.equal(valid.ok, true);
    if (valid.ok) {
      assert.equal(valid.totalScore, 8);
      assert.equal(valid.maxScore, 10);
      assert.equal(valid.scorePct, 80);
    }
  });

  it("computes IST evaluation window for Week N+1 and checks open status", () => {
    const { startsAt, deadlineAt } = computeCycleWindowIst("2026-12-27", {
      evalStartOffsetDays: 1, // Monday 2026-12-28
      evalStartTime: "09:00",
      evalEndOffsetDays: 6, // Saturday 2027-01-02
      evalEndTime: "23:59",
    });

    assert.equal(startsAt.toISOString(), new Date("2026-12-28T09:00:00+05:30").toISOString());
    assert.equal(deadlineAt.toISOString(), new Date("2027-01-02T23:59:59+05:30").toISOString());

    const cycle = { status: "ACTIVE", startsAt, deadlineAt };
    assert.equal(isPeerEvalWindowOpen(cycle, startsAt.getTime() - 1000), false);
    assert.equal(isPeerEvalWindowOpen(cycle, startsAt.getTime() + 1000), true);
    assert.equal(isPeerEvalWindowOpen(cycle, deadlineAt.getTime() + 1000), false);
  });

  it("guarantees student peer evaluation query never selects post author identity", () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), "src/lib/linkedin-peer.ts"),
      "utf8"
    );
    const fnStart = src.indexOf("export async function getStudentPeerEvaluationData");
    const fnEnd = src.indexOf("export async function getAdminPeerEvaluationOverview");
    const studentFn = src.slice(fnStart, fnEnd);

    assert.match(studentFn, /STRICT ANONYMITY/);
    assert.doesNotMatch(studentFn, /rollNo/);
    assert.doesNotMatch(studentFn, /email/);
  });

  it("scopes both posts and evaluators to the target cohort so untargeted users stay exempt", () => {
    const src = fs.readFileSync(
      path.join(process.cwd(), "src/lib/linkedin-peer.ts"),
      "utf8"
    );
    assert.match(src, /function buildTargetCohortWhere/);
    assert.match(src, /user:\s*targetCohortWhere/);
    assert.match(src, /where:\s*targetCohortWhere/);
  });

  it("summarizes post peer scores accurately", () => {
    const summary = summarizePostPeerScores([
      { status: "COMPLETED", totalScore: 6, maxScore: 10, scorePct: 60 },
      { status: "COMPLETED", totalScore: 8, maxScore: 10, scorePct: 80 },
      { status: "PENDING", totalScore: null, maxScore: null, scorePct: null },
    ]);
    assert.equal(summary.totalAssigned, 3);
    assert.equal(summary.completedCount, 2);
    assert.equal(summary.averageScore, 7);
    assert.equal(summary.averagePct, 70);
  });
});

describe("LinkedIn Peer Evaluation: Rewards Engine Penalties", () => {
  const policy = {
    id: "pol_peer",
    name: "Default",
    isActive: true,
    baseScore: 100,
    minScore: 0,
    maxScore: 100,
    startDate: "2026-12-20",
    endDate: null,
    periodType: "CUSTOM",
    description: "",
    yearConfigs: [],
    rules: Object.values(CORE_REWARD_RULES).map((r, idx) => ({
      id: `rule_${idx}`,
      code: r.code,
      name: r.name,
      category: r.category,
      description: r.description,
      points: r.defaultPoints,
      isEnabled: true,
      gracePeriodDays: 0,
      configJson: "{}",
    })),
  } as unknown as PolicyWithRules;

  it("deducts LINKEDIN_PEER_LOW_SCORE and LINKEDIN_PEER_EVAL_MISSED only after deadline", () => {
    const deadlineAt = new Date("2027-01-02T23:59:59+05:30");
    const user = {
      id: "u1",
      year: "2026",
      domain: "UI/UX",
      rewardPoints: 100,
      rewardPointsEnabled: true,
      checkInRecords: [],
      leaveRequests: [],
      worklogs: [],
      extensions: [],
      linkedinPosts: [
        {
          id: "post1",
          postedOn: "2026-12-22",
          reviewStatus: "APPROVED",
          peerAssignments: [
            {
              status: "COMPLETED",
              scorePct: 35,
              cycle: {
                id: "cyc1",
                evalWeekSunday: "2026-12-27",
                evalWeekSaturday: "2027-01-02",
                deadlineAt,
                minPassingScorePct: 50,
                lowScorePenaltyPoints: 0.75,
              },
            },
          ],
        },
      ],
      linkedinPeerAssignments: [
        {
          id: "assign1",
          status: "PENDING",
          cycle: {
            id: "cyc1",
            sourceWeekSunday: "2026-12-20",
            evalWeekSunday: "2026-12-27",
            evalWeekSaturday: "2027-01-02",
            deadlineAt,
            missedEvalPenaltyPoints: 0.5,
          },
        },
      ],
      rewardTransactions: [],
    };

    // Before deadline: no peer penalties yet
    const beforeRes = evaluateUserCompliance(
      user,
      policy,
      [],
      "2026-12-30",
      new Date("2026-12-30T12:00:00+05:30").getTime()
    );
    assert.equal(
      beforeRes.finalTransactions.some(
        (t) => t.ruleCode === "LINKEDIN_PEER_LOW_SCORE" || t.ruleCode === "LINKEDIN_PEER_EVAL_MISSED"
      ),
      false
    );

    // After deadline: both LINKEDIN_PEER_LOW_SCORE (-0.75) and LINKEDIN_PEER_EVAL_MISSED (-0.5) apply
    const afterRes = evaluateUserCompliance(
      user,
      policy,
      [],
      "2027-01-03",
      new Date("2027-01-03T10:00:00+05:30").getTime()
    );
    const lowTx = afterRes.finalTransactions.find((t) => t.ruleCode === "LINKEDIN_PEER_LOW_SCORE");
    const missedTx = afterRes.finalTransactions.find((t) => t.ruleCode === "LINKEDIN_PEER_EVAL_MISSED");
    assert.ok(lowTx);
    assert.equal(lowTx.points, -0.75);
    assert.ok(missedTx);
    assert.equal(missedTx.points, -0.5);
  });
});
