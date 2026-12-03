import crypto from "node:crypto";
import { z } from "zod";

import { audit, fail, handler, ok } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  ALL_CATEGORY_KEYS,
  buildUserDataExport,
  getExportSummary,
  listUserExportJobs,
  type ExportCategoryKey,
  type ExportFormat,
} from "@/lib/user-export";
import { serializeExportPackage } from "@/lib/user-export-formatters";

const createSchema = z.object({
  format: z.enum(["ZIP", "JSON", "CSV", "HTML"]).default("ZIP"),
  categories: z
    .array(z.string())
    .min(1, "Select at least one data category to export.")
    .transform((arr) => arr.filter((k): k is ExportCategoryKey => ALL_CATEGORY_KEYS.includes(k as ExportCategoryKey))),
  dateFrom: z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/).optional().default(""),
  dateTo: z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/).optional().default(""),
});

const EXPORT_TTL_HOURS = 24;

export const GET = handler(async () => {
  const user = await requireApiUser();

  const [summary, jobs] = await Promise.all([
    getExportSummary(user.id),
    listUserExportJobs(user.id),
  ]);

  return ok({
    summary,
    jobs,
  });
});

export const POST = handler(async (request: Request) => {
  const user = await requireApiUser();
  const parsed = createSchema.parse(await request.json());

  if (parsed.categories.length === 0) {
    return fail("Select at least one valid data category.", 422);
  }
  if (parsed.dateFrom && parsed.dateTo && parsed.dateFrom > parsed.dateTo) {
    return fail("Start date must be on or before the end date.", 422);
  }

  const downloadToken = crypto.randomBytes(24).toString("hex");
  const expiresAt = new Date(Date.now() + EXPORT_TTL_HOURS * 3_600_000);

  const job = await prisma.dataExportJob.create({
    data: {
      userId: user.id,
      format: parsed.format,
      categories: JSON.stringify(parsed.categories),
      dateFrom: parsed.dateFrom || "",
      dateTo: parsed.dateTo || "",
      status: "PROCESSING",
      downloadToken,
      expiresAt,
    },
  });

  try {
    const pkg = await buildUserDataExport(user.id, {
      categories: parsed.categories,
      dateFrom: parsed.dateFrom || undefined,
      dateTo: parsed.dateTo || undefined,
      format: parsed.format as ExportFormat,
    });

    const { buffer } = serializeExportPackage(pkg, parsed.format as ExportFormat);
    const completedAt = new Date();

    const updated = await prisma.dataExportJob.update({
      where: { id: job.id },
      data: {
        status: "COMPLETED",
        estimatedBytes: buffer.length,
        recordCount: pkg.metadata.totalRecords,
        completedAt,
      },
    });

    await audit(user.id, "USER_DATA_EXPORT_CREATE", "User", user.id, {
      jobId: job.id,
      format: parsed.format,
      categories: parsed.categories,
      dateFrom: parsed.dateFrom || null,
      dateTo: parsed.dateTo || null,
      recordCount: pkg.metadata.totalRecords,
      bytes: buffer.length,
    });

    return ok({
      id: updated.id,
      format: updated.format,
      categories: parsed.categories,
      dateFrom: updated.dateFrom,
      dateTo: updated.dateTo,
      status: updated.status,
      estimatedBytes: updated.estimatedBytes,
      recordCount: updated.recordCount,
      createdAt: updated.createdAt.toISOString(),
      completedAt: updated.completedAt?.toISOString() ?? null,
      expiresAt: updated.expiresAt.toISOString(),
      isExpired: false,
      downloadCount: updated.downloadCount,
      downloadUrl: `/api/profile/export/download?jobId=${encodeURIComponent(updated.id)}&token=${encodeURIComponent(updated.downloadToken)}`,
    }, 201);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to generate export archive.";
    await prisma.dataExportJob.update({
      where: { id: job.id },
      data: { status: "FAILED", errorMessage: message },
    });
    return fail("Could not generate your data export right now. Please try again.", 500);
  }
});
