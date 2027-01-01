"use client";

import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { ROLE_LABEL, type Role } from "@/lib/constants";
import { formatDay, relativeTime } from "@/lib/dates";
import type { FeedPostItem } from "@/lib/linkedin-queries";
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
  detailedOwnerView = false,
  onDeletePost,
  onEditPost,
}: {
  post: FeedPostItem;
  viewerId: string;
  viewerIsModerator?: boolean;
  detailedOwnerView?: boolean;
  onDeletePost?: (postId: string) => void;
  onEditPost?: (post: FeedPostItem) => void;
  onPostMutated?: (updated: FeedPostItem) => void;
}) {
  const status = post.verified ? "APPROVED" : post.reviewStatus || "PENDING";
  const statusBadge =
    status === "APPROVED"
      ? { tone: "green" as const, icon: "check-circle" as const, label: "Approved" }
      : status === "FLAGGED"
        ? { tone: "red" as const, icon: "alert" as const, label: "Needs revision" }
        : { tone: "amber" as const, icon: "clock" as const, label: "Pending" };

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
      </div>
    </article>
  );
}
