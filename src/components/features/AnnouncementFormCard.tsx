"use client";

import { useEffect, useMemo, useState } from "react";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input, Textarea } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { useToast } from "@/components/ui/Toast";
import {
  evaluateAnnouncementCondition,
  FORM_SUBMIT_ROUTE,
  groupFormSections,
  resolveNextSectionId,
  validateSectionAnswers,
  type AnnouncementFormField,
} from "@/lib/announcement-form";
import { formatIstDateLabel, formatIstTimeLabel } from "@/lib/dates";
import { cn } from "@/lib/utils";

export function AnnouncementFormCard({
  notificationId,
  fields,
  formDeadline: initialDeadline = null,
  allowResponseEdit: initialAllowEdit = false,
}: {
  notificationId: string;
  fields: AnnouncementFormField[];
  formDeadline?: string | null;
  allowResponseEdit?: boolean;
}) {
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [allowEdit, setAllowEdit] = useState(initialAllowEdit);
  const [deadline, setDeadline] = useState<string | null>(initialDeadline);
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [submittedAt, setSubmittedAt] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [editing, setEditing] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const sections = useMemo(() => groupFormSections(fields), [fields]);
  const [currentSectionId, setCurrentSectionId] = useState<string>(
    () => sections[0]?.id ?? "sec_default"
  );
  const [historyStack, setHistoryStack] = useState<string[]>([]);

  useEffect(() => {
    const id = window.setInterval(() => {
      if (!document.hidden) setNowMs(Date.now());
    }, 30_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetch(`/api/notifications/responses?notificationId=${encodeURIComponent(notificationId)}`, {
      cache: "no-store",
    })
      .then((r) => r.json())
      .then((json) => {
        if (cancelled) return;
        if (json.ok && json.data) {
          setAnswers(json.data.myAnswers ?? {});
          setSubmittedAt(json.data.mySubmittedAt ?? null);
          if (typeof json.data.allowResponseEdit === "boolean") {
            setAllowEdit(json.data.allowResponseEdit);
          }
          if (json.data.formDeadline !== undefined) {
            setDeadline(json.data.formDeadline ?? null);
          }
          setEditing(!json.data.mySubmittedAt);
          setCurrentSectionId(sections[0]?.id ?? "sec_default");
          setHistoryStack([]);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [notificationId, sections]);

  const deadlineMs = deadline ? new Date(deadline).getTime() : NaN;
  const isPastDeadline = Boolean(deadline && Number.isFinite(deadlineMs) && nowMs > deadlineMs);
  const canInteract = editing && !isPastDeadline;

  const currentSectionIndex = Math.max(
    0,
    sections.findIndex((s) => s.id === currentSectionId)
  );
  const currentSection = sections[currentSectionIndex] ?? sections[0];

  const predictedNextId = useMemo(() => {
    if (!currentSection) return FORM_SUBMIT_ROUTE;
    return resolveNextSectionId(currentSection.id, sections, answers);
  }, [currentSection, sections, answers]);

  const visibleQuestions = useMemo(() => {
    if (!currentSection) return [];
    return currentSection.questions.filter((q) =>
      evaluateAnnouncementCondition(q.condition, answers)
    );
  }, [currentSection, answers]);

  const submitForm = async () => {
    if (isPastDeadline) {
      toast.error("Deadline passed", "Submissions are closed for this form.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/notifications/responses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notificationId, answers }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        toast.error("Could not submit", json.error || "Check your answers and try again.");
        return;
      }
      setAnswers(json.data.myAnswers ?? {});
      setSubmittedAt(json.data.mySubmittedAt ?? null);
      setEditing(false);
      setCurrentSectionId(sections[0]?.id ?? "sec_default");
      setHistoryStack([]);
      toast.success("Response submitted");
    } catch {
      toast.error("Network error", "Could not submit your response.");
    } finally {
      setSubmitting(false);
    }
  };

  const handlePrimaryAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentSection || !canInteract) return;

    const check = validateSectionAnswers(currentSection.questions, answers);
    if (!check.ok) {
      toast.error("Required field", check.error);
      return;
    }

    const nextId = resolveNextSectionId(currentSection.id, sections, answers);
    if (!nextId || nextId === FORM_SUBMIT_ROUTE) {
      await submitForm();
      return;
    }

    setHistoryStack((prev) => [...prev, currentSection.id]);
    setCurrentSectionId(nextId);
  };

  const handleBack = () => {
    if (historyStack.length === 0) return;
    const prevId = historyStack[historyStack.length - 1];
    setHistoryStack((prev) => prev.slice(0, -1));
    setCurrentSectionId(prevId);
  };

  const toggleMulti = (fieldId: string, opt: string) => {
    const cur = Array.isArray(answers[fieldId]) ? (answers[fieldId] as string[]) : [];
    const next = cur.includes(opt) ? cur.filter((x) => x !== opt) : [...cur, opt];
    setAnswers((prev) => ({ ...prev, [fieldId]: next }));
  };

  if (loading) {
    return (
      <div className="mt-3 rounded-xl border border-[var(--line-soft)] bg-[var(--surface-sunken)]/50 p-3 text-[12px] text-[var(--text-muted)]">
        Loading poll / form...
      </div>
    );
  }

  if (!currentSection) return null;

  const isMultiSection = sections.length > 1;
  const isSubmitStep = !predictedNextId || predictedNextId === FORM_SUBMIT_ROUTE;

  return (
    <form
      onSubmit={handlePrimaryAction}
      className="mt-3 rounded-xl border border-[var(--line-default)] bg-[var(--surface-sunken)]/55 p-3.5 space-y-3"
    >
      {/* Form Header + Deadline Badge */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Icon name="clipboard" className="h-4 w-4 text-[#1a73e8]" />
          <span className="text-[12.5px] font-bold text-[var(--text-strong)]">
            Poll &amp; Response Form
          </span>
          {submittedAt ? (
            <Badge tone="green">Submitted</Badge>
          ) : isPastDeadline ? (
            <Badge tone="red">Closed</Badge>
          ) : (
            <Badge tone="amber">Action Required</Badge>
          )}
          {deadline && Number.isFinite(deadlineMs) ? (
            <span
              className={cn(
                "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium tabular-nums",
                isPastDeadline
                  ? "bg-rose-500/10 text-rose-600 dark:text-rose-400"
                  : "bg-[var(--surface-raised)] text-[var(--text-muted)] border border-[var(--line-soft)]"
              )}
              suppressHydrationWarning
            >
              <Icon name="clock" className="h-3 w-3" />
              {isPastDeadline ? "Closed" : "Closes"} {formatIstDateLabel(deadline)} ·{" "}
              {formatIstTimeLabel(deadline)}
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          {submittedAt && !editing && allowEdit && !isPastDeadline && (
            <Button
              size="sm"
              variant="ghost"
              type="button"
              onClick={() => {
                setEditing(true);
                setCurrentSectionId(sections[0]?.id ?? "sec_default");
                setHistoryStack([]);
              }}
            >
              Edit Response
            </Button>
          )}
        </div>
      </div>

      {/* Google Forms Section Header */}
      {isMultiSection && (
        <div className="rounded-xl border border-[#1a73e8]/30 bg-[var(--surface-raised)] px-3.5 py-2.5 border-t-4 border-t-[#1a73e8]">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[13.5px] font-bold text-[var(--text-strong)]">
              {currentSection.title}
            </p>
            <span className="text-[11px] font-semibold text-[#1a73e8] tabular-nums">
              Section {currentSectionIndex + 1} of {sections.length}
            </span>
          </div>
          {currentSection.description ? (
            <p className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">
              {currentSection.description}
            </p>
          ) : null}
        </div>
      )}

      {/* Current Section Questions */}
      <div className="space-y-3">
        {visibleQuestions.map((f, idx) => (
          <div
            key={f.id}
            className="rounded-xl border border-[var(--line-soft)] bg-[var(--surface-raised)] p-3 space-y-2"
          >
            <p className="text-[12.5px] font-semibold text-[var(--text-strong)]">
              <span className="mr-1.5 text-[var(--text-faint)] tabular-nums">{idx + 1}.</span>
              {f.label}
              {f.required && <span className="ml-1 text-rose-500">*</span>}
            </p>

            {(f.type === "POLL" || f.type === "SINGLE_CHOICE") && (
              <div className="space-y-1.5">
                {f.options.map((opt) => {
                  const selected = answers[f.id] === opt;
                  return (
                    <button
                      key={opt}
                      type="button"
                      disabled={!canInteract}
                      onClick={() => setAnswers((p) => ({ ...p, [f.id]: opt }))}
                      className={cn(
                        "relative flex w-full items-center justify-between gap-2 overflow-hidden rounded-lg border px-3 py-2 text-left text-[12px] transition-colors",
                        canInteract ? "cursor-pointer" : "cursor-default",
                        selected
                          ? "border-[#1a73e8] bg-[#e8f0fe]/60 font-semibold text-[#1a73e8]"
                          : "border-[var(--line-soft)] bg-[var(--surface-sunken)]/40 text-[var(--text-strong)]"
                      )}
                    >
                      <span className="relative flex items-center gap-2">
                        <span
                          className={cn(
                            "h-3.5 w-3.5 rounded-full border flex items-center justify-center",
                            selected ? "border-[#1a73e8]" : "border-[var(--line-strong)]"
                          )}
                        >
                          {selected && <span className="h-2 w-2 rounded-full bg-[#1a73e8]" />}
                        </span>
                        <span>{opt}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {f.type === "MULTI_CHOICE" && (
              <div className="flex flex-wrap gap-1.5">
                {f.options.map((opt) => {
                  const arr = Array.isArray(answers[f.id]) ? (answers[f.id] as string[]) : [];
                  const selected = arr.includes(opt);
                  return (
                    <button
                      key={opt}
                      type="button"
                      disabled={!canInteract}
                      onClick={() => toggleMulti(f.id, opt)}
                      className={cn(
                        "rounded-full border px-3 py-1 text-[12px] font-medium transition-colors",
                        canInteract ? "cursor-pointer" : "cursor-default",
                        selected
                          ? "border-[#1a73e8] bg-[#e8f0fe] text-[#1a73e8]"
                          : "border-[var(--line-soft)] bg-[var(--surface-sunken)] text-[var(--text-muted)]"
                      )}
                    >
                      {opt}
                    </button>
                  );
                })}
              </div>
            )}

            {f.type === "TEXT" && (
              <Input
                disabled={!canInteract}
                placeholder={f.placeholder || "Your answer..."}
                value={typeof answers[f.id] === "string" ? (answers[f.id] as string) : ""}
                onChange={(e) => setAnswers((p) => ({ ...p, [f.id]: e.target.value }))}
              />
            )}

            {f.type === "NUMBER" && (
              <Input
                type="number"
                disabled={!canInteract}
                placeholder={f.placeholder || "Enter a number..."}
                value={
                  answers[f.id] !== undefined && answers[f.id] !== null
                    ? String(answers[f.id])
                    : ""
                }
                onChange={(e) => setAnswers((p) => ({ ...p, [f.id]: e.target.value }))}
              />
            )}

            {f.type === "TEXTAREA" && (
              <Textarea
                rows={2}
                disabled={!canInteract}
                placeholder={f.placeholder || "Write your response..."}
                value={typeof answers[f.id] === "string" ? (answers[f.id] as string) : ""}
                onChange={(e) => setAnswers((p) => ({ ...p, [f.id]: e.target.value }))}
              />
            )}
          </div>
        ))}
      </div>

      {/* Deadline Closed Banner */}
      {isPastDeadline && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[12px] font-medium text-rose-600 dark:text-rose-400">
          Form deadline has passed. Submissions and edits are closed.
        </div>
      )}

      {/* Google Forms Stepper Footer: Back / Next / Submit */}
      {canInteract ? (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex items-center gap-2">
            {historyStack.length > 0 && (
              <Button size="sm" variant="secondary" type="button" onClick={handleBack}>
                Back
              </Button>
            )}
            {submittedAt && (
              <Button size="sm" variant="ghost" type="button" onClick={() => setEditing(false)}>
                Cancel
              </Button>
            )}
          </div>

          <Button
            size="sm"
            type="submit"
            icon={isSubmitStep ? "check" : "arrow-right"}
            loading={submitting}
          >
            {isSubmitStep ? (submittedAt ? "Update Response" : "Submit Response") : "Next"}
          </Button>
        </div>
      ) : isMultiSection && submittedAt ? (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <Button
            size="sm"
            variant="ghost"
            type="button"
            disabled={historyStack.length === 0}
            onClick={handleBack}
          >
            Back
          </Button>
          {!isSubmitStep && (
            <Button
              size="sm"
              variant="secondary"
              type="button"
              onClick={() => {
                if (predictedNextId && predictedNextId !== FORM_SUBMIT_ROUTE) {
                  setHistoryStack((p) => [...p, currentSection.id]);
                  setCurrentSectionId(predictedNextId);
                }
              }}
            >
              Next Section
            </Button>
          )}
        </div>
      ) : null}
    </form>
  );
}
