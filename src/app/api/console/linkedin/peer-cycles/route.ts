import { z } from "zod";

import { audit, fail, handler, ok } from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { addDays, toDayKey } from "@/lib/dates";
import { getSundayWeekWindow } from "@/lib/linkedin";
import {
  generatePeerCycleForWeek,
  getAdminPeerEvaluationOverview,
} from "@/lib/linkedin-peer";
import { prisma } from "@/lib/prisma";

const generateSchema = z.object({
  sourceWeekSunday: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  forceRegenerate: z.boolean().optional(),
});

const patchCycleSchema = z.object({
  cycleId: z.string().min(1),
  status: z.enum(["ACTIVE", "CLOSED"]),
});

export const GET = handler(async (request: Request) => {
  await requireApiPermission("permLinkedinTracker");
  const { searchParams } = new URL(request.url);
  const sourceWeek = searchParams.get("sourceWeek")?.trim() || undefined;
  const overview = await getAdminPeerEvaluationOverview(sourceWeek);
  return ok(overview);
});

export const POST = handler(async (request: Request) => {
  const actor = await requireApiPermission("permLinkedinTracker");
  const raw = await request.json().catch(() => ({}));
  const data = generateSchema.parse(raw);

  const defaultSource = addDays(getSundayWeekWindow(toDayKey()).sunday, -7);
  const sourceWeekSunday = data.sourceWeekSunday
    ? getSundayWeekWindow(data.sourceWeekSunday).sunday
    : defaultSource;

  const result = await generatePeerCycleForWeek({
    sourceWeekSunday,
    actorId: actor.id,
    forceRegenerate: data.forceRegenerate,
  });

  if (result.assignedCount === 0) {
    return fail(
      "No peer assignments could be generated (no submitted posts or eligible evaluators found for that week).",
      422
    );
  }

  await audit(actor.id, "LINKEDIN_PEER_CYCLE_GENERATE", "LinkedinPeerCycle", result.cycle.id, {
    sourceWeekSunday,
    assignedCount: result.assignedCount,
    forceRegenerate: Boolean(data.forceRegenerate),
  });

  const overview = await getAdminPeerEvaluationOverview(sourceWeekSunday);
  return ok(overview, 201);
});

export const PATCH = handler(async (request: Request) => {
  const actor = await requireApiPermission("permLinkedinTracker");
  const raw = await request.json();
  const data = patchCycleSchema.parse(raw);

  const cycle = await prisma.linkedinPeerCycle.findUnique({
    where: { id: data.cycleId },
    select: { id: true, sourceWeekSunday: true, assignments: { select: { evaluatorId: true, post: { select: { userId: true } } } } },
  });
  if (!cycle) return fail("Peer evaluation cycle not found.", 404);

  const affectedIds = Array.from(
    new Set([
      ...cycle.assignments.map((a) => a.evaluatorId),
      ...cycle.assignments.map((a) => a.post.userId),
    ])
  );

  await prisma.$transaction([
    prisma.linkedinPeerCycle.update({
      where: { id: cycle.id },
      data: { status: data.status },
    }),
    ...(affectedIds.length > 0
      ? [prisma.user.updateMany({ where: { id: { in: affectedIds } }, data: { rewardDirty: true } })]
      : []),
  ]);

  await audit(actor.id, "LINKEDIN_PEER_CYCLE_STATUS", "LinkedinPeerCycle", cycle.id, {
    status: data.status,
  });

  const overview = await getAdminPeerEvaluationOverview(cycle.sourceWeekSunday);
  return ok(overview);
});

export const DELETE = handler(async (request: Request) => {
  const actor = await requireApiPermission("permLinkedinTracker");
  const { searchParams } = new URL(request.url);
  const cycleId = searchParams.get("cycleId")?.trim();
  if (!cycleId) return fail("cycleId is required.", 400);

  const cycle = await prisma.linkedinPeerCycle.findUnique({
    where: { id: cycleId },
    select: {
      id: true,
      sourceWeekSunday: true,
      assignments: { select: { evaluatorId: true, post: { select: { userId: true } } } },
    },
  });
  if (!cycle) return fail("Peer evaluation cycle not found.", 404);

  const affectedIds = Array.from(
    new Set([
      ...cycle.assignments.map((a) => a.evaluatorId),
      ...cycle.assignments.map((a) => a.post.userId),
    ])
  );

  await prisma.$transaction([
    prisma.linkedinPeerCycle.delete({ where: { id: cycle.id } }),
    ...(affectedIds.length > 0
      ? [prisma.user.updateMany({ where: { id: { in: affectedIds } }, data: { rewardDirty: true } })]
      : []),
  ]);

  await audit(actor.id, "LINKEDIN_PEER_CYCLE_REVOKE", "LinkedinPeerCycle", cycle.id, {
    sourceWeekSunday: cycle.sourceWeekSunday,
    revokedAssignments: cycle.assignments.length,
  });

  const overview = await getAdminPeerEvaluationOverview(cycle.sourceWeekSunday);
  return ok(overview);
});
