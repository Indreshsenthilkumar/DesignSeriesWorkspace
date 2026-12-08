import { z } from "zod";

import { audit, fail, handler, ok } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { NOTE_COLORS } from "@/lib/constants";
import { isPortalModuleEnabled } from "@/lib/nav";

/**
 * Notes are private by construction: every query is scoped to the signed-in
 * user's id, and there is no admin read path anywhere in the codebase.
 */

const createSchema = z.object({
  title: z.string().trim().max(120).default("Untitled note"),
  body: z.string().trim().max(8000).default(""),
  color: z.enum(NOTE_COLORS).default("blue"),
});

export const POST = handler(async (request: Request) => {
  const user = await requireApiUser();
  if (!isPortalModuleEnabled(user.portalNavDisabled, "/notes")) {
    return fail("Notes section is disabled for your account.", 403);
  }
  const data = createSchema.parse(await request.json());

  const note = await prisma.note.create({
    data: { ...data, title: data.title || "Untitled note", userId: user.id },
  });

  await audit(user.id, "NOTE_CREATE", "Note", note.id, {
    title: note.title,
    color: note.color,
  });

  return ok(note, 201);
});

const updateSchema = z.object({
  id: z.string().min(1),
  title: z.string().trim().max(120).optional(),
  body: z.string().trim().max(8000).optional(),
  color: z.enum(NOTE_COLORS).optional(),
  pinned: z.boolean().optional(),
});

export const PATCH = handler(async (request: Request) => {
  const user = await requireApiUser();
  if (!isPortalModuleEnabled(user.portalNavDisabled, "/notes")) {
    return fail("Notes section is disabled for your account.", 403);
  }
  const { id, ...changes } = updateSchema.parse(await request.json());

  const existing = await prisma.note.findFirst({
    where: { id, userId: user.id },
    select: { id: true, title: true, body: true, color: true, pinned: true },
  });
  if (!existing) return fail("That note is not yours.", 404);

  const note = await prisma.note.update({
    where: { id },
    data: changes,
  });

  const changedFields: string[] = [];
  const previousValues: Record<string, unknown> = {};
  const newValues: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(changes)) {
    const prev = existing[k as keyof typeof existing];
    if (v !== undefined && prev !== v) {
      changedFields.push(k);
      previousValues[k] = prev;
      newValues[k] = v;
    }
  }

  if (changedFields.length > 0) {
    await audit(user.id, "NOTE_UPDATE", "Note", note.id, {
      changedFields,
      previousValues,
      newValues,
    });
  }

  return ok(note);
});

export const DELETE = handler(async (request: Request) => {
  const user = await requireApiUser();
  if (!isPortalModuleEnabled(user.portalNavDisabled, "/notes")) {
    return fail("Notes section is disabled for your account.", 403);
  }
  const { id } = z.object({ id: z.string().min(1) }).parse(await request.json());

  const existing = await prisma.note.findFirst({
    where: { id, userId: user.id },
    select: { id: true, title: true, body: true, createdAt: true },
  });
  if (!existing) return fail("That note is not yours.", 404);

  await prisma.note.delete({ where: { id } });
  await audit(user.id, "NOTE_DELETE", "Note", id, {
    deletedTitle: existing.title,
    deletedBodyPreview: existing.body.slice(0, 500),
    createdAt: existing.createdAt.toISOString(),
  });

  return ok({ deleted: id });
});
