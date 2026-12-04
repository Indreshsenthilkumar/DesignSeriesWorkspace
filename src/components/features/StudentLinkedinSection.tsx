"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { ConfirmDialog } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { REWARD_RULES } from "@/lib/constants";
import type { FeedPostItem } from "@/lib/linkedin-queries";
import { cn } from "@/lib/utils";

import { LinkedinFeedPostCard } from "./LinkedinFeedPostCard";
import { SubmitLinkedinModal } from "./SubmitLinkedinModal";

type WeekInfo = {
  sunday: string;
  saturday: string;
  prevSunday: string;
  nextSunday: string;
  isCurrentWeek: boolean;
  label: string;
};

export function StudentLinkedinSection({
  viewerId,
  viewerIsModerator = false,
  week,
  target,
  weeklyCount,
  weeklyVerifiedCount,
  initialMyPosts,
  initialOthersPosts,
}: {
  viewerId: string;
  viewerIsModerator?: boolean;
  week: WeekInfo;
  target: number;
  weeklyCount: number;
  weeklyVerifiedCount: number;
  initialMyPosts: FeedPostItem[];
  initialOthersPosts: FeedPostItem[];
}) {
  const router = useRouter();
  const toast = useToast();

  const [tab, setTab] = useState<"FEED" | "MINE">(initialOthersPosts.length > 0 ? "FEED" : "MINE");
  const [weekOnlyFeed, setWeekOnlyFeed] = useState(false);
  const [query, setQuery] = useState("");
  const [myPosts, setMyPosts] = useState<FeedPostItem[]>(initialMyPosts);
  const [othersPosts, setOthersPosts] = useState<FeedPostItem[]>(initialOthersPosts);

  useEffect(() => {
    setMyPosts(initialMyPosts);
  }, [initialMyPosts]);

  useEffect(() => {
    setOthersPosts(initialOthersPosts);
  }, [initialOthersPosts]);
  const [modalOpen, setModalOpen] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [busyDelete, setBusyDelete] = useState(false);

  const progressPct = Math.min(100, Math.round((weeklyCount / target) * 100));
  const targetMet = weeklyCount >= target;
  const remaining = Math.max(0, target - weeklyCount);

  const myVerifiedCount = myPosts.filter((p) => p.verified).length;
  const myFlaggedCount = myPosts.filter((p) => !p.verified && p.reviewStatus === "FLAGGED").length;
  const myPendingCount = myPosts.length - myVerifiedCount - myFlaggedCount;
  const pointsEarned = myVerifiedCount * REWARD_RULES.linkedinVerified;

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
      toast.success("Post submission removed");
      setMyPosts((prev) => prev.filter((p) => p.id !== deletingId));
      setDeletingId(null);
      router.refresh();
    } catch {
      toast.error("Network issue", "Failed to remove post submission.");
    } finally {
      setBusyDelete(false);
    }
  };

  return (
    <div id="linkedin-tracker" className="flex flex-col gap-4 sm:gap-5 scroll-mt-20">
      {/* 1. Weekly Target Dashboard Card (Sun -> Sat) */}
      <Card thread>
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="blue" icon="calendar">
                {week.label}
              </Badge>
              {week.isCurrentWeek ? <Badge tone="green">Current Week (Sun–Sat)</Badge> : null}
              <Badge tone={targetMet ? "green" : "amber"} icon={targetMet ? "check-circle" : "target"}>
                {targetMet ? `Target Met (${weeklyCount}/${target})` : `${remaining} more needed`}
              </Badge>
            </div>

            <div className="mt-3 flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-[17px] font-bold text-[var(--text-strong)]">
                Weekly Target: <span className="tabular-nums">{weeklyCount}</span> / {target} posts
              </h2>
              <span className="text-[12px] font-medium text-[var(--text-muted)] tabular-nums">
                {weeklyVerifiedCount} verified this week · {pointsEarned} total pts earned
              </span>
            </div>

            <div
              className="mt-2 h-2.5 w-full overflow-hidden rounded-full"
              style={{ background: "var(--surface-sunken)" }}
            >
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${progressPct}%`,
                  background: targetMet ? "var(--color-brand-green)" : "var(--color-brand-blue)",
                }}
              />
            </div>

            <p className="mt-1.5 text-[11.5px] text-[var(--text-muted)]">
              Every cohort week runs Sunday to Saturday. Submit {target} embedded posts per week to stay on track.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div
              className="inline-flex items-center rounded-full border p-0.5"
              style={{ borderColor: "var(--line-default)", background: "var(--surface-inset)" }}
            >
              <button
                type="button"
                onClick={() => navigateWeek(week.prevSunday)}
                className="grid h-8 w-8 place-items-center rounded-full hover:bg-[var(--surface-raised)] transition-colors cursor-pointer"
                title="Previous week"
                aria-label="Previous week"
              >
                <Icon name="chevron-left" className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => router.push("/linkedin")}
                disabled={week.isCurrentWeek}
                className="px-2.5 text-[12px] font-semibold text-[var(--text-strong)] disabled:opacity-50 cursor-pointer"
              >
                This Week
              </button>
              <button
                type="button"
                onClick={() => navigateWeek(week.nextSunday)}
                disabled={week.isCurrentWeek}
                className="grid h-8 w-8 place-items-center rounded-full hover:bg-[var(--surface-raised)] disabled:opacity-40 transition-colors cursor-pointer"
                title="Next week"
                aria-label="Next week"
              >
                <Icon name="chevron-right" className="h-4 w-4" />
              </button>
            </div>

            <Button size="md" icon="plus" onClick={() => setModalOpen(true)}>
              Submit Embedded Post
            </Button>
          </div>
        </div>
      </Card>

      {/* 2. Tabs + Search/Week Filter Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div
          className="inline-flex rounded-2xl border p-1 self-start"
          style={{ borderColor: "var(--line-default)", background: "var(--surface-raised)" }}
        >
          <button
            type="button"
            onClick={() => setTab("FEED")}
            className={cn(
              "inline-flex items-center gap-2 rounded-xl px-4 py-2 text-[13px] font-semibold transition-all cursor-pointer",
              tab === "FEED"
                ? "bg-[var(--color-brand-blue)] text-white shadow-xs"
                : "text-[var(--text-muted)] hover:text-[var(--text-strong)]"
            )}
          >
            <Icon name="users" className="h-4 w-4" />
            Others&apos; Posts ({othersPosts.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("MINE")}
            className={cn(
              "inline-flex items-center gap-2 rounded-xl px-4 py-2 text-[13px] font-semibold transition-all cursor-pointer",
              tab === "MINE"
                ? "bg-[var(--color-brand-blue)] text-white shadow-xs"
                : "text-[var(--text-muted)] hover:text-[var(--text-strong)]"
            )}
          >
            <Icon name="user" className="h-4 w-4" />
            Your Posts ({myPosts.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 flex-1 sm:justify-end">
          <div className="min-w-[200px] flex-1 sm:max-w-xs">
            <Input
              icon="search"
              placeholder={tab === "FEED" ? "Search peers, roll no, or caption…" : "Search your posts or remarks…"}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <button
            type="button"
            onClick={() => setWeekOnlyFeed((v) => !v)}
            className={cn(
              "inline-flex h-10 items-center gap-1.5 rounded-full border px-3.5 text-[12px] font-semibold transition-colors cursor-pointer shrink-0",
              weekOnlyFeed
                ? "border-[var(--color-brand-blue)] bg-[var(--color-brand-blue-050)] text-[var(--color-brand-blue)] dark:bg-blue-950/35"
                : "border-[var(--line-default)] bg-[var(--surface-raised)] text-[var(--text-muted)] hover:text-[var(--text-strong)]"
            )}
          >
            <Icon name="filter" className="h-3.5 w-3.5" />
            {weekOnlyFeed ? "Selected Week" : "All Weeks"}
          </button>
        </div>
      </div>

      {/* 3. Tab Content */}
      {tab === "FEED" ? (
        filteredFeed.length === 0 ? (
          <EmptyState
            tone="blue"
            icon="linkedin"
            title={othersPosts.length === 0 ? "No peer posts in the feed yet" : "No posts match your filter"}
            description={
              othersPosts.length === 0
                ? "When classmates submit embedded posts, they will appear here so everyone can view, react, and comment."
                : "Try switching to All Weeks or clearing your search query."
            }
          />
        ) : (
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
            {filteredFeed.map((post) => (
              <LinkedinFeedPostCard
                key={post.id}
                post={post}
                viewerId={viewerId}
                viewerIsModerator={viewerIsModerator}
              />
            ))}
          </div>
        )
      ) : (
        <div className="flex flex-col gap-4">
          {/* Detailed Summary Strip for Your Posts */}
          <div
            className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 rounded-2xl border p-3.5"
            style={{ borderColor: "var(--line-soft)", background: "var(--surface-raised)" }}
          >
            <div>
              <p className="text-[18px] font-bold tabular-nums text-[var(--text-strong)]">{myPosts.length}</p>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-faint)]">Total Submitted</p>
            </div>
            <div>
              <p className="text-[18px] font-bold tabular-nums text-[var(--color-brand-green)]">{myVerifiedCount}</p>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-faint)]">
                Signed Off (+{pointsEarned} pts)
              </p>
            </div>
            <div>
              <p className="text-[18px] font-bold tabular-nums text-[var(--color-brand-amber-600)]">{myPendingCount}</p>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-faint)]">Pending Review</p>
            </div>
            <div>
              <p className="text-[18px] font-bold tabular-nums text-[var(--color-brand-red)]">{myFlaggedCount}</p>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-faint)]">Flagged</p>
            </div>
          </div>

          {filteredMine.length === 0 ? (
            <EmptyState
              tone="blue"
              icon="linkedin"
              title={myPosts.length === 0 ? "You haven't submitted any posts yet" : "No matching submissions"}
              description="Copy the Embed URL (or <iframe> snippet) from your LinkedIn post and submit it to hit your 2/week target and earn reward points."
              action={
                myPosts.length === 0 ? (
                  <Button size="sm" icon="plus" onClick={() => setModalOpen(true)}>
                    Submit your first post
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
                  onDeletePost={(id) => setDeletingId(id)}
                />
              ))}
            </div>
          )}
        </div>
      )}

      <SubmitLinkedinModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onSuccess={() => {
          setTab("MINE");
          router.refresh();
        }}
      />

      <ConfirmDialog
        open={Boolean(deletingId)}
        onClose={() => setDeletingId(null)}
        onConfirm={confirmDelete}
        title="Withdraw Post Submission?"
        message="Are you sure you want to withdraw this submission? Comments and reactions on it will also be removed."
        confirmLabel="Withdraw"
        destructive
        loading={busyDelete}
      />
    </div>
  );
}
