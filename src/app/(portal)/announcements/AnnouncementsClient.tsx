"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";

import { AttachmentChipStrip, AttachmentGallery } from "@/components/features/AnnouncementAttachments";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon, type IconName } from "@/components/ui/Icon";
import { useToast } from "@/components/ui/Toast";
import { NOTIFICATION_CATEGORY } from "@/lib/constants";
import { relativeTime } from "@/lib/dates";
import type { NotificationAttachmentMeta } from "@/lib/notification-attachments";
import { cn } from "@/lib/utils";

export type AnnouncementRow = {
  id: string;
  title: string;
  body: string;
  category: string;
  pinned: boolean;
  link: string;
  createdAt: string;
  read: boolean;
  attachments?: NotificationAttachmentMeta[];
};

const CATEGORY_ICON: Record<string, IconName> = {
  GENERAL: "info",
  URGENT: "alert",
  EVENT: "calendar",
  DEADLINE: "clock",
  RESULT: "chart",
};

const CATEGORY_TONE: Record<string, "blue" | "red" | "amber" | "green" | "slate"> = {
  GENERAL: "blue",
  URGENT: "red",
  EVENT: "green",
  DEADLINE: "amber",
  RESULT: "blue",
};

const CATEGORY_LABEL: Record<string, string> = {
  GENERAL: "General",
  URGENT: "Urgent",
  EVENT: "Event",
  DEADLINE: "Deadline",
  RESULT: "Result",
};

export function AnnouncementsClient({ items }: { items: AnnouncementRow[] }) {
  const router = useRouter();
  const toast = useToast();

  const [filter, setFilter] = useState<string>("ALL");
  const [openId, setOpenId] = useState<string | null>(null);
  const [marking, setMarking] = useState(false);
  const [locallyRead, setLocallyRead] = useState<Set<string>>(new Set());

  const unreadCount = useMemo(
    () => items.filter((item) => !item.read && !locallyRead.has(item.id)).length,
    [items, locallyRead]
  );

  const filtered = useMemo(() => {
    if (filter === "ALL") return items;
    if (filter === "UNREAD") {
      return items.filter((item) => !item.read && !locallyRead.has(item.id));
    }
    return items.filter((item) => item.category === filter);
  }, [items, filter, locallyRead]);

  const handleToggle = (item: AnnouncementRow) => {
    const nextOpen = openId === item.id ? null : item.id;
    setOpenId(nextOpen);

    if (nextOpen && !item.read && !locallyRead.has(item.id)) {
      setLocallyRead((current) => new Set(current).add(item.id));
      fetch("/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: item.id }),
      })
        .then(() => router.refresh())
        .catch(() => {
          /* ignore silent read-receipt errors */
        });
    }
  };

  const markAll = async () => {
    setMarking(true);
    try {
      const response = await fetch("/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ all: true }),
      });
      const payload = await response.json();
      if (!payload.ok) {
        toast.error("Could not mark everything read", payload.error);
        return;
      }
      setLocallyRead(new Set(items.map((i) => i.id)));
      toast.success("All caught up");
      router.refresh();
    } catch {
      toast.error("Network problem");
    } finally {
      setMarking(false);
    }
  };

  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of items) map.set(item.category, (map.get(item.category) ?? 0) + 1);
    return map;
  }, [items]);

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="scrollbar-none -mx-4 flex gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          <Chip active={filter === "ALL"} onClick={() => setFilter("ALL")} label={`All (${items.length})`} />
          <Chip
            active={filter === "UNREAD"}
            onClick={() => setFilter("UNREAD")}
            label={`Unread (${unreadCount})`}
            tone="blue"
          />
          {NOTIFICATION_CATEGORY.filter((c) => counts.get(c)).map((category) => (
            <Chip
              key={category}
              active={filter === category}
              onClick={() => setFilter(category)}
              label={`${CATEGORY_LABEL[category] ?? category} (${counts.get(category)})`}
              tone={CATEGORY_TONE[category]}
            />
          ))}
        </div>

        {unreadCount > 0 ? (
          <Button size="sm" variant="secondary" icon="check" loading={marking} onClick={markAll} className="ml-auto">
            Mark all read
          </Button>
        ) : null}
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon="bell"
          title={filter === "UNREAD" ? "No unread announcements" : "Nothing here"}
          description={
            filter === "UNREAD"
              ? "You have read all announcements."
              : "There are no announcements in this category yet."
          }
        />
      ) : (
        <ul className="flex flex-col gap-3">
          {filtered.map((item) => {
            const isRead = item.read || locallyRead.has(item.id);
            const isOpen = openId === item.id;
            const tone = CATEGORY_TONE[item.category] ?? "blue";
            const previewText = item.body.replace(/\s+/g, " ").trim();

            return (
              <li
                key={item.id}
                data-accent={tone}
                data-read={isRead ? "true" : "false"}
                className={cn(
                  "overflow-hidden rounded-[16px] border transition-all",
                  !isRead
                    ? "shadow-sm"
                    : !isOpen
                      ? "opacity-75 hover:opacity-95"
                      : ""
                )}
                style={{
                  borderColor: !isRead
                    ? "var(--tone)"
                    : isOpen
                      ? "var(--line-strong)"
                      : "var(--line-soft)",
                  background: !isRead
                    ? "color-mix(in srgb, var(--tone) 8%, var(--surface-raised))"
                    : "var(--surface-sunken)",
                }}
              >
                <div className="flex items-stretch">
                  <span
                    className={cn("shrink-0 transition-all", !isRead ? "w-[4.5px]" : isOpen ? "w-[3px]" : "w-0")}
                    style={{ background: !isRead ? "var(--tone)" : "var(--line-strong)" }}
                  />

                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => handleToggle(item)}
                      aria-expanded={isOpen}
                      className="flex w-full items-start gap-3.5 p-4 sm:p-4.5 text-left transition-colors hover:bg-[var(--surface-raised)]/40 cursor-pointer"
                    >
                      <span
                        className="grid h-10 w-10 shrink-0 place-items-center rounded-[12px]"
                        style={{
                          background: !isRead ? "var(--tone)" : "var(--surface-inset)",
                          color: !isRead ? "#ffffff" : "var(--text-faint)",
                        }}
                      >
                        <Icon name={CATEGORY_ICON[item.category] ?? "info"} className="h-[18px] w-[18px]" />
                      </span>

                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                          {!isRead ? (
                            <Badge tone={tone} solid dot>
                              Unread
                            </Badge>
                          ) : (
                            <span
                              className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold"
                              style={{ background: "var(--surface-inset)", color: "var(--text-faint)" }}
                            >
                              <Icon name="check" className="h-3 w-3" />
                              Read
                            </span>
                          )}
                          <span
                            className={cn(
                              "text-[14.5px] sm:text-[15.5px] leading-snug break-words",
                              !isRead ? "font-bold" : "font-medium"
                            )}
                            style={{ color: !isRead ? "var(--text-strong)" : "var(--text-muted)" }}
                          >
                            {item.title}
                          </span>
                          <Badge tone={isRead ? "slate" : tone}>
                            {CATEGORY_LABEL[item.category] ?? item.category}
                          </Badge>
                          {item.pinned ? <Badge tone="amber" icon="pin">Pinned</Badge> : null}
                        </span>

                        {!isOpen ? (
                          <>
                            <span
                              className="mt-1.5 line-clamp-2 text-[13px] leading-relaxed break-words"
                              style={{ color: !isRead ? "var(--text-default)" : "var(--text-faint)" }}
                            >
                              {previewText}
                            </span>
                            {item.attachments && item.attachments.length > 0 ? (
                              <AttachmentChipStrip attachments={item.attachments} />
                            ) : null}
                          </>
                        ) : null}

                        <span
                          className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11.5px]"
                          style={{ color: "var(--text-faint)" }}
                        >
                          <span suppressHydrationWarning>{relativeTime(item.createdAt)}</span>
                          {!isOpen && item.link ? (
                            <>
                              <span>·</span>
                              <span
                                className="inline-flex items-center gap-1 font-medium"
                                style={{ color: !isRead ? "var(--accent)" : "var(--text-muted)" }}
                              >
                                <Icon name="link" className="h-3 w-3" />
                                Resource attached
                              </span>
                            </>
                          ) : null}
                        </span>
                      </span>

                      <span
                        className="mt-1 flex shrink-0 items-center gap-1 text-[11.5px] font-semibold"
                        style={{ color: isOpen || !isRead ? "var(--tone)" : "var(--text-faint)" }}
                      >
                        <span className="hidden sm:inline">{isOpen ? "Hide" : !isRead ? "Open" : "View"}</span>
                        <Icon
                          name="chevron-down"
                          className="h-4 w-4 transition-transform duration-200"
                          style={{ transform: isOpen ? "rotate(180deg)" : "none" }}
                        />
                      </span>
                    </button>

                    {isOpen ? (
                      <div
                        className="border-t px-4 py-4 sm:px-5 sm:py-4.5"
                        style={{ borderColor: "var(--line-soft)", background: "var(--surface-sunken)" }}
                      >
                        <div
                          className="rounded-xl border p-3.5 sm:p-4 text-[13.5px] leading-[1.68] whitespace-pre-wrap break-words"
                          style={{
                            borderColor: "var(--line-soft)",
                            background: "var(--surface-raised)",
                            color: "var(--text-default)",
                          }}
                        >
                          {item.body}
                        </div>

                        {item.attachments && item.attachments.length > 0 ? (
                          <AttachmentGallery attachments={item.attachments} />
                        ) : null}

                        {item.link ? (
                          <div className="mt-3 flex flex-wrap items-center gap-2">
                            <a
                              href={item.link}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--line-default)] bg-[var(--surface-raised)] px-3.5 py-1.5 text-[12.5px] font-semibold transition-all hover:border-[var(--color-brand-blue)] hover:bg-[var(--color-brand-blue-050)] active:scale-95 shadow-xs"
                              style={{ color: "var(--color-brand-blue)" }}
                            >
                              <Icon name="link" className="h-3.5 w-3.5" />
                              Open linked resource
                              <Icon name="arrow-up-right" className="h-3.5 w-3.5" />
                            </a>
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

function Chip({
  active,
  onClick,
  label,
  tone = "blue",
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  tone?: "blue" | "red" | "amber" | "green" | "slate";
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-accent={tone}
      className={cn(
        "h-8 shrink-0 rounded-full border px-3.5 text-[12.5px] font-semibold transition-all cursor-pointer",
        active && "text-white border-transparent shadow-xs"
      )}
      style={
        active
          ? { background: "var(--tone)" }
          : { background: "var(--surface-raised)", borderColor: "var(--line-default)", color: "var(--text-muted)" }
      }
    >
      {label}
    </button>
  );
}
