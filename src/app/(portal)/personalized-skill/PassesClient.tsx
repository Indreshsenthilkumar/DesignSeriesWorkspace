"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { LogoLockup } from "@/components/brand/Logo";
import { Badge } from "@/components/ui/Badge";
import { Barcode } from "@/components/ui/Barcode";
import { Button } from "@/components/ui/Button";
import { DataRow } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Field, Input } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { MobileFAB } from "@/components/ui/MobileFAB";
import { ConfirmDialog, Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { addDays, formatDay, toDayKey } from "@/lib/dates";
import { buildStudentSkillProfile, type ImportedPSkillRecord } from "@/lib/ps-skills";
import {
  getPsSlotDisplayState,
  PS_COURSES,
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
  const [requestOpen, setRequestOpen] = useState(false);
  const [viewing, setViewing] = useState<PassRow | null>(null);
  const [removing, setRemoving] = useState<PassRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState<Date>(() => new Date());
  const [statusFilter, setStatusFilter] = useState<"ALL" | PsSlotDisplayState>("ALL");

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(id);
  }, []);

  const today = toDayKey();
  const tomorrow = addDays(today, 1);

  const [courseQuery, setCourseQuery] = useState("");
  const [courseDropdownOpen, setCourseDropdownOpen] = useState(false);
  const [customCourse, setCustomCourse] = useState("");
  const courseContainerRef = useRef<HTMLDivElement>(null);
  const [form, setForm] = useState({
    courseName: "",
    level: "Level 1",
    date: tomorrow,
    fromTime: "09:00",
    toTime: "11:00",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (courseContainerRef.current && !courseContainerRef.current.contains(e.target as Node)) {
        setCourseDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  const matchingCourses = useMemo(() => {
    const q = courseQuery.trim().toLowerCase();
    if (!q) return PS_COURSES;
    return PS_COURSES.filter(
      (c) => c.name.toLowerCase().includes(q) || c.category.toLowerCase().includes(q)
    );
  }, [courseQuery]);

  const effectiveCourseName =
    form.courseName === "OTHERS" && customCourse.trim().length >= 2
      ? customCourse.trim()
      : form.courseName.trim();

  const skillProfile = useMemo(
    () => buildStudentSkillProfile(passes, now, importedProfile),
    [passes, now, importedProfile]
  );

  const filteredPasses = useMemo(() => {
    if (statusFilter === "ALL") return passes;
    return passes.filter((p) => getPsSlotDisplayState(p.status, p.date, p.toTime, now) === statusFilter);
  }, [passes, statusFilter, now]);

  const submit = async () => {
    const next: Record<string, string> = {};
    if (effectiveCourseName.length < 2) next.courseName = "Select a course";
    if (!form.level.trim()) next.level = "Required";
    if (!form.date) next.date = "Required";
    if (form.toTime <= form.fromTime) next.toTime = "Must be after From time";
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setBusy(true);
    try {
      const response = await fetch("/api/passes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          courseName: effectiveCourseName,
          level: form.level.trim(),
          date: form.date,
          fromTime: form.fromTime,
          toTime: form.toTime,
          reason: "",
          category: "PS_SLOT",
        }),
      });
      const payload = await response.json();

      if (!payload.ok) {
        toast.error("Could not save slot", payload.error);
        return;
      }

      toast.success("PS slot saved");
      setRequestOpen(false);
      setCourseQuery("");
      setCourseDropdownOpen(false);
      setCustomCourse("");
      setForm({
        courseName: "",
        level: "Level 1",
        date: tomorrow,
        fromTime: "09:00",
        toTime: "11:00",
      });
      router.refresh();
    } catch {
      toast.error("Network error");
    } finally {
      setBusy(false);
    }
  };

  const removePass = async () => {
    if (!removing) return;
    setBusy(true);
    try {
      const response = await fetch("/api/passes", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: removing.id }),
      });
      const payload = await response.json();
      if (!payload.ok) {
        toast.error("Could not remove", payload.error);
        return;
      }
      toast.success("PS slot removed");
      setRemoving(null);
      router.refresh();
    } catch {
      toast.error("Network error");
    } finally {
      setBusy(false);
    }
  };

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

            <Button icon="plus" onClick={() => setRequestOpen(true)} className="hidden sm:inline-flex rounded-full">
              Book Personalized Skill
            </Button>
          </div>

          {filteredPasses.length === 0 ? (
            <EmptyState
              title={passes.length === 0 ? "No PS slots" : "No matching slots"}
              description={passes.length === 0 ? "Book a PS slot with course name, level, date, and timing." : "Switch filter tab."}
              action={
                passes.length === 0 ? (
                  <Button icon="plus" onClick={() => setRequestOpen(true)} className="rounded-full">
                    Book Personalized Skill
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
                  onView={setViewing}
                  onRemove={setRemoving}
                  onUpdated={() => router.refresh()}
                />
              ))}
            </ul>
          )}
        </>
      )}

      {/* Book PS Slot Modal */}
      <Modal
        open={requestOpen}
        onClose={() => setRequestOpen(false)}
        title="Book Personalized Skill"
        footer={
          <div className="flex w-full items-center justify-end gap-2">
            <Button variant="secondary" onClick={() => setRequestOpen(false)} disabled={busy} className="flex-1 sm:flex-initial">
              Cancel
            </Button>
            <Button type="submit" form="ps-slot-form" loading={busy} icon={busy ? undefined : "check"} className="flex-1 sm:flex-initial">
              Save Personalized Skill
            </Button>
          </div>
        }
      >
        <form
          id="ps-slot-form"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
          className="flex flex-col gap-4"
        >
          <Field label="Course Name" htmlFor="ps-course" required error={errors.courseName}>
            <div ref={courseContainerRef} className="relative space-y-2">
              <div className="relative">
                <Input
                  id="ps-course"
                  value={courseQuery}
                  onFocus={() => setCourseDropdownOpen(true)}
                  onChange={(e) => {
                    const val = e.target.value;
                    setCourseQuery(val);
                    setCourseDropdownOpen(true);
                    const exact = PS_COURSES.find(
                      (c) => c.name.toLowerCase() === val.trim().toLowerCase()
                    );
                    setForm((prev) => ({
                      ...prev,
                      courseName: exact ? exact.name : "",
                    }));
                    if (!exact) setCustomCourse("");
                  }}
                  placeholder="Search and select course…"
                  autoComplete="off"
                  invalid={Boolean(errors.courseName)}
                  className={courseQuery ? "pr-8" : undefined}
                />
                {courseQuery ? (
                  <button
                    type="button"
                    aria-label="Clear course search"
                    onClick={() => {
                      setCourseQuery("");
                      setCustomCourse("");
                      setForm((prev) => ({ ...prev, courseName: "" }));
                      setCourseDropdownOpen(true);
                    }}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-[var(--text-faint)] hover:text-[var(--text-strong)]"
                  >
                    <Icon name="close" className="h-3.5 w-3.5" />
                  </button>
                ) : null}
              </div>

              {courseDropdownOpen ? (
                <div
                  className="absolute left-0 right-0 z-30 mt-1 max-h-56 overflow-y-auto rounded-[10px] border shadow-lg"
                  style={{
                    background: "var(--surface-raised)",
                    borderColor: "var(--line-default)",
                  }}
                >
                  {matchingCourses.length === 0 ? (
                    <div className="px-3 py-2.5 text-[12.5px] text-[var(--text-faint)]">
                      No matching courses found.
                    </div>
                  ) : (
                    matchingCourses.map((course) => {
                      const isSelected = form.courseName === course.name;
                      return (
                        <button
                          key={`${course.category}-${course.name}`}
                          type="button"
                          onClick={() => {
                            setForm((prev) => ({ ...prev, courseName: course.name }));
                            setCourseQuery(course.name);
                            setCourseDropdownOpen(false);
                            if (course.name !== "OTHERS") setCustomCourse("");
                          }}
                          className={cn(
                            "flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[12.8px] transition-colors cursor-pointer",
                            isSelected
                              ? "bg-[var(--color-brand-blue-050)] text-[var(--color-brand-blue)] dark:bg-blue-950/40"
                              : "text-[var(--text-strong)] hover:bg-[var(--surface-sunken)]"
                          )}
                        >
                          <span className="truncate">{course.name}</span>
                          <span className="shrink-0 rounded-full border border-[var(--line-soft)] px-2 py-0.5 text-[10.5px] text-[var(--text-muted)]">
                            {course.category}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              ) : null}

              {form.courseName === "OTHERS" ? (
                <Input
                  id="ps-course-custom"
                  value={customCourse}
                  onChange={(e) => setCustomCourse(e.target.value)}
                  placeholder="Optional: specify custom course name"
                />
              ) : null}
            </div>
          </Field>

          <Field label="Level" htmlFor="ps-level" required error={errors.level}>
            <Input
              id="ps-level"
              value={form.level}
              onChange={(e) => setForm((prev) => ({ ...prev, level: e.target.value }))}
              placeholder="e.g. Level 2"
              invalid={Boolean(errors.level)}
            />
          </Field>

          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Slot Date" htmlFor="ps-date" required error={errors.date}>
              <Input
                id="ps-date"
                type="date"
                value={form.date}
                onChange={(e) => setForm((prev) => ({ ...prev, date: e.target.value }))}
                invalid={Boolean(errors.date)}
              />
            </Field>
            <Field label="From" htmlFor="ps-from" required>
              <Input
                id="ps-from"
                type="time"
                value={form.fromTime}
                onChange={(e) => setForm((prev) => ({ ...prev, fromTime: e.target.value }))}
              />
            </Field>
            <Field label="To" htmlFor="ps-to" required error={errors.toTime}>
              <Input
                id="ps-to"
                type="time"
                value={form.toTime}
                onChange={(e) => setForm((prev) => ({ ...prev, toTime: e.target.value }))}
                invalid={Boolean(errors.toTime)}
              />
            </Field>
          </div>
        </form>
      </Modal>

      {/* PS Slot Slip Modal */}
      <Modal
        open={Boolean(viewing)}
        onClose={() => setViewing(null)}
        title="Personalized Skill Slip"
        size="md"
        footer={
          <Button variant="secondary" icon="download" onClick={() => window.print()} className="no-print">
            Print / PDF
          </Button>
        }
      >
        {viewing ? <PsSlotSlip pass={viewing} holder={holder} now={now} /> : null}
      </Modal>

      <ConfirmDialog
        open={Boolean(removing)}
        onClose={() => setRemoving(null)}
        onConfirm={removePass}
        loading={busy}
        destructive
        title="Remove PS slot?"
        message="This PS slot booking will be deleted."
        confirmLabel="Remove"
      />

      {activeTab === "slots" ? (
        <MobileFAB onClick={() => setRequestOpen(true)} label="Book Personalized Skill" />
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------

function PsSlotCard({
  pass,
  now,
  onView,
  onRemove,
  onUpdated,
}: {
  pass: PassRow;
  now: Date;
  onView: (pass: PassRow) => void;
  onRemove: (pass: PassRow) => void;
  onUpdated: () => void;
}) {
  const toast = useToast();
  const [savedOverride, setSavedOverride] = useState<{ status: string; remark: string } | null>(null);
  const effectiveStatus = savedOverride?.status ?? pass.status;
  const effectiveRemark = savedOverride?.remark ?? pass.remark;
  const state = getPsSlotDisplayState(effectiveStatus, pass.date, pass.toTime, now);
  const { courseName, level } = splitCourseAndLevel(pass.destination);

  const hasSavedStatus = state === "COMPLETED" || state === "NOT_COMPLETED";
  const [editingStatus, setEditingStatus] = useState(false);
  const [completion, setCompletion] = useState<"COMPLETED" | "NOT_COMPLETED">(
    state === "NOT_COMPLETED" ? "NOT_COMPLETED" : "COMPLETED"
  );
  const [statusText, setStatusText] = useState(effectiveRemark || "");
  const [savingStatus, setSavingStatus] = useState(false);

  const showStatusEditor = state === "AWAITING_STATUS" || editingStatus;

  const saveStatus = async () => {
    const cleanText = statusText.trim();
    if (cleanText.length < 2) {
      toast.warning("Enter course status");
      return;
    }

    setSavingStatus(true);
    try {
      const res = await fetch("/api/passes", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: pass.id,
          status: completion,
          remark: cleanText,
        }),
      });
      const payload = await res.json();
      if (!res.ok || !payload.ok) {
        toast.error("Could not update", payload.error || "Try again.");
        return;
      }
      setSavedOverride({ status: completion, remark: cleanText });
      toast.success("Status saved");
      setEditingStatus(false);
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
        ) : showStatusEditor ? (
          <div className="space-y-2.5" data-testid={`ps-status-editor-${pass.id}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: "var(--text-faint)" }}>
                Course Status
              </span>
              <div
                className="inline-flex rounded-full border p-0.5"
                style={{ borderColor: "var(--line-default)", background: "var(--surface-raised)" }}
              >
                <button
                  type="button"
                  onClick={() => setCompletion("COMPLETED")}
                  className={cn(
                    "rounded-full px-3 py-0.5 text-[11px] font-semibold transition-colors cursor-pointer",
                    completion === "COMPLETED"
                      ? "bg-emerald-600 text-white"
                      : "text-[var(--text-muted)] hover:text-[var(--text-strong)]"
                  )}
                >
                  Completed
                </button>
                <button
                  type="button"
                  onClick={() => setCompletion("NOT_COMPLETED")}
                  className={cn(
                    "rounded-full px-3 py-0.5 text-[11px] font-semibold transition-colors cursor-pointer",
                    completion === "NOT_COMPLETED"
                      ? "bg-rose-600 text-white"
                      : "text-[var(--text-muted)] hover:text-[var(--text-strong)]"
                  )}
                >
                  Not Completed
                </button>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <Input
                value={statusText}
                onChange={(e) => setStatusText(e.target.value)}
                placeholder="Course status note..."
                aria-label="Course completion status"
                className="flex-1"
              />
              <div className="flex items-center gap-1.5 shrink-0">
                {hasSavedStatus ? (
                  <Button size="sm" variant="ghost" onClick={() => setEditingStatus(false)} disabled={savingStatus}>
                    Cancel
                  </Button>
                ) : null}
                <Button size="sm" variant="primary" loading={savingStatus} onClick={saveStatus} className="rounded-full">
                  Save status
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <span className="text-[10.5px] font-semibold uppercase tracking-wider" style={{ color: "var(--text-faint)" }}>
                Course Status
              </span>
              <p className="mt-0.5 text-[12.5px] font-medium" style={{ color: "var(--text-strong)" }}>
                {effectiveRemark || (state === "COMPLETED" ? "Completed" : "Not Completed")}
              </p>
            </div>
            <Button size="sm" variant="ghost" icon="edit" onClick={() => setEditingStatus(true)}>
              Edit
            </Button>
          </div>
        )}
      </div>

      {/* Footer Actions */}
      <div className="mt-auto pt-3 flex items-center justify-between gap-2 text-[11px]">
        <span className="font-mono" style={{ color: "var(--text-faint)" }}>
          {pass.passCode}
        </span>
        <div className="flex items-center gap-1">
          <Button size="sm" variant="ghost" icon="trash" onClick={() => onRemove(pass)}>
            Remove
          </Button>
          <Button size="sm" variant="secondary" icon="ticket" onClick={() => onView(pass)} className="rounded-full">
            Show slip
          </Button>
        </div>
      </div>
    </li>
  );
}

function PsSlotSlip({ pass, holder, now }: { pass: PassRow; holder: PassHolder; now: Date }) {
  const state = getPsSlotDisplayState(pass.status, pass.date, pass.toTime, now);
  const { courseName, level } = splitCourseAndLevel(pass.destination);

  return (
    <div className="print-sheet overflow-hidden rounded-[14px] border" style={{ borderColor: "var(--line-default)" }}>
      <span aria-hidden className="brand-thread-bar block h-[4px] w-full" />

      <div className="p-4" style={{ background: "var(--surface-inset)" }}>
        <div className="flex items-start justify-between gap-3">
          <LogoLockup height={20} subtitle="Personalized Skill Slip" />
          <Badge tone={state === "COMPLETED" ? "green" : state === "NOT_COMPLETED" ? "red" : "blue"} solid>
            {state === "COMPLETED"
              ? "Completed"
              : state === "NOT_COMPLETED"
                ? "Not Completed"
                : state === "AWAITING_STATUS"
                  ? "Pending Status"
                  : "Scheduled"}
          </Badge>
        </div>
      </div>

      <div className="p-4">
        <dl>
          <DataRow label="Student" value={<strong>{holder.name}</strong>} />
          <DataRow label="Roll No" value={holder.rollNo} mono />
          <DataRow label="Department" value={holder.department} />
          <DataRow label="Course" value={<strong>{courseName}</strong>} />
          {level ? <DataRow label="Level" value={level} /> : null}
          <DataRow label="Date" value={formatDay(pass.date, "long")} />
          <DataRow label="Timing" value={`${pass.fromTime} – ${pass.toTime}`} mono />
          {pass.remark ? <DataRow label="Course Status" value={pass.remark} /> : null}
        </dl>

        <div className="mt-4 rounded-[12px] border p-3" style={{ borderColor: "var(--line-default)", background: "#fff" }}>
          <Barcode value={pass.passCode} height={54} />
        </div>
      </div>
    </div>
  );
}
