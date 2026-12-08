"use client";

import { Icon } from "@/components/ui/Icon";
import {
  canPreviewInline,
  formatFileSize,
  getAttachmentKindBadge,
  isImageAttachment,
} from "@/lib/notification-attachments";

export type TaskAttachmentItem = {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
};

/**
 * Clean Gmail-inspired file attachment list for Tasks (admin & student views).
 */
export function TaskAttachmentsList({
  attachments,
  compact = false,
}: {
  attachments?: TaskAttachmentItem[];
  compact?: boolean;
}) {
  if (!attachments || attachments.length === 0) return null;

  const images = attachments.filter((a) => isImageAttachment(a.mimeType));
  const files = attachments.filter((a) => !isImageAttachment(a.mimeType));

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--text-faint)]">
        <Icon name="link" className="h-3.5 w-3.5" />
        <span>
          {attachments.length} {attachments.length === 1 ? "Attachment" : "Attachments"}
        </span>
      </div>

      {images.length > 0 ? (
        <div className={compact ? "grid grid-cols-1 gap-2" : "grid grid-cols-1 sm:grid-cols-2 gap-2.5"}>
          {images.map((att) => (
            <div
              key={att.id}
              className="group overflow-hidden rounded-xl border border-[var(--line-soft)] bg-[var(--surface-raised)] transition-colors hover:border-[var(--line-strong)]"
            >
              <a
                href={`/api/tasks/attachments/${att.id}`}
                target="_blank"
                rel="noreferrer"
                className="block bg-[var(--surface-sunken)]/70"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`/api/tasks/attachments/${att.id}`}
                  alt={att.fileName}
                  loading="lazy"
                  className="max-h-44 w-full object-contain"
                />
              </a>
              <div className="flex items-center justify-between gap-2 border-t border-[var(--line-soft)] px-3 py-2">
                <div className="min-w-0">
                  <p className="truncate text-[12px] font-semibold text-[var(--text-strong)]">
                    {att.fileName}
                  </p>
                  <p className="text-[10.5px] text-[var(--text-faint)]">
                    {formatFileSize(att.sizeBytes)}
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <a
                    href={`/api/tasks/attachments/${att.id}`}
                    target="_blank"
                    rel="noreferrer"
                    title="Open image"
                    className="grid h-7 w-7 place-items-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface-inset)] hover:text-[var(--text-strong)]"
                  >
                    <Icon name="eye" className="h-3.5 w-3.5" />
                  </a>
                  <a
                    href={`/api/tasks/attachments/${att.id}?download=1`}
                    title="Download"
                    className="grid h-7 w-7 place-items-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface-inset)] hover:text-[var(--text-strong)]"
                  >
                    <Icon name="download" className="h-3.5 w-3.5" />
                  </a>
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {files.length > 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {files.map((att) => {
            const kind = getAttachmentKindBadge(att.mimeType, att.fileName);
            const inline = canPreviewInline(att.mimeType);
            return (
              <div
                key={att.id}
                className="flex items-center gap-2.5 rounded-xl border border-[var(--line-soft)] bg-[var(--surface-raised)] px-3 py-2.5 transition-colors hover:border-[var(--line-strong)]"
              >
                <span
                  className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg text-[10px] font-extrabold ${kind.colorClass}`}
                >
                  {kind.label}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[12.5px] font-semibold text-[var(--text-strong)]">
                    {att.fileName}
                  </p>
                  <p className="text-[10.5px] text-[var(--text-faint)]">
                    {formatFileSize(att.sizeBytes)}
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {inline ? (
                    <a
                      href={`/api/tasks/attachments/${att.id}`}
                      target="_blank"
                      rel="noreferrer"
                      title="Preview file"
                      className="grid h-8 w-8 place-items-center rounded-full border border-[var(--line-soft)] text-[var(--text-muted)] hover:bg-[var(--surface-inset)] hover:text-[var(--text-strong)]"
                    >
                      <Icon name="eye" className="h-3.5 w-3.5" />
                    </a>
                  ) : null}
                  <a
                    href={`/api/tasks/attachments/${att.id}?download=1`}
                    title="Download file"
                    className="grid h-8 w-8 place-items-center rounded-full border border-[var(--line-soft)] text-[var(--text-muted)] hover:bg-[var(--surface-inset)] hover:text-[var(--text-strong)]"
                  >
                    <Icon name="download" className="h-3.5 w-3.5" />
                  </a>
                </div>
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
