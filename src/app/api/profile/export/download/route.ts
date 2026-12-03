import { audit, fail, handler } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { toDayKey } from "@/lib/dates";
import { prisma } from "@/lib/prisma";
import {
  ALL_CATEGORY_KEYS,
  buildUserDataExport,
  type ExportCategoryKey,
  type ExportFormat,
} from "@/lib/user-export";
import { serializeExportPackage } from "@/lib/user-export-formatters";

export const GET = handler(async (request: Request) => {
  const user = await requireApiUser();
  const url = new URL(request.url);
  const jobId = url.searchParams.get("jobId") ?? "";
  const token = url.searchParams.get("token") ?? "";

  if (!jobId || !token) {
    return fail("Missing export job identifier or security token.", 400);
  }

  const job = await prisma.dataExportJob.findUnique({
    where: { id: jobId },
  });

  // Strict ownership check + token check
  if (!job || job.userId !== user.id || job.downloadToken !== token) {
    return fail("Unauthorized or invalid export download link.", 403);
  }

  if (job.status !== "COMPLETED") {
    return fail("This export is not ready for download.", 409);
  }

  if (job.expiresAt.getTime() <= Date.now()) {
    return fail("This temporary export link has expired. Generate a fresh export from your Profile.", 410);
  }

  let parsedCats: ExportCategoryKey[] = [];
  try {
    const raw = JSON.parse(job.categories);
    if (Array.isArray(raw)) {
      parsedCats = raw.filter((k): k is ExportCategoryKey =>
        ALL_CATEGORY_KEYS.includes(k as ExportCategoryKey)
      );
    }
  } catch {
    parsedCats = ALL_CATEGORY_KEYS;
  }
  if (parsedCats.length === 0) parsedCats = ALL_CATEGORY_KEYS;

  const pkg = await buildUserDataExport(user.id, {
    categories: parsedCats,
    dateFrom: job.dateFrom || undefined,
    dateTo: job.dateTo || undefined,
    format: job.format as ExportFormat,
  });

  const { buffer, contentType, extension } = serializeExportPackage(
    pkg,
    job.format as ExportFormat
  );

  await prisma.dataExportJob.update({
    where: { id: job.id },
    data: {
      downloadCount: { increment: 1 },
      lastDownloadedAt: new Date(),
    },
  });

  await audit(user.id, "USER_DATA_EXPORT_DOWNLOAD", "User", user.id, {
    jobId: job.id,
    format: job.format,
    recordCount: pkg.metadata.totalRecords,
    bytes: buffer.length,
  });

  const safeRoll = (user.rollNo || "account").replace(/[^a-zA-Z0-9_-]/g, "_");
  const filename = `designseries-my-data-${safeRoll}-${toDayKey()}.${extension}`;

  return new Response(new Uint8Array(buffer), {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Content-Length": String(buffer.length),
      "Cache-Control": "no-store, no-cache, must-revalidate, private",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
