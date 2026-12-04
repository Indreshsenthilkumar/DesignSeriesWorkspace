"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Field, Input, Textarea } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { REWARD_RULES } from "@/lib/constants";
import { toDayKey } from "@/lib/dates";
import { parseEmbedSubmission, WEEKLY_LINKEDIN_TARGET } from "@/lib/linkedin";

export type LinkedinPostItem = {
  id: string;
  url: string;
  embedUrl?: string;
  caption?: string | null;
  postedOn: string;
  reactions: number;
  comments: number;
  verified: boolean;
  reviewStatus?: string;
  adminRemark?: string;
  createdAt: string | Date;
};

export function SubmitLinkedinModal({
  open,
  onClose,
  onSuccess,
}: {
  open: boolean;
  onClose: () => void;
  onSuccess?: (post: LinkedinPostItem) => void;
}) {
  const router = useRouter();
  const toast = useToast();

  const today = toDayKey();
  const [urlInput, setUrlInput] = useState("");
  const [postedOn, setPostedOn] = useState(today);
  const [caption, setCaption] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  const parsedPreview = useMemo(() => parseEmbedSubmission(urlInput), [urlInput]);

  const resetForm = () => {
    setUrlInput("");
    setPostedOn(today);
    setCaption("");
    setErrors({});
  };

  const handleClose = () => {
    if (!submitting) {
      resetForm();
      onClose();
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const nextErrors: Record<string, string> = {};

    if (!urlInput.trim()) {
      nextErrors.url = "Please paste your post embed URL or <iframe> code.";
    } else if (!parsedPreview) {
      nextErrors.url = "Could not detect a valid URL or embed code. Check the link and try again.";
    }

    if (!postedOn) {
      nextErrors.postedOn = "Please pick the date of the post.";
    } else if (postedOn > today) {
      nextErrors.postedOn = "The post date cannot be in the future.";
    }

    if (caption.length > 600) {
      nextErrors.caption = "Caption cannot exceed 600 characters.";
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setSubmitting(true);
    try {
      const response = await fetch("/api/linkedin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: urlInput.trim(),
          postedOn,
          caption: caption.trim() || undefined,
        }),
      });

      const payload = await response.json();
      if (!payload.ok) {
        toast.error("Could not submit post", payload.error);
        if (payload.error?.toLowerCase().includes("already submitted")) {
          setErrors({ url: "You have already submitted this post." });
        }
        return;
      }

      toast.success(
        "Post published to Tracker Feed!",
        `Your post is live in the community feed and queued for mentor verification (+${REWARD_RULES.linkedinVerified} pts).`
      );
      resetForm();
      onClose();
      onSuccess?.(payload.data);
      router.refresh();
    } catch {
      toast.error("Network issue", "Check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title="Submit Embedded Post"
      description="Share your build-in-public post to the community feed & count toward your weekly target."
      size="md"
      footer={
        <>
          <Button variant="secondary" onClick={handleClose} disabled={submitting}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="submit-linkedin-form"
            loading={submitting}
            icon={submitting ? undefined : "linkedin"}
          >
            Submit Post
          </Button>
        </>
      }
    >
      <form id="submit-linkedin-form" onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
        {/* Callout with Embed instructions + Weekly target */}
        <div
          data-accent="blue"
          className="flex items-start gap-3 rounded-[12px] border p-3"
          style={{ background: "var(--tone-soft)", borderColor: "var(--line-soft)" }}
        >
          <span
            className="grid h-8 w-8 shrink-0 place-items-center rounded-[8px]"
            style={{ background: "var(--tone)", color: "#fff" }}
          >
            <Icon name="sparkle" className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[12.5px] font-semibold" style={{ color: "var(--tone)" }}>
              Weekly Target: {WEEKLY_LINKEDIN_TARGET} posts (Sun–Sat) · +{REWARD_RULES.linkedinVerified} pts / verified post
            </p>
            <p className="mt-0.5 text-[11.5px] leading-relaxed" style={{ color: "var(--text-muted)" }}>
              On LinkedIn click <strong>··· → Embed this post</strong> and paste the embed URL (or the full <code>&lt;iframe&gt;</code> snippet) or any post URL below. Your peers can react and comment right in the feed!
            </p>
          </div>
        </div>

        {/* Embedded Post URL field */}
        <Field
          label="Embedded Post URL / Link"
          htmlFor="post-url"
          required
          error={errors.url}
          help="Paste LinkedIn embed URL (https://www.linkedin.com/embed/feed/update/...), <iframe> code, or any post link."
        >
          <Textarea
            id="post-url"
            rows={2}
            placeholder="https://www.linkedin.com/embed/feed/update/urn:li:ugcPost:... or paste <iframe> code"
            value={urlInput}
            onChange={(e) => {
              setUrlInput(e.target.value);
              if (errors.url) setErrors((prev) => ({ ...prev, url: "" }));
            }}
            invalid={Boolean(errors.url)}
            autoFocus
          />
          {parsedPreview ? (
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <Badge tone={parsedPreview.isLinkedinEmbed ? "green" : "blue"} icon="check-circle">
                {parsedPreview.isLinkedinEmbed ? "LinkedIn Embed URL ready" : "Embed link ready"}
              </Badge>
              <span className="truncate text-[11px] font-mono text-[var(--text-faint)] max-w-full">
                {parsedPreview.embedUrl}
              </span>
            </div>
          ) : null}
        </Field>

        {/* Date posted */}
        <Field
          label="Date Published"
          htmlFor="post-date"
          required
          error={errors.postedOn}
          help="Counts toward the Sunday–Saturday week of this date."
        >
          <Input
            id="post-date"
            icon="calendar"
            type="date"
            max={today}
            value={postedOn}
            onChange={(e) => {
              setPostedOn(e.target.value);
              if (errors.postedOn) setErrors((prev) => ({ ...prev, postedOn: "" }));
            }}
            invalid={Boolean(errors.postedOn)}
          />
        </Field>

        {/* Caption */}
        <Field
          label="What did you build or learn? (Optional)"
          htmlFor="post-caption"
          error={errors.caption}
          hint={`${caption.length}/600`}
          help="Shown above your embedded post in the social feed so classmates and reviewers have quick context."
        >
          <Textarea
            id="post-caption"
            placeholder="e.g. Shared my UI/UX prototype for the sprint deliverable and key takeaways..."
            value={caption}
            maxLength={600}
            onChange={(e) => {
              setCaption(e.target.value);
              if (errors.caption) setErrors((prev) => ({ ...prev, caption: "" }));
            }}
            invalid={Boolean(errors.caption)}
          />
        </Field>
      </form>
    </Modal>
  );
}

export function SubmitLinkedinButton({
  label = "Submit Post",
  size = "md",
  variant = "primary",
  className,
}: {
  label?: string;
  size?: "sm" | "md" | "lg";
  variant?: "primary" | "secondary" | "ghost" | "danger" | "success";
  className?: string;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button
        size={size}
        variant={variant}
        icon="linkedin"
        onClick={() => setOpen(true)}
        className={className}
      >
        {label}
      </Button>
      <SubmitLinkedinModal open={open} onClose={() => setOpen(false)} />
    </>
  );
}
