export type NotificationAttachmentMeta = {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
};

export const MAX_NOTIFICATION_ATTACHMENT_BYTES = 4 * 1024 * 1024; // 4 MB per file
export const MAX_NOTIFICATION_ATTACHMENTS = 5;

export const ALLOWED_ATTACHMENT_ACCEPT =
  "image/png,image/jpeg,image/webp,image/gif,application/pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip";

const MIME_BY_EXT: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  pdf: "application/pdf",
  txt: "text/plain",
  csv: "text/csv",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  zip: "application/zip",
};

const SAFE_INLINE_MIMES = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
  "image/gif",
  "application/pdf",
]);

const ALLOWED_MIMES = new Set([
  ...SAFE_INLINE_MIMES,
  "text/plain",
  "text/csv",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/zip",
  "application/x-zip-compressed",
]);

export function resolveSafeMimeType(fileName: string, rawMime: string): string | null {
  const normalizedMime = rawMime.trim().toLowerCase().split(";")[0];
  if (ALLOWED_MIMES.has(normalizedMime)) {
    return normalizedMime === "image/jpg" ? "image/jpeg" : normalizedMime;
  }
  const ext = fileName.split(".").pop()?.trim().toLowerCase() ?? "";
  return MIME_BY_EXT[ext] ?? null;
}

export function canPreviewInline(mimeType: string): boolean {
  return SAFE_INLINE_MIMES.has(mimeType.toLowerCase());
}

export function isImageAttachment(mimeType: string): boolean {
  return mimeType.toLowerCase().startsWith("image/");
}

export function isPdfAttachment(mimeType: string, fileName?: string): boolean {
  return (
    mimeType.toLowerCase() === "application/pdf" ||
    Boolean(fileName && fileName.toLowerCase().endsWith(".pdf"))
  );
}

export function getAttachmentKindBadge(mimeType: string, fileName: string): {
  label: string;
  colorClass: string;
} {
  const ext = fileName.split(".").pop()?.trim().toUpperCase() ?? "";
  if (isImageAttachment(mimeType)) {
    return {
      label: ext || "IMG",
      colorClass: "bg-blue-500/15 text-blue-600 dark:text-blue-300",
    };
  }
  if (isPdfAttachment(mimeType, fileName)) {
    return {
      label: "PDF",
      colorClass: "bg-rose-500/15 text-rose-600 dark:text-rose-300",
    };
  }
  if (mimeType.includes("spreadsheet") || mimeType.includes("excel") || ext === "CSV") {
    return {
      label: ext || "XLS",
      colorClass: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300",
    };
  }
  if (mimeType.includes("presentation") || mimeType.includes("powerpoint")) {
    return {
      label: ext || "PPT",
      colorClass: "bg-amber-500/15 text-amber-600 dark:text-amber-300",
    };
  }
  if (mimeType.includes("word") || ext === "DOC" || ext === "DOCX") {
    return {
      label: ext || "DOC",
      colorClass: "bg-indigo-500/15 text-indigo-600 dark:text-indigo-300",
    };
  }
  return {
    label: ext.slice(0, 4) || "FILE",
    colorClass: "bg-slate-500/15 text-slate-600 dark:text-slate-300",
  };
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 1024) return `${Math.max(0, Math.round(bytes))} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1).replace(/\.0$/, "")} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2).replace(/0$/, "").replace(/\.$/, "")} MB`;
}
