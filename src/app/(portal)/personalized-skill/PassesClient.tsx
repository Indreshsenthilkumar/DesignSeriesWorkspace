"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon } from "@/components/ui/Icon";
import { useToast } from "@/components/ui/Toast";
import { formatDay } from "@/lib/dates";
import { buildStudentSkillProfile, type ImportedPSkillRecord } from "@/lib/ps-skills";
import {
  getPsSlotDisplayState,
  splitCourseAndLevel,
  type PsSlotDisplayState,
} from "@/lib/ps-slot";
import { cn } from "@/lib/utils";
import { MySkillsView } from "./MySkillsView";

export type PassRow = {
  id: string;
  date: string;
  fromTime: string;
  toTime: string;
  destination: string;
  reason: string;
  category: string;
  status: string;
  passCode: string;
  remark: string;
  reviewerName: string | null;
  reviewedAt: string | null;
  createdAt: string;
};

export type PassHolder = {
  name: string;
  rollNo: string;
  department: string;
  year: string;
  domain: string;
  mentorName: string;
};

export function PassesClient({
  passes,
  importedProfile = null,
  holder,
}: {
  passes: PassRow[];
  importedProfile?: ImportedPSkillRecord | null;
  holder: PassHolder;
}) {
  const router = useRouter();
  const toast = useToast();

  const [activeTab, setActiveTab] = useState<"slots" | "skills">("slots");
  const [now, setNow] = useState<Date>(() => new Date());
  const [statusFilter, setStatusFilter] = useState<"ALL" | PsSlotDisplayState>("ALL");

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(id);
  }, []);

  const skillProfile = useMemo(
    () => buildStudentSkillProfile(passes, now, importedProfile),
    [passes, now, importedProfile]
  );

  const filteredPasses = useMemo(() => {
    if (statusFilter === "ALL") return passes;
    return passes.filter((p) => getPsSlotDisplayState(p.status, p.date, p.toTime, now) === statusFilter);
  }, [passes, statusFilter, now]);

  return (
    <div className="space-y-4">
      {/* Primary PS Slot Section Tabs: My Slots | My Skills */}
      <div className="flex items-center justify-between gap-2">
        <div
          className="inline-flex items-center gap-1 rounded-full border p-1"
          style={{ borderColor: "var(--line-default)", background: "var(--surface-raised)" }}
        >
          {[
            { key: "slots" as const, label: `My Slots (${passes.length})` },
            { key: "skills" as const, label: `My Skills (${skillProfile.totalSkills})` },
          ].map((tab) => {
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={cn(
                  "h-8 rounded-full px-4 text-[12.5px] font-medium transition-colors cursor-pointer",
                  active
                    ? "bg-[var(--color-brand-blue)] text-white"
                    : "text-[var(--text-muted)] hover:text-[var(--text-strong)]"
                )}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {activeTab === "skills" ? (
        <MySkillsView
          profile={skillProfile}
          holder={holder}
          onGoToSlots={() => setActiveTab("slots")}
        />
      ) : (
        <>
          {/* Clean Google-style action + filter bar */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div
              className="inline-flex flex-wrap items-center gap-1 rounded-full border p-1"
              style={{ borderColor: "var(--line-default)", background: "var(--surface-raised)" }}
            >
              {[
                { key: "ALL", label: `All (${passes.length})` },
                { key: "SCHEDULED", label: "Scheduled" },
                { key: "AWAITING_STATUS", label: "Pending Status" },
                { key: "COMPLETED", label: "Completed" },
                { key: "NOT_COMPLETED", label: "Not Completed" },
              ].map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setStatusFilter(tab.key as typeof statusFilter)}
                  className={cn(
                    "h-7 rounded-full px-3 text-[12px] font-medium transition-colors cursor-pointer",
                    statusFilter === tab.key
                      ? "bg-[var(--color-brand-blue)] text-white"
                      : "text-[var(--text-muted)] hover:text-[var(--text-strong)]"
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <Button
              icon="calendar"
              onClick={() => router.push("/checkin?tab=activities")}
              className="rounded-full"
            >
              Book in Activity Schedule
            </Button>
          </div>

          {filteredPasses.length === 0 ? (
            <EmptyState
              title={passes.length === 0 ? "No PS slots" : "No matching slots"}
              description={
                passes.length === 0
                  ? "Book Personalized Skill slots from the Activity Schedule page."
                  : "Switch filter tab."
              }
              action={
                passes.length === 0 ? (
                  <Button
                    icon="calendar"
                    onClick={() => router.push("/checkin?tab=activities")}
                    className="rounded-full"
                  >
                    Book in Activity Schedule
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <ul className="grid gap-3 md:grid-cols-2">
              {filteredPasses.map((pass) => (
                <PsSlotCard
                  key={pass.id}
                  pass={pass}
                  now={now}
                  onUpdated={() => router.refresh()}
                />
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------

function PsSlotCard({
  pass,
  now,
  onUpdated,
}: {
  pass: PassRow;
  now: Date;
  onUpdated: () => void;
}) {
  const toast = useToast();
  const [savedStatus, setSavedStatus] = useState<string | null>(null);
  const effectiveStatus = savedStatus ?? pass.status;
  const state = getPsSlotDisplayState(effectiveStatus, pass.date, pass.toTime, now);
  const { courseName, level } = splitCourseAndLevel(pass.destination);

  const [savingStatus, setSavingStatus] = useState(false);

  const updateCompletion = async (nextStatus: "COMPLETED" | "NOT_COMPLETED") => {
    if (savingStatus) return;
    setSavingStatus(true);
    try {
      const res = await fetch("/api/passes", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: pass.id,
          status: nextStatus,
          remark: nextStatus === "COMPLETED" ? "Completed" : "Not Completed",
        }),
      });
      const payload = await res.json();
      if (!res.ok || !payload.ok) {
        toast.error("Could not update", payload.error || "Try again.");
        return;
      }
      setSavedStatus(nextStatus);
      toast.success(
        nextStatus === "COMPLETED" ? "Marked as Completed — added to My Skills" : "Marked as Not Completed"
      );
      onUpdated();
    } catch {
      toast.error("Network error");
    } finally {
      setSavingStatus(false);
    }
  };

  return (
    <li
      className="flex flex-col rounded-2xl border p-4 sm:p-5 transition-colors hover:border-[var(--line-strong)]"
      style={{ borderColor: "var(--line-soft)", background: "var(--surface-raised)" }}
    >
      {/* Header: Course + Level + Status */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate text-[15px] font-semibold tracking-tight" style={{ color: "var(--text-strong)" }}>
            {courseName}
          </h3>
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[12px]" style={{ color: "var(--text-muted)" }}>
            {level ? (
              <span
                className="rounded-md px-2 py-0.5 text-[11px] font-semibold"
                style={{ background: "var(--surface-inset)", color: "var(--text-strong)" }}
              >
                {level}
              </span>
            ) : null}
            <span className="inline-flex items-center gap-1">
              <Icon name="calendar" className="h-3.5 w-3.5" />
              {formatDay(pass.date, "medium")}
            </span>
            <span className="inline-flex items-center gap-1 font-mono text-[11.5px]">
              <Icon name="clock" className="h-3.5 w-3.5" />
              {pass.fromTime} – {pass.toTime}
            </span>
          </div>
        </div>

        <div className="shrink-0">
          {state === "COMPLETED" ? (
            <Badge tone="green" icon="check-circle">Completed</Badge>
          ) : state === "NOT_COMPLETED" ? (
            <Badge tone="red" icon="close">Not Completed</Badge>
          ) : state === "AWAITING_STATUS" ? (
            <Badge tone="amber" icon="clock">Pending Status</Badge>
          ) : (
            <Badge tone="blue" icon="calendar">Scheduled</Badge>
          )}
        </div>
      </div>

      {pass.reason && !pass.reason.startsWith("PS Slot") ? (
        <p className="mt-2.5 text-[12.5px] leading-snug" style={{ color: "var(--text-muted)" }}>
          {pass.reason}
        </p>
      ) : null}

      {/* Course Status Box */}
      <div
        className="mt-3.5 rounded-xl border px-3 py-2.5"
        style={{ borderColor: "var(--line-soft)", background: "var(--surface-inset)" }}
      >
        {state === "SCHEDULED" ? (
          <div className="flex items-center gap-2 text-[12px]" style={{ color: "var(--text-muted)" }}>
            <Icon name="clock" className="h-3.5 w-3.5 shrink-0 text-[var(--color-brand-blue)]" />
            <span>Status opens at <strong className="font-mono">{pass.toTime}</strong></span>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2" data-testid={`ps-status-editor-${pass.id}`}>
            <span className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: "var(--text-faint)" }}>
              Course Status
            </span>
            <div
              className="inline-flex rounded-full border p-0.5"
              style={{ borderColor: "var(--line-default)", background: "var(--surface-raised)" }}
            >
              <button
                type="button"
                disabled={savingStatus}
                onClick={() => updateCompletion("COMPLETED")}
                className={cn(
                  "rounded-full px-3 py-1 text-[11.5px] font-semibold transition-colors cursor-pointer disabled:opacity-60",
                  state === "COMPLETED"
                    ? "bg-emerald-600 text-white"
                    : "text-[var(--text-muted)] hover:text-[var(--text-strong)]"
                )}
              >
                Completed
              </button>
              <button
                type="button"
                disabled={savingStatus}
                onClick={() => updateCompletion("NOT_COMPLETED")}
                className={cn(
                  "rounded-full px-3 py-1 text-[11.5px] font-semibold transition-colors cursor-pointer disabled:opacity-60",
                  state === "NOT_COMPLETED"
                    ? "bg-rose-600 text-white"
                    : "text-[var(--text-muted)] hover:text-[var(--text-strong)]"
                )}
              >
                Not Completed
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Footer Actions */}
      <div className="mt-auto pt-3 flex items-center justify-between gap-2 text-[11px]">
        <span className="font-mono" style={{ color: "var(--text-faint)" }}>
          {pass.passCode}
        </span>
        <span style={{ color: "var(--text-faint)" }}>Admin delete only</span>
      </div>
    </li>
  );
}
