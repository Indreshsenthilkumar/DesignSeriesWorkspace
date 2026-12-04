"use client";

import { useState } from "react";

import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { useToast } from "@/components/ui/Toast";
import { REWARD_RULES, ROLE_LABEL, type Role } from "@/lib/constants";
import { formatDay, relativeTime } from "@/lib/dates";
import { REACTION_TYPES, WEEKLY_LINKEDIN_TARGET, type ReactionType } from "@/lib/linkedin";
import type { FeedCommentItem, FeedPostItem } from "@/lib/linkedin-queries";
import { cn, shortYear, titleCase } from "@/lib/utils";

import { LinkedinEmbedFrame } from "./LinkedinEmbedFrame";

function formatExactTimestamp(iso: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(iso));
}

export function LinkedinFeedPostCard({
  post,
  viewerId,
  viewerIsModerator = false,
  detailedOwnerView = false,
  onDeletePost,
  onPostMutated,
}: {
  post: FeedPostItem;
  viewerId: string;
  viewerIsModerator?: boolean;
  detailedOwnerView?: boolean;
  onDeletePost?: (postId: string) => void;
  onPostMutated?: (updated: FeedPostItem) => void;
}) {
  const toast = useToast();

  const [reactions, setReactions] = useState(post.reactions);
  const [comments, setComments] = useState<FeedCommentItem[]>(post.comments);
  const [commentsOpen, setCommentsOpen] = useState(post.comments.length > 0 && !detailedOwnerView);
  const [commentText, setCommentText] = useState("");
  const [reactBusy, setReactBusy] = useState(false);
  const [commentBusy, setCommentBusy] = useState(false);
  const [deletingCommentId, setDeletingCommentId] = useState<string | null>(null);

  const status = post.verified ? "APPROVED" : post.reviewStatus || "PENDING";
  const statusBadge =
    status === "APPROVED"
      ? { tone: "green" as const, icon: "check-circle" as const, label: `Signed off · +${REWARD_RULES.linkedinVerified} pts` }
      : status === "FLAGGED"
        ? { tone: "red" as const, icon: "alert" as const, label: "Flagged for revision" }
        : { tone: "amber" as const, icon: "clock" as const, label: "Pending review" };

  const handleReact = async (type: ReactionType) => {
    if (reactBusy) return;
    const prev = reactions;
    const nextByType = { ...reactions.byType };
    let nextTotal = reactions.total;
    let nextMy: string | null = type;

    if (reactions.myReaction === type) {
      nextMy = null;
      nextTotal = Math.max(0, nextTotal - 1);
      nextByType[type] = Math.max(0, (nextByType[type] ?? 0) - 1);
    } else {
      if (reactions.myReaction) {
        nextByType[reactions.myReaction] = Math.max(0, (nextByType[reactions.myReaction] ?? 0) - 1);
      } else {
        nextTotal += 1;
      }
      nextByType[type] = (nextByType[type] ?? 0) + 1;
    }

    setReactions({ total: nextTotal, byType: nextByType, myReaction: nextMy });
    setReactBusy(true);
    try {
      const res = await fetch("/api/linkedin/interact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "REACT", postId: post.id, type }),
      });
      const payload = await res.json();
      if (!payload.ok) {
        setReactions(prev);
        toast.error("Could not update reaction", payload.error);
        return;
      }
      const nextReactions = {
        total: payload.data.total,
        byType: payload.data.byType,
        myReaction: payload.data.myReaction,
      };
      setReactions(nextReactions);
      onPostMutated?.({ ...post, reactions: nextReactions, comments });
    } catch {
      setReactions(prev);
      toast.error("Network problem", "Failed to save reaction.");
    } finally {
      setReactBusy(false);
    }
  };

  const submitComment = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = commentText.trim();
    if (!trimmed || commentBusy) return;
    setCommentBusy(true);
    try {
      const res = await fetch("/api/linkedin/interact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "COMMENT", postId: post.id, body: trimmed }),
      });
      const payload = await res.json();
      if (!payload.ok) {
        toast.error("Could not post comment", payload.error);
        return;
      }
      const nextComments = [...comments, payload.data.comment as FeedCommentItem];
      setComments(nextComments);
      setCommentText("");
      setCommentsOpen(true);
      onPostMutated?.({ ...post, reactions, comments: nextComments });
    } catch {
      toast.error("Network problem", "Failed to post comment.");
    } finally {
      setCommentBusy(false);
    }
  };

  const deleteComment = async (commentId: string) => {
    setDeletingCommentId(commentId);
    try {
      const res = await fetch("/api/linkedin/interact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "DELETE_COMMENT", commentId }),
      });
      const payload = await res.json();
      if (!payload.ok) {
        toast.error("Could not delete comment", payload.error);
        return;
      }
      const nextComments = comments.filter((c) => c.id !== commentId);
      setComments(nextComments);
      onPostMutated?.({ ...post, reactions, comments: nextComments });
    } catch {
      toast.error("Network problem");
    } finally {
      setDeletingCommentId(null);
    }
  };

  return (
    <article
      data-accent={status === "APPROVED" ? "green" : status === "FLAGGED" ? "red" : "blue"}
      className="surface overflow-hidden rounded-[18px] border border-[var(--line-default)] shadow-card"
    >
      {/* Top accent thread */}
      <span aria-hidden className="block h-[3px] w-full" style={{ background: "var(--tone)" }} />

      <div className="p-4 sm:p-5 flex flex-col gap-3.5">
        {/* Author + Meta Header */}
        <div className="flex flex-wrap items-start justify-between gap-2.5">
          <div className="flex min-w-0 items-center gap-3">
            <Avatar name={post.author.name} seed={post.author.id} size={40} />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-[14.5px] font-bold text-[var(--text-strong)] truncate">
                  {titleCase(post.author.name)}
                </h3>
                <span className="rounded-full bg-[var(--surface-inset)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--text-muted)]">
                  {post.authorWeeklyCount}/{WEEKLY_LINKEDIN_TARGET} this week
                </span>
              </div>
              <p className="text-[11.5px] text-[var(--text-muted)] truncate">
                {post.author.rollNo}
                {post.author.domain ? ` · ${post.author.domain}` : ""}
                {post.author.year ? ` · ${shortYear(post.author.year)}` : ""}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <Badge tone="slate" icon="calendar">
              {formatDay(post.postedOn, "medium")}
            </Badge>
            <Badge tone={statusBadge.tone} icon={statusBadge.icon}>
              {statusBadge.label}
            </Badge>
            {detailedOwnerView && !post.verified && onDeletePost ? (
              <button
                type="button"
                onClick={() => onDeletePost(post.id)}
                className="grid h-7 w-7 place-items-center rounded-full border transition-colors hover:border-[var(--color-brand-red)] hover:text-[var(--color-brand-red)] cursor-pointer"
                style={{ borderColor: "var(--line-default)", color: "var(--text-muted)" }}
                title="Withdraw submission"
                aria-label="Withdraw submission"
              >
                <Icon name="trash" className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>
        </div>

        {/* Detailed Metadata Box for "Your Posts" */}
        {detailedOwnerView ? (
          <div
            className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4 rounded-xl border p-3 text-[11.5px]"
            style={{ borderColor: "var(--line-soft)", background: "var(--surface-inset)" }}
          >
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-faint)]">Submitted On</p>
              <p className="mt-0.5 font-semibold text-[var(--text-strong)]" suppressHydrationWarning>
                {formatExactTimestamp(post.createdAt)}
              </p>
            </div>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-faint)]">Published Date</p>
              <p className="mt-0.5 font-semibold text-[var(--text-strong)]">{formatDay(post.postedOn, "medium")}</p>
            </div>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-faint)]">Review Decision</p>
              <p className="mt-0.5 font-semibold text-[var(--text-strong)]">
                {status === "APPROVED"
                  ? `Approved (+${REWARD_RULES.linkedinVerified} pts)`
                  : status === "FLAGGED"
                    ? "Needs Revision"
                    : "Awaiting Mentor Review"}
              </p>
            </div>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-faint)]">Reviewer</p>
              <p className="mt-0.5 font-semibold text-[var(--text-strong)]" suppressHydrationWarning>
                {post.reviewerName
                  ? `${titleCase(post.reviewerName)}${post.reviewedAt ? ` · ${relativeTime(post.reviewedAt)}` : ""}`
                  : "Not reviewed yet"}
              </p>
            </div>
          </div>
        ) : null}

        {/* Admin Remark Banner (shown clearly to the post owner in Your Posts) */}
        {detailedOwnerView && post.adminRemark ? (
          <div
            className={cn(
              "rounded-xl border px-3.5 py-2.5 text-[12px]",
              status === "FLAGGED"
                ? "border-rose-300 bg-rose-50/70 text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/25 dark:text-rose-200"
                : status === "APPROVED"
                  ? "border-emerald-300 bg-emerald-50/70 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/25 dark:text-emerald-200"
                  : "border-[var(--line-default)] bg-[var(--surface-inset)] text-[var(--text-strong)]"
            )}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 font-bold">
              <span className="inline-flex items-center gap-1.5">
                <Icon name={status === "FLAGGED" ? "alert" : "note"} className="h-3.5 w-3.5" />
                Mentor / Admin Remark
              </span>
              {post.reviewerName ? (
                <span className="text-[11px] font-medium opacity-80" suppressHydrationWarning>
                  by {titleCase(post.reviewerName)} {post.reviewedAt ? `· ${relativeTime(post.reviewedAt)}` : ""}
                </span>
              ) : null}
            </div>
            <p className="mt-1 whitespace-pre-wrap leading-relaxed">{post.adminRemark}</p>
          </div>
        ) : null}

        {/* Post Caption */}
        {post.caption ? (
          <p className="whitespace-pre-wrap text-[13.5px] leading-relaxed text-[var(--text-default)]">
            {post.caption}
          </p>
        ) : null}

        {/* Embedded Post Preview */}
        <LinkedinEmbedFrame
          embedUrl={post.embedUrl}
          url={post.url}
          title={`${post.author.name}'s post`}
        />

        {/* Social Actions Bar: Reactions + Comments Toggle */}
        <div
          className="flex flex-wrap items-center justify-between gap-2 border-t pt-3"
          style={{ borderColor: "var(--line-soft)" }}
        >
          <div className="flex flex-wrap items-center gap-1.5">
            {REACTION_TYPES.map((rt) => {
              const count = reactions.byType[rt.key] ?? 0;
              const active = reactions.myReaction === rt.key;
              return (
                <button
                  key={rt.key}
                  type="button"
                  onClick={() => handleReact(rt.key)}
                  disabled={reactBusy}
                  aria-pressed={active}
                  className={cn(
                    "inline-flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-[12px] font-semibold transition-all cursor-pointer active:scale-95",
                    active
                      ? "border-[var(--color-brand-blue)] bg-[var(--color-brand-blue-050)] text-[var(--color-brand-blue)] dark:bg-blue-950/40"
                      : "border-[var(--line-default)] bg-[var(--surface-raised)] text-[var(--text-muted)] hover:border-[var(--line-strong)] hover:text-[var(--text-strong)]"
                  )}
                  title={rt.label}
                >
                  <span>{rt.emoji}</span>
                  <span className="hidden sm:inline">{rt.label}</span>
                  {count > 0 ? <span className="tabular-nums font-bold">{count}</span> : null}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setCommentsOpen((v) => !v)}
            className={cn(
              "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12px] font-semibold transition-colors cursor-pointer",
              commentsOpen
                ? "border-[var(--color-brand-blue)] bg-[var(--color-brand-blue-050)] text-[var(--color-brand-blue)] dark:bg-blue-950/30"
                : "border-[var(--line-default)] bg-[var(--surface-raised)] text-[var(--text-muted)] hover:text-[var(--text-strong)]"
            )}
          >
            <Icon name="message" className="h-3.5 w-3.5" />
            <span>
              {comments.length} {comments.length === 1 ? "Comment" : "Comments"}
            </span>
          </button>
        </div>

        {/* Comments Drawer / Inline Thread */}
        {commentsOpen ? (
          <div
            className="flex flex-col gap-3 rounded-xl border p-3 sm:p-3.5"
            style={{ borderColor: "var(--line-soft)", background: "var(--surface-sunken)" }}
          >
            {comments.length === 0 ? (
              <p className="text-[12px] text-[var(--text-faint)]">
                No comments yet. Be the first to encourage or leave feedback!
              </p>
            ) : (
              <ul className="flex flex-col gap-2.5">
                {comments.map((c) => {
                  const canDelete = c.author.id === viewerId || viewerIsModerator;
                  const roleLabel = ROLE_LABEL[c.author.role as Role];
                  return (
                    <li
                      key={c.id}
                      className="flex items-start gap-2.5 rounded-xl border p-2.5"
                      style={{ borderColor: "var(--line-soft)", background: "var(--surface-raised)" }}
                    >
                      <Avatar name={c.author.name} seed={c.author.id} size={28} />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[12px] font-bold text-[var(--text-strong)]">
                              {titleCase(c.author.name)}
                            </span>
                            {c.author.role !== "STUDENT" && roleLabel ? (
                              <Badge tone="blue">{roleLabel}</Badge>
                            ) : null}
                            <span className="text-[10.5px] text-[var(--text-faint)]" suppressHydrationWarning>
                              · {relativeTime(c.createdAt)}
                            </span>
                          </div>
                          {canDelete ? (
                            <button
                              type="button"
                              onClick={() => deleteComment(c.id)}
                              disabled={deletingCommentId === c.id}
                              className="text-[11px] text-[var(--text-faint)] hover:text-[var(--color-brand-red)] transition-colors cursor-pointer"
                              title="Delete comment"
                            >
                              <Icon name="trash" className="h-3 w-3" />
                            </button>
                          ) : null}
                        </div>
                        <p className="mt-1 whitespace-pre-wrap text-[12.5px] leading-relaxed text-[var(--text-default)]">
                          {c.body}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            <form onSubmit={submitComment} className="flex items-center gap-2">
              <input
                type="text"
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                maxLength={1000}
                placeholder="Write a comment or appreciation…"
                className="h-9 flex-1 rounded-full border px-3.5 text-[12.5px] outline-none transition-colors focus:border-[var(--color-brand-blue)]"
                style={{
                  borderColor: "var(--line-default)",
                  background: "var(--surface-raised)",
                  color: "var(--text-strong)",
                }}
              />
              <Button
                type="submit"
                size="sm"
                variant="primary"
                loading={commentBusy}
                disabled={!commentText.trim()}
              >
                Post
              </Button>
            </form>
          </div>
        ) : null}
      </div>
    </article>
  );
}
