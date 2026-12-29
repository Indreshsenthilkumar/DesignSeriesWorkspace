"use client";

import { useEffect, useState } from "react";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input, Textarea } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { useToast } from "@/components/ui/Toast";
import type {
  AnnouncementFormField,
  PollFieldTally,
} from "@/lib/announcement-form";
import { cn } from "@/lib/utils";

export function AnnouncementFormCard({
  notificationId,
  fields,
  allowResponseEdit: initialAllowEdit = false,
}: {
  notificationId: string;
  fields: AnnouncementFormField[];
  allowResponseEdit?: boolean;
}) {
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [allowEdit, setAllowEdit] = useState(initialAllowEdit);
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [submittedAt, setSubmittedAt] = useState<string | null>(null);
  const [tallies, setTallies] = useState<Record<string, PollFieldTally>>({});
  const [totalResponses, setTotalResponses] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [editing, setEditing] = useState(false);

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
          setTallies(json.data.pollTallies ?? {});
          setTotalResponses(json.data.totalResponses ?? 0);
          if (typeof json.data.allowResponseEdit === "boolean") {
            setAllowEdit(json.data.allowResponseEdit);
          }
          setEditing(!json.data.mySubmittedAt);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [notificationId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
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
      setTallies(json.data.pollTallies ?? {});
      setTotalResponses(json.data.totalResponses ?? 0);
      setEditing(false);
      toast.success("Response submitted");
    } catch {
      toast.error("Network error", "Could not submit your response.");
    } finally {
      setSubmitting(false);
    }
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

  return (
    <form
      onSubmit={handleSubmit}
      className="mt-3 rounded-xl border border-[var(--line-default)] bg-[var(--surface-sunken)]/55 p-3.5 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Icon name="clipboard" className="h-4 w-4 text-[#1a73e8]" />
          <span className="text-[12.5px] font-bold text-[var(--text-strong)]">
            Poll &amp; Response Form
          </span>
          {submittedAt ? (
            <Badge tone="green">Submitted</Badge>
          ) : (
            <Badge tone="amber">Action Required</Badge>
          )}
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[11px] text-[var(--text-faint)] tabular-nums">
            {totalResponses} {totalResponses === 1 ? "response" : "responses"}
          </span>
          {submittedAt && !editing && allowEdit && (
            <Button size="sm" variant="ghost" type="button" onClick={() => setEditing(true)}>
              Edit Response
            </Button>
          )}
        </div>
      </div>

      <div className="space-y-3">
        {fields.map((f, idx) => {
          const tally = tallies[f.id];
          const showPollResults = Boolean(submittedAt) && !editing && f.type === "POLL";

          return (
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
                    const count = tally?.counts[opt] ?? 0;
                    const pct =
                      tally && tally.totalVotes > 0
                        ? Math.round((count / tally.totalVotes) * 100)
                        : 0;

                    return (
                      <button
                        key={opt}
                        type="button"
                        disabled={!editing}
                        onClick={() => setAnswers((p) => ({ ...p, [f.id]: opt }))}
                        className={cn(
                          "relative flex w-full items-center justify-between gap-2 overflow-hidden rounded-lg border px-3 py-2 text-left text-[12px] transition-colors",
                          editing ? "cursor-pointer" : "cursor-default",
                          selected
                            ? "border-[#1a73e8] bg-[#e8f0fe]/60 font-semibold text-[#1a73e8]"
                            : "border-[var(--line-soft)] bg-[var(--surface-sunken)]/40 text-[var(--text-strong)]"
                        )}
                      >
                        {showPollResults && (
                          <span
                            className="pointer-events-none absolute inset-y-0 left-0 bg-[#1a73e8]/10 transition-all"
                            style={{ width: `${pct}%` }}
                          />
                        )}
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
                        {showPollResults && (
                          <span className="relative text-[11px] font-semibold tabular-nums text-[var(--text-muted)]">
                            {pct}% ({count})
                          </span>
                        )}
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
                        disabled={!editing}
                        onClick={() => toggleMulti(f.id, opt)}
                        className={cn(
                          "rounded-full border px-3 py-1 text-[12px] font-medium transition-colors",
                          editing ? "cursor-pointer" : "cursor-default",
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
                  disabled={!editing}
                  placeholder={f.placeholder || "Your answer..."}
                  value={typeof answers[f.id] === "string" ? (answers[f.id] as string) : ""}
                  onChange={(e) => setAnswers((p) => ({ ...p, [f.id]: e.target.value }))}
                />
              )}

              {f.type === "NUMBER" && (
                <Input
                  type="number"
                  disabled={!editing}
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
                  disabled={!editing}
                  placeholder={f.placeholder || "Write your response..."}
                  value={typeof answers[f.id] === "string" ? (answers[f.id] as string) : ""}
                  onChange={(e) => setAnswers((p) => ({ ...p, [f.id]: e.target.value }))}
                />
              )}
            </div>
          );
        })}
      </div>

      {editing && (
        <div className="flex justify-end gap-2">
          {submittedAt && (
            <Button size="sm" variant="ghost" type="button" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          )}
          <Button size="sm" type="submit" icon="check" loading={submitting}>
            {submittedAt ? "Update Response" : "Submit Response"}
          </Button>
        </div>
      )}
    </form>
  );
}
