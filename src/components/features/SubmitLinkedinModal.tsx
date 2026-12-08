"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Field, Input, Textarea } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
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

export type EditingLinkedinPost = {
  id: string;
  url: string;
  caption?: string | null;
  postedOn: string;
  adminRemark?: string;
};

export function SubmitLinkedinModal({
  open,
  onClose,
  onSuccess,
  editingPost = null,
}: {
  open: boolean;
  onClose: () => void;
  onSuccess?: (post: LinkedinPostItem) => void;
  editingPost?: EditingLinkedinPost | null;
}) {
  const router = useRouter();
  const toast = useToast();

  const today = toDayKey();
  const isEditing = Boolean(editingPost);
  const [urlInput, setUrlInput] = useState(editingPost?.url || "");
  const [postedOn, setPostedOn] = useState(editingPost?.postedOn || today);
  const [caption, setCaption] = useState(editingPost?.caption || "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editingPost) {
      setUrlInput(editingPost.url || "");
      setPostedOn(editingPost.postedOn || today);
      setCaption(editingPost.caption || "");
    } else {
      setUrlInput("");
      setPostedOn(today);
      setCaption("");
    }
    setErrors({});
  }, [open, editingPost, today]);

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
        method: isEditing ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(editingPost ? { id: editingPost.id } : {}),
          url: urlInput.trim(),
          postedOn,
          caption: caption.trim() || undefined,
        }),
      });

      const payload = await response.json();
      if (!payload.ok) {
        toast.error(isEditing ? "Could not resubmit post" : "Could not submit post", payload.error);
        if (payload.error?.toLowerCase().includes("already submitted")) {
          setErrors({ url: "You have already submitted this post." });
        }
        return;
      }

      toast.success(
        isEditing ? "Post updated & resubmitted" : "Post shared to feed",
        isEditing
          ? "Sent back for mentor verification."
          : "Your post is live in the cohort feed and counted toward your weekly target."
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
      title={isEditing ? "Edit & Resubmit Post" : "Submit post"}
      description={
        isEditing
          ? "Update your post link, date, or caption and send it back for verification."
          : `Paste your LinkedIn embed URL or post link (target: ${WEEKLY_LINKEDIN_TARGET}/week, Sun–Sat).`
      }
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
            {isEditing ? "Save & Resubmit" : "Submit Post"}
          </Button>
        </>
      }
    >
      <form id="submit-linkedin-form" onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
        {editingPost?.adminRemark ? (
          <div className="rounded-xl border border-rose-300 bg-rose-50/80 p-3 text-[12px] text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200">
            <p className="font-bold flex items-center gap-1.5">
              <Icon name="alert" className="h-3.5 w-3.5 shrink-0" />
              Mentor revision remark
            </p>
            <p className="mt-1 whitespace-pre-wrap opacity-90">{editingPost.adminRemark}</p>
          </div>
        ) : null}
        {/* Embedded Post URL field */}
        <Field
          label="Embedded Post URL or Link"
          htmlFor="post-url"
          required
          error={errors.url}
          help="On LinkedIn: ··· → Embed this post, or paste any post link."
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
              <span className="truncate text-[11px] text-[var(--text-faint)] max-w-full">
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
