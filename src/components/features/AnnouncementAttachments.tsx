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
 * Compact Gmail-style pills shown inside a collapsed announcement preview row.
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
    <span className="mt-2 flex flex-wrap items-center gap-1.5">
      {visible.map((att) => {
        const badge = getAttachmentKindBadge(att.mimeType, att.fileName);
        return (
          <span
            key={att.id}
            className="inline-flex max-w-[190px] items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium"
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
          className="inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold"
          style={{
            borderColor: "var(--line-default)",
            background: "var(--surface-raised)",
            color: "var(--text-muted)",
          }}
        >
          +{extra} more
        </span>
      ) : null}
    </span>
  );
}

/**
 * Gmail-style attachment cards + interactive lightbox previewer.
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
    <div className={cn(compact ? "mt-2.5" : "mt-3.5")}>
      <p
        className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold"
        style={{ color: "var(--text-muted)" }}
      >
        <Icon name="paperclip" className="h-3.5 w-3.5" />
        {attachments.length} {attachments.length === 1 ? "attachment" : "attachments"}
      </p>

      <div className="grid grid-cols-1 items-start gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
        {attachments.map((att) => {
          const badge = getAttachmentKindBadge(att.mimeType, att.fileName);
          const isImage = isImageAttachment(att.mimeType);
          const inlineOk = canPreviewInline(att.mimeType);
          const viewSrc = attachmentViewUrl(att.id);
          const downloadHref = attachmentDownloadUrl(att.id);

          if (isImage) {
            return (
              <div
                key={att.id}
                className="group relative overflow-hidden rounded-xl border transition-all hover:border-[var(--color-brand-blue)]"
                style={{
                  borderColor: "var(--line-default)",
                  background: "var(--surface-raised)",
                }}
              >
                <button
                  type="button"
                  onClick={() => setPreviewing(att)}
                  className="block w-full overflow-hidden bg-[var(--surface-sunken)] cursor-pointer"
                  aria-label={`Preview ${att.fileName}`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={viewSrc}
                    alt={att.fileName}
                    className={cn(
                      "w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]",
                      compact ? "h-28" : "h-36"
                    )}
                  />
                </button>
                <div className="flex items-center justify-between gap-2 border-t px-2.5 py-2" style={{ borderColor: "var(--line-soft)" }}>
                  <button
                    type="button"
                    onClick={() => setPreviewing(att)}
                    className="min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <p className="truncate text-[12px] font-medium text-[var(--text-strong)]">
                      {att.fileName}
                    </p>
                    <p className="text-[10.5px] text-[var(--text-faint)]">
                      {badge.label} · {formatFileSize(att.sizeBytes)}
                    </p>
                  </button>
                  <a
                    href={downloadHref}
                    download={att.fileName}
                    onClick={(e) => e.stopPropagation()}
                    className="grid h-7 w-7 shrink-0 place-items-center rounded-full border transition-colors hover:border-[var(--color-brand-blue)] hover:text-[var(--color-brand-blue)]"
                    style={{ borderColor: "var(--line-default)", color: "var(--text-muted)" }}
                    title={`Download ${att.fileName}`}
                    aria-label={`Download ${att.fileName}`}
                  >
                    <Icon name="download" className="h-3.5 w-3.5" />
                  </a>
                </div>
              </div>
            );
          }

          return (
            <div
              key={att.id}
              className="flex items-center justify-between gap-2.5 rounded-xl border p-2.5 transition-colors hover:border-[var(--color-brand-blue)]"
              style={{
                borderColor: "var(--line-default)",
                background: "var(--surface-raised)",
              }}
            >
              <button
                type="button"
                onClick={() => {
                  if (inlineOk) setPreviewing(att);
                  else window.open(downloadHref, "_blank", "noopener,noreferrer");
                }}
                className="flex min-w-0 flex-1 items-center gap-2.5 text-left cursor-pointer"
              >
                <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-lg text-[10.5px] font-bold", badge.colorClass)}>
                  {badge.label}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12px] font-medium text-[var(--text-strong)]">
                    {att.fileName}
                  </span>
                  <span className="block text-[10.5px] text-[var(--text-faint)]">
                    {formatFileSize(att.sizeBytes)}
                  </span>
                </span>
              </button>

              <div className="flex items-center gap-1 shrink-0">
                {inlineOk ? (
                  <button
                    type="button"
                    onClick={() => setPreviewing(att)}
                    className="grid h-7 w-7 place-items-center rounded-full border transition-colors hover:border-[var(--color-brand-blue)] hover:text-[var(--color-brand-blue)] cursor-pointer"
                    style={{ borderColor: "var(--line-default)", color: "var(--text-muted)" }}
                    title={`Preview ${att.fileName}`}
                    aria-label={`Preview ${att.fileName}`}
                  >
                    <Icon name="eye" className="h-3.5 w-3.5" />
                  </button>
                ) : null}
                <a
                  href={downloadHref}
                  download={att.fileName}
                  className="grid h-7 w-7 place-items-center rounded-full border transition-colors hover:border-[var(--color-brand-blue)] hover:text-[var(--color-brand-blue)]"
                  style={{ borderColor: "var(--line-default)", color: "var(--text-muted)" }}
                  title={`Download ${att.fileName}`}
                  aria-label={`Download ${att.fileName}`}
                >
                  <Icon name="download" className="h-3.5 w-3.5" />
                </a>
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
              <div className="flex items-center gap-2">
                <a
                  href={attachmentDownloadUrl(previewing.id)}
                  download={previewing.fileName}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--color-brand-blue)] px-4 text-[12.5px] font-semibold text-white transition-opacity hover:opacity-90"
                >
                  <Icon name="download" className="h-3.5 w-3.5" />
                  Download
                </a>
              </div>
            </div>
          }
        >
          {isImageAttachment(previewing.mimeType) ? (
            <div className="flex max-h-[70vh] items-center justify-center overflow-auto rounded-xl border bg-[var(--surface-sunken)] p-2" style={{ borderColor: "var(--line-soft)" }}>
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
            <div className="flex flex-col items-center justify-center gap-3 rounded-xl border p-8 text-center" style={{ borderColor: "var(--line-soft)", background: "var(--surface-sunken)" }}>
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
