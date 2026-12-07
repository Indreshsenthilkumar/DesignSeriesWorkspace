"use client";

import { useState } from "react";

import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import {
  canPreviewInline,
  formatFileSize,
  getAttachmentKindBadge,
  isImageAttachment,
  isPdfAttachment,
  type NotificationAttachmentMeta,
} from "@/lib/notification-attachments";
import { cn } from "@/lib/utils";

export function attachmentViewUrl(id: string): string {
  return `/api/notifications/attachments/${encodeURIComponent(id)}`;
}

export function attachmentDownloadUrl(id: string): string {
  return `/api/notifications/attachments/${encodeURIComponent(id)}?download=1`;
}

/**
 * Compact Gmail-style pills shown in collapsed announcement rows.
 */
export function AttachmentChipStrip({
  attachments,
  maxVisible = 3,
}: {
  attachments: NotificationAttachmentMeta[];
  maxVisible?: number;
}) {
  if (!attachments.length) return null;
  const visible = attachments.slice(0, maxVisible);
  const extra = attachments.length - visible.length;

  return (
    <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
      {visible.map((att) => {
        const badge = getAttachmentKindBadge(att.mimeType, att.fileName);
        return (
          <span
            key={att.id}
            className="inline-flex max-w-[180px] items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium"
            style={{
              borderColor: "var(--line-default)",
              background: "var(--surface-raised)",
              color: "var(--text-default)",
            }}
          >
            <span className={cn("shrink-0 rounded px-1 py-px text-[9.5px] font-bold", badge.colorClass)}>
              {badge.label}
            </span>
            <span className="truncate">{att.fileName}</span>
          </span>
        );
      })}
      {extra > 0 ? (
        <span
          className="inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium"
          style={{
            borderColor: "var(--line-default)",
            background: "var(--surface-raised)",
            color: "var(--text-muted)",
          }}
        >
          +{extra}
        </span>
      ) : null}
    </span>
  );
}

/**
 * Uniform Gmail-style attachment cards grid — images, PDFs, and documents
 * share the exact same card height, footer bar, and alignment.
 */
export function AttachmentGallery({
  attachments,
  compact = false,
}: {
  attachments: NotificationAttachmentMeta[];
  compact?: boolean;
}) {
  const [previewing, setPreviewing] = useState<NotificationAttachmentMeta | null>(null);

  if (!attachments.length) return null;

  return (
    <div className={cn(compact ? "mt-2.5" : "mt-4")}>
      <p
        className="mb-2 flex items-center gap-1.5 text-[11.5px] font-medium"
        style={{ color: "var(--text-muted)" }}
      >
        <Icon name="paperclip" className="h-3.5 w-3.5" />
        {attachments.length} {attachments.length === 1 ? "attachment" : "attachments"}
      </p>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        {attachments.map((att) => {
          const badge = getAttachmentKindBadge(att.mimeType, att.fileName);
          const isImage = isImageAttachment(att.mimeType);
          const inlineOk = canPreviewInline(att.mimeType);
          const viewSrc = attachmentViewUrl(att.id);
          const downloadHref = attachmentDownloadUrl(att.id);

          const openAttachment = () => {
            if (inlineOk) setPreviewing(att);
            else window.open(downloadHref, "_blank", "noopener,noreferrer");
          };

          return (
            <div
              key={att.id}
              className="group flex flex-col overflow-hidden rounded-xl border transition-all hover:border-[#1a73e8]"
              style={{
                borderColor: "var(--line-default)",
                background: "var(--surface-raised)",
              }}
            >
              {/* Uniform-height top preview canvas (matches Gmail tiles across PDF/Image/Doc) */}
              <button
                type="button"
                onClick={openAttachment}
                className={cn(
                  "relative flex w-full items-center justify-center overflow-hidden bg-[var(--surface-sunken)] cursor-pointer",
                  compact ? "h-[96px]" : "h-[116px]"
                )}
                aria-label={`Preview ${att.fileName}`}
              >
                {isImage ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={viewSrc}
                    alt={att.fileName}
                    className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                  />
                ) : (
                  <div className="flex flex-col items-center justify-center gap-1.5 p-3">
                    <div
                      className={cn(
                        "flex h-11 w-9 flex-col items-center justify-center rounded-lg border border-black/5 dark:border-white/10 shadow-xs",
                        badge.colorClass
                      )}
                    >
                      <span className="text-[11px] font-extrabold tracking-tight">
                        {badge.label}
                      </span>
                    </div>
                    <span className="text-[10.5px] text-[var(--text-faint)]">
                      {inlineOk ? "Click to preview" : "Click to download"}
                    </span>
                  </div>
                )}
              </button>

              {/* Uniform bottom Gmail attachment footer bar */}
              <div
                className="flex h-11 items-center justify-between gap-2 border-t px-2.5"
                style={{ borderColor: "var(--line-soft)" }}
              >
                <button
                  type="button"
                  onClick={openAttachment}
                  className="flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer"
                >
                  <span
                    className={cn(
                      "shrink-0 rounded px-1.5 py-0.5 text-[9.5px] font-bold leading-none",
                      badge.colorClass
                    )}
                  >
                    {badge.label}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12px] font-medium text-[var(--text-strong)] leading-tight">
                      {att.fileName}
                    </span>
                    <span className="block text-[10px] text-[var(--text-faint)] leading-tight">
                      {formatFileSize(att.sizeBytes)}
                    </span>
                  </span>
                </button>

                <div className="flex items-center gap-1 shrink-0">
                  {inlineOk ? (
                    <button
                      type="button"
                      onClick={() => setPreviewing(att)}
                      className="grid h-7 w-7 place-items-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-inset)] hover:text-[#1a73e8] cursor-pointer"
                      title={`Preview ${att.fileName}`}
                      aria-label={`Preview ${att.fileName}`}
                    >
                      <Icon name="eye" className="h-3.5 w-3.5" />
                    </button>
                  ) : null}
                  <a
                    href={downloadHref}
                    download={att.fileName}
                    onClick={(e) => e.stopPropagation()}
                    className="grid h-7 w-7 place-items-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-inset)] hover:text-[#1a73e8]"
                    title={`Download ${att.fileName}`}
                    aria-label={`Download ${att.fileName}`}
                  >
                    <Icon name="download" className="h-3.5 w-3.5" />
                  </a>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {previewing ? (
        <Modal
          open
          onClose={() => setPreviewing(null)}
          size="lg"
          title={previewing.fileName}
          description={`${getAttachmentKindBadge(previewing.mimeType, previewing.fileName).label} · ${formatFileSize(previewing.sizeBytes)}`}
          footer={
            <div className="flex w-full items-center justify-between gap-2">
              <a
                href={attachmentViewUrl(previewing.id)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-[12.5px] font-medium transition-colors hover:bg-[var(--surface-inset)]"
                style={{ borderColor: "var(--line-default)", color: "var(--text-default)" }}
              >
                <Icon name="arrow-up-right" className="h-3.5 w-3.5" />
                Open in new tab
              </a>
              <a
                href={attachmentDownloadUrl(previewing.id)}
                download={previewing.fileName}
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#1a73e8] px-4 text-[12.5px] font-semibold text-white transition-opacity hover:opacity-90"
              >
                <Icon name="download" className="h-3.5 w-3.5" />
                Download
              </a>
            </div>
          }
        >
          {isImageAttachment(previewing.mimeType) ? (
            <div
              className="flex max-h-[70vh] items-center justify-center overflow-auto rounded-xl border bg-[var(--surface-sunken)] p-2"
              style={{ borderColor: "var(--line-soft)" }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={attachmentViewUrl(previewing.id)}
                alt={previewing.fileName}
                className="max-h-[66vh] w-auto rounded-lg object-contain"
              />
            </div>
          ) : isPdfAttachment(previewing.mimeType, previewing.fileName) ? (
            <div className="overflow-hidden rounded-xl border bg-white" style={{ borderColor: "var(--line-soft)" }}>
              <iframe
                src={attachmentViewUrl(previewing.id)}
                title={previewing.fileName}
                className="h-[68vh] w-full border-0"
              />
            </div>
          ) : (
            <div
              className="flex flex-col items-center justify-center gap-3 rounded-xl border p-8 text-center"
              style={{ borderColor: "var(--line-soft)", background: "var(--surface-sunken)" }}
            >
              <Icon name="file" className="h-10 w-10 text-[var(--text-muted)]" />
              <p className="text-[13px] font-medium text-[var(--text-strong)]">{previewing.fileName}</p>
              <p className="text-[12px] text-[var(--text-muted)]">
                Preview is not available for this file type. Click Download below to view it.
              </p>
            </div>
          )}
        </Modal>
      ) : null}
    </div>
  );
}
