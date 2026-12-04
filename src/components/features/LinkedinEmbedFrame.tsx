"use client";

import { useState } from "react";

import { Icon } from "@/components/ui/Icon";
import { cn } from "@/lib/utils";

export function LinkedinEmbedFrame({
  embedUrl,
  url,
  title = "Embedded post",
  compact = false,
}: {
  embedUrl: string;
  url: string;
  title?: string;
  compact?: boolean;
}) {
  const [tall, setTall] = useState(false);
  const src = embedUrl || url;

  let host = "external link";
  try {
    host = new URL(src).hostname.replace(/^www\./, "");
  } catch {
    host = "link";
  }

  return (
    <div
      className="overflow-hidden rounded-[14px] border"
      style={{ borderColor: "var(--line-default)", background: "var(--surface-inset)" }}
    >
      <div
        className="flex items-center justify-between gap-2 border-b px-3 py-1.5 text-[11.5px]"
        style={{ borderColor: "var(--line-soft)" }}
      >
        <span className="flex min-w-0 items-center gap-1.5 font-medium" style={{ color: "var(--text-muted)" }}>
          <Icon name="linkedin" className="h-3.5 w-3.5 shrink-0 text-[var(--color-brand-blue)]" />
          <span className="truncate font-mono text-[11px]">{host}</span>
        </span>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setTall((v) => !v)}
            className="rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors hover:bg-[var(--surface-sunken)] cursor-pointer"
            style={{ color: "var(--text-muted)" }}
          >
            {tall ? "Compact" : "Expand frame"}
          </button>
          <a
            href={url || src}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold transition-colors hover:border-[var(--color-brand-blue)] hover:text-[var(--color-brand-blue)]"
            style={{ borderColor: "var(--line-default)", color: "var(--text-strong)" }}
          >
            Open Post
            <Icon name="arrow-up-right" className="h-3 w-3" />
          </a>
        </div>
      </div>

      <div className="bg-white">
        <iframe
          src={src}
          title={title}
          loading="lazy"
          allowFullScreen
          referrerPolicy="no-referrer-when-downgrade"
          className={cn(
            "block w-full border-0 transition-[height] duration-200",
            tall
              ? "h-[640px]"
              : compact
                ? "h-[360px] sm:h-[420px]"
                : "h-[430px] sm:h-[500px]"
          )}
        />
      </div>

      <div
        className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-1.5 text-[10.5px]"
        style={{ borderColor: "var(--line-soft)", color: "var(--text-faint)" }}
      >
        <span>Blank preview? The post may be private or block framing — use Open Post ↗ above.</span>
      </div>
    </div>
  );
}
