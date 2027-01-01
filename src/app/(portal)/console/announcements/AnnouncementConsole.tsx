"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { AttachmentGallery } from "@/components/features/AnnouncementAttachments";
import { AnnouncementResponsesModal } from "@/components/features/AnnouncementResponsesModal";
import { AnnouncementRichEditor } from "@/components/features/AnnouncementRichEditor";
import type {
  AnnouncementFieldType,
  AnnouncementFormField,
} from "@/lib/announcement-form";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Field, Input, Select } from "@/components/ui/Field";
import { Icon, type IconName } from "@/components/ui/Icon";
import { ConfirmDialog, Modal } from "@/components/ui/Modal";
import { MobileFAB } from "@/components/ui/MobileFAB";
import { useToast } from "@/components/ui/Toast";
import { FormattedAnnouncementText } from "@/lib/announcement-format";
import { NOTIFICATION_CATEGORY, ROLES, ROLE_LABEL, type Role } from "@/lib/constants";
import { relativeTime } from "@/lib/dates";
import {
  ALLOWED_ATTACHMENT_ACCEPT,
  MAX_NOTIFICATION_ATTACHMENTS,
  MAX_NOTIFICATION_ATTACHMENT_BYTES,
  formatFileSize,
  getAttachmentKindBadge,
  isImageAttachment,
  resolveSafeMimeType,
  type NotificationAttachmentMeta,
} from "@/lib/notification-attachments";
import {
  doesUserMatchTargets,
  normalizeAudienceTargets,
  type NotificationAudienceTargets,
} from "@/lib/notifications";
import { cn, shortYear, titleCase } from "@/lib/utils";

export type AudienceMember = {
  id: string;
  name: string;
  rollNo: string;
  department: string;
  year: string;
  domain: string;
  role: string;
};

export type PublishedRow = {
  id: string;
  title: string;
  body: string;
  category: string;
  audience: string;
  audienceValue: string;
  audienceTargets: NotificationAudienceTargets;
  audienceSummary: string;
  pinned: boolean;
  link: string;
  createdAt: string;
  authorName: string;
  readCount: number;
  responseCount?: number;
  formFields?: AnnouncementFormField[];
  allowResponseEdit?: boolean;
  targetCount: number;
  attachments?: NotificationAttachmentMeta[];
  followUps?: Array<{
    id: string;
    body: string;
    createdAt: string;
    authorName: string;
  }>;
};

type InfoPayload = {
  id: string;
  title: string;
  createdAt: string;
  audienceSummary: string;
  totalTargeted: number;
  readCount: number;
  unreadCount: number;
  readRate: number;
  readUsers: Array<AudienceMember & { readAt: string }>;
  unreadUsers: AudienceMember[];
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

function formatReadTime(iso: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(iso));
}

export function AnnouncementConsole({
  published,
  options,
  members,
  audienceSize,
}: {
  published: PublishedRow[];
  options: { years: string[]; domains: string[] };
  members: AudienceMember[];
  audienceSize: number;
}) {
  const router = useRouter();
  const toast = useToast();

  const [composing, setComposing] = useState(false);
  const [editing, setEditing] = useState<PublishedRow | null>(null);
  const [followUpTarget, setFollowUpTarget] = useState<PublishedRow | null>(null);
  const [infoItem, setInfoItem] = useState<PublishedRow | null>(null);
  const [responsesTarget, setResponsesTarget] = useState<PublishedRow | null>(null);
  const [deleting, setDeleting] = useState<PublishedRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");
  const [audienceFilter, setAudienceFilter] = useState<string>("ALL");
  const [typeFilter, setTypeFilter] = useState<"ALL" | "PINNED" | "POLL" | "ATTACHMENTS">("ALL");
  const [authorFilter, setAuthorFilter] = useState<string>("ALL");

  const menuContainerRef = useRef<HTMLUListElement>(null);

  // Close open 3-dot dropdown on outside click or Escape
  useEffect(() => {
    if (!menuOpenId) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest(`[data-notif-menu="${menuOpenId}"]`)) {
        setMenuOpenId(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpenId(null);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpenId]);

  const remove = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      const response = await fetch("/api/notifications", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: deleting.id }),
      });
      const payload = await response.json();
      if (!payload.ok) {
        toast.error("Could not delete", payload.error);
        return;
      }
      toast.success("Announcement removed");
      setDeleting(null);
      router.refresh();
    } catch {
      toast.error("Network problem");
    } finally {
      setBusy(false);
    }
  };

  const authorOptions = useMemo(
    () =>
      Array.from(new Set(published.map((item) => item.authorName).filter(Boolean))).sort((a, b) =>
        a.localeCompare(b)
      ),
    [published]
  );

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { ALL: published.length };
    for (const c of NOTIFICATION_CATEGORY) counts[c] = 0;
    for (const item of published) {
      counts[item.category] = (counts[item.category] ?? 0) + 1;
    }
    return counts;
  }, [published]);

  const hasActiveFilters =
    Boolean(searchQuery.trim()) ||
    categoryFilter !== "ALL" ||
    audienceFilter !== "ALL" ||
    typeFilter !== "ALL" ||
    authorFilter !== "ALL";

  const clearFilters = () => {
    setSearchQuery("");
    setCategoryFilter("ALL");
    setAudienceFilter("ALL");
    setTypeFilter("ALL");
    setAuthorFilter("ALL");
  };

  const filteredPublished = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return published.filter((item) => {
      if (categoryFilter !== "ALL" && item.category !== categoryFilter) return false;
      if (audienceFilter === "ALL_TARGET") {
        if (item.audience !== "ALL") return false;
      } else if (audienceFilter !== "ALL" && item.audience !== audienceFilter) {
        return false;
      }
      if (typeFilter === "PINNED" && !item.pinned) return false;
      if (typeFilter === "POLL" && !(item.formFields && item.formFields.length > 0)) return false;
      if (typeFilter === "ATTACHMENTS" && !(item.attachments && item.attachments.length > 0)) return false;
      if (authorFilter !== "ALL" && item.authorName !== authorFilter) return false;
      if (!q) return true;
      return `${item.title} ${item.body} ${item.authorName} ${item.audienceSummary}`
        .toLowerCase()
        .includes(q);
    });
  }, [published, searchQuery, categoryFilter, audienceFilter, typeFilter, authorFilter]);

  return (
    <>
      <Card className="mb-4">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="min-w-[220px] flex-1 sm:max-w-sm">
              <Input
                icon="search"
                placeholder="Search title, message, or author…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Search announcements"
              />
            </div>
            <Button icon="plus" onClick={() => setComposing(true)} className="ml-auto hidden sm:inline-flex">
              New announcement
            </Button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5" data-testid="console-announcement-category-tabs">
              {(["ALL", ...NOTIFICATION_CATEGORY] as const).map((cat) => {
                const active = categoryFilter === cat;
                const count = categoryCounts[cat] ?? 0;
                const tone = cat === "ALL" ? "blue" : CATEGORY_TONE[cat] ?? "blue";
                const accentVar =
                  tone === "red"
                    ? "var(--color-brand-red)"
                    : tone === "green"
                      ? "var(--color-brand-green)"
                      : tone === "amber"
                        ? "var(--color-brand-amber)"
                        : "var(--accent)";
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className="h-7 rounded-full border px-3 text-[11.5px] font-semibold transition-colors cursor-pointer"
                    style={{
                      borderColor: active ? accentVar : "var(--line-default)",
                      background: active ? accentVar : "var(--surface-inset)",
                      color: active ? "#fff" : "var(--text-muted)",
                    }}
                  >
                    {cat === "ALL" ? "All" : cat.charAt(0) + cat.slice(1).toLowerCase()} ({count})
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2 text-[11.5px]" style={{ color: "var(--text-faint)" }}>
              <span className="tabular-nums">
                Showing {filteredPublished.length} of {published.length}
              </span>
              {hasActiveFilters ? (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="font-semibold hover:underline cursor-pointer"
                  style={{ color: "var(--color-brand-blue)" }}
                >
                  Clear filters
                </button>
              ) : null}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <Select
              aria-label="Filter by audience"
              value={audienceFilter}
              onChange={(e) => setAudienceFilter(e.target.value)}
            >
              <option value="ALL">All audiences</option>
              <option value="ALL_TARGET">Everyone</option>
              <option value="YEAR">Targeted by year</option>
              <option value="DOMAIN">Targeted by domain</option>
              <option value="ROLE">Targeted by role</option>
              <option value="USER">Specific users</option>
            </Select>

            <Select
              aria-label="Filter by announcement type"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as "ALL" | "PINNED" | "POLL" | "ATTACHMENTS")}
            >
              <option value="ALL">All notice types</option>
              <option value="PINNED">Pinned only</option>
              <option value="POLL">With poll / form</option>
              <option value="ATTACHMENTS">With attachments</option>
            </Select>

            <Select
              aria-label="Filter by author"
              value={authorFilter}
              onChange={(e) => setAuthorFilter(e.target.value)}
            >
              <option value="ALL">All authors</option>
              {authorOptions.map((a) => (
                <option key={a} value={a}>
                  by {a}
                </option>
              ))}
            </Select>
          </div>
        </div>
      </Card>

      {filteredPublished.length === 0 ? (
        <EmptyState
          icon="bell"
          title={hasActiveFilters ? "No matching announcements" : "Nothing published yet"}
          description={
            hasActiveFilters
              ? "Try adjusting your search or filter selections."
              : "Announcements reach students on their dashboard, in the bell menu and on the announcements page. Newest notices appear at the top."
          }
          action={
            hasActiveFilters ? (
              <Button variant="ghost" onClick={clearFilters}>
                Clear filters
              </Button>
            ) : (
              <Button icon="plus" onClick={() => setComposing(true)}>
                Write the first one
              </Button>
            )
          }
        />
      ) : (
        <ul ref={menuContainerRef} className="flex flex-col gap-3">
          {filteredPublished.map((item) => {
            const tone = CATEGORY_TONE[item.category] ?? "blue";
            const denom = item.targetCount || audienceSize;
            const readRate = denom > 0 ? Math.min(100, Math.round((item.readCount / denom) * 100)) : 0;
            const isMenuOpen = menuOpenId === item.id;

            return (
              <li
                key={item.id}
                data-accent={tone}
                className={cn(
                  "surface-flat relative rounded-[14px] border transition-colors",
                  isMenuOpen && "z-30"
                )}
                style={{ borderColor: "var(--line-default)" }}
              >
                <div className="flex items-stretch">
                  <span
                    className="w-[3.5px] shrink-0 rounded-l-[14px]"
                    style={{ background: "var(--tone)" }}
                  />
                  <div className="min-w-0 flex-1 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-start gap-3">
                        <span
                          className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px]"
                          style={{ background: "var(--tone-soft)", color: "var(--tone)" }}
                        >
                          <Icon name={CATEGORY_ICON[item.category] ?? "info"} className="h-[18px] w-[18px]" />
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <h3 className="text-[14px] font-semibold leading-snug" style={{ color: "var(--text-strong)" }}>
                              {item.title}
                            </h3>
                          </div>
                          <p className="mt-0.5 text-[11px]" style={{ color: "var(--text-faint)" }}>
                            {item.authorName} · <span suppressHydrationWarning>{relativeTime(item.createdAt)}</span>
                          </p>
                        </div>
                      </div>

                      {/* Top-Right 3-Dot Action Menu */}
                      <div className="relative flex items-center gap-2 shrink-0" data-notif-menu={item.id}>
                        {item.formFields && item.formFields.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setResponsesTarget(item)}
                            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[#1a73e8]/30 bg-[#e8f0fe]/70 px-3 text-[12px] font-semibold text-[#1a73e8] hover:bg-[#e8f0fe] transition-colors cursor-pointer"
                          >
                            <Icon name="clipboard" className="h-3.5 w-3.5" />
                            <span>Responses ({item.responseCount ?? 0})</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setMenuOpenId(isMenuOpen ? null : item.id)}
                          aria-label="Announcement options"
                          aria-expanded={isMenuOpen}
                          aria-haspopup="menu"
                          className={cn(
                            "grid h-8 w-8 place-items-center rounded-full border transition-colors cursor-pointer",
                            isMenuOpen
                              ? "border-[var(--color-brand-blue)] bg-[var(--color-brand-blue-050)] text-[var(--color-brand-blue)] dark:bg-blue-950/40"
                              : "border-transparent text-[var(--text-muted)] hover:bg-[var(--surface-inset)] hover:text-[var(--text-strong)]"
                          )}
                        >
                          <Icon name="more" className="h-4 w-4" />
                        </button>

                        {isMenuOpen ? (
                          <div
                            role="menu"
                            className="absolute right-0 top-9 z-40 w-52 overflow-hidden rounded-2xl border py-1.5 shadow-lg"
                            style={{
                              background: "var(--surface-raised)",
                              borderColor: "var(--line-default)",
                              boxShadow: "var(--shadow-pop)",
                            }}
                          >
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setMenuOpenId(null);
                                setFollowUpTarget(item);
                              }}
                              className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-[12.5px] font-semibold text-[var(--text-strong)] hover:bg-[var(--surface-inset)] transition-colors cursor-pointer"
                            >
                              <Icon name="message" className="h-3.5 w-3.5 text-[var(--color-brand-blue)]" />
                              Post follow-up
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setMenuOpenId(null);
                                setEditing(item);
                              }}
                              className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-[12.5px] font-semibold text-[var(--text-strong)] hover:bg-[var(--surface-inset)] transition-colors cursor-pointer"
                            >
                              <Icon name="edit" className="h-3.5 w-3.5 text-[var(--color-brand-blue)]" />
                              Edit announcement
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setMenuOpenId(null);
                                setInfoItem(item);
                              }}
                              className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-[12.5px] font-semibold text-[var(--text-strong)] hover:bg-[var(--surface-inset)] transition-colors cursor-pointer"
                            >
                              <Icon name="info" className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                              Info (Read &amp; Unread list)
                            </button>
                            <div className="my-1 border-t" style={{ borderColor: "var(--line-soft)" }} />
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setMenuOpenId(null);
                                setDeleting(item);
                              }}
                              className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-[12.5px] font-semibold text-[var(--color-brand-red)] hover:bg-rose-500/10 transition-colors cursor-pointer"
                            >
                              <Icon name="trash" className="h-3.5 w-3.5" />
                              Delete
                            </button>
                          </div>
                        ) : null}
                      </div>
                    </div>

                    {(() => {
                      const isExpanded = expandedIds.has(item.id);
                      const isLong = item.body.length > 180 || item.body.split("\n").length > 3;
                      return (
                        <div className="mt-2.5">
                          <div
                            className={cn(
                              "whitespace-pre-wrap break-words text-[12.5px] leading-relaxed",
                              !isExpanded && isLong && "line-clamp-3"
                            )}
                            style={{ color: "var(--text-muted)" }}
                          >
                            <FormattedAnnouncementText text={item.body} />
                          </div>
                          {isLong ? (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedIds((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(item.id)) next.delete(item.id);
                                  else next.add(item.id);
                                  return next;
                                })
                              }
                              className="mt-1 text-[11.5px] font-semibold text-[var(--color-brand-blue)] hover:underline cursor-pointer"
                            >
                              {isExpanded ? "Show less" : "Show more"}
                            </button>
                          ) : null}
                        </div>
                      );
                    })()}

                    {item.attachments && item.attachments.length > 0 ? (
                      <AttachmentGallery attachments={item.attachments} compact />
                    ) : null}

                    {item.followUps && item.followUps.length > 0 ? (
                      <div className="mt-3 space-y-1.5 border-l-2 pl-3" style={{ borderColor: "var(--color-brand-blue)" }}>
                        <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--color-brand-blue)]">
                          Follow-Up Updates ({item.followUps.length})
                        </p>
                        {item.followUps.map((fu) => (
                          <div
                            key={fu.id}
                            className="rounded-lg border px-2.5 py-2 text-[12px]"
                            style={{ borderColor: "var(--line-soft)", background: "var(--surface-sunken)" }}
                          >
                            <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-faint)]">
                              <span>
                                {fu.authorName} · <span suppressHydrationWarning>{relativeTime(fu.createdAt)}</span>
                              </span>
                              <button
                                type="button"
                                onClick={async () => {
                                  const res = await fetch("/api/notifications/follow-up", {
                                    method: "DELETE",
                                    headers: { "Content-Type": "application/json" },
                                    body: JSON.stringify({ id: fu.id }),
                                  });
                                  const json = await res.json();
                                  if (!json.ok) {
                                    toast.error("Could not delete follow-up", json.error);
                                    return;
                                  }
                                  toast.success("Follow-up removed");
                                  router.refresh();
                                }}
                                className="text-[11px] font-medium text-rose-600 hover:underline cursor-pointer"
                              >
                                Delete
                              </button>
                            </div>
                            <div className="mt-1 whitespace-pre-wrap break-words leading-relaxed" style={{ color: "var(--text-default)" }}>
                              <FormattedAnnouncementText text={fu.body} />
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : null}

                    <div className="mt-3 flex flex-wrap items-center gap-1.5">
                      <Badge tone={tone}>{item.category.toLowerCase()}</Badge>
                      <Badge tone="slate" icon="users">
                        {item.audienceSummary.replace(/â\x80\x93|â€\s*|â€“/g, "–").replace(/Â·/g, "·")} ({denom})
                      </Badge>
                      <button
                        type="button"
                        onClick={() => setInfoItem(item)}
                        className="cursor-pointer transition-opacity hover:opacity-85"
                        title="View Read & Unread list"
                      >
                        <Badge tone={readRate >= 60 ? "green" : readRate >= 25 ? "amber" : "slate"} icon="eye">
                          {item.readCount}/{denom} read · {readRate}%
                        </Badge>
                      </button>
                      {item.link ? (
                        <a
                          href={item.link}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11.5px] font-semibold"
                          style={{ color: "var(--accent)" }}
                        >
                          <Icon name="link" className="h-3 w-3" />
                          Linked resource
                        </a>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => setFollowUpTarget(item)}
                        className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-colors hover:border-[var(--color-brand-blue)] hover:text-[var(--color-brand-blue)] cursor-pointer"
                        style={{ borderColor: "var(--line-default)", color: "var(--text-muted)" }}
                      >
                        <Icon name="message" className="h-3 w-3" />
                        Follow-up
                      </button>
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {composing ? (
        <AnnouncementEditorDialog
          mode="create"
          options={options}
          members={members}
          onClose={() => setComposing(false)}
        />
      ) : null}

      {editing ? (
        <AnnouncementEditorDialog
          mode="edit"
          initial={editing}
          options={options}
          members={members}
          onClose={() => setEditing(null)}
        />
      ) : null}

      {followUpTarget ? (
        <FollowUpDialog
          target={followUpTarget}
          onClose={() => setFollowUpTarget(null)}
        />
      ) : null}

      {infoItem ? (
        <AnnouncementInfoModal
          announcement={infoItem}
          onClose={() => setInfoItem(null)}
        />
      ) : null}

      <AnnouncementResponsesModal
        notificationId={responsesTarget?.id ?? null}
        title={responsesTarget?.title}
        onClose={() => setResponsesTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={remove}
        loading={busy}
        destructive
        title="Delete this announcement?"
        message="It disappears from everyone's feed immediately, along with its read receipts. This cannot be undone."
        confirmLabel="Delete announcement"
      />

      <MobileFAB onClick={() => setComposing(true)} label="New announcement" />
    </>
  );
}

// ---------------------------------------------------------------------------
// Info Modal: Read List & Unread List
// ---------------------------------------------------------------------------

function AnnouncementInfoModal({
  announcement,
  onClose,
}: {
  announcement: PublishedRow;
  onClose: () => void;
}) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [data, setData] = useState<InfoPayload | null>(null);
  const [tab, setTab] = useState<"READ" | "UNREAD">("READ");
  const [query, setQuery] = useState("");

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    fetch(`/api/notifications?infoId=${encodeURIComponent(announcement.id)}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((payload) => {
        if (!active) return;
        if (!payload.ok) {
          setError(payload.error || "Could not load read receipts.");
        } else {
          setData(payload.data as InfoPayload);
        }
      })
      .catch(() => {
        if (active) setError("Network issue while fetching receipt details.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [announcement.id]);

  const filteredList = useMemo(() => {
    if (!data) return [];
    const q = query.trim().toLowerCase();
    const list = tab === "READ" ? data.readUsers : data.unreadUsers;
    if (!q) return list;
    return list.filter((u) =>
      `${u.name} ${u.rollNo} ${u.domain} ${u.year}`.toLowerCase().includes(q)
    );
  }, [data, tab, query]);

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={`Delivery & Read Info: ${announcement.title}`}
      description={data ? `Audience: ${data.audienceSummary}` : "Loading targeted recipient receipts…"}
      footer={
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      }
    >
      {loading ? (
        <div className="flex items-center justify-center py-10 gap-2 text-[13px] text-[var(--text-muted)]">
          <Icon name="spinner" className="h-4 w-4 animate-spin text-[var(--color-brand-blue)]" />
          Loading read &amp; unread lists…
        </div>
      ) : error || !data ? (
        <div className="rounded-xl border border-rose-300 bg-rose-500/10 p-4 text-[13px] text-rose-600 dark:text-rose-300">
          {error || "Could not load announcement details."}
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {/* Summary Stats Strip */}
          <div
            className="rounded-2xl border p-3.5 sm:p-4"
            style={{ borderColor: "var(--line-soft)", background: "var(--surface-inset)" }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="blue" icon="users">{data.totalTargeted} Targeted</Badge>
                <Badge tone="green" icon="check-circle">{data.readCount} Read</Badge>
                <Badge tone={data.unreadCount > 0 ? "amber" : "slate"} icon="clock">
                  {data.unreadCount} Unread
                </Badge>
              </div>
              <span className="text-[13px] font-bold text-[var(--text-strong)] tabular-nums">
                {data.readRate}% read rate
              </span>
            </div>
            <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full" style={{ background: "var(--surface-sunken)" }}>
              <div
                className="h-full rounded-full transition-all"
                style={{
                  width: `${data.readRate}%`,
                  background: data.readRate >= 60 ? "var(--color-brand-green)" : "var(--color-brand-blue)",
                }}
              />
            </div>
          </div>

          {/* Tabs + Search */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div
              className="inline-flex rounded-xl border p-0.5 self-start"
              style={{ borderColor: "var(--line-default)", background: "var(--surface-inset)" }}
            >
              <button
                type="button"
                onClick={() => setTab("READ")}
                className={cn(
                  "inline-flex h-8 items-center gap-1.5 rounded-[10px] px-3 text-[12px] font-semibold transition-all cursor-pointer",
                  tab === "READ"
                    ? "bg-[var(--surface-raised)] text-emerald-600 dark:text-emerald-400 shadow-xs"
                    : "text-[var(--text-muted)]"
                )}
              >
                <Icon name="check-circle" className="h-3.5 w-3.5" />
                Read ({data.readCount})
              </button>
              <button
                type="button"
                onClick={() => setTab("UNREAD")}
                className={cn(
                  "inline-flex h-8 items-center gap-1.5 rounded-[10px] px-3 text-[12px] font-semibold transition-all cursor-pointer",
                  tab === "UNREAD"
                    ? "bg-[var(--surface-raised)] text-amber-600 dark:text-amber-400 shadow-xs"
                    : "text-[var(--text-muted)]"
                )}
              >
                <Icon name="clock" className="h-3.5 w-3.5" />
                Unread ({data.unreadCount})
              </button>
            </div>

            <div className="min-w-[180px] flex-1 sm:max-w-xs">
              <Input
                icon="search"
                placeholder="Search student or roll no…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
          </div>

          {/* Recipient List */}
          {filteredList.length === 0 ? (
            <EmptyState
              compact
              icon={tab === "READ" ? "eye" : "check-circle"}
              title={tab === "READ" ? "No readers match" : "Everyone has read this notice"}
            />
          ) : (
            <ul
              className="divide-y divide-[var(--line-soft)] rounded-2xl border max-h-[340px] overflow-y-auto"
              style={{ borderColor: "var(--line-soft)", background: "var(--surface-sunken)" }}
            >
              {filteredList.map((u) => {
                const readAt = "readAt" in u ? (u as AudienceMember & { readAt: string }).readAt : null;
                return (
                  <li key={u.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Avatar name={u.name} seed={u.id} size={32} />
                      <div className="min-w-0">
                        <p className="truncate text-[12.5px] font-bold text-[var(--text-strong)]">
                          {titleCase(u.name)}
                        </p>
                        <p className="truncate text-[11px] text-[var(--text-muted)]">
                          {u.rollNo}
                          {u.domain ? ` · ${u.domain}` : ""}
                          {u.year ? ` · ${shortYear(u.year)}` : ""}
                        </p>
                      </div>
                    </div>
                    {readAt ? (
                      <span className="shrink-0 text-right text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                        {formatReadTime(readAt)}
                      </span>
                    ) : (
                      <Badge tone="amber" className="shrink-0">Unread</Badge>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Compose / Edit Modal with Multi-Category & Specific Student Audience Picker
// ---------------------------------------------------------------------------

function AnnouncementEditorDialog({
  mode,
  initial,
  options,
  members,
  onClose,
}: {
  mode: "create" | "edit";
  initial?: PublishedRow;
  options: { years: string[]; domains: string[] };
  members: AudienceMember[];
  onClose: () => void;
}) {
  const router = useRouter();
  const toast = useToast();

  const initialTargets = normalizeAudienceTargets(initial?.audienceTargets);

  const [title, setTitle] = useState(initial?.title ?? "");
  const [body, setBody] = useState(initial?.body ?? "");
  const [category, setCategory] = useState(initial?.category ?? "GENERAL");
  const [link, setLink] = useState(initial?.link ?? "");
  const [formFields, setFormFields] = useState<AnnouncementFormField[]>(
    () => initial?.formFields ?? []
  );
  const [allowResponseEdit, setAllowResponseEdit] = useState<boolean>(
    () => initial?.allowResponseEdit ?? false
  );
  const [formBuilderOpen, setFormBuilderOpen] = useState(
    () => (initial?.formFields?.length ?? 0) > 0
  );

  const isEveryStudentTarget =
    !initialTargets.all &&
    (initialTargets.years?.length ?? 0) === 0 &&
    (initialTargets.domains?.length ?? 0) === 0 &&
    (initialTargets.userIds?.length ?? 0) === 0 &&
    (initialTargets.roles?.length ?? 0) > 0 &&
    initialTargets.roles!.every((r) => r === "STUDENT" || r === "STUDENT_ADMIN");

  const [targetAll, setTargetAll] = useState<boolean>(
    initial ? Boolean(initialTargets.all || isEveryStudentTarget) : true
  );
  const [selectedYears, setSelectedYears] = useState<string[]>(initialTargets.years ?? []);
  const [selectedDomains, setSelectedDomains] = useState<string[]>(initialTargets.domains ?? []);
  const [selectedRoles, setSelectedRoles] = useState<string[]>(initialTargets.roles ?? []);
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>(initialTargets.userIds ?? []);
  const [studentQuery, setStudentQuery] = useState("");

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const [keptAttachments, setKeptAttachments] = useState<NotificationAttachmentMeta[]>(
    initial?.attachments ?? []
  );
  const [queuedFiles, setQueuedFiles] = useState<Array<{ key: string; file: File; previewUrl: string | null }>>([]);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const previewUrlsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const urls = previewUrlsRef.current;
    return () => {
      urls.forEach((url) => URL.revokeObjectURL(url));
      urls.clear();
    };
  }, []);

  const addFiles = (incoming: FileList | File[]) => {
    const list = Array.from(incoming);
    if (list.length === 0) return;

    const totalCurrent = keptAttachments.length + queuedFiles.length;
    const room = MAX_NOTIFICATION_ATTACHMENTS - totalCurrent;
    if (room <= 0) {
      toast.warning(
        "Attachment limit reached",
        `Maximum ${MAX_NOTIFICATION_ATTACHMENTS} files per announcement.`
      );
      return;
    }

    const accepted: Array<{ key: string; file: File; previewUrl: string | null }> = [];
    for (const file of list.slice(0, room)) {
      if (file.size <= 0) {
        toast.warning("Skipped empty file", file.name);
        continue;
      }
      if (file.size > MAX_NOTIFICATION_ATTACHMENT_BYTES) {
        toast.warning("File too large (max 4 MB)", `${file.name} (${formatFileSize(file.size)})`);
        continue;
      }
      const mime = resolveSafeMimeType(file.name, file.type || "");
      if (!mime) {
        toast.warning("Unsupported file type", `${file.name} cannot be attached.`);
        continue;
      }
      const previewUrl = isImageAttachment(mime) ? URL.createObjectURL(file) : null;
      if (previewUrl) previewUrlsRef.current.add(previewUrl);
      accepted.push({
        key: `${file.name}-${file.size}-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        file,
        previewUrl,
      });
    }
    if (list.length > room) {
      toast.info(`Only ${MAX_NOTIFICATION_ATTACHMENTS} attachments can be added per announcement.`);
    }
    if (accepted.length > 0) {
      setQueuedFiles((prev) => [...prev, ...accepted]);
    }
  };

  const removeQueuedFile = (key: string) => {
    setQueuedFiles((prev) => {
      const victim = prev.find((f) => f.key === key);
      if (victim?.previewUrl) {
        URL.revokeObjectURL(victim.previewUrl);
        previewUrlsRef.current.delete(victim.previewUrl);
      }
      return prev.filter((f) => f.key !== key);
    });
  };

  const currentTargets: NotificationAudienceTargets = useMemo(
    () =>
      targetAll
        ? { all: false, years: [], domains: [], roles: ["STUDENT", "STUDENT_ADMIN"], userIds: [] }
        : {
            all: false,
            years: selectedYears,
            domains: selectedDomains,
            roles: selectedRoles,
            userIds: selectedUserIds,
          },
    [targetAll, selectedYears, selectedDomains, selectedRoles, selectedUserIds]
  );

  const everyStudentCount = useMemo(
    () => members.filter((u) => u.role === "STUDENT" || u.role === "STUDENT_ADMIN").length,
    [members]
  );

  const matchedCount = useMemo(
    () => members.filter((u) => doesUserMatchTargets(u, currentTargets)).length,
    [members, currentTargets]
  );

  const filteredMembers = useMemo(() => {
    const q = studentQuery.trim().toLowerCase();
    if (!q) return members.slice(0, 60);
    return members
      .filter((m) => `${m.name} ${m.rollNo} ${m.domain} ${m.year}`.toLowerCase().includes(q))
      .slice(0, 60);
  }, [members, studentQuery]);

  const toggleVal = (list: string[], setList: (next: string[]) => void, value: string) => {
    setList(list.includes(value) ? list.filter((x) => x !== value) : [...list, value]);
  };

  const save = async () => {
    const next: Record<string, string> = {};
    if (title.trim().length < 4) next.title = "Give the announcement a title (min 4 characters).";
    if (body.trim().length < 10) next.body = "Write the announcement body (min 10 characters).";
    if (
      !targetAll &&
      selectedYears.length === 0 &&
      selectedDomains.length === 0 &&
      selectedRoles.length === 0 &&
      selectedUserIds.length === 0
    ) {
      next.audience = "Choose at least one year, domain, role, or specific student.";
    }
    if (link.trim() && !/^https?:\/\//i.test(link.trim())) {
      next.link = "Links must start with http:// or https://";
    }
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setSaving(true);
    try {
      const response = await fetch("/api/notifications", {
        method: mode === "edit" ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(mode === "edit" && initial ? { id: initial.id, keepAttachmentIds: keptAttachments.map((a) => a.id) } : {}),
          title: title.trim(),
          body: body.trim(),
          category,
          pinned: false,
          link: link.trim(),
          audienceTargets: currentTargets,
          allowResponseEdit,
          formFields: formFields.filter((f) => f.label.trim()),
        }),
      });
      const payload = await response.json();
      if (!payload.ok) {
        toast.error(mode === "edit" ? "Could not update" : "Could not publish", payload.error);
        return;
      }

      const savedId = (payload.data?.id as string | undefined) || initial?.id;
      let failedUploads = 0;
      if (savedId && queuedFiles.length > 0) {
        for (const item of queuedFiles) {
          const fd = new FormData();
          fd.append("notificationId", savedId);
          fd.append("file", item.file);
          const upRes = await fetch("/api/notifications/attachments", {
            method: "POST",
            body: fd,
          });
          const upJson = await upRes.json().catch(() => null);
          if (!upRes.ok || !upJson?.ok) {
            failedUploads += 1;
          }
        }
      }

      if (failedUploads > 0) {
        toast.warning(
          mode === "edit" ? "Announcement updated with warnings" : "Announcement published with warnings",
          `${failedUploads} ${failedUploads === 1 ? "attachment" : "attachments"} failed to upload.`
        );
      } else {
        toast.success(
          mode === "edit" ? "Announcement updated" : "Announcement published",
          mode === "edit" ? "Changes are now live." : `Delivered to ${matchedCount} matching recipients.`
        );
      }
      onClose();
      router.refresh();
    } catch {
      toast.error("Network problem");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={mode === "edit" ? "Edit announcement" : "New announcement"}
      description={
        mode === "edit"
          ? "Update notice content, category, or target audience."
          : "Select Every Student (Student & Student+ Admin across all years) or combine multiple years, domains, roles, and specific students."
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={save} loading={saving} icon={saving ? undefined : mode === "edit" ? "check" : "bell"}>
            {mode === "edit" ? "Save changes" : "Publish"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Title" htmlFor="a-title" required error={errors.title}>
          <Input
            id="a-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Sprint 4 review — Friday 4:30 PM"
            invalid={Boolean(errors.title)}
          />
        </Field>

        <Field
          label="Body"
          htmlFor="a-body"
          required
          error={errors.body}
          hint={`${body.length}/4000`}
          help="Select text to apply Bold or Color directly."
        >
          <AnnouncementRichEditor
            id="a-body"
            value={body}
            onChange={setBody}
            placeholder="Write the announcement details…"
            invalid={Boolean(errors.body)}
          />
        </Field>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Category" htmlFor="a-category">
            <Select id="a-category" value={category} onChange={(e) => setCategory(e.target.value)}>
              {NOTIFICATION_CATEGORY.map((cat) => (
                <option key={cat} value={cat}>
                  {cat.charAt(0)}
                  {cat.slice(1).toLowerCase()}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Optional Resource Link" htmlFor="a-link" error={errors.link}>
            <Input
              id="a-link"
              icon="link"
              value={link}
              onChange={(e) => setLink(e.target.value)}
              placeholder="https://..."
              invalid={Boolean(errors.link)}
            />
          </Field>
        </div>

        {/* Gmail-style File Attachments Dropzone & Chips */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            if (e.dataTransfer.files?.length) addFiles(e.dataTransfer.files);
          }}
          className={cn(
            "rounded-2xl border p-3.5 transition-colors",
            dragOver
              ? "border-[var(--color-brand-blue)] bg-[var(--color-brand-blue-050)]/60 dark:bg-blue-950/30"
              : "border-[var(--line-default)] bg-[var(--surface-inset)]"
          )}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[12.5px] font-bold text-[var(--text-strong)] flex items-center gap-1.5">
                <Icon name="paperclip" className="h-3.5 w-3.5 text-[var(--color-brand-blue)]" />
                Attachments ({keptAttachments.length + queuedFiles.length}/{MAX_NOTIFICATION_ATTACHMENTS})
              </p>
              <p className="text-[11px] text-[var(--text-muted)]">
                Attach images, PDFs, or docs (max 4 MB each). Drop files here or browse.
              </p>
            </div>
            <div>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept={ALLOWED_ATTACHMENT_ACCEPT}
                className="hidden"
                onChange={(e) => {
                  if (e.target.files?.length) addFiles(e.target.files);
                  e.target.value = "";
                }}
              />
              <Button
                type="button"
                size="sm"
                variant="secondary"
                icon="paperclip"
                disabled={keptAttachments.length + queuedFiles.length >= MAX_NOTIFICATION_ATTACHMENTS}
                onClick={() => fileInputRef.current?.click()}
              >
                Attach files
              </Button>
            </div>
          </div>

          {(keptAttachments.length > 0 || queuedFiles.length > 0) ? (
            <ul className="mt-3 grid gap-2 sm:grid-cols-2">
              {keptAttachments.map((att) => {
                const badge = getAttachmentKindBadge(att.mimeType, att.fileName);
                const img = isImageAttachment(att.mimeType);
                return (
                  <li
                    key={att.id}
                    className="flex items-center justify-between gap-2 rounded-xl border px-2.5 py-2"
                    style={{ borderColor: "var(--line-default)", background: "var(--surface-raised)" }}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      {img ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={`/api/notifications/attachments/${encodeURIComponent(att.id)}`}
                          alt={att.fileName}
                          className="h-9 w-9 shrink-0 rounded-lg object-cover border border-[var(--line-soft)]"
                        />
                      ) : (
                        <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-lg text-[10px] font-bold", badge.colorClass)}>
                          {badge.label}
                        </span>
                      )}
                      <div className="min-w-0">
                        <p className="truncate text-[12px] font-medium text-[var(--text-strong)]">{att.fileName}</p>
                        <p className="text-[10.5px] text-[var(--text-faint)]">{formatFileSize(att.sizeBytes)}</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setKeptAttachments((prev) => prev.filter((a) => a.id !== att.id))}
                      className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-[var(--text-faint)] hover:bg-[var(--surface-inset)] hover:text-[var(--color-brand-red)] cursor-pointer"
                      aria-label={`Remove ${att.fileName}`}
                      title="Remove attachment"
                    >
                      <Icon name="close" className="h-3.5 w-3.5" />
                    </button>
                  </li>
                );
              })}

              {queuedFiles.map((q) => {
                const badge = getAttachmentKindBadge(q.file.type || "", q.file.name);
                return (
                  <li
                    key={q.key}
                    className="flex items-center justify-between gap-2 rounded-xl border px-2.5 py-2"
                    style={{ borderColor: "var(--color-brand-blue)", background: "var(--surface-raised)" }}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      {q.previewUrl ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={q.previewUrl}
                          alt={q.file.name}
                          className="h-9 w-9 shrink-0 rounded-lg object-cover border border-[var(--line-soft)]"
                        />
                      ) : (
                        <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-lg text-[10px] font-bold", badge.colorClass)}>
                          {badge.label}
                        </span>
                      )}
                      <div className="min-w-0">
                        <p className="truncate text-[12px] font-medium text-[var(--text-strong)]">{q.file.name}</p>
                        <p className="text-[10.5px] text-[var(--color-brand-blue)] font-medium">
                          Ready · {formatFileSize(q.file.size)}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeQueuedFile(q.key)}
                      className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-[var(--text-faint)] hover:bg-[var(--surface-inset)] hover:text-[var(--color-brand-red)] cursor-pointer"
                      aria-label={`Remove ${q.file.name}`}
                      title="Remove attachment"
                    >
                      <Icon name="close" className="h-3.5 w-3.5" />
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>

        {/* Poll / Custom Response Form Builder */}
        <div
          className="rounded-2xl border p-3.5 sm:p-4 flex flex-col gap-3"
          style={{ borderColor: "var(--line-default)", background: "var(--surface-inset)" }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[13px] font-bold text-[var(--text-strong)]">
                Poll / Response Form {formFields.length > 0 ? `(${formFields.length})` : ""}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {formBuilderOpen && (
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    icon="layers"
                    onClick={() =>
                      setFormFields((prev) => [
                        ...prev,
                        {
                          id: `sec_${Date.now().toString(36)}`,
                          label: `Section ${prev.filter((f) => f.type === "SECTION").length + 1}`,
                          type: "SECTION",
                          required: false,
                          options: [],
                          placeholder: "",
                          description: "",
                          condition: null,
                        },
                      ])
                    }
                  >
                    + Section
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    icon="plus"
                    onClick={() =>
                      setFormFields((prev) => [
                        ...prev,
                        {
                          id: `q_${Date.now().toString(36)}`,
                          label: "",
                          type: "POLL",
                          required: true,
                          options: ["Yes", "No"],
                          placeholder: "",
                          condition: null,
                        },
                      ])
                    }
                  >
                    Add Question
                  </Button>
                </>
              )}
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  const next = !formBuilderOpen;
                  setFormBuilderOpen(next);
                  if (next && formFields.length === 0) {
                    setFormFields([
                      {
                        id: `q_${Date.now().toString(36)}`,
                        label: "",
                        type: "POLL",
                        required: true,
                        options: ["Yes", "No"],
                        placeholder: "",
                      },
                    ]);
                  }
                }}
              >
                {formBuilderOpen ? "Hide" : "+ Attach Poll / Form"}
              </Button>
            </div>
          </div>

          {formBuilderOpen && (
            <div className="flex flex-col gap-3">
              <label className="flex items-center justify-between gap-3 rounded-xl border border-[var(--line-soft)] bg-[var(--surface-raised)] px-3.5 py-2.5 cursor-pointer">
                <div>
                  <p className="text-[12.5px] font-semibold text-[var(--text-strong)]">
                    Allow students to edit response
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    When off, responses are locked after submission.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={allowResponseEdit}
                  onChange={(e) => setAllowResponseEdit(e.target.checked)}
                  className="h-4 w-4 accent-[#1a73e8] cursor-pointer"
                />
              </label>

              {formFields.map((field, idx) => {
                const isSection = field.type === "SECTION";
                const isChoice =
                  field.type === "POLL" ||
                  field.type === "SINGLE_CHOICE" ||
                  field.type === "MULTI_CHOICE";
                const earlierQuestions = formFields
                  .slice(0, idx)
                  .filter((f) => f.type !== "SECTION" && f.label.trim());
                const condSource = field.condition?.fieldId
                  ? earlierQuestions.find((q) => q.id === field.condition?.fieldId)
                  : undefined;

                if (isSection) {
                  return (
                    <div
                      key={field.id}
                      className="rounded-xl border-2 border-[#1a73e8]/30 bg-[var(--surface-raised)] p-3.5 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#1a73e8]">
                          <Icon name="layers" className="h-3.5 w-3.5" />
                          Form Section
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setFormFields((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="grid h-7 w-7 place-items-center rounded-full text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                          aria-label="Remove section"
                        >
                          <Icon name="trash" className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <Input
                        placeholder="Section title (e.g., Part 2: Internship Details)"
                        value={field.label}
                        onChange={(e) =>
                          setFormFields((prev) =>
                            prev.map((f, i) =>
                              i === idx ? { ...f, label: e.target.value } : f
                            )
                          )
                        }
                      />
                      <Input
                        placeholder="Section description (optional)"
                        value={field.description ?? ""}
                        onChange={(e) =>
                          setFormFields((prev) =>
                            prev.map((f, i) =>
                              i === idx ? { ...f, description: e.target.value } : f
                            )
                          )
                        }
                      />

                      {earlierQuestions.length > 0 && (
                        <div className="rounded-lg border border-[var(--line-soft)] bg-[var(--surface-inset)] p-2.5 space-y-2">
                          <label className="flex items-center gap-2 text-[11.5px] font-semibold text-[var(--text-strong)] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(field.condition?.fieldId)}
                              onChange={(e) =>
                                setFormFields((prev) =>
                                  prev.map((f, i) =>
                                    i === idx
                                      ? {
                                          ...f,
                                          condition: e.target.checked
                                            ? {
                                                fieldId: earlierQuestions[0].id,
                                                operator: "equals",
                                                value: earlierQuestions[0].options[0] ?? "",
                                              }
                                            : null,
                                        }
                                      : f
                                  )
                                )
                              }
                              className="h-3.5 w-3.5 accent-[#1a73e8]"
                            />
                            If / Else Branching: Show this section only when…
                          </label>
                          {field.condition?.fieldId && (
                            <div className="grid gap-2 sm:grid-cols-3">
                              <Select
                                value={field.condition.fieldId}
                                onChange={(e) => {
                                  const src = earlierQuestions.find((q) => q.id === e.target.value);
                                  setFormFields((prev) =>
                                    prev.map((f, i) =>
                                      i === idx
                                        ? {
                                            ...f,
                                            condition: {
                                              fieldId: e.target.value,
                                              operator: f.condition?.operator ?? "equals",
                                              value: src?.options[0] ?? "",
                                            },
                                          }
                                        : f
                                    )
                                  );
                                }}
                              >
                                {earlierQuestions.map((q) => (
                                  <option key={q.id} value={q.id}>
                                    {q.label}
                                  </option>
                                ))}
                              </Select>
                              <Select
                                value={field.condition.operator}
                                onChange={(e) =>
                                  setFormFields((prev) =>
                                    prev.map((f, i) =>
                                      i === idx && f.condition
                                        ? {
                                            ...f,
                                            condition: {
                                              ...f.condition,
                                              operator:
                                                e.target.value === "not_equals"
                                                  ? "not_equals"
                                                  : "equals",
                                            },
                                          }
                                        : f
                                    )
                                  )
                                }
                              >
                                <option value="equals">equals (if)</option>
                                <option value="not_equals">not equals (else)</option>
                              </Select>
                              {condSource && condSource.options.length > 0 ? (
                                <Select
                                  value={field.condition.value}
                                  onChange={(e) =>
                                    setFormFields((prev) =>
                                      prev.map((f, i) =>
                                        i === idx && f.condition
                                          ? {
                                              ...f,
                                              condition: { ...f.condition, value: e.target.value },
                                            }
                                          : f
                                      )
                                    )
                                  }
                                >
                                  {condSource.options.map((o) => (
                                    <option key={o} value={o}>
                                      {o}
                                    </option>
                                  ))}
                                </Select>
                              ) : (
                                <Input
                                  placeholder="Target value..."
                                  value={field.condition.value}
                                  onChange={(e) =>
                                    setFormFields((prev) =>
                                      prev.map((f, i) =>
                                        i === idx && f.condition
                                          ? {
                                              ...f,
                                              condition: { ...f.condition, value: e.target.value },
                                            }
                                          : f
                                      )
                                    )
                                  }
                                />
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                }

                return (
                  <div
                    key={field.id}
                    className="rounded-xl border border-[var(--line-soft)] bg-[var(--surface-raised)] p-3.5 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11.5px] font-bold uppercase tracking-wider text-[var(--text-faint)]">
                        Question {idx + 1}
                      </span>
                      <div className="flex items-center gap-3">
                        <label className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--text-muted)] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={field.required}
                            onChange={(e) =>
                              setFormFields((prev) =>
                                prev.map((f, i) =>
                                  i === idx ? { ...f, required: e.target.checked } : f
                                )
                              )
                            }
                            className="h-3.5 w-3.5 accent-[#1a73e8]"
                          />
                          Required
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            setFormFields((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="grid h-7 w-7 place-items-center rounded-full text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                          aria-label="Remove question"
                        >
                          <Icon name="trash" className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="grid gap-2 sm:grid-cols-12 sm:items-center">
                      <div className="sm:col-span-7">
                        <Input
                          placeholder="Enter question or poll prompt..."
                          value={field.label}
                          onChange={(e) =>
                            setFormFields((prev) =>
                              prev.map((f, i) =>
                                i === idx ? { ...f, label: e.target.value } : f
                              )
                            )
                          }
                        />
                      </div>
                      <div className="sm:col-span-5">
                        <Select
                          value={field.type}
                          onChange={(e) =>
                            setFormFields((prev) =>
                              prev.map((f, i) =>
                                i === idx
                                  ? {
                                      ...f,
                                      type: e.target.value as AnnouncementFieldType,
                                      options:
                                        f.options.length >= 2 ? f.options : ["Option 1", "Option 2"],
                                    }
                                  : f
                              )
                            )
                          }
                        >
                          <option value="POLL">Poll (Live Votes)</option>
                          <option value="SINGLE_CHOICE">Multiple Choice (Single)</option>
                          <option value="MULTI_CHOICE">Checkboxes (Multi)</option>
                          <option value="TEXT">Short Input</option>
                          <option value="TEXTAREA">Paragraph</option>
                          <option value="NUMBER">Number</option>
                        </Select>
                      </div>
                    </div>

                    {isChoice ? (
                      <div className="space-y-1.5 pt-1">
                        {field.options.map((opt, optIdx) => (
                          <div key={optIdx} className="flex items-center gap-2">
                            <span className="w-4 text-center text-[11px] font-semibold text-[var(--text-faint)] tabular-nums">
                              {optIdx + 1}.
                            </span>
                            <Input
                              placeholder={`Option ${optIdx + 1}`}
                              value={opt}
                              onChange={(e) =>
                                setFormFields((prev) =>
                                  prev.map((f, i) =>
                                    i === idx
                                      ? {
                                          ...f,
                                          options: f.options.map((o, oi) =>
                                            oi === optIdx ? e.target.value : o
                                          ),
                                        }
                                      : f
                                  )
                                )
                              }
                            />
                            {field.options.length > 2 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setFormFields((prev) =>
                                    prev.map((f, i) =>
                                      i === idx
                                        ? {
                                            ...f,
                                            options: f.options.filter((_, oi) => oi !== optIdx),
                                          }
                                        : f
                                    )
                                  )
                                }
                                className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-[var(--text-faint)] hover:bg-[var(--surface-inset)] hover:text-rose-500 cursor-pointer"
                              >
                                <Icon name="close" className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        ))}
                        <button
                          type="button"
                          onClick={() =>
                            setFormFields((prev) =>
                              prev.map((f, i) =>
                                i === idx
                                  ? { ...f, options: [...f.options, `Option ${f.options.length + 1}`] }
                                  : f
                              )
                            )
                          }
                          className="ml-6 text-[11.5px] font-semibold text-[#1a73e8] hover:underline cursor-pointer"
                        >
                          + Add option
                        </button>
                      </div>
                    ) : null}

                    {earlierQuestions.length > 0 && (
                      <div className="rounded-lg border border-[var(--line-soft)] bg-[var(--surface-inset)] p-2.5 space-y-2">
                        <label className="flex items-center gap-2 text-[11.5px] font-medium text-[var(--text-muted)] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(field.condition?.fieldId)}
                            onChange={(e) =>
                              setFormFields((prev) =>
                                prev.map((f, i) =>
                                  i === idx
                                    ? {
                                        ...f,
                                        condition: e.target.checked
                                          ? {
                                              fieldId: earlierQuestions[0].id,
                                              operator: "equals",
                                              value: earlierQuestions[0].options[0] ?? "",
                                            }
                                          : null,
                                      }
                                    : f
                                )
                              )
                            }
                            className="h-3.5 w-3.5 accent-[#1a73e8]"
                          />
                          If / Else Condition (show only when earlier answer matches)
                        </label>
                        {field.condition?.fieldId && (
                          <div className="grid gap-2 sm:grid-cols-3">
                            <Select
                              value={field.condition.fieldId}
                              onChange={(e) => {
                                const src = earlierQuestions.find((q) => q.id === e.target.value);
                                setFormFields((prev) =>
                                  prev.map((f, i) =>
                                    i === idx
                                      ? {
                                          ...f,
                                          condition: {
                                            fieldId: e.target.value,
                                            operator: f.condition?.operator ?? "equals",
                                            value: src?.options[0] ?? "",
                                          },
                                        }
                                      : f
                                  )
                                );
                              }}
                            >
                              {earlierQuestions.map((q) => (
                                <option key={q.id} value={q.id}>
                                  {q.label}
                                </option>
                              ))}
                            </Select>
                            <Select
                              value={field.condition.operator}
                              onChange={(e) =>
                                setFormFields((prev) =>
                                  prev.map((f, i) =>
                                    i === idx && f.condition
                                      ? {
                                          ...f,
                                          condition: {
                                            ...f.condition,
                                            operator:
                                              e.target.value === "not_equals"
                                                ? "not_equals"
                                                : "equals",
                                          },
                                        }
                                      : f
                                  )
                                )
                              }
                            >
                              <option value="equals">equals (if)</option>
                              <option value="not_equals">not equals (else)</option>
                            </Select>
                            {condSource && condSource.options.length > 0 ? (
                              <Select
                                value={field.condition.value}
                                onChange={(e) =>
                                  setFormFields((prev) =>
                                    prev.map((f, i) =>
                                      i === idx && f.condition
                                        ? {
                                            ...f,
                                            condition: { ...f.condition, value: e.target.value },
                                          }
                                        : f
                                    )
                                  )
                                }
                              >
                                {condSource.options.map((o) => (
                                  <option key={o} value={o}>
                                    {o}
                                  </option>
                                ))}
                              </Select>
                            ) : (
                              <Input
                                placeholder="Target value..."
                                value={field.condition.value}
                                onChange={(e) =>
                                  setFormFields((prev) =>
                                    prev.map((f, i) =>
                                      i === idx && f.condition
                                        ? {
                                            ...f,
                                            condition: { ...f.condition, value: e.target.value },
                                          }
                                        : f
                                    )
                                  )
                                }
                              />
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Multi-Category & Specific Student Target Audience Picker */}
        <div
          className="rounded-2xl border p-3.5 sm:p-4 flex flex-col gap-3"
          style={{ borderColor: errors.audience ? "var(--color-brand-red)" : "var(--line-default)", background: "var(--surface-inset)" }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[13px] font-bold text-[var(--text-strong)]">Target Audience</p>
              <p className="text-[11.5px] text-[var(--text-muted)]">
                Combine any years, domains, roles, and specific students (recipients matching any rule will receive it).
              </p>
            </div>
            <Badge tone="blue" icon="users">
              {matchedCount} recipients
            </Badge>
          </div>

          <div
            className="inline-flex rounded-xl border p-0.5 self-start"
            style={{ borderColor: "var(--line-default)", background: "var(--surface-raised)" }}
          >
            <button
              type="button"
              onClick={() => setTargetAll(true)}
              className={cn(
                "h-8 rounded-[10px] px-3 text-[12px] font-semibold transition-all cursor-pointer",
                targetAll ? "bg-[var(--color-brand-blue)] text-white" : "text-[var(--text-muted)]"
              )}
            >
              Every Student ({everyStudentCount})
            </button>
            <button
              type="button"
              onClick={() => setTargetAll(false)}
              className={cn(
                "h-8 rounded-[10px] px-3 text-[12px] font-semibold transition-all cursor-pointer",
                !targetAll ? "bg-[var(--color-brand-blue)] text-white" : "text-[var(--text-muted)]"
              )}
            >
              Custom Categories &amp; Students
            </button>
          </div>

          {!targetAll ? (
            <div className="flex flex-col gap-3.5 pt-1">
              {/* Years Multi-Select */}
              <div>
                <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--text-faint)]">
                  Years / Batches {selectedYears.length > 0 ? `(${selectedYears.length})` : ""}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {options.years.map((y) => {
                    const active = selectedYears.includes(y);
                    return (
                      <button
                        key={y}
                        type="button"
                        onClick={() => toggleVal(selectedYears, setSelectedYears, y)}
                        className={cn(
                          "rounded-full border px-3 py-1 text-[11.5px] font-semibold transition-colors cursor-pointer",
                          active
                            ? "border-[var(--color-brand-blue)] bg-[var(--color-brand-blue)] text-white"
                            : "border-[var(--line-default)] bg-[var(--surface-raised)] text-[var(--text-muted)] hover:border-[var(--color-brand-blue)]"
                        )}
                      >
                        {shortYear(y)}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Domains Multi-Select */}
              <div>
                <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--text-faint)]">
                  Domains {selectedDomains.length > 0 ? `(${selectedDomains.length})` : ""}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {options.domains.map((d) => {
                    const active = selectedDomains.includes(d);
                    return (
                      <button
                        key={d}
                        type="button"
                        onClick={() => toggleVal(selectedDomains, setSelectedDomains, d)}
                        className={cn(
                          "rounded-full border px-3 py-1 text-[11.5px] font-semibold transition-colors cursor-pointer",
                          active
                            ? "border-[var(--color-brand-blue)] bg-[var(--color-brand-blue)] text-white"
                            : "border-[var(--line-default)] bg-[var(--surface-raised)] text-[var(--text-muted)] hover:border-[var(--color-brand-blue)]"
                        )}
                      >
                        {d}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Roles Multi-Select */}
              <div>
                <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--text-faint)]">
                  Roles {selectedRoles.length > 0 ? `(${selectedRoles.length})` : ""}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {ROLES.map((r) => {
                    const active = selectedRoles.includes(r);
                    return (
                      <button
                        key={r}
                        type="button"
                        onClick={() => toggleVal(selectedRoles, setSelectedRoles, r)}
                        className={cn(
                          "rounded-full border px-3 py-1 text-[11.5px] font-semibold transition-colors cursor-pointer",
                          active
                            ? "border-[var(--color-brand-blue)] bg-[var(--color-brand-blue)] text-white"
                            : "border-[var(--line-default)] bg-[var(--surface-raised)] text-[var(--text-muted)] hover:border-[var(--color-brand-blue)]"
                        )}
                      >
                        {ROLE_LABEL[r as Role] ?? r}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Specific Students Picker */}
              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-faint)]">
                    Specific Students / Members ({selectedUserIds.length} selected)
                  </p>
                  {selectedUserIds.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => setSelectedUserIds([])}
                      className="text-[11px] font-semibold text-[var(--color-brand-blue)] hover:underline cursor-pointer"
                    >
                      Clear students
                    </button>
                  ) : null}
                </div>

                <Input
                  icon="search"
                  placeholder="Search specific student by name, roll no, or domain…"
                  value={studentQuery}
                  onChange={(e) => setStudentQuery(e.target.value)}
                />

                <div
                  className="mt-2 max-h-44 overflow-y-auto rounded-xl border divide-y divide-[var(--line-soft)]"
                  style={{ borderColor: "var(--line-default)", background: "var(--surface-raised)" }}
                >
                  {filteredMembers.length === 0 ? (
                    <p className="p-3 text-[12px] text-[var(--text-faint)]">No matching members found.</p>
                  ) : (
                    filteredMembers.map((m) => {
                      const checked = selectedUserIds.includes(m.id);
                      return (
                        <label
                          key={m.id}
                          className="flex items-center justify-between gap-2 px-3 py-2 text-[12px] hover:bg-[var(--surface-inset)] cursor-pointer"
                        >
                          <span className="flex min-w-0 items-center gap-2.5">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleVal(selectedUserIds, setSelectedUserIds, m.id)}
                              className="h-4 w-4 accent-[var(--color-brand-blue)] rounded"
                            />
                            <span className="truncate font-semibold text-[var(--text-strong)]">
                              {titleCase(m.name)}
                            </span>
                            <span className="truncate text-[11px] text-[var(--text-muted)]">
                              {m.rollNo} · {m.domain || shortYear(m.year)}
                            </span>
                          </span>
                        </label>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          ) : null}

          {errors.audience ? (
            <p className="text-[12px] font-medium text-[var(--color-brand-red)]">{errors.audience}</p>
          ) : null}
        </div>

      </div>
    </Modal>
  );
}

function FollowUpDialog({
  target,
  onClose,
}: {
  target: PublishedRow;
  onClose: () => void;
}) {
  const router = useRouter();
  const toast = useToast();
  const [body, setBody] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (body.trim().length < 2) {
      setError("Write a follow-up message.");
      return;
    }
    setError(null);
    setSaving(true);
    try {
      const res = await fetch("/api/notifications/follow-up", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          notificationId: target.id,
          body: body.trim(),
        }),
      });
      const json = await res.json();
      if (!json.ok) {
        toast.error("Could not post follow-up", json.error);
        return;
      }
      toast.success("Follow-up posted", "Targeted recipients have been notified on this thread.");
      onClose();
      router.refresh();
    } catch {
      toast.error("Network problem");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={() => !saving && onClose()}
      title={`Follow-Up · ${target.title}`}
      description={`Posts an update on this same announcement thread and notifies ${target.audienceSummary}.`}
      size="md"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={submit} loading={saving} icon={saving ? undefined : "bell"}>
            Post Follow-Up
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Field
          label="Follow-up Message"
          htmlFor="fu-body"
          required
          error={error ?? undefined}
          hint={`${body.length}/4000`}
        >
          <AnnouncementRichEditor
            id="fu-body"
            value={body}
            onChange={setBody}
            placeholder="Write a follow-up update for this announcement…"
            invalid={Boolean(error)}
            minHeightClass="min-h-[110px]"
          />
        </Field>
      </div>
    </Modal>
  );
}
