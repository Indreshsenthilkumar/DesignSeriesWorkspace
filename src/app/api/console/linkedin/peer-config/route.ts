import { z } from "zod";

import { audit, fail, handler, ok } from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { getOrCreatePeerConfig } from "@/lib/linkedin-peer";
import { parsePeerCriteria } from "@/lib/linkedin-peer-core";
import { prisma } from "@/lib/prisma";

const criterionSchema = z.object({
  id: z.string().trim().min(1).max(40),
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(200).default(""),
  maxPoints: z.number().min(0.5).max(100),
});

const patchConfigSchema = z.object({
  enabled: z.boolean().optional(),
  postsPerEvaluator: z.number().int().min(1).max(20).optional(),
  eligibleRoles: z.array(z.string().trim().min(1)).min(1).optional(),
  eligibleYears: z.array(z.string().trim()).optional(),
  eligibleDomains: z.array(z.string().trim()).optional(),
  excludedUserIds: z.array(z.string().trim()).optional(),
  postSourceUserIds: z.array(z.string().trim()).optional(),
  criteria: z.array(criterionSchema).min(1).max(15).optional(),
  minPassingScorePct: z.number().min(0).max(100).optional(),
  lowScorePenaltyPoints: z.number().min(0).max(50).optional(),
  missedEvalPenaltyPoints: z.number().min(0).max(50).optional(),
  evalStartOffsetDays: z.number().int().min(0).max(6).optional(),
  evalStartTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  evalEndOffsetDays: z.number().int().min(0).max(6).optional(),
  evalEndTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
});

export const GET = handler(async () => {
  await requireApiPermission("permLinkedinTracker");
  const config = await getOrCreatePeerConfig();
  return ok(config);
});

export const PATCH = handler(async (request: Request) => {
  const actor = await requireApiPermission("permLinkedinTracker");
  const raw = await request.json();
  const data = patchConfigSchema.parse(raw);

  await getOrCreatePeerConfig();

  const updateData: Record<string, unknown> = {};
  if (typeof data.enabled === "boolean") updateData.enabled = data.enabled;
  if (typeof data.postsPerEvaluator === "number") updateData.postsPerEvaluator = data.postsPerEvaluator;
  if (data.eligibleRoles) updateData.eligibleRoles = JSON.stringify(data.eligibleRoles);
  if (data.eligibleYears) updateData.eligibleYears = JSON.stringify(data.eligibleYears);
  if (data.eligibleDomains) updateData.eligibleDomains = JSON.stringify(data.eligibleDomains);
  if (data.excludedUserIds) updateData.excludedUserIds = JSON.stringify(data.excludedUserIds);
  if (data.postSourceUserIds) updateData.postSourceUserIds = JSON.stringify(data.postSourceUserIds);
  if (data.criteria) {
    const validated = parsePeerCriteria(JSON.stringify(data.criteria));
    if (validated.length === 0) return fail("At least one valid criterion is required.", 422);
    updateData.criteriaJson = JSON.stringify(validated);
  }
  if (typeof data.minPassingScorePct === "number") {
    updateData.minPassingScorePct = Math.round(data.minPassingScorePct * 100) / 100;
  }
  if (typeof data.lowScorePenaltyPoints === "number") {
    updateData.lowScorePenaltyPoints = Math.round(data.lowScorePenaltyPoints * 100) / 100;
  }
  if (typeof data.missedEvalPenaltyPoints === "number") {
    updateData.missedEvalPenaltyPoints = Math.round(data.missedEvalPenaltyPoints * 100) / 100;
  }
  if (typeof data.evalStartOffsetDays === "number") {
    updateData.evalStartOffsetDays = data.evalStartOffsetDays;
  }
  if (typeof data.evalStartTime === "string") updateData.evalStartTime = data.evalStartTime;
  if (typeof data.evalEndOffsetDays === "number") {
    updateData.evalEndOffsetDays = data.evalEndOffsetDays;
  }
  if (typeof data.evalEndTime === "string") updateData.evalEndTime = data.evalEndTime;

  await prisma.linkedinPeerConfig.update({
    where: { id: "default" },
    data: updateData,
  });

  await audit(actor.id, "LINKEDIN_PEER_CONFIG_UPDATE", "LinkedinPeerConfig", "default", updateData);
  const updated = await getOrCreatePeerConfig();
  return ok(updated);
});
