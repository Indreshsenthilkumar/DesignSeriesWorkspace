"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { ConfirmDialog } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { formatDay } from "@/lib/dates";
import type {
  DemographicsBucket,
  FeedPostItem,
  OwnerLinkedinAnalytics,
} from "@/lib/linkedin-queries";
import { cn } from "@/lib/utils";

import type {
  StudentOwnPostPeerSummary,
  StudentPeerAssignmentItem,
} from "@/lib/linkedin-peer";

import { LinkedinFeedPostCard } from "./LinkedinFeedPostCard";
import { LinkedinPeerEvalTab } from "./LinkedinPeerEvalTab";
import { SubmitLinkedinModal } from "./SubmitLinkedinModal";

type WeekInfo = {
  sunday: string;
  saturday: string;
  prevSunday: string;
  nextSunday: string;
  isCurrentWeek: boolean;
  label: string;
};

function DemographicList({
  title,
  buckets,
}: {
  title: string;
  buckets: DemographicsBucket[];
}) {
  return (
    <div className="flex flex-col gap-2.5">
      <h4 className="text-[12px] font-medium text-[var(--text-muted)]">{title}</h4>
      {buckets.length === 0 ? (
        <p className="text-[12px] text-[var(--text-faint)]">No activity yet</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {buckets.map((b) => (
            <li key={b.label} className="flex flex-col gap-1">
              <div className="flex items-center justify-between gap-2 text-[12px]">
                <span className="truncate font-medium text-[var(--text-strong)]">{b.label}</span>
                <span className="shrink-0 tabular-nums text-[var(--text-muted)]">
                  {b.views > 0 ? `${b.views} views` : `${b.engagements} interactions`} · {b.pct}%
                </span>
              </div>
              <div
                className="h-1.5 w-full overflow-hidden rounded-full"
                style={{ background: "var(--surface-inset)" }}
              >
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{ width: `${Math.max(4, b.pct)}%`, background: "#1a73e8" }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function StudentLinkedinSection({
  viewerId,
  viewerIsModerator = false,
  week,
  target,
  weeklyCount,
  weeklyVerifiedCount: _weeklyVerifiedCount,
  initialMyPosts,
  initialOthersPosts,
  initialHasMoreOthers = false,
  analytics,
  peerEvaluation,
}: {
  viewerId: string;
  viewerIsModerator?: boolean;
  week: WeekInfo;
  target: number;
  weeklyCount: number;
  weeklyVerifiedCount: number;
  initialMyPosts: FeedPostItem[];
  initialOthersPosts: FeedPostItem[];
  initialHasMoreOthers?: boolean;
  analytics: OwnerLinkedinAnalytics;
  peerEvaluation?: {
    enabled: boolean;
    assignments: StudentPeerAssignmentItem[];
    myPostSummaries: StudentOwnPostPeerSummary[];
    pendingCount: number;
  };
}) {
  void _weeklyVerifiedCount;
  const router = useRouter();
  const toast = useToast();

  const [tab, setTab] = useState<"FEED" | "MINE" | "PEER">(
    initialOthersPosts.length > 0 ? "FEED" : "MINE"
  );
  const [pendingPeerCount, setPendingPeerCount] = useState(peerEvaluation?.pendingCount ?? 0);
  const [weekOnlyFeed, setWeekOnlyFeed] = useState(false);
  const [query, setQuery] = useState("");
  const [myPosts, setMyPosts] = useState<FeedPostItem[]>(initialMyPosts);
  const [othersPosts, setOthersPosts] = useState<FeedPostItem[]>(initialOthersPosts);
  const [hasMoreOthers, setHasMoreOthers] = useState(initialHasMoreOthers);
  const [loadingMoreOthers, setLoadingMoreOthers] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingPost, setEditingPost] = useState<FeedPostItem | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [busyDelete, setBusyDelete] = useState(false);
  const [markingAllSeen, setMarkingAllSeen] = useState(false);

  const recordedViewIdsRef = useRef<Set<string>>(new Set());
  const pendingViewQueueRef = useRef<Set<string>>(new Set());
  const flushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setMyPosts(initialMyPosts);
  }, [initialMyPosts]);

  useEffect(() => {
    setOthersPosts(initialOthersPosts);
    setHasMoreOthers(initialHasMoreOthers);
  }, [initialOthersPosts, initialHasMoreOthers]);

  const loadMorePeerPosts = async () => {
    if (loadingMoreOthers || !hasMoreOthers) return;
    setLoadingMoreOthers(true);
    try {
      const res = await fetch(
        `/api/linkedin?feed=1&skip=${othersPosts.length}&take=40&week=${encodeURIComponent(week.sunday)}`,
        { cache: "no-store" }
      );
      const json = await res.json();
      if (json.ok && json.data) {
        const nextItems = (json.data.items ?? []) as FeedPostItem[];
        setOthersPosts((prev) => {
          const seen = new Set(prev.map((p) => p.id));
          return [...prev, ...nextItems.filter((p) => !seen.has(p.id))];
        });
        setHasMoreOthers(Boolean(json.data.hasMore));
      }
    } catch {
      toast.error("Could not load older posts");
    } finally {
      setLoadingMoreOthers(false);
    }
  };

  const flushViews = useCallback(async () => {
    const ids = Array.from(pendingViewQueueRef.current);
    pendingViewQueueRef.current.clear();
    if (ids.length === 0) return;

    try {
      await fetch("/api/linkedin/interact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "VIEW", postIds: ids }),
      });
    } catch {
      // Ignore background view sync error cleanly
    }
  }, []);

  const unseenIds = useMemo(
    () => othersPosts.filter((p) => !p.seenByMe).map((p) => p.id),
    [othersPosts]
  );

  // Record unseen peer posts as seen after the user views them in the feed
  useEffect(() => {
    if (tab !== "FEED" || unseenIds.length === 0 || typeof IntersectionObserver === "undefined") {
      return;
    }

    const unseenSet = new Set(unseenIds);
    const observer = new IntersectionObserver(
      (entries) => {
        let added = false;
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const postId = (entry.target as HTMLElement).dataset.postId;
          if (!postId || !unseenSet.has(postId) || recordedViewIdsRef.current.has(postId)) {
            continue;
          }
          recordedViewIdsRef.current.add(postId);
          pendingViewQueueRef.current.add(postId);
          added = true;
        }
        if (added) {
          if (flushTimerRef.current) clearTimeout(flushTimerRef.current);
          flushTimerRef.current = setTimeout(() => {
            void flushViews();
          }, 750);
        }
      },
      { threshold: 0.35 }
    );

    const nodes = document.querySelectorAll<HTMLElement>("[data-post-id]");
    nodes.forEach((node) => observer.observe(node));

    return () => {
      observer.disconnect();
      if (flushTimerRef.current) clearTimeout(flushTimerRef.current);
    };
  }, [tab, unseenIds, flushViews]);

  const markAllSeenNow = async () => {
    if (unseenIds.length === 0 || markingAllSeen) return;
    setMarkingAllSeen(true);
    try {
      await fetch("/api/linkedin/interact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "VIEW", postIds: unseenIds }),
      });
      unseenIds.forEach((id) => recordedViewIdsRef.current.add(id));
      setOthersPosts((prev) =>
        prev
          .map((p) => ({ ...p, seenByMe: true }))
          .sort((a, b) => b.postedOn.localeCompare(a.postedOn) || b.createdAt.localeCompare(a.createdAt))
      );
      toast.success("All caught up");
    } catch {
      toast.error("Could not update feed status");
    } finally {
      setMarkingAllSeen(false);
    }
  };

  const progressPct = Math.min(100, Math.round((weeklyCount / target) * 100));
  const targetMet = weeklyCount >= target;

  const filteredFeed = useMemo(() => {
    const q = query.trim().toLowerCase();
    return othersPosts.filter((post) => {
      if (weekOnlyFeed && (post.postedOn < week.sunday || post.postedOn > week.saturday)) {
        return false;
      }
      if (!q) return true;
      return `${post.author.name} ${post.author.rollNo} ${post.author.domain} ${post.caption} ${post.url}`
        .toLowerCase()
        .includes(q);
    });
  }, [othersPosts, weekOnlyFeed, week.sunday, week.saturday, query]);

  const newFeedPosts = useMemo(() => filteredFeed.filter((p) => !p.seenByMe), [filteredFeed]);
  const seenFeedPosts = useMemo(() => filteredFeed.filter((p) => p.seenByMe), [filteredFeed]);

  const filteredMine = useMemo(() => {
    const q = query.trim().toLowerCase();
    return myPosts.filter((post) => {
      if (weekOnlyFeed && (post.postedOn < week.sunday || post.postedOn > week.saturday)) {
        return false;
      }
      if (!q) return true;
      return `${post.caption} ${post.url} ${post.adminRemark}`.toLowerCase().includes(q);
    });
  }, [myPosts, weekOnlyFeed, week.sunday, week.saturday, query]);

  const navigateWeek = (weekStart: string) => {
    router.push(`/linkedin?week=${encodeURIComponent(weekStart)}`);
  };

  const confirmDelete = async () => {
    if (!deletingId) return;
    setBusyDelete(true);
    try {
      const response = await fetch("/api/linkedin", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: deletingId }),
      });
      const payload = await response.json();
      if (!payload.ok) {
        toast.error("Could not delete", payload.error);
        return;
      }
      toast.success("Post removed");
      setMyPosts((prev) => prev.filter((p) => p.id !== deletingId));
      setDeletingId(null);
      router.refresh();
    } catch {
      toast.error("Network issue", "Failed to remove post submission.");
    } finally {
      setBusyDelete(false);
    }
  };

  const totalInteractions = analytics.totalReactions + analytics.totalComments;
  const flaggedPosts = useMemo(
    () => myPosts.filter((p) => !p.verified && p.reviewStatus === "FLAGGED"),
    [myPosts]
  );

  return (
    <div id="linkedin-tracker" className="flex flex-col gap-5 scroll-mt-20">
      {/* 1. Clean Google-style Weekly Target Header Strip */}
      <section className="rounded-2xl border border-[var(--line-default)] bg-[var(--surface-raised)] p-4 sm:px-5 sm:py-4">
        <div className="flex flex-col gap-3.5 md:flex-row md:items-center md:justify-between">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="text-[12px] font-medium text-[var(--text-muted)]">
                Weekly target · {week.label}
              </span>
              <span className="text-[15px] font-semibold text-[var(--text-strong)] tabular-nums">
                {weeklyCount} / {target}
              </span>
              {targetMet ? (
                <span className="text-[12px] font-medium text-[#1e8e3e] dark:text-emerald-400">
                  Target met
                </span>
              ) : null}
            </div>
            <div
              className="mt-2 h-1.5 w-full max-w-md overflow-hidden rounded-full"
              style={{ background: "var(--surface-inset)" }}
            >
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${progressPct}%`,
                  background: targetMet ? "#1e8e3e" : "#1a73e8",
                }}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div
              className="inline-flex h-9 items-center rounded-full border px-1"
              style={{ borderColor: "var(--line-default)", background: "var(--surface-raised)" }}
            >
              <button
                type="button"
                onClick={() => navigateWeek(week.prevSunday)}
                className="grid h-7 w-7 place-items-center rounded-full hover:bg-[var(--surface-inset)] transition-colors cursor-pointer"
                title="Previous week"
                aria-label="Previous week"
              >
                <Icon name="chevron-left" className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => router.push("/linkedin")}
                disabled={week.isCurrentWeek}
                className="px-2.5 text-[12px] font-medium text-[var(--text-strong)] disabled:opacity-50 cursor-pointer"
              >
                This week
              </button>
              <button
                type="button"
                onClick={() => navigateWeek(week.nextSunday)}
                disabled={week.isCurrentWeek}
                className="grid h-7 w-7 place-items-center rounded-full hover:bg-[var(--surface-inset)] disabled:opacity-40 transition-colors cursor-pointer"
                title="Next week"
                aria-label="Next week"
              >
                <Icon name="chevron-right" className="h-4 w-4" />
              </button>
            </div>

            <Button size="sm" icon="plus" onClick={() => setModalOpen(true)}>
              Submit post
            </Button>
          </div>
        </div>
      </section>

      {/* Flagged for Revision Notification Card */}
      {flaggedPosts.length > 0 ? (
        <section
          aria-label="Flagged LinkedIn submissions"
          className="overflow-hidden rounded-2xl border border-rose-300 bg-rose-50/85 p-4 sm:px-5 sm:py-4 dark:border-rose-900/60 dark:bg-rose-950/30 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <div className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-rose-500/15 text-rose-600 dark:text-rose-400">
                <Icon name="alert" className="h-4.5 w-4.5" />
              </div>
              <div className="min-w-0">
                <h2 className="text-[14px] font-bold text-rose-900 dark:text-rose-200">
                  Flagged for Revision ({flaggedPosts.length})
                </h2>
                <p className="text-[12px] text-rose-800/85 dark:text-rose-300/85">
                  A mentor flagged {flaggedPosts.length === 1 ? "a post" : "posts"} below. Edit your link or caption and resubmit for verification.
                </p>
              </div>
            </div>
            <Badge tone="red" dot className="shrink-0">
              Action required
            </Badge>
          </div>

          <div className="grid grid-cols-1 gap-2.5 min-w-0">
            {flaggedPosts.map((fp) => (
              <div
                key={fp.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 min-w-0 max-w-full overflow-hidden rounded-xl border border-rose-200/80 bg-[var(--surface-raised)] p-3.5 dark:border-rose-900/50"
              >
                <div className="min-w-0 flex-1 overflow-hidden space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[12.5px] font-bold text-[var(--text-strong)]">
                      Post from {formatDay(fp.postedOn, "medium")}
                    </span>
                    <Badge tone="red">Needs revision</Badge>
                  </div>
                  <p className="text-[12px] text-[var(--text-default)] whitespace-pre-wrap break-words">
                    {fp.adminRemark?.trim()
                      ? `Mentor remark: ${fp.adminRemark}`
                      : "Please review your post link/caption and resubmit."}
                  </p>
                  <p
                    className="truncate text-[11px] text-[var(--text-faint)] max-w-full"
                    title={fp.url}
                  >
                    {fp.url}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="primary"
                  icon="edit"
                  onClick={() => setEditingPost(fp)}
                  className="w-full sm:w-auto shrink-0 rounded-full"
                >
                  Edit &amp; Resubmit
                </Button>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* 2. Material Navigation Tabs & Search Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[var(--line-soft)] pb-3">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setTab("FEED")}
            className={cn(
              "inline-flex h-9 items-center gap-2 rounded-full px-4 text-[13px] font-medium transition-colors cursor-pointer",
              tab === "FEED"
                ? "bg-[#e8f0fe] text-[#1a73e8] dark:bg-blue-950/50 dark:text-blue-300"
                : "text-[var(--text-muted)] hover:bg-[var(--surface-inset)] hover:text-[var(--text-strong)]"
            )}
          >
            Others&apos; posts
            {unseenIds.length > 0 ? (
              <span className="rounded-full bg-[#1a73e8] px-1.5 py-0.2 text-[10.5px] font-semibold text-white tabular-nums">
                {unseenIds.length} new
              </span>
            ) : (
              <span className="text-[11.5px] opacity-70 tabular-nums">({othersPosts.length})</span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setTab("MINE")}
            className={cn(
              "inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-[13px] font-medium transition-colors cursor-pointer",
              tab === "MINE"
                ? "bg-[#e8f0fe] text-[#1a73e8] dark:bg-blue-950/50 dark:text-blue-300"
                : "text-[var(--text-muted)] hover:bg-[var(--surface-inset)] hover:text-[var(--text-strong)]"
            )}
          >
            Your posts
            <span className="text-[11.5px] opacity-70 tabular-nums">({myPosts.length})</span>
            {flaggedPosts.length > 0 ? (
              <span className="rounded-full bg-rose-600 px-1.5 py-0.2 text-[10.5px] font-bold text-white tabular-nums">
                {flaggedPosts.length} flagged
              </span>
            ) : null}
          </button>

          <button
            type="button"
            onClick={() => setTab("PEER")}
            className={cn(
              "inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-[13px] font-medium transition-colors cursor-pointer",
              tab === "PEER"
                ? "bg-[#e8f0fe] text-[#1a73e8] dark:bg-blue-950/50 dark:text-blue-300"
                : "text-[var(--text-muted)] hover:bg-[var(--surface-inset)] hover:text-[var(--text-strong)]"
            )}
          >
            Peer Evaluation
            {pendingPeerCount > 0 ? (
              <span className="rounded-full bg-[#f9ab00] px-1.5 py-0.2 text-[10.5px] font-bold text-white tabular-nums">
                {pendingPeerCount} due
              </span>
            ) : peerEvaluation && peerEvaluation.assignments.length > 0 ? (
              <span className="text-[11.5px] opacity-70 tabular-nums">
                ({peerEvaluation.assignments.length})
              </span>
            ) : null}
          </button>
        </div>

        {tab !== "PEER" && (
          <div className="flex flex-wrap items-center gap-2 sm:justify-end">
          <div className="min-w-[180px] flex-1 sm:w-56 sm:flex-initial">
            <Input
              icon="search"
              placeholder={tab === "FEED" ? "Search feed" : "Search your posts"}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>

          <button
            type="button"
            onClick={() => setWeekOnlyFeed((v) => !v)}
            className={cn(
              "inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-[12px] font-medium transition-colors cursor-pointer shrink-0",
              weekOnlyFeed
                ? "border-[#1a73e8] bg-[#e8f0fe] text-[#1a73e8] dark:border-blue-500/60 dark:bg-blue-950/40 dark:text-blue-300"
                : "border-[var(--line-default)] bg-[var(--surface-raised)] text-[var(--text-muted)] hover:text-[var(--text-strong)]"
            )}
          >
            <Icon name="filter" className="h-3.5 w-3.5" />
            {weekOnlyFeed ? "This week" : "All weeks"}
          </button>

          {tab === "FEED" && unseenIds.length > 0 ? (
            <button
              type="button"
              onClick={markAllSeenNow}
              disabled={markingAllSeen}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--line-default)] bg-[var(--surface-raised)] px-3 text-[12px] font-medium text-[var(--text-muted)] hover:text-[var(--text-strong)] transition-colors cursor-pointer shrink-0"
            >
              <Icon name="check" className="h-3.5 w-3.5" />
              Mark seen
            </button>
          ) : null}
          </div>
        )}
      </div>

      {/* 3. Tab Content */}
      {tab === "PEER" ? (
        <LinkedinPeerEvalTab
          initialAssignments={peerEvaluation?.assignments ?? []}
          initialMyPostSummaries={peerEvaluation?.myPostSummaries ?? []}
          onPendingCountChange={setPendingPeerCount}
        />
      ) : tab === "FEED" ? (
        filteredFeed.length === 0 ? (
          <EmptyState
            tone="blue"
            icon="linkedin"
            title={othersPosts.length === 0 ? "No posts in the feed yet" : "No matching posts"}
            description={
              othersPosts.length === 0
                ? "Peer submissions will appear here."
                : "Try clearing the search box or switching to All weeks."
            }
          />
        ) : (
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
            {newFeedPosts.map((post) => (
              <LinkedinFeedPostCard
                key={post.id}
                post={post}
                viewerId={viewerId}
                viewerIsModerator={viewerIsModerator}
              />
            ))}

            {newFeedPosts.length > 0 && seenFeedPosts.length > 0 ? (
              <div className="flex items-center gap-3 py-1">
                <div className="h-px flex-1 bg-[var(--line-soft)]" />
                <span className="text-[11.5px] font-medium text-[var(--text-faint)]">
                  Seen earlier
                </span>
                <div className="h-px flex-1 bg-[var(--line-soft)]" />
              </div>
            ) : null}

            {seenFeedPosts.map((post) => (
              <LinkedinFeedPostCard
                key={post.id}
                post={post}
                viewerId={viewerId}
                viewerIsModerator={viewerIsModerator}
              />
            ))}

            {hasMoreOthers ? (
              <div className="flex justify-center pt-1">
                <Button
                  size="sm"
                  variant="secondary"
                  loading={loadingMoreOthers}
                  onClick={loadMorePeerPosts}
                >
                  Load older posts
                </Button>
              </div>
            ) : null}
          </div>
        )
      ) : (
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-5">
          {/* Audience & Engagement Demographics Analytics */}
          <section className="rounded-2xl border border-[var(--line-default)] bg-[var(--surface-raised)] p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-[var(--line-soft)]">
              <div className="flex items-center gap-2">
                <Icon name="chart" className="h-4 w-4 text-[#1a73e8]" />
                <h3 className="text-[14px] font-semibold text-[var(--text-strong)]">
                  Audience &amp; Engagement Analytics
                </h3>
              </div>
              <span className="text-[12px] text-[var(--text-faint)] tabular-nums">
                Across {analytics.totalPosts} {analytics.totalPosts === 1 ? "post" : "posts"}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-4 border-b border-[var(--line-soft)]">
              <div>
                <p className="text-[11.5px] text-[var(--text-muted)]">Views</p>
                <p className="mt-1 text-[22px] font-semibold text-[var(--text-strong)] tabular-nums">
                  {analytics.totalViews}
                </p>
                <p className="text-[11px] text-[var(--text-faint)] tabular-nums">
                  {analytics.uniqueViewers} unique {analytics.uniqueViewers === 1 ? "viewer" : "viewers"}
                </p>
              </div>
              <div>
                <p className="text-[11.5px] text-[var(--text-muted)]">Interactions</p>
                <p className="mt-1 text-[22px] font-semibold text-[var(--text-strong)] tabular-nums">
                  {totalInteractions}
                </p>
                <p className="text-[11px] text-[var(--text-faint)] tabular-nums">
                  {analytics.totalReactions} {analytics.totalReactions === 1 ? "reaction" : "reactions"} ·{" "}
                  {analytics.totalComments} {analytics.totalComments === 1 ? "comment" : "comments"}
                </p>
              </div>
              <div>
                <p className="text-[11.5px] text-[var(--text-muted)]">Engagement rate</p>
                <p className="mt-1 text-[22px] font-semibold text-[#1a73e8] tabular-nums">
                  {analytics.engagementRate}%
                </p>
                <p className="text-[11px] text-[var(--text-faint)]">Interactions / views</p>
              </div>
              <div>
                <p className="text-[11.5px] text-[var(--text-muted)]">This week</p>
                <p className="mt-1 text-[22px] font-semibold text-[var(--text-strong)] tabular-nums">
                  {weeklyCount} / {target}
                </p>
                <p className="text-[11px] text-[var(--text-faint)]">{week.label}</p>
              </div>
            </div>

            <div className="grid gap-5 pt-4 sm:grid-cols-3">
              <DemographicList title="Audience by domain" buckets={analytics.byDomain} />
              <DemographicList title="Audience by batch" buckets={analytics.byYear} />
              <DemographicList title="Audience by role" buckets={analytics.byRole} />
            </div>
          </section>

          {/* Owner Posts List */}
          {filteredMine.length === 0 ? (
            <EmptyState
              tone="blue"
              icon="linkedin"
              title={myPosts.length === 0 ? "No posts submitted yet" : "No matching posts"}
              description={
                myPosts.length === 0
                  ? "Submit an embed URL to share your work with the cohort."
                  : "Try clearing your search filter."
              }
              action={
                myPosts.length === 0 ? (
                  <Button size="sm" icon="plus" onClick={() => setModalOpen(true)}>
                    Submit post
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
              {filteredMine.map((post) => (
                <LinkedinFeedPostCard
                  key={post.id}
                  post={post}
                  viewerId={viewerId}
                  viewerIsModerator={viewerIsModerator}
                  detailedOwnerView
                  onEditPost={(p) => setEditingPost(p)}
                  onDeletePost={(id) => setDeletingId(id)}
                />
              ))}
            </div>
          )}
        </div>
      )}

      <SubmitLinkedinModal
        open={modalOpen || Boolean(editingPost)}
        editingPost={editingPost}
        onClose={() => {
          setModalOpen(false);
          setEditingPost(null);
        }}
        onSuccess={(saved) => {
          if (editingPost) {
            setMyPosts((prev) =>
              prev.map((p) =>
                p.id === saved.id
                  ? {
                      ...p,
                      url: saved.url,
                      embedUrl: saved.embedUrl || p.embedUrl,
                      caption: saved.caption ?? "",
                      postedOn: saved.postedOn,
                      reviewStatus: "PENDING",
                      verified: false,
                      adminRemark: "",
                      reviewerName: null,
                      reviewedAt: null,
                    }
                  : p
              )
            );
          }
          setEditingPost(null);
          setTab("MINE");
          router.refresh();
        }}
      />

      <ConfirmDialog
        open={Boolean(deletingId)}
        onClose={() => setDeletingId(null)}
        onConfirm={confirmDelete}
        title="Withdraw submission?"
        message="This will remove the post, its views, reactions, and comments from the feed."
        confirmLabel="Withdraw"
        destructive
        loading={busyDelete}
      />
    </div>
  );
}
