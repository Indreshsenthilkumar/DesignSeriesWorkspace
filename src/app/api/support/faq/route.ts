import { z } from "zod";

import { fail, handler, ok } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { ensureFaqArticles } from "@/lib/support-seed";

// Both handlers require a signed-in user: they were previously open to anonymous
// callers (anyone could inflate helpful counts or wake the database).
export const GET = handler(async (request: Request) => {
  await requireApiUser();
  await ensureFaqArticles();

  const { searchParams } = new URL(request.url);
  const category = searchParams.get("category") || "ALL";
  const moduleName = searchParams.get("module") || "ALL";
  const query = (searchParams.get("q") || "").trim().toLowerCase();

  const where: any = {};

  if (category !== "ALL") {
    where.category = category;
  }
  if (moduleName !== "ALL") {
    where.module = moduleName;
  }
  if (query) {
    where.OR = [
      { title: { contains: query, mode: "insensitive" } },
      { question: { contains: query, mode: "insensitive" } },
      { answer: { contains: query, mode: "insensitive" } },
      { tags: { contains: query, mode: "insensitive" } },
    ];
  }

  const articles = await prisma.faqArticle.findMany({
    where,
    orderBy: [{ helpfulCount: "desc" }, { createdAt: "asc" }],
  });

  return ok({ articles });
});

const helpfulSchema = z.object({ id: z.string().trim().min(1, "Article ID required").max(100) });

export const POST = handler(async (request: Request) => {
  await requireApiUser();
  const { id } = helpfulSchema.parse(await request.json().catch(() => ({})));

  // updateMany: an unknown id returns 404 instead of throwing a 500.
  const result = await prisma.faqArticle.updateMany({
    where: { id },
    data: { helpfulCount: { increment: 1 } },
  });
  if (result.count === 0) return fail("Article not found", 404);

  return ok({ id });
});
