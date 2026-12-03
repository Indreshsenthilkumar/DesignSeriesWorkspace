"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon, type IconName } from "@/components/ui/Icon";
import { useToast } from "@/components/ui/Toast";
import { NOTIFICATION_CATEGORY } from "@/lib/constants";
import { relativeTime } from "@/lib/dates";
import { cn } from "@/lib/utils";

export type AnnouncementRow = {
  id: string;
  title: string;
  body: string;
  category: string;
  audience: string;
  audienceValue: string;
  pinned: boolean;
  link: string;
  createdAt: string;
  authorName: string;
  read: boolean;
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

function cleanDisplayText(val: string): string {
  return (val || "")
    .replace(/â\x80\x93|â€\s*|â€“/g, "–")
    .replace(/Â·/g, "·")
    .trim();
}

export function AnnouncementsClient({ items }: { items: AnnouncementRow[] }) {
  const router = useRouter();
  const toast = useToast();

  const [filter, setFilter] = useState<string>("ALL");
  const [openId, setOpenId] = useState<string | null>(null);
  const [marking, setMarking] = useState(false);
  const [locallyRead, setLocallyRead] = useState<Set<string>>(new Set());

  const unread = items.filter((item) => !item.read && !locallyRead.has(item.id));

  const filtered = useMemo(
    () => (filter === "ALL" ? items : items.filter((item) => item.category === filter)),
    [items, filter]
  );

  // Sync server layout badges on mount
  useEffect(() => {
    router.refresh();
  }, [router]);

  // Opening an announcement marks it read — no separate "mark as read" click.
  useEffect(() => {
    if (!openId) return;
    const item = items.find((i) => i.id === openId);
    if (!item || item.read || locallyRead.has(openId)) return;

    setLocallyRead((current) => new Set(current).add(openId));
    fetch("/api/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: openId }),
    })
      .then(() => router.refresh())
      .catch(() => {
        /* a failed read receipt is not worth interrupting the user for */
      });
  }, [openId, items, locallyRead, router]);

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
          {NOTIFICATION_CATEGORY.filter((c) => counts.get(c)).map((category) => (
            <Chip
              key={category}
              active={filter === category}
              onClick={() => setFilter(category)}
              label={`${category.charAt(0)}${category.slice(1).toLowerCase()} (${counts.get(category)})`}
              tone={CATEGORY_TONE[category]}
            />
          ))}
        </div>

        {unread.length > 0 ? (
          <Button size="sm" variant="secondary" icon="check" loading={marking} onClick={markAll} className="ml-auto">
            Mark all read
          </Button>
        ) : null}
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon="bell"
          title="Nothing here"
          description="There are no announcements in this category yet."
        />
      ) : (
        <ul className="flex flex-col gap-3">
          {filtered.map((item) => {
            const isRead = item.read || locallyRead.has(item.id);
            const isOpen = openId === item.id;
            const tone = CATEGORY_TONE[item.category] ?? "blue";
            const previewText = item.body.replace(/\s+/g, " ").trim();
            const audienceLabel = cleanDisplayText(item.audienceValue);

            return (
              <li
                key={item.id}
                data-accent={tone}
                className="overflow-hidden rounded-[16px] border transition-all shadow-xs"
                style={{
                  borderColor: isOpen ? "var(--tone)" : "var(--line-default)",
                  background: "var(--surface-raised)",
                }}
              >
                <div className="flex items-stretch">
                  {(!isRead || item.pinned || isOpen) ? (
                    <span className="w-[3.5px] shrink-0" style={{ background: "var(--tone)" }} />
                  ) : null}

                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => setOpenId(isOpen ? null : item.id)}
                      aria-expanded={isOpen}
                      className="flex w-full items-start gap-3.5 p-4 sm:p-4.5 text-left transition-colors hover:bg-[var(--surface-sunken)]/40 cursor-pointer"
                    >
                      <span
                        className="grid h-10 w-10 shrink-0 place-items-center rounded-[12px]"
                        style={{ background: "var(--tone-soft)", color: "var(--tone)" }}
                      >
                        <Icon name={CATEGORY_ICON[item.category] ?? "info"} className="h-[18px] w-[18px]" />
                      </span>

                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                          {!isRead ? (
                            <span
                              className="h-2 w-2 shrink-0 rounded-full"
                              style={{ background: "var(--tone)" }}
                              title="Unread"
                            />
                          ) : null}
                          <span
                            className={cn(
                              "text-[14.5px] sm:text-[15px] leading-snug break-words",
                              isRead ? "font-semibold" : "font-bold"
                            )}
                            style={{ color: "var(--text-strong)" }}
                          >
                            {item.title}
                          </span>
                          <Badge tone={tone}>{CATEGORY_LABEL[item.category] ?? item.category}</Badge>
                          {item.pinned ? <Badge tone="amber" icon="pin">Pinned</Badge> : null}
                        </span>

                        {!isOpen ? (
                          <span
                            className="mt-1.5 line-clamp-2 text-[13px] leading-relaxed break-words"
                            style={{ color: "var(--text-muted)" }}
                          >
                            {previewText}
                          </span>
                        ) : null}

                        <span
                          className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px]"
                          style={{ color: "var(--text-faint)" }}
                        >
                          <span className="font-semibold text-[var(--text-muted)]">{item.authorName}</span>
                          <span>·</span>
                          <span>{relativeTime(item.createdAt)}</span>
                          {item.audience !== "ALL" && audienceLabel ? (
                            <>
                              <span>·</span>
                              <span className="inline-flex items-center gap-1">
                                <Icon name="users" className="h-3 w-3" />
                                {audienceLabel}
                              </span>
                            </>
                          ) : null}
                          {!isOpen && item.link ? (
                            <>
                              <span>·</span>
                              <span className="inline-flex items-center gap-1 font-medium" style={{ color: "var(--accent)" }}>
                                <Icon name="link" className="h-3 w-3" />
                                Resource attached
                              </span>
                            </>
                          ) : null}
                        </span>
                      </span>

                      <span className="mt-1 flex shrink-0 items-center gap-1 text-[11.5px] font-medium" style={{ color: isOpen ? "var(--tone)" : "var(--text-faint)" }}>
                        <span className="hidden sm:inline">{isOpen ? "Hide" : "Read"}</span>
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
      data-accent={tone}
      onClick={onClick}
      className="h-8 shrink-0 whitespace-nowrap rounded-full border px-3 text-[12.5px] font-semibold transition-colors"
      style={{
        borderColor: active ? "var(--tone)" : "var(--line-default)",
        background: active ? "var(--tone-soft)" : "transparent",
        color: active ? "var(--tone)" : "var(--text-muted)",
      }}
    >
      {label}
    </button>
  );
}
