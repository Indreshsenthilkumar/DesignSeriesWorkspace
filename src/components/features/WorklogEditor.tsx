"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/Button";
import { Field, Select, Textarea } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { WORKLOG_SLOTS, type WorklogSlotKey } from "@/lib/constants";
import { formatDay, toDayKey } from "@/lib/dates";
import { WORKLOG_DRAFT_PREFIX } from "@/lib/worklog-drafts";

export type WorklogDraft = {
  date: string;
  s1: string;
  s2: string;
  s3: string;
  s4: string;
  s5: string;
  taskId: string | null;
};

const EMPTY: WorklogDraft = { date: toDayKey(), s1: "", s2: "", s3: "", s4: "", s5: "", taskId: null };

/**
 * The worklog form.
 *
 * Slots 1–4 are required and each needs a real sentence — a ten-character floor
 * is enough to stop "done" and "wip" without being precious about it. The draft
 * is mirrored to localStorage on every keystroke so a dropped connection or an
 * accidental refresh never costs a student their day's write-up.
 */
export function WorklogEditor({
  open,
  onClose,
  initial,
  tasks,
  editable = true,
  isRevision = false,
  mentorRemark = "",
}: {
  open: boolean;
  onClose: () => void;
  initial?: Partial<WorklogDraft>;
  tasks: Array<{ id: string; title: string }>;
  editable?: boolean;
  isRevision?: boolean;
  mentorRemark?: string;
}) {
  const router = useRouter();
  const toast = useToast();

  const [draft, setDraft] = useState<WorklogDraft>({ ...EMPTY, ...initial });
  const [saving, setSaving] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Partial<Record<WorklogSlotKey, string>>>({});

  const storageKey = `${WORKLOG_DRAFT_PREFIX}${draft.date}`;

  // Load any unsaved draft when the dialog opens.
  useEffect(() => {
    if (!open) return;
    const base = { ...EMPTY, ...initial };
    setDraft(base);
    setErrors({});
    setSubmitError(null);

    // Only restore a local draft when there is nothing saved on the server yet.
    const hasServerContent = Boolean(initial?.s1 || initial?.s2 || initial?.s3 || initial?.s4);
    if (hasServerContent) return;

    try {
      const cached = localStorage.getItem(`${WORKLOG_DRAFT_PREFIX}${base.date}`);
      if (cached) {
        const parsed = JSON.parse(cached);
        setDraft({
          ...base,
          ...parsed,
          taskId: base.taskId ?? parsed.taskId ?? null,
        });
      }
    } catch {
      /* a corrupt draft is not worth surfacing to the user */
    }
  }, [open, initial]);

  // Mirror every change.
  useEffect(() => {
    if (!open) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(draft));
    } catch {
      /* storage may be full or blocked — the form still works */
    }
  }, [draft, open, storageKey]);

  const set = (key: keyof WorklogDraft, value: string | null) =>
    setDraft((current) => ({ ...current, [key]: value }));

  const validate = () => {
    const next: Partial<Record<WorklogSlotKey, string>> = {};
    for (const slot of WORKLOG_SLOTS) {
      if (!slot.required) continue;
      const value = draft[slot.key].trim();
      if (value.length < 10) {
        next[slot.key] = `Write at least a sentence for ${slot.label.toLowerCase()}.`;
      }
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const submit = async () => {
    if (!validate()) {
      toast.warning("Some slots need more detail", "Slots 1 to 4 are required.");
      return;
    }

    setSaving(true);
    setSubmitError(null);
    try {
      const response = await fetch("/api/worklog", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draft),
      });
      const payload = await response.json();

      if (!payload.ok) {
        toast.error("Worklog not submitted", payload.error);
        setSubmitError(payload.error);
        setSaving(false);
        return;
      }

      try {
        localStorage.removeItem(storageKey);
      } catch {
        /* nothing to clean up */
      }

      toast.success(
        payload.data.resubmitted
          ? "Revision resubmitted"
          : payload.data.created
            ? "Worklog submitted"
            : "Worklog updated",
        payload.data.created || payload.data.resubmitted
          ? "Your mentor will see it in the review queue."
          : "It has gone back into the review queue."
      );
      onClose();
      router.refresh();
    } catch {
      const message = "We could not reach the server. Check your connection and submit again.";
      toast.error("Worklog not submitted", message);
      setSubmitError(message);
    } finally {
      setSaving(false);
    }
  };

  const filled = WORKLOG_SLOTS.filter((s) => s.required && draft[s.key].trim().length >= 10).length;
  const requiredCount = WORKLOG_SLOTS.filter((s) => s.required).length;

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={
        isRevision
          ? `Revise worklog — ${formatDay(draft.date, "long")}`
          : editable
            ? `Worklog — ${formatDay(draft.date, "long")}`
            : "Worklog"
      }
      description={
        isRevision
          ? "Update your entries below and resubmit so your mentor can review them again."
          : editable
            ? "Write what you actually did in each slot. Specific beats long: what you built, what broke, what you decided."
            : undefined
      }
      footer={
        editable ? (
          <div className="flex w-full flex-col sm:flex-row sm:items-center justify-between gap-3">
            <span className="text-[11.5px] font-medium text-center sm:text-left" style={{ color: "var(--text-faint)" }}>
              {filled} of {requiredCount} required slots complete
            </span>
            <div className="flex items-center gap-2 w-full sm:w-auto">
              <Button variant="secondary" onClick={onClose} disabled={saving} className="flex-1 sm:flex-initial">
                Cancel
              </Button>
              <Button onClick={submit} loading={saving} icon={saving ? undefined : "check"} className="flex-1 sm:flex-initial">
                {saving ? "Saving…" : isRevision ? "Resubmit for review" : "Submit worklog"}
              </Button>
            </div>
          </div>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-4">
        {submitError ? (
          <div
            data-accent="red"
            role="alert"
            className="rounded-[12px] border px-3.5 py-3 text-[12px] leading-relaxed"
            style={{
              borderColor: "color-mix(in srgb, var(--tone) 35%, transparent)",
              background: "var(--tone-soft)",
              color: "var(--tone)",
            }}
          >
            <p className="font-bold">This worklog has not been submitted</p>
            <p className="mt-0.5">{submitError} Your text is saved only on this device.</p>
          </div>
        ) : null}
        {isRevision ? (
          <div
            data-accent="red"
            className="flex items-start gap-2.5 rounded-[12px] border px-3.5 py-3"
            style={{
              borderColor: "color-mix(in srgb, var(--tone) 35%, transparent)",
              background: "var(--tone-soft)",
              color: "var(--tone)",
            }}
          >
            <Icon name="flag" className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="min-w-0">
              <p className="text-[12px] font-bold">Flagged for revision</p>
              <p className="mt-0.5 text-[12px] leading-relaxed">
                {mentorRemark || "Your mentor asked you to revise and resubmit this worklog."}
              </p>
            </div>
          </div>
        ) : null}

        <div className="grid gap-3 sm:grid-cols-2">
          {/* Date is locked to the target log date */}
          <Field
            label="Date"
            htmlFor="wl-date"
            help={isRevision ? "Flagged date unlocked for revision." : "Worklogs can only be submitted for today."}
          >
            <Select
              id="wl-date"
              value={draft.date}
              onChange={() => {}}
              disabled
            >
              <option value={draft.date}>
                {draft.date === toDayKey()
                  ? `Today — ${formatDay(draft.date, "medium")}`
                  : formatDay(draft.date, "long")}
              </option>
            </Select>
          </Field>

          <Field label="Link to a task" htmlFor="wl-task" help="Optional — helps your mentor trace progress.">
            <Select
              id="wl-task"
              value={draft.taskId ?? ""}
              onChange={(e) => set("taskId", e.target.value || null)}
              disabled={!editable || tasks.length === 0}
            >
              <option value="">{tasks.length === 0 ? "No open tasks" : "Not linked to a task"}</option>
              {tasks.map((task) => (
                <option key={task.id} value={task.id}>
                  {task.title}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        {WORKLOG_SLOTS.map((slot) => (
          <Field
            key={slot.key}
            label={`${slot.label} · ${slot.window}`}
            htmlFor={`wl-${slot.key}`}
            required={slot.required}
            hint={`${draft[slot.key].length}/1200`}
            error={errors[slot.key]}
            help={
              slot.key === "s5"
                ? "Anything you did outside session hours — optional."
                : undefined
            }
          >
            <Textarea
              id={`wl-${slot.key}`}
              value={draft[slot.key]}
              onChange={(e) => set(slot.key, e.target.value.slice(0, 1200))}
              placeholder={PLACEHOLDERS[slot.key]}
              rows={2}
              disabled={!editable}
              invalid={Boolean(errors[slot.key])}
            />
          </Field>
        ))}

        {editable ? (
          <p className="flex items-start gap-2 text-[11.5px] leading-snug" style={{ color: "var(--text-faint)" }}>
            <Icon name="info" className="mt-px h-3.5 w-3.5 shrink-0" />
            Your draft is kept only on this device until you press Submit. Editing a reviewed worklog sends it back
            to your mentor for another look.
          </p>
        ) : null}
      </div>
    </Modal>
  );
}

const PLACEHOLDERS: Record<WorklogSlotKey, string> = {
  s1: "e.g. Set up the ticket schema and wrote the migration. Hit a naming clash on `status` and renamed it.",
  s2: "e.g. Built the list view with pagination. Empty and error states still to do.",
  s3: "e.g. Paired with Nishaa on the auth redirect bug — the cookie was being set after the redirect.",
  s4: "e.g. Wrote the handoff notes and pushed the branch for review.",
  s5: "e.g. Read through the Next.js caching docs to understand why the dashboard was stale.",
};
