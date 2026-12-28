"use client";

import { useMemo, useState } from "react";

import { PersonCell } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Field, Input, Select } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { ConfirmDialog } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { formatDay } from "@/lib/dates";
import type { PeerConfigDTO } from "@/lib/linkedin-peer";
import type { PeerCriterion } from "@/lib/linkedin-peer-core";
import { cn, shortYear } from "@/lib/utils";

const DAY_OFFSET_OPTIONS = [
  { value: 0, label: "Sunday (Day 1)" },
  { value: 1, label: "Monday (Day 2)" },
  { value: 2, label: "Tuesday (Day 3)" },
  { value: 3, label: "Wednesday (Day 4)" },
  { value: 4, label: "Thursday (Day 5)" },
  { value: 5, label: "Friday (Day 6)" },
  { value: 6, label: "Saturday (Day 7)" },
];

export type AdminPeerOverviewData = {
  config: PeerConfigDTO;
  sourceWin: {
    sunday: string;
    saturday: string;
    prevSunday: string;
    nextSunday: string;
    label: string;
  };
  evalWin: {
    sunday: string;
    saturday: string;
    label: string;
  };
  sourcePostCount: number;
  availableUsers: Array<{
    id: string;
    name: string;
    rollNo: string;
    domain: string;
    year: string;
  }>;
  cycles: Array<{
    id: string;
    sourceWeekSunday: string;
    evalWeekSunday: string;
    startsAt: string;
    deadlineAt: string;
    status: string;
    assignedCount: number;
  }>;
  selectedCycle: {
    id: string;
    sourceWeekSunday: string;
    sourceWeekSaturday: string;
    sourceWeekLabel: string;
    evalWeekSunday: string;
    evalWeekSaturday: string;
    evalWeekLabel: string;
    startsAt: string;
    deadlineAt: string;
    status: string;
    isOpen: boolean;
    isPastDeadline: boolean;
    criteria: PeerCriterion[];
    minPassingScorePct: number;
    lowScorePenaltyPoints: number;
    missedEvalPenaltyPoints: number;
    totalAssignments: number;
    completedAssignments: number;
    postSummaries: Array<{
      postId: string;
      url: string;
      caption: string;
      postedOn: string;
      author: { id: string; name: string; rollNo: string; domain: string; year: string };
      totalAssigned: number;
      completedCount: number;
      averageScore: number | null;
      averageMaxScore: number | null;
      averagePct: number | null;
      isLowScore: boolean;
      reviews: Array<{
        assignmentId: string;
        evaluator: { id: string; name: string; rollNo: string; domain: string; year: string };
        status: string;
        totalScore: number | null;
        maxScore: number | null;
        scorePct: number | null;
        feedback: string;
        submittedAt: string | null;
      }>;
    }>;
    evaluators: Array<{
      id: string;
      name: string;
      rollNo: string;
      domain: string;
      year: string;
      pending: number;
      completed: number;
      reviews: Array<{
        assignmentId: string;
        postId: string;
        postUrl: string;
        postedOn: string;
        postAuthor: { id: string; name: string; rollNo: string; domain: string; year: string };
        status: string;
        scores: Record<string, number>;
        totalScore: number | null;
        maxScore: number | null;
        scorePct: number | null;
        feedback: string;
        submittedAt: string | null;
      }>;
    }>;
  } | null;
};

export function LinkedinPeerAdminPanel({
  initialOverview,
  options,
}: {
  initialOverview: AdminPeerOverviewData;
  options: { domains: string[]; years: string[] };
}) {
  const toast = useToast();
  const [overview, setOverview] = useState<AdminPeerOverviewData>(initialOverview);
  const [configDraft, setConfigDraft] = useState<PeerConfigDTO>(initialOverview.config);
  const [savingConfig, setSavingConfig] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [loadingWeek, setLoadingWeek] = useState(false);
  const [confirmRegenerateOpen, setConfirmRegenerateOpen] = useState(false);
  const [confirmRevokeOpen, setConfirmRevokeOpen] = useState(false);
  const [revoking, setRevoking] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(true);
  const [resultTab, setResultTab] = useState<"POSTS" | "EVALUATORS">("POSTS");
  const [expandedPostId, setExpandedPostId] = useState<string | null>(null);
  const [expandedEvaluatorId, setExpandedEvaluatorId] = useState<string | null>(null);
  const [authorQuery, setAuthorQuery] = useState("");
  const [search, setSearch] = useState("");

  const totalCriteriaMax = useMemo(
    () =>
      Math.round(
        configDraft.criteria.reduce((s, c) => s + (Number(c.maxPoints) || 0), 0) * 100
      ) / 100,
    [configDraft.criteria]
  );

  const loadSourceWeek = async (sourceWeekSunday: string) => {
    setLoadingWeek(true);
    try {
      const res = await fetch(
        `/api/console/linkedin/peer-cycles?sourceWeek=${encodeURIComponent(sourceWeekSunday)}`,
        { cache: "no-store" }
      );
      const json = await res.json();
      if (!res.ok || !json.ok) {
        toast.error("Failed to load week", json.error || "Please try again.");
        return;
      }
      setOverview(json.data);
    } catch {
      toast.error("Network error", "Could not load peer evaluation cycle.");
    } finally {
      setLoadingWeek(false);
    }
  };

  const saveConfig = async () => {
    if (configDraft.criteria.length === 0) {
      toast.error("Criteria required", "Add at least one evaluation criterion.");
      return;
    }
    setSavingConfig(true);
    try {
      const res = await fetch("/api/console/linkedin/peer-config", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enabled: configDraft.enabled,
          postsPerEvaluator: Number(configDraft.postsPerEvaluator),
          eligibleRoles: configDraft.eligibleRoles,
          eligibleYears: configDraft.eligibleYears,
          eligibleDomains: configDraft.eligibleDomains,
          postSourceUserIds: configDraft.postSourceUserIds,
          criteria: configDraft.criteria.map((c) => ({
            id: c.id,
            name: c.name.trim(),
            description: c.description.trim(),
            maxPoints: Number(c.maxPoints),
          })),
          minPassingScorePct: Number(configDraft.minPassingScorePct),
          lowScorePenaltyPoints: Number(configDraft.lowScorePenaltyPoints),
          missedEvalPenaltyPoints: Number(configDraft.missedEvalPenaltyPoints),
          evalStartOffsetDays: Number(configDraft.evalStartOffsetDays),
          evalStartTime: configDraft.evalStartTime,
          evalEndOffsetDays: Number(configDraft.evalEndOffsetDays),
          evalEndTime: configDraft.evalEndTime,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        toast.error("Save failed", json.error || "Invalid configuration.");
        return;
      }
      setConfigDraft(json.data);
      setOverview((prev) => ({ ...prev, config: json.data }));
      toast.success("Peer evaluation settings saved");
    } catch {
      toast.error("Network error", "Could not save settings.");
    } finally {
      setSavingConfig(false);
    }
  };

  const triggerAssignment = async (forceRegenerate: boolean) => {
    setGenerating(true);
    try {
      const res = await fetch("/api/console/linkedin/peer-cycles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceWeekSunday: overview.sourceWin.sunday,
          forceRegenerate,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        toast.error("Assignment failed", json.error || "Could not assign peer evaluations.");
        return;
      }
      setOverview(json.data);
      setConfirmRegenerateOpen(false);
      toast.success(
        forceRegenerate ? "Peer evaluations re-assigned" : "Peer evaluations assigned",
        `${json.data.selectedCycle?.totalAssignments ?? 0} anonymous review tasks created.`
      );
    } catch {
      toast.error("Network error", "Could not assign peer evaluations.");
    } finally {
      setGenerating(false);
    }
  };

  const toggleCycleStatus = async () => {
    if (!overview.selectedCycle) return;
    const nextStatus = overview.selectedCycle.status === "ACTIVE" ? "CLOSED" : "ACTIVE";
    try {
      const res = await fetch("/api/console/linkedin/peer-cycles", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cycleId: overview.selectedCycle.id, status: nextStatus }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        toast.error("Update failed", json.error || "Could not update cycle status.");
        return;
      }
      setOverview(json.data);
      toast.success(nextStatus === "CLOSED" ? "Cycle closed" : "Cycle reopened");
    } catch {
      toast.error("Network error", "Could not update cycle status.");
    }
  };

  const revokeCycle = async () => {
    if (!overview.selectedCycle) return;
    setRevoking(true);
    try {
      const res = await fetch(
        `/api/console/linkedin/peer-cycles?cycleId=${encodeURIComponent(overview.selectedCycle.id)}`,
        { method: "DELETE" }
      );
      const json = await res.json();
      if (!res.ok || !json.ok) {
        toast.error("Revoke failed", json.error || "Could not revoke peer evaluations.");
        return;
      }
      setOverview(json.data);
      setConfirmRevokeOpen(false);
      toast.success("Peer evaluations revoked", "All assignments for this week were removed.");
    } catch {
      toast.error("Network error", "Could not revoke peer evaluations.");
    } finally {
      setRevoking(false);
    }
  };

  const toggleArrayValue = (key: "eligibleRoles" | "eligibleYears" | "eligibleDomains", val: string) => {
    setConfigDraft((prev) => {
      const cur = prev[key];
      const next = cur.includes(val) ? cur.filter((x) => x !== val) : [...cur, val];
      if (key === "eligibleRoles" && next.length === 0) return prev;
      return { ...prev, [key]: next };
    });
  };

  const addCriterion = () => {
    setConfigDraft((prev) => ({
      ...prev,
      criteria: [
        ...prev.criteria,
        {
          id: `crit_${Date.now().toString(36)}`,
          name: "New Criterion",
          description: "",
          maxPoints: 5,
        },
      ],
    }));
  };

  const updateCriterion = (index: number, patch: Partial<PeerCriterion>) => {
    setConfigDraft((prev) => ({
      ...prev,
      criteria: prev.criteria.map((c, i) => (i === index ? { ...c, ...patch } : c)),
    }));
  };

  const removeCriterion = (index: number) => {
    setConfigDraft((prev) => {
      if (prev.criteria.length <= 1) return prev;
      return { ...prev, criteria: prev.criteria.filter((_, i) => i !== index) };
    });
  };

  const cycle = overview.selectedCycle;
  const lowScoreCount = cycle ? cycle.postSummaries.filter((p) => p.isLowScore).length : 0;
  const missedEvalCount = cycle
    ? cycle.evaluators.filter((e) => cycle.isPastDeadline && e.pending > 0).length
    : 0;

  const filteredPosts = useMemo(() => {
    if (!cycle) return [];
    const q = search.trim().toLowerCase();
    if (!q) return cycle.postSummaries;
    return cycle.postSummaries.filter(
      (p) =>
        p.author.name.toLowerCase().includes(q) ||
        p.author.rollNo.toLowerCase().includes(q) ||
        p.author.domain.toLowerCase().includes(q) ||
        p.caption.toLowerCase().includes(q)
    );
  }, [cycle, search]);

  const filteredEvaluators = useMemo(() => {
    if (!cycle) return [];
    const q = search.trim().toLowerCase();
    if (!q) return cycle.evaluators;
    return cycle.evaluators.filter(
      (e) =>
        e.name.toLowerCase().includes(q) ||
        e.rollNo.toLowerCase().includes(q) ||
        e.domain.toLowerCase().includes(q)
    );
  }, [cycle, search]);

  return (
    <div className="flex flex-col gap-5">
      {/* Cycle Week Selector & Assignment Banner */}
      <Card className="p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#e8f0fe] text-[#1a73e8]">
                <Icon name="users" className="h-4 w-4" />
              </span>
              <h2 className="text-[15px] font-semibold" style={{ color: "var(--text-strong)" }}>
                Weekly Peer Evaluation Cycle
              </h2>
              <Badge tone={configDraft.enabled ? "green" : "slate"} dot>
                {configDraft.enabled ? "Auto-enabled" : "Manual"}
              </Badge>
            </div>
            <p className="mt-1 text-[12.5px]" style={{ color: "var(--text-muted)" }}>
              Posts submitted in <strong>{overview.sourceWin.label}</strong> ({overview.sourcePostCount}{" "}
              posts) are randomly &amp; anonymously evaluated in{" "}
              <strong>{overview.evalWin.label}</strong>.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              icon="chevron-left"
              disabled={loadingWeek}
              onClick={() => loadSourceWeek(overview.sourceWin.prevSunday)}
            >
              Prev Week
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={loadingWeek}
              onClick={() => loadSourceWeek(overview.sourceWin.nextSunday)}
            >
              Next Week
              <Icon name="chevron-right" className="h-3.5 w-3.5" />
            </Button>
            {cycle ? (
              <>
                <Button
                  size="sm"
                  variant="secondary"
                  loading={generating}
                  onClick={() => setConfirmRegenerateOpen(true)}
                >
                  Re-assign Randomly
                </Button>
                <Button size="sm" variant="secondary" onClick={toggleCycleStatus}>
                  {cycle.status === "ACTIVE" ? "Close Cycle" : "Reopen Cycle"}
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  icon="trash"
                  loading={revoking}
                  onClick={() => setConfirmRevokeOpen(true)}
                >
                  Revoke Assignments
                </Button>
              </>
            ) : (
              <Button
                size="sm"
                icon="sparkle"
                loading={generating}
                disabled={overview.sourcePostCount === 0}
                onClick={() => triggerAssignment(false)}
              >
                Assign Peer Evaluations
              </Button>
            )}
          </div>
        </div>

        {cycle && (
          <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div
              className="rounded-xl border px-3 py-2.5"
              style={{ borderColor: "var(--line-soft)", background: "var(--surface-inset)" }}
            >
              <p className="text-[11px] font-medium" style={{ color: "var(--text-muted)" }}>
                Assigned Reviews
              </p>
              <p className="mt-0.5 text-[18px] font-semibold tabular-nums" style={{ color: "var(--text-strong)" }}>
                {cycle.totalAssignments}
              </p>
            </div>
            <div
              className="rounded-xl border px-3 py-2.5"
              style={{ borderColor: "var(--line-soft)", background: "var(--surface-inset)" }}
            >
              <p className="text-[11px] font-medium" style={{ color: "var(--text-muted)" }}>
                Completed
              </p>
              <p className="mt-0.5 text-[18px] font-semibold tabular-nums text-[#1e8e3e]">
                {cycle.completedAssignments} / {cycle.totalAssignments}
              </p>
            </div>
            <div
              className="rounded-xl border px-3 py-2.5"
              style={{ borderColor: "var(--line-soft)", background: "var(--surface-inset)" }}
            >
              <p className="text-[11px] font-medium" style={{ color: "var(--text-muted)" }}>
                Below {cycle.minPassingScorePct}% Threshold
              </p>
              <p
                className={cn(
                  "mt-0.5 text-[18px] font-semibold tabular-nums",
                  lowScoreCount > 0 ? "text-[#d93025]" : "text-[#1e8e3e]"
                )}
              >
                {lowScoreCount}
              </p>
            </div>
            <div
              className="rounded-xl border px-3 py-2.5"
              style={{ borderColor: "var(--line-soft)", background: "var(--surface-inset)" }}
            >
              <p className="text-[11px] font-medium" style={{ color: "var(--text-muted)" }}>
                Missed Evaluators
              </p>
              <p
                className={cn(
                  "mt-0.5 text-[18px] font-semibold tabular-nums",
                  missedEvalCount > 0 ? "text-[#d93025]" : "text-[#1e8e3e]"
                )}
              >
                {missedEvalCount}
              </p>
            </div>
          </div>
        )}
      </Card>

      {/* Admin Settings Card */}
      <Card className="p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-[14.5px] font-semibold" style={{ color: "var(--text-strong)" }}>
              Peer Evaluation Rules &amp; Criteria
            </h3>
            <p className="text-[12px]" style={{ color: "var(--text-muted)" }}>
              Control post count, eligible evaluators, rubric criteria, evaluation window, and reward penalties.
            </p>
          </div>
          <Button size="sm" variant="ghost" onClick={() => setSettingsOpen((v) => !v)}>
            {settingsOpen ? "Hide Settings" : "Edit Settings"}
          </Button>
        </div>

        {settingsOpen && (
          <div className="mt-4 flex flex-col gap-5 border-t pt-4" style={{ borderColor: "var(--line-soft)" }}>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="flex items-center justify-between rounded-xl border px-3.5 py-2.5" style={{ borderColor: "var(--line-soft)" }}>
                <div>
                  <p className="text-[12.5px] font-medium" style={{ color: "var(--text-strong)" }}>
                    Auto-Assign Weekly
                  </p>
                  <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                    Week N posts → Week N+1
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={configDraft.enabled}
                  onChange={(e) => setConfigDraft((p) => ({ ...p, enabled: e.target.checked }))}
                  className="h-4 w-4 accent-[#1a73e8] cursor-pointer"
                />
              </div>

              <Field label="Posts per Evaluator">
                <Input
                  type="number"
                  min={1}
                  max={20}
                  value={configDraft.postsPerEvaluator}
                  onChange={(e) =>
                    setConfigDraft((p) => ({ ...p, postsPerEvaluator: Number(e.target.value) || 1 }))
                  }
                />
              </Field>

              <Field label={`Min Passing Score % (${Math.round((configDraft.minPassingScorePct / 100) * totalCriteriaMax * 10) / 10} / ${totalCriteriaMax} pts)`}>
                <Input
                  type="number"
                  min={0}
                  max={100}
                  step={1}
                  value={configDraft.minPassingScorePct}
                  onChange={(e) =>
                    setConfigDraft((p) => ({ ...p, minPassingScorePct: Number(e.target.value) || 0 }))
                  }
                />
              </Field>

              <div className="grid grid-cols-2 gap-2">
                <Field label="Low Score Penalty">
                  <Input
                    type="number"
                    min={0}
                    max={50}
                    step={0.05}
                    value={configDraft.lowScorePenaltyPoints}
                    onChange={(e) =>
                      setConfigDraft((p) => ({
                        ...p,
                        lowScorePenaltyPoints: Number(e.target.value) || 0,
                      }))
                    }
                  />
                </Field>
                <Field label="Missed Eval Penalty">
                  <Input
                    type="number"
                    min={0}
                    max={50}
                    step={0.05}
                    value={configDraft.missedEvalPenaltyPoints}
                    onChange={(e) =>
                      setConfigDraft((p) => ({
                        ...p,
                        missedEvalPenaltyPoints: Number(e.target.value) || 0,
                      }))
                    }
                  />
                </Field>
              </div>
            </div>

            {/* Evaluation Window */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Eval Window Starts (Next Week)">
                <Select
                  value={configDraft.evalStartOffsetDays}
                  onChange={(e) =>
                    setConfigDraft((p) => ({ ...p, evalStartOffsetDays: Number(e.target.value) }))
                  }
                >
                  {DAY_OFFSET_OPTIONS.map((d) => (
                    <option key={d.value} value={d.value}>
                      {d.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Start Time (IST)">
                <Input
                  type="time"
                  value={configDraft.evalStartTime}
                  onChange={(e) => setConfigDraft((p) => ({ ...p, evalStartTime: e.target.value }))}
                />
              </Field>
              <Field label="Eval Window Ends (Next Week)">
                <Select
                  value={configDraft.evalEndOffsetDays}
                  onChange={(e) =>
                    setConfigDraft((p) => ({ ...p, evalEndOffsetDays: Number(e.target.value) }))
                  }
                >
                  {DAY_OFFSET_OPTIONS.map((d) => (
                    <option key={d.value} value={d.value}>
                      {d.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="End Time (IST)">
                <Input
                  type="time"
                  value={configDraft.evalEndTime}
                  onChange={(e) => setConfigDraft((p) => ({ ...p, evalEndTime: e.target.value }))}
                />
              </Field>
            </div>

            {/* Target Evaluators */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div>
                <p className="mb-1.5 text-[12px] font-medium" style={{ color: "var(--text-muted)" }}>
                  Target Cohort Roles (Evaluators &amp; Posts)
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {["STUDENT", "STUDENT_ADMIN", "ADMIN"].map((role) => {
                    const active = configDraft.eligibleRoles.includes(role);
                    return (
                      <button
                        key={role}
                        type="button"
                        onClick={() => toggleArrayValue("eligibleRoles", role)}
                        className={cn(
                          "rounded-full border px-3 py-1 text-[11.5px] font-medium transition-colors cursor-pointer",
                          active
                            ? "border-[#1a73e8] bg-[#e8f0fe] text-[#1a73e8]"
                            : "border-[var(--line-soft)] text-[var(--text-muted)]"
                        )}
                      >
                        {role.replace("_", " ")}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <p className="mb-1.5 text-[12px] font-medium" style={{ color: "var(--text-muted)" }}>
                  Target Years (empty = All)
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {options.years.map((y) => {
                    const active = configDraft.eligibleYears.includes(y);
                    return (
                      <button
                        key={y}
                        type="button"
                        onClick={() => toggleArrayValue("eligibleYears", y)}
                        className={cn(
                          "rounded-full border px-3 py-1 text-[11.5px] font-medium transition-colors cursor-pointer",
                          active
                            ? "border-[#1a73e8] bg-[#e8f0fe] text-[#1a73e8]"
                            : "border-[var(--line-soft)] text-[var(--text-muted)]"
                        )}
                      >
                        {shortYear(y)}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <p className="mb-1.5 text-[12px] font-medium" style={{ color: "var(--text-muted)" }}>
                  Target Domains (empty = All)
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {options.domains.map((d) => {
                    const active = configDraft.eligibleDomains.includes(d);
                    return (
                      <button
                        key={d}
                        type="button"
                        onClick={() => toggleArrayValue("eligibleDomains", d)}
                        className={cn(
                          "rounded-full border px-3 py-1 text-[11.5px] font-medium transition-colors cursor-pointer",
                          active
                            ? "border-[#1a73e8] bg-[#e8f0fe] text-[#1a73e8]"
                            : "border-[var(--line-soft)] text-[var(--text-muted)]"
                        )}
                      >
                        {d}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Specific Post Authors Filter (optional) */}
            <div className="rounded-xl border p-3.5" style={{ borderColor: "var(--line-soft)", background: "var(--surface-inset)" }}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-[12.5px] font-semibold" style={{ color: "var(--text-strong)" }}>
                    Specific Post Authors to Evaluate{" "}
                    <span className="font-normal text-[var(--text-muted)]">
                      ({configDraft.postSourceUserIds.length === 0 ? "All students' posts included" : `${configDraft.postSourceUserIds.length} selected`})
                    </span>
                  </p>
                  <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                    Select specific users if only their posts should be sent for peer evaluation. Leave empty to include everyone.
                  </p>
                </div>
                {configDraft.postSourceUserIds.length > 0 && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setConfigDraft((p) => ({ ...p, postSourceUserIds: [] }))}
                  >
                    Clear All (Include Everyone)
                  </Button>
                )}
              </div>

              {configDraft.postSourceUserIds.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {configDraft.postSourceUserIds.map((uid) => {
                    const u = overview.availableUsers.find((x) => x.id === uid);
                    if (!u) return null;
                    return (
                      <button
                        key={uid}
                        type="button"
                        onClick={() =>
                          setConfigDraft((p) => ({
                            ...p,
                            postSourceUserIds: p.postSourceUserIds.filter((id) => id !== uid),
                          }))
                        }
                        className="inline-flex items-center gap-1 rounded-full border border-[#1a73e8] bg-[#e8f0fe] px-2.5 py-0.5 text-[11.5px] font-medium text-[#1a73e8] cursor-pointer"
                      >
                        {u.name} ({u.rollNo})
                        <span aria-hidden="true">×</span>
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="mt-2.5">
                <Input
                  placeholder="Search student name or roll no to add/remove..."
                  value={authorQuery}
                  onChange={(e) => setAuthorQuery(e.target.value)}
                />
                {authorQuery.trim().length > 0 && (
                  <div
                    className="mt-1.5 max-h-44 overflow-y-auto rounded-xl border bg-white p-1.5"
                    style={{ borderColor: "var(--line-soft)" }}
                  >
                    {overview.availableUsers
                      .filter((u) => {
                        const q = authorQuery.trim().toLowerCase();
                        return (
                          u.name.toLowerCase().includes(q) ||
                          u.rollNo.toLowerCase().includes(q) ||
                          u.domain.toLowerCase().includes(q)
                        );
                      })
                      .slice(0, 25)
                      .map((u) => {
                        const selected = configDraft.postSourceUserIds.includes(u.id);
                        return (
                          <button
                            key={u.id}
                            type="button"
                            onClick={() =>
                              setConfigDraft((p) => ({
                                ...p,
                                postSourceUserIds: selected
                                  ? p.postSourceUserIds.filter((id) => id !== u.id)
                                  : [...p.postSourceUserIds, u.id],
                              }))
                            }
                            className={cn(
                              "flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[12px] transition-colors cursor-pointer",
                              selected
                                ? "bg-[#e8f0fe] text-[#1a73e8] font-medium"
                                : "hover:bg-[var(--surface-inset)] text-[var(--text-strong)]"
                            )}
                          >
                            <span>
                              {u.name} <span className="text-[11px] opacity-75">({u.rollNo} · {u.domain})</span>
                            </span>
                            <span className="text-[11px] font-semibold">{selected ? "Selected" : "+ Add"}</span>
                          </button>
                        );
                      })}
                  </div>
                )}
              </div>
            </div>

            {/* Criteria Builder */}
            <div>
              <div className="mb-2 flex items-center justify-between gap-2">
                <div>
                  <p className="text-[12.5px] font-semibold" style={{ color: "var(--text-strong)" }}>
                    Evaluation Criteria ({totalCriteriaMax} pts total)
                  </p>
                </div>
                <Button size="sm" variant="secondary" icon="plus" onClick={addCriterion}>
                  Add Criterion
                </Button>
              </div>
              <div className="flex flex-col gap-2">
                {configDraft.criteria.map((c, idx) => (
                  <div
                    key={c.id}
                    className="grid grid-cols-1 gap-2 rounded-xl border p-2.5 sm:grid-cols-12 sm:items-center"
                    style={{ borderColor: "var(--line-soft)", background: "var(--surface-inset)" }}
                  >
                    <div className="sm:col-span-4">
                      <Input
                        placeholder="Criterion name"
                        value={c.name}
                        onChange={(e) => updateCriterion(idx, { name: e.target.value })}
                      />
                    </div>
                    <div className="sm:col-span-5">
                      <Input
                        placeholder="Guidance / description"
                        value={c.description}
                        onChange={(e) => updateCriterion(idx, { description: e.target.value })}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <Input
                        type="number"
                        min={0.5}
                        max={100}
                        step={0.5}
                        placeholder="Max pts"
                        value={c.maxPoints}
                        onChange={(e) =>
                          updateCriterion(idx, { maxPoints: Number(e.target.value) || 1 })
                        }
                      />
                    </div>
                    <div className="flex justify-end sm:col-span-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={configDraft.criteria.length <= 1}
                        onClick={() => removeCriterion(idx)}
                      >
                        <Icon name="trash" className="h-4 w-4 text-[#d93025]" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-end">
              <Button icon="check" loading={savingConfig} onClick={saveConfig}>
                Save Peer Evaluation Settings
              </Button>
            </div>
          </div>
        )}
      </Card>

      {/* Results & Audit Table */}
      {!cycle ? (
        <EmptyState
          icon="users"
          title="No peer evaluation cycle for this week yet"
          description={`Select a week with submitted posts and click "Assign Peer Evaluations" (or enable Auto-Assign Weekly) to distribute ${overview.sourcePostCount} posts anonymously.`}
        />
      ) : (
        <Card className="p-4 sm:p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 rounded-full bg-[var(--surface-inset)] p-1">
              <button
                type="button"
                onClick={() => setResultTab("POSTS")}
                className={cn(
                  "rounded-full px-3.5 py-1.5 text-[12px] font-medium transition-colors cursor-pointer",
                  resultTab === "POSTS"
                    ? "bg-white text-[#1a73e8] shadow-xs"
                    : "text-[var(--text-muted)]"
                )}
              >
                Posts &amp; Scores ({cycle.postSummaries.length})
              </button>
              <button
                type="button"
                onClick={() => setResultTab("EVALUATORS")}
                className={cn(
                  "rounded-full px-3.5 py-1.5 text-[12px] font-medium transition-colors cursor-pointer",
                  resultTab === "EVALUATORS"
                    ? "bg-white text-[#1a73e8] shadow-xs"
                    : "text-[var(--text-muted)]"
                )}
              >
                Evaluators ({cycle.evaluators.length})
              </button>
            </div>

            <div className="w-full sm:w-64">
              <Input
                placeholder="Search student, roll no, domain..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          </div>

          {resultTab === "POSTS" ? (
            <div className="flex flex-col gap-2.5">
              {filteredPosts.map((p) => {
                const expanded = expandedPostId === p.postId;
                return (
                  <div
                    key={p.postId}
                    className="rounded-xl border p-3"
                    style={{ borderColor: "var(--line-soft)" }}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-3">
                        <PersonCell
                          name={p.author.name}
                          meta={`${p.author.rollNo} · ${p.author.domain} · ${shortYear(p.author.year)}`}
                        />
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[11.5px]" style={{ color: "var(--text-muted)" }}>
                          {formatDay(p.postedOn, "short")}
                        </span>
                        <Badge tone="slate">
                          {p.completedCount}/{p.totalAssigned} reviewed
                        </Badge>
                        {p.averagePct !== null ? (
                          <Badge tone={p.isLowScore ? "red" : "green"}>
                            {p.averageScore}/{p.averageMaxScore} ({p.averagePct}%)
                          </Badge>
                        ) : (
                          <Badge tone="amber">Awaiting reviews</Badge>
                        )}
                        <a
                          href={p.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[12px] font-medium text-[#1a73e8] hover:underline"
                        >
                          Open Post
                        </a>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setExpandedPostId(expanded ? null : p.postId)}
                        >
                          {expanded ? "Hide" : "Inspect"}
                        </Button>
                      </div>
                    </div>

                    {expanded && (
                      <div className="mt-3 flex flex-col gap-2 border-t pt-3" style={{ borderColor: "var(--line-soft)" }}>
                        {p.reviews.map((r) => (
                          <div
                            key={r.assignmentId}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2 text-[12px]"
                            style={{ background: "var(--surface-inset)" }}
                          >
                            <div>
                              <span className="font-medium" style={{ color: "var(--text-strong)" }}>
                                Evaluator: {r.evaluator.name} ({r.evaluator.rollNo})
                              </span>
                              {r.feedback && (
                                <p className="mt-0.5 text-[11.5px]" style={{ color: "var(--text-muted)" }}>
                                  &ldquo;{r.feedback}&rdquo;
                                </p>
                              )}
                            </div>
                            <Badge tone={r.status === "COMPLETED" ? "blue" : "amber"}>
                              {r.status === "COMPLETED"
                                ? `${r.totalScore}/${r.maxScore} (${r.scorePct}%)`
                                : "Pending"}
                            </Badge>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="flex flex-col gap-2.5">
              {filteredEvaluators.map((ev) => {
                const missed = cycle.isPastDeadline && ev.pending > 0;
                const expanded = expandedEvaluatorId === ev.id;
                return (
                  <div
                    key={ev.id}
                    className="rounded-xl border p-3"
                    style={{ borderColor: "var(--line-soft)" }}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <PersonCell
                        name={ev.name}
                        meta={`${ev.rollNo} · ${ev.domain} · ${shortYear(ev.year)}`}
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={ev.pending === 0 ? "green" : missed ? "red" : "amber"}>
                          {ev.completed}/{ev.completed + ev.pending} done
                        </Badge>
                        {missed && (
                          <span className="text-[11px] font-medium text-[#d93025]">
                            -{cycle.missedEvalPenaltyPoints} pts penalty
                          </span>
                        )}
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setExpandedEvaluatorId(expanded ? null : ev.id)}
                        >
                          {expanded ? "Hide Reviews" : `View Reviews (${ev.reviews.length})`}
                        </Button>
                      </div>
                    </div>

                    {expanded && (
                      <div className="mt-3 flex flex-col gap-2 border-t pt-3" style={{ borderColor: "var(--line-soft)" }}>
                        {ev.reviews.map((r) => (
                          <div
                            key={r.assignmentId}
                            className="flex flex-col gap-1.5 rounded-lg px-3 py-2.5 text-[12px]"
                            style={{ background: "var(--surface-inset)" }}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <span className="font-semibold" style={{ color: "var(--text-strong)" }}>
                                  Post by {r.postAuthor.name} ({r.postAuthor.rollNo})
                                </span>
                                <span className="ml-2 text-[11px]" style={{ color: "var(--text-muted)" }}>
                                  Posted {formatDay(r.postedOn, "short")}
                                </span>
                              </div>
                              <div className="flex items-center gap-2">
                                <Badge tone={r.status === "COMPLETED" ? "blue" : "amber"}>
                                  {r.status === "COMPLETED"
                                    ? `${r.totalScore}/${r.maxScore} (${r.scorePct}%)`
                                    : "Pending"}
                                </Badge>
                                <a
                                  href={r.postUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-[11.5px] font-medium text-[#1a73e8] hover:underline"
                                >
                                  Open Post
                                </a>
                              </div>
                            </div>

                            {r.status === "COMPLETED" && (
                              <div className="flex flex-wrap gap-1.5">
                                {cycle.criteria.map((c) => (
                                  <span
                                    key={c.id}
                                    className="rounded-md bg-white px-2 py-0.5 text-[11px] border"
                                    style={{ borderColor: "var(--line-soft)", color: "var(--text-muted)" }}
                                  >
                                    {c.name}: <strong className="text-[var(--text-strong)]">{r.scores[c.id] ?? 0}/{c.maxPoints}</strong>
                                  </span>
                                ))}
                              </div>
                            )}

                            {r.feedback && (
                              <p className="text-[11.5px]" style={{ color: "var(--text-muted)" }}>
                                &ldquo;{r.feedback}&rdquo;
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      )}

      <ConfirmDialog
        open={confirmRegenerateOpen}
        title="Re-assign Peer Evaluations?"
        message="This will replace the current cycle's assignments and any submitted reviews for this week with a fresh random distribution."
        confirmLabel="Re-assign Randomly"
        destructive
        loading={generating}
        onClose={() => setConfirmRegenerateOpen(false)}
        onConfirm={() => triggerAssignment(true)}
      />

      <ConfirmDialog
        open={confirmRevokeOpen}
        title="Revoke All Peer Evaluation Assignments?"
        message="This will permanently delete all assigned peer reviews and submitted scores for this week, and clear any pending peer evaluation requirements or penalties."
        confirmLabel="Revoke Assignments"
        destructive
        loading={revoking}
        onClose={() => setConfirmRevokeOpen(false)}
        onConfirm={revokeCycle}
      />
    </div>
  );
}
