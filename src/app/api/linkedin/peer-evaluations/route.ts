import { z } from "zod";

import { audit, fail, handler, ok } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { getStudentPeerEvaluationData } from "@/lib/linkedin-peer";
import {
  isPeerEvalWindowOpen,
  parsePeerCriteria,
  validatePeerScores,
} from "@/lib/linkedin-peer-core";
import { prisma } from "@/lib/prisma";

const submitEvalSchema = z.object({
  assignmentId: z.string().min(1),
  scores: z.record(z.string(), z.number()),
  feedback: z.string().trim().max(800).default(""),
});

export const GET = handler(async () => {
  const user = await requireApiUser();
  const data = await getStudentPeerEvaluationData(user.id);
  return ok(data);
});

export const POST = handler(async (request: Request) => {
  const user = await requireApiUser();
  const raw = await request.json();
  const data = submitEvalSchema.parse(raw);

  const assignment = await prisma.linkedinPeerAssignment.findUnique({
    where: { id: data.assignmentId },
    include: {
      cycle: true,
      post: { select: { id: true, userId: true } },
    },
  });

  if (!assignment || assignment.evaluatorId !== user.id) {
    return fail("Peer evaluation assignment not found.", 404);
  }
  if (assignment.post.userId === user.id) {
    return fail("Self-evaluation is not permitted.", 403);
  }
  if (!isPeerEvalWindowOpen(assignment.cycle)) {
    return fail("The evaluation window for this cycle is closed or has expired.", 422);
  }
  if (assignment.status === "COMPLETED") {
    return fail("You have already submitted your evaluation for this post.", 409);
  }

  const criteria = parsePeerCriteria(assignment.cycle.criteriaSnapshotJson);
  const validated = validatePeerScores(criteria, data.scores);
  if (!validated.ok) {
    return fail(validated.error, 422);
  }

  const updated = await prisma.$transaction(async (tx) => {
    const res = await tx.linkedinPeerAssignment.update({
      where: { id: assignment.id },
      data: {
        status: "COMPLETED",
        scoresJson: JSON.stringify(validated.scores),
        totalScore: validated.totalScore,
        maxScore: validated.maxScore,
        scorePct: validated.scorePct,
        feedback: data.feedback,
        submittedAt: new Date(),
      },
      select: {
        id: true,
        status: true,
        totalScore: true,
        maxScore: true,
        scorePct: true,
        feedback: true,
        submittedAt: true,
      },
    });
    await tx.user.updateMany({
      where: { id: { in: [user.id, assignment.post.userId] } },
      data: { rewardDirty: true },
    });
    return res;
  });

  await audit(user.id, "LINKEDIN_PEER_EVAL_SUBMIT", "LinkedinPeerAssignment", assignment.id, {
    cycleId: assignment.cycleId,
    totalScore: validated.totalScore,
    maxScore: validated.maxScore,
    scorePct: validated.scorePct,
  });

  return ok(updated);
});
