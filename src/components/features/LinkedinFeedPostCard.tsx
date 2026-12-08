"use client";

import { useState } from "react";

import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { useToast } from "@/components/ui/Toast";
import { ROLE_LABEL, type Role } from "@/lib/constants";
import { formatDay, relativeTime } from "@/lib/dates";
import { REACTION_TYPES, type ReactionType } from "@/lib/linkedin";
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
  onEditPost,
  onPostMutated,
}: {
  post: FeedPostItem;
  viewerId: string;
  viewerIsModerator?: boolean;
  detailedOwnerView?: boolean;
  onDeletePost?: (postId: string) => void;
  onEditPost?: (post: FeedPostItem) => void;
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
      ? { tone: "green" as const, icon: "check-circle" as const, label: "Approved" }
      : status === "FLAGGED"
        ? { tone: "red" as const, icon: "alert" as const, label: "Needs revision" }
        : { tone: "amber" as const, icon: "clock" as const, label: "Pending" };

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

  const metaParts = [post.author.domain, post.author.year ? shortYear(post.author.year) : ""].filter(Boolean);

  return (
    <article
      data-post-id={post.id}
      className={cn(
        "rounded-2xl border bg-[var(--surface-raised)] transition-colors",
        !detailedOwnerView && !post.seenByMe
          ? "border-[#aecbfa] dark:border-blue-800/70"
          : "border-[var(--line-default)]"
      )}
    >
      <div className="p-4 sm:p-5 flex flex-col gap-3.5">
        {/* Clean Google-style Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <Avatar name={post.author.name} seed={post.author.id} size={38} />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-[14px] font-medium text-[var(--text-strong)] truncate">
                  {titleCase(post.author.name)}
                </h3>
                {!detailedOwnerView ? (
                  post.seenByMe ? (
                    <span className="inline-flex items-center rounded-full bg-[var(--surface-inset)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-faint)]">
                      Seen
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#e8f0fe] px-2 py-0.5 text-[10.5px] font-semibold text-[#1a73e8] dark:bg-blue-950/60 dark:text-blue-300">
                      <span className="h-1.5 w-1.5 rounded-full bg-current" />
                      New
                    </span>
                  )
                ) : null}
              </div>
              <p className="text-[12px] text-[var(--text-muted)] truncate">
                {metaParts.length > 0 ? metaParts.join(" · ") : post.author.rollNo}
                {" · "}
                {formatDay(post.postedOn, "medium")}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {detailedOwnerView ? (
              <>
                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--surface-inset)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-muted)] tabular-nums">
                  <Icon name="eye" className="h-3.5 w-3.5" />
                  {post.viewCount}
                </span>
                <Badge tone={statusBadge.tone} icon={statusBadge.icon}>
                  {statusBadge.label}
                </Badge>
                {!post.verified && onEditPost ? (
                  <Button
                    type="button"
                    size="sm"
                    variant={status === "FLAGGED" ? "primary" : "secondary"}
                    icon="edit"
                    onClick={() => onEditPost(post)}
                  >
                    {status === "FLAGGED" ? "Edit & Resubmit" : "Edit"}
                  </Button>
                ) : null}
                {!post.verified && onDeletePost ? (
                  <button
                    type="button"
                    onClick={() => onDeletePost(post.id)}
                    className="grid h-7 w-7 place-items-center rounded-full text-[var(--text-faint)] transition-colors hover:bg-[var(--surface-inset)] hover:text-[var(--color-brand-red)] cursor-pointer"
                    title="Withdraw submission"
                    aria-label="Withdraw submission"
                  >
                    <Icon name="trash" className="h-3.5 w-3.5" />
                  </button>
                ) : null}
              </>
            ) : null}
          </div>
        </div>

        {/* Owner Submission Details */}
        {detailedOwnerView ? (
          <div
            className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-xl border px-3.5 py-2.5 text-[11.5px]"
            style={{ borderColor: "var(--line-soft)", background: "var(--surface-inset)" }}
          >
            <div>
              <p className="text-[10.5px] text-[var(--text-faint)]">Submitted</p>
              <p className="mt-0.5 font-medium text-[var(--text-strong)]" suppressHydrationWarning>
                {formatExactTimestamp(post.createdAt)}
              </p>
            </div>
            <div>
              <p className="text-[10.5px] text-[var(--text-faint)]">Published</p>
              <p className="mt-0.5 font-medium text-[var(--text-strong)]">{formatDay(post.postedOn, "medium")}</p>
            </div>
            <div>
              <p className="text-[10.5px] text-[var(--text-faint)]">Views</p>
              <p className="mt-0.5 font-medium text-[var(--text-strong)] tabular-nums">
                {post.viewCount} {post.viewCount === 1 ? "person" : "people"}
              </p>
            </div>
            <div>
              <p className="text-[10.5px] text-[var(--text-faint)]">Reviewer</p>
              <p className="mt-0.5 font-medium text-[var(--text-strong)] truncate" suppressHydrationWarning>
                {post.reviewerName
                  ? `${titleCase(post.reviewerName)}${post.reviewedAt ? ` · ${relativeTime(post.reviewedAt)}` : ""}`
                  : "Awaiting review"}
              </p>
            </div>
          </div>
        ) : null}

        {/* Owner Admin Remark */}
        {detailedOwnerView && post.adminRemark ? (
          <div
            className={cn(
              "rounded-xl border px-3.5 py-2.5 text-[12px]",
              status === "FLAGGED"
                ? "border-rose-200 bg-rose-50/70 text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/25 dark:text-rose-200"
                : "border-[var(--line-soft)] bg-[var(--surface-inset)] text-[var(--text-strong)]"
            )}
          >
            <p className="font-medium">
              Mentor remark
              {post.reviewerName ? (
                <span className="font-normal text-[var(--text-muted)]"> · {titleCase(post.reviewerName)}</span>
              ) : null}
            </p>
            <p className="mt-0.5 whitespace-pre-wrap text-[var(--text-default)] leading-relaxed">{post.adminRemark}</p>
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

        {/* Google-clean Reactions + Comments Row */}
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
                    "inline-flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-[12px] font-medium transition-colors cursor-pointer",
                    active
                      ? "border-[#1a73e8] bg-[#e8f0fe] text-[#1a73e8] dark:border-blue-500/60 dark:bg-blue-950/50 dark:text-blue-300"
                      : "border-[var(--line-soft)] bg-transparent text-[var(--text-muted)] hover:bg-[var(--surface-inset)] hover:text-[var(--text-strong)]"
                  )}
                  title={rt.label}
                >
                  <span>{rt.emoji}</span>
                  <span className="hidden sm:inline">{rt.label}</span>
                  {count > 0 ? <span className="tabular-nums font-semibold">{count}</span> : null}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setCommentsOpen((v) => !v)}
            className={cn(
              "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12px] font-medium transition-colors cursor-pointer",
              commentsOpen
                ? "border-[#1a73e8] bg-[#e8f0fe] text-[#1a73e8] dark:border-blue-500/60 dark:bg-blue-950/50 dark:text-blue-300"
                : "border-[var(--line-soft)] bg-transparent text-[var(--text-muted)] hover:bg-[var(--surface-inset)] hover:text-[var(--text-strong)]"
            )}
          >
            <Icon name="message" className="h-3.5 w-3.5" />
            <span className="tabular-nums">
              {comments.length} {comments.length === 1 ? "comment" : "comments"}
            </span>
          </button>
        </div>

        {/* Comments Thread */}
        {commentsOpen ? (
          <div
            className="flex flex-col gap-2.5 rounded-xl border p-3"
            style={{ borderColor: "var(--line-soft)", background: "var(--surface-inset)" }}
          >
            {comments.length > 0 ? (
              <ul className="flex flex-col gap-2">
                {comments.map((c) => {
                  const canDelete = c.author.id === viewerId || viewerIsModerator;
                  const roleLabel = ROLE_LABEL[c.author.role as Role];
                  return (
                    <li
                      key={c.id}
                      className="flex items-start gap-2.5 rounded-xl bg-[var(--surface-raised)] p-2.5 border border-[var(--line-soft)]"
                    >
                      <Avatar name={c.author.name} seed={c.author.id} size={26} />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[12px] font-medium text-[var(--text-strong)]">
                              {titleCase(c.author.name)}
                            </span>
                            {c.author.role !== "STUDENT" && roleLabel ? (
                              <Badge tone="blue">{roleLabel}</Badge>
                            ) : null}
                            <span className="text-[11px] text-[var(--text-faint)]" suppressHydrationWarning>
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
                        <p className="mt-0.5 whitespace-pre-wrap text-[12.5px] leading-relaxed text-[var(--text-default)]">
                          {c.body}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : null}

            <form onSubmit={submitComment} className="flex items-center gap-2">
              <input
                type="text"
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                maxLength={1000}
                placeholder="Add a comment…"
                className="h-9 flex-1 rounded-full border px-3.5 text-[12.5px] outline-none transition-colors focus:border-[#1a73e8]"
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
