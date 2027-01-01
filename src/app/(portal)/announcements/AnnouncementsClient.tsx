"use client";

import { useMemo, useState } from "react";

import { AttachmentChipStrip, AttachmentGallery } from "@/components/features/AnnouncementAttachments";
import { AnnouncementFormCard } from "@/components/features/AnnouncementFormCard";
import type { AnnouncementFormField } from "@/lib/announcement-form";
import { FormattedAnnouncementText, stripAnnouncementFormatting } from "@/lib/announcement-format";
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
  formFields?: AnnouncementFormField[];
  formDeadline?: string | null;
  allowResponseEdit?: boolean;
  createdAt: string;
  read: boolean;
  attachments?: NotificationAttachmentMeta[];
  followUps?: Array<{
    id: string;
    body: string;
    createdAt: string;
    authorName: string;
  }>;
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

function formatMessageDate(iso: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(iso));
}

export function AnnouncementsClient({
  items,
  initialOpenId = null,
}: {
  items: AnnouncementRow[];
  initialOpenId?: string | null;
}) {
  const toast = useToast();

  const [filter, setFilter] = useState<string>("ALL");
  const [openId, setOpenId] = useState<string | null>(() =>
    initialOpenId && items.some((i) => i.id === initialOpenId) ? initialOpenId : null
  );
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
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("ds:badge-update", { detail: { href: "/announcements", delta: -1 } })
        );
      }
      fetch("/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: item.id }),
      }).catch(() => {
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
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("ds:badge-update", { detail: { href: "/announcements", value: 0 } })
        );
      }
      toast.success("All caught up");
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
      {/* Gmail-style Category Filter Bar */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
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
        /* Unified Gmail-style Inbox Container */
        <ul
          className="overflow-hidden rounded-2xl border divide-y"
          style={{
            borderColor: "var(--line-default)",
            background: "var(--surface-raised)",
          }}
        >
          {filtered.map((item) => {
            const isRead = item.read || locallyRead.has(item.id);
            const isOpen = openId === item.id;
            const tone = CATEGORY_TONE[item.category] ?? "blue";
            const previewText = stripAnnouncementFormatting(item.body).replace(/\s+/g, " ").trim();
            const catLabel = CATEGORY_LABEL[item.category] ?? item.category;

            return (
              <li
                key={item.id}
                data-accent={tone}
                data-read={isRead ? "true" : "false"}
                className={cn(
                  "relative transition-colors",
                  isOpen
                    ? "bg-[var(--surface-raised)]"
                    : !isRead
                      ? "bg-[var(--surface-raised)]"
                      : "bg-[var(--surface-sunken)]/80"
                )}
                style={{ borderColor: "var(--line-soft)" }}
              >
                {/* Left Unread Indicator Strip */}
                {!isRead ? (
                  <span
                    aria-hidden
                    className="absolute bottom-0 left-0 top-0 w-[3.5px]"
                    style={{ background: "var(--tone)" }}
                  />
                ) : null}

                {/* Inbox Row Header (always clean single alignment grid) */}
                <button
                  type="button"
                  onClick={() => handleToggle(item)}
                  aria-expanded={isOpen}
                  className={cn(
                    "flex w-full items-start gap-3.5 px-4 py-3.5 sm:px-5 sm:py-4 text-left transition-colors cursor-pointer",
                    !isOpen && "hover:bg-[var(--surface-inset)]/60"
                  )}
                >
                  {/* Gmail Category Avatar */}
                  <span
                    className="grid h-9 w-9 shrink-0 place-items-center rounded-full mt-0.5"
                    style={{
                      background: !isRead ? "var(--tone)" : "var(--surface-inset)",
                      color: !isRead ? "#ffffff" : "var(--text-faint)",
                    }}
                  >
                    <Icon name={CATEGORY_ICON[item.category] ?? "info"} className="h-4 w-4" />
                  </span>

                  {/* Main Subject + Preview Line */}
                  <span className="min-w-0 flex-1">
                    <span className="flex items-start justify-between gap-3">
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-2">
                          <span
                            className={cn(
                              "leading-snug break-words",
                              isOpen
                                ? "text-[16px] sm:text-[17px] font-semibold"
                                : "text-[14px] sm:text-[14.5px]",
                              !isRead ? "font-bold" : isOpen ? "font-semibold" : "font-normal"
                            )}
                            style={{ color: !isRead || isOpen ? "var(--text-strong)" : "var(--text-muted)" }}
                          >
                            {item.title}
                          </span>
                          <span
                            className={cn(
                              "inline-flex items-center rounded px-1.5 py-0.5 text-[10.5px] font-semibold leading-none",
                              !isRead ? "bg-[#e8f0fe] text-[#1a73e8] dark:bg-blue-950/60 dark:text-blue-300" : "bg-[var(--surface-inset)] text-[var(--text-faint)]"
                            )}
                          >
                            {catLabel}
                          </span>
                          {item.formFields && item.formFields.length > 0 ? (
                            <span className="inline-flex items-center gap-1 rounded bg-[#e8f0fe] px-1.5 py-0.5 text-[10.5px] font-semibold text-[#1a73e8] leading-none">
                              Poll / Form
                            </span>
                          ) : null}
                          {item.followUps && item.followUps.length > 0 ? (
                            <span className="inline-flex items-center gap-1 rounded bg-blue-500/10 px-1.5 py-0.5 text-[10.5px] font-semibold text-[#1a73e8] dark:text-blue-300 leading-none">
                              {item.followUps.length}{" "}
                              {item.followUps.length === 1 ? "follow-up" : "follow-ups"}
                            </span>
                          ) : null}
                        </span>
                      </span>

                      {/* Right Timestamp + Collapse Chevron */}
                      <span className="flex shrink-0 items-center gap-2 pt-0.5">
                        {!isRead ? (
                          <span
                            className="hidden sm:inline-flex items-center gap-1 rounded-full bg-[#e8f0fe] px-2 py-0.5 text-[10px] font-bold text-[#1a73e8] dark:bg-blue-950/60 dark:text-blue-300"
                          >
                            Unread
                          </span>
                        ) : null}
                        <span
                          className={cn(
                            "text-[11.5px] whitespace-nowrap",
                            !isRead ? "font-semibold text-[var(--text-strong)]" : "text-[var(--text-faint)]"
                          )}
                          suppressHydrationWarning
                        >
                          {relativeTime(item.createdAt)}
                        </span>
                        <Icon
                          name="chevron-down"
                          className="h-4 w-4 shrink-0 text-[var(--text-faint)] transition-transform duration-200"
                          style={{ transform: isOpen ? "rotate(180deg)" : "none" }}
                        />
                      </span>
                    </span>

                    {/* Sub-row: either Gmail date (when expanded) or snippet + compact attachment chips (when collapsed) */}
                    {isOpen ? (
                      <span className="mt-0.5 block text-[11.5px] text-[var(--text-faint)]" suppressHydrationWarning>
                        {formatMessageDate(item.createdAt)}
                      </span>
                    ) : (
                      <>
                        <span
                          className="mt-1 line-clamp-1 text-[13px] break-words"
                          style={{ color: !isRead ? "var(--text-default)" : "var(--text-faint)" }}
                        >
                          {previewText}
                        </span>
                        {item.attachments && item.attachments.length > 0 ? (
                          <AttachmentChipStrip attachments={item.attachments} />
                        ) : null}
                      </>
                    )}
                  </span>
                </button>

                {/* Gmail-style Expanded Reading Pane */}
                {isOpen ? (
                  <div className="px-4 pb-5 pt-1 sm:pl-[70px] sm:pr-6">
                    <div className="border-t pt-4" style={{ borderColor: "var(--line-soft)" }}>
                      <div
                        className="whitespace-pre-wrap break-words text-[14px] leading-[1.7]"
                        style={{ color: "var(--text-default)" }}
                      >
                        <FormattedAnnouncementText text={item.body} />
                      </div>

                      {item.attachments && item.attachments.length > 0 ? (
                        <AttachmentGallery attachments={item.attachments} />
                      ) : null}

                      {item.formFields && item.formFields.length > 0 ? (
                        <AnnouncementFormCard
                          notificationId={item.id}
                          fields={item.formFields}
                          formDeadline={item.formDeadline}
                          allowResponseEdit={item.allowResponseEdit}
                        />
                      ) : null}

                      {item.link ? (
                        <div className="mt-4">
                          <a
                            href={item.link}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--line-default)] bg-[var(--surface-raised)] px-4 text-[12.5px] font-medium transition-colors hover:border-[#1a73e8] hover:bg-[#e8f0fe]/60 text-[#1a73e8] dark:hover:bg-blue-950/30"
                          >
                            <Icon name="link" className="h-3.5 w-3.5" />
                            Open linked resource
                            <Icon name="arrow-up-right" className="h-3.5 w-3.5" />
                          </a>
                        </div>
                      ) : null}

                      {/* Gmail-style Follow-up Thread */}
                      {item.followUps && item.followUps.length > 0 ? (
                        <div className="mt-5 space-y-3 border-t pt-4" style={{ borderColor: "var(--line-soft)" }}>
                          <p className="text-[11.5px] font-bold uppercase tracking-wider text-[var(--text-faint)]">
                            Follow-Up Updates ({item.followUps.length})
                          </p>
                          <div className="space-y-2.5">
                            {item.followUps.map((fu) => (
                              <div
                                key={fu.id}
                                className="rounded-xl border px-3.5 py-3"
                                style={{
                                  borderColor: "var(--line-soft)",
                                  background: "var(--surface-sunken)",
                                }}
                              >
                                <div className="mb-1.5 flex items-center justify-between gap-2 text-[11.5px]">
                                  <span className="font-semibold text-[var(--color-brand-blue)]">
                                    Follow-Up Update
                                  </span>
                                  <span className="text-[var(--text-faint)]" suppressHydrationWarning>
                                    {relativeTime(fu.createdAt)}
                                  </span>
                                </div>
                                <div
                                  className="whitespace-pre-wrap break-words text-[13.5px] leading-[1.65]"
                                  style={{ color: "var(--text-default)" }}
                                >
                                  <FormattedAnnouncementText text={fu.body} />
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      ) : null}
                    </div>
                  </div>
                ) : null}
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
        "h-8 shrink-0 rounded-full border px-3.5 text-[12px] font-medium transition-colors cursor-pointer",
        active && "border-transparent font-semibold"
      )}
      style={
        active
          ? { background: "var(--tone-soft)", color: "var(--tone)" }
          : { background: "var(--surface-raised)", borderColor: "var(--line-default)", color: "var(--text-muted)" }
      }
    >
      {label}
    </button>
  );
}
