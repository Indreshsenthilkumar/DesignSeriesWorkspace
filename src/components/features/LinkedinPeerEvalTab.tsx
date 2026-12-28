"use client";

import { useMemo, useState } from "react";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Textarea } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { useToast } from "@/components/ui/Toast";
import { formatDay } from "@/lib/dates";
import type {
  StudentOwnPostPeerSummary,
  StudentPeerAssignmentItem,
} from "@/lib/linkedin-peer";
import { cn } from "@/lib/utils";

import { LinkedinEmbedFrame } from "./LinkedinEmbedFrame";

function formatIstDeadline(iso: string): string {
  try {
    return new Intl.DateTimeFormat("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "numeric",
      month: "short",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function LinkedinPeerEvalTab({
  initialAssignments,
  initialMyPostSummaries,
  onPendingCountChange,
}: {
  initialAssignments: StudentPeerAssignmentItem[];
  initialMyPostSummaries: StudentOwnPostPeerSummary[];
  onPendingCountChange?: (count: number) => void;
}) {
  const toast = useToast();
  const [assignments, setAssignments] = useState<StudentPeerAssignmentItem[]>(initialAssignments);
  const [scoreDrafts, setScoreDrafts] = useState<Record<string, Record<string, number>>>(() => {
    const init: Record<string, Record<string, number>> = {};
    for (const a of initialAssignments) {
      if (a.status === "COMPLETED") {
        init[a.assignmentId] = a.scores;
      } else {
        const defaults: Record<string, number> = {};
        for (const c of a.cycle.criteria) {
          defaults[c.id] = Math.ceil(c.maxPoints / 2);
        }
        init[a.assignmentId] = defaults;
      }
    }
    return init;
  });
  const [feedbackDrafts, setFeedbackDrafts] = useState<Record<string, string>>({});
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const [filter, setFilter] = useState<"ALL" | "PENDING" | "COMPLETED">("ALL");

  const pendingOpenCount = useMemo(
    () => assignments.filter((a) => a.status === "PENDING" && a.cycle.isOpen).length,
    [assignments]
  );

  const visibleAssignments = useMemo(() => {
    if (filter === "PENDING") return assignments.filter((a) => a.status === "PENDING");
    if (filter === "COMPLETED") return assignments.filter((a) => a.status === "COMPLETED");
    return assignments;
  }, [assignments, filter]);

  const setCriterionScore = (assignmentId: string, criterionId: string, value: number) => {
    setScoreDrafts((prev) => ({
      ...prev,
      [assignmentId]: {
        ...(prev[assignmentId] ?? {}),
        [criterionId]: value,
      },
    }));
  };

  const handleSubmit = async (item: StudentPeerAssignmentItem) => {
    const scores = scoreDrafts[item.assignmentId] ?? {};
    const feedback = (feedbackDrafts[item.assignmentId] ?? "").trim();

    setSubmittingId(item.assignmentId);
    try {
      const res = await fetch("/api/linkedin/peer-evaluations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          assignmentId: item.assignmentId,
          scores,
          feedback,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        toast.error("Submission failed", json.error || "Please check your scores and try again.");
        return;
      }

      const d = json.data as {
        totalScore: number;
        maxScore: number;
        scorePct: number;
        feedback: string;
        submittedAt: string;
      };

      setAssignments((prev) => {
        const next = prev.map((a) =>
          a.assignmentId === item.assignmentId
            ? {
                ...a,
                status: "COMPLETED" as const,
                scores,
                totalScore: d.totalScore,
                maxScore: d.maxScore,
                scorePct: d.scorePct,
                feedback: d.feedback,
                submittedAt: d.submittedAt,
              }
            : a
        );
        const newPending = next.filter((a) => a.status === "PENDING" && a.cycle.isOpen).length;
        onPendingCountChange?.(newPending);
        return next;
      });

      toast.success("Peer evaluation submitted", `Scored ${d.totalScore}/${d.maxScore} (${d.scorePct}%).`);
    } catch {
      toast.error("Network error", "Could not submit peer evaluation.");
    } finally {
      setSubmittingId(null);
    }
  };

  const activeCycle = assignments.find((a) => a.cycle.isOpen)?.cycle ?? assignments[0]?.cycle;

  return (
    <div className="flex flex-col gap-5">
      {/* Cycle Status Banner */}
      {activeCycle && (
        <Card className="p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#e8f0fe] text-[#1a73e8]">
                  <Icon name="shield" className="h-4 w-4" />
                </span>
                <h3 className="text-[14.5px] font-semibold" style={{ color: "var(--text-strong)" }}>
                  Anonymous Peer Evaluation
                </h3>
                <Badge tone={pendingOpenCount > 0 ? "amber" : "green"} dot>
                  {pendingOpenCount > 0 ? `${pendingOpenCount} Pending` : "All Done"}
                </Badge>
              </div>
              <p className="mt-1 text-[12px]" style={{ color: "var(--text-muted)" }}>
                Evaluating posts from <strong>{activeCycle.sourceWeekLabel}</strong> · Deadline:{" "}
                <strong>{formatIstDeadline(activeCycle.deadlineAt)} IST</strong>
                {activeCycle.missedEvalPenaltyPoints > 0 && pendingOpenCount > 0
                  ? ` · Complete on time to avoid -${activeCycle.missedEvalPenaltyPoints} reward pts`
                  : ""}
              </p>
            </div>

            <div className="flex items-center gap-1 rounded-full bg-[var(--surface-inset)] p-1">
              {(["ALL", "PENDING", "COMPLETED"] as const).map((tabKey) => (
                <button
                  key={tabKey}
                  type="button"
                  onClick={() => setFilter(tabKey)}
                  className={cn(
                    "rounded-full px-3 py-1 text-[11.5px] font-medium transition-colors cursor-pointer",
                    filter === tabKey
                      ? "bg-white text-[#1a73e8] shadow-xs"
                      : "text-[var(--text-muted)]"
                  )}
                >
                  {tabKey === "ALL" ? "All" : tabKey === "PENDING" ? "Pending" : "Completed"}
                </button>
              ))}
            </div>
          </div>
        </Card>
      )}

      {/* Assigned Anonymous Posts */}
      {visibleAssignments.length === 0 ? (
        <EmptyState
          icon="users"
          title={
            assignments.length === 0
              ? "No peer evaluations assigned yet"
              : "No evaluations match this filter"
          }
          description={
            assignments.length === 0
              ? "When your mentor starts a weekly peer evaluation cycle, randomly assigned anonymous posts will appear here."
              : "Switch the filter above to view your other assigned evaluations."
          }
        />
      ) : (
        <div className="flex flex-col gap-4">
          {visibleAssignments.map((item, idx) => {
            const draftScores = scoreDrafts[item.assignmentId] ?? {};
            const totalMax = item.cycle.criteria.reduce((s, c) => s + c.maxPoints, 0);
            const currentTotal =
              Math.round(
                item.cycle.criteria.reduce(
                  (s, c) => s + (Number(draftScores[c.id]) || 0),
                  0
                ) * 100
              ) / 100;
            const currentPct =
              totalMax > 0 ? Math.round((currentTotal / totalMax) * 1000) / 10 : 0;
            const isCompleted = item.status === "COMPLETED";
            const canSubmit = !isCompleted && item.cycle.isOpen;

            return (
              <Card key={item.assignmentId} className="p-4 sm:p-5">
                {/* Anonymous Header */}
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#e8f0fe] text-[12px] font-semibold text-[#1a73e8]">
                      #{idx + 1}
                    </span>
                    <div>
                      <p className="text-[13.5px] font-semibold" style={{ color: "var(--text-strong)" }}>
                        Anonymous Peer Post #{idx + 1}
                      </p>
                      <p className="text-[11.5px]" style={{ color: "var(--text-muted)" }}>
                        Posted on {formatDay(item.postedOn, "short")} · Identity hidden
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {isCompleted ? (
                      <Badge tone="green">
                        Submitted · {item.totalScore}/{item.maxScore} ({item.scorePct}%)
                      </Badge>
                    ) : item.cycle.isOpen ? (
                      <Badge tone="amber">Pending Evaluation</Badge>
                    ) : (
                      <Badge tone="red">Window Closed</Badge>
                    )}
                  </div>
                </div>

                {item.caption && (
                  <p
                    className="mb-3 rounded-xl px-3.5 py-2.5 text-[13px]"
                    style={{ background: "var(--surface-inset)", color: "var(--text-strong)" }}
                  >
                    {item.caption}
                  </p>
                )}

                <LinkedinEmbedFrame
                  embedUrl={item.embedUrl}
                  url={item.url}
                  title={`Anonymous Peer Post #${idx + 1}`}
                  compact
                />

                {/* Criteria Rubric */}
                <div
                  className="mt-4 rounded-xl border p-3.5"
                  style={{ borderColor: "var(--line-soft)", background: "var(--surface-inset)" }}
                >
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <p className="text-[12.5px] font-semibold" style={{ color: "var(--text-strong)" }}>
                      Evaluation Criteria
                    </p>
                    <Badge
                      tone={
                        (isCompleted ? item.scorePct ?? 0 : currentPct) >=
                        item.cycle.minPassingScorePct
                          ? "green"
                          : "red"
                      }
                    >
                      Total: {isCompleted ? item.totalScore : currentTotal} / {totalMax} (
                      {isCompleted ? item.scorePct : currentPct}%)
                    </Badge>
                  </div>

                  <div className="flex flex-col gap-3">
                    {item.cycle.criteria.map((c) => {
                      const val = isCompleted
                        ? item.scores[c.id] ?? 0
                        : draftScores[c.id] ?? 0;
                      const integerSteps =
                        Number.isInteger(c.maxPoints) && c.maxPoints <= 10
                          ? Array.from({ length: c.maxPoints + 1 }, (_, n) => n)
                          : null;

                      return (
                        <div
                          key={c.id}
                          className="rounded-lg bg-white p-3 border"
                          style={{ borderColor: "var(--line-soft)" }}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <p className="text-[12.5px] font-medium" style={{ color: "var(--text-strong)" }}>
                                {c.name}
                              </p>
                              {c.description && (
                                <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                                  {c.description}
                                </p>
                              )}
                            </div>
                            <span className="text-[12px] font-semibold tabular-nums text-[#1a73e8]">
                              {val} / {c.maxPoints}
                            </span>
                          </div>

                          {integerSteps ? (
                            <div className="mt-2 flex flex-wrap gap-1.5">
                              {integerSteps.map((step) => (
                                <button
                                  key={step}
                                  type="button"
                                  disabled={!canSubmit}
                                  onClick={() => setCriterionScore(item.assignmentId, c.id, step)}
                                  className={cn(
                                    "h-7 min-w-[28px] rounded-full border px-2 text-[11.5px] font-semibold transition-colors",
                                    canSubmit ? "cursor-pointer" : "cursor-default opacity-80",
                                    val === step
                                      ? "border-[#1a73e8] bg-[#1a73e8] text-white"
                                      : "border-[var(--line-soft)] bg-[var(--surface-inset)] text-[var(--text-muted)]"
                                  )}
                                >
                                  {step}
                                </button>
                              ))}
                            </div>
                          ) : (
                            <input
                              type="range"
                              min={0}
                              max={c.maxPoints}
                              step={0.5}
                              disabled={!canSubmit}
                              value={val}
                              onChange={(e) =>
                                setCriterionScore(item.assignmentId, c.id, Number(e.target.value))
                              }
                              className="mt-2 w-full accent-[#1a73e8]"
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <div className="mt-3">
                    <Textarea
                      rows={2}
                      disabled={!canSubmit}
                      placeholder={
                        isCompleted
                          ? "No feedback written"
                          : "Optional constructive feedback for your peer (anonymous)..."
                      }
                      value={isCompleted ? item.feedback : feedbackDrafts[item.assignmentId] ?? ""}
                      onChange={(e) =>
                        setFeedbackDrafts((prev) => ({
                          ...prev,
                          [item.assignmentId]: e.target.value,
                        }))
                      }
                    />
                  </div>

                  {canSubmit && (
                    <div className="mt-3 flex justify-end">
                      <Button
                        size="sm"
                        icon="check"
                        loading={submittingId === item.assignmentId}
                        onClick={() => handleSubmit(item)}
                      >
                        Submit Anonymous Evaluation
                      </Button>
                    </div>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* My Posts' Peer Evaluation Summary (Anonymous Feedback Received) */}
      {initialMyPostSummaries.length > 0 && (
        <Card className="p-4 sm:p-5">
          <h3 className="text-[14px] font-semibold" style={{ color: "var(--text-strong)" }}>
            Peer Feedback on My Posts
          </h3>
          <p className="mt-0.5 text-[12px]" style={{ color: "var(--text-muted)" }}>
            Aggregated anonymous scores from peers. Passing threshold: {initialMyPostSummaries[0]?.minPassingScorePct ?? 50}%.
          </p>

          <div className="mt-3 flex flex-col gap-3">
            {initialMyPostSummaries.map((p) => {
              const passing =
                p.averagePct === null || p.averagePct >= p.minPassingScorePct;
              return (
                <div
                  key={p.postId}
                  className="rounded-xl border p-3"
                  style={{ borderColor: "var(--line-soft)" }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-[12.5px] font-medium" style={{ color: "var(--text-strong)" }}>
                        Post from {formatDay(p.postedOn, "short")}
                      </p>
                      {p.caption && (
                        <p className="text-[11.5px] line-clamp-1" style={{ color: "var(--text-muted)" }}>
                          {p.caption}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge tone="slate">
                        {p.completedCount}/{p.totalAssigned} reviewed
                      </Badge>
                      {p.averagePct !== null ? (
                        <Badge tone={passing ? "green" : "red"}>
                          {p.averageScore}/{p.averageMaxScore} ({p.averagePct}%)
                        </Badge>
                      ) : (
                        <Badge tone="amber">Awaiting reviews</Badge>
                      )}
                    </div>
                  </div>

                  {p.feedbacks.some((f) => f.feedback) && (
                    <div className="mt-2 flex flex-col gap-1.5 border-t pt-2" style={{ borderColor: "var(--line-soft)" }}>
                      {p.feedbacks
                        .filter((f) => f.feedback)
                        .map((f, i) => (
                          <p key={i} className="text-[11.5px]" style={{ color: "var(--text-muted)" }}>
                            • &ldquo;{f.feedback}&rdquo; ({f.scorePct}%)
                          </p>
                        ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </Card>
      )}
    </div>
  );
}
