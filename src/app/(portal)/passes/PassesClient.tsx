"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

import { LogoLockup } from "@/components/brand/Logo";
import { Badge } from "@/components/ui/Badge";
import { Barcode } from "@/components/ui/Barcode";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader, DataRow } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Field, Input, Textarea } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { MobileFAB } from "@/components/ui/MobileFAB";
import { ConfirmDialog, Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { addDays, formatDay, relativeTime, toDayKey } from "@/lib/dates";
import {
  getPsSlotDisplayState,
  PS_LEVEL_SUGGESTIONS,
  splitCourseAndLevel,
} from "@/lib/ps-slot";
import { cn } from "@/lib/utils";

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

export function PassesClient({ passes, holder }: { passes: PassRow[]; holder: PassHolder }) {
  const router = useRouter();
  const toast = useToast();

  const [requestOpen, setRequestOpen] = useState(false);
  const [viewing, setViewing] = useState<PassRow | null>(null);
  const [removing, setRemoving] = useState<PassRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState<Date>(() => new Date());

  // Re-evaluate slot end times automatically every 30 seconds
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(id);
  }, []);

  const today = toDayKey();
  const tomorrow = addDays(today, 1);

  const [form, setForm] = useState({
    courseName: "",
    level: "Level 1",
    date: tomorrow,
    fromTime: "09:00",
    toTime: "11:00",
    reason: "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});

  const submit = async () => {
    const next: Record<string, string> = {};
    if (form.courseName.trim().length < 2) next.courseName = "Enter the course name.";
    if (!form.level.trim()) next.level = "Specify the course level (e.g. Level 1).";
    if (!form.date) next.date = "Select the slot date.";
    if (form.toTime <= form.fromTime) next.toTime = "Slot To time must be after From time.";
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setBusy(true);
    try {
      const response = await fetch("/api/passes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          courseName: form.courseName.trim(),
          level: form.level.trim(),
          date: form.date,
          fromTime: form.fromTime,
          toTime: form.toTime,
          reason: form.reason.trim(),
          category: "PS_SLOT",
        }),
      });
      const payload = await response.json();

      if (!payload.ok) {
        toast.error("Could not book PS slot", payload.error);
        return;
      }

      toast.success("PS slot booked", "Once the slot end time finishes, you can update your course status.");
      setRequestOpen(false);
      setForm({
        courseName: "",
        level: "Level 1",
        date: tomorrow,
        fromTime: "09:00",
        toTime: "11:00",
        reason: "",
      });
      router.refresh();
    } catch {
      toast.error("Network problem", "The PS slot entry could not be saved.");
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
      toast.error("Network problem");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="mb-4 hidden sm:flex justify-end">
        <Button icon="plus" onClick={() => setRequestOpen(true)}>
          Book PS Slot
        </Button>
      </div>

      {passes.length === 0 ? (
        <EmptyState
          title="No PS slots booked yet"
          description="Book a PS course slot with the course name, level, date, and From–To timing. Course status unlocks once the slot ends."
          action={
            <Button icon="plus" onClick={() => setRequestOpen(true)}>
              Book PS Slot
            </Button>
          }
        />
      ) : (
        <Card>
          <CardHeader
            icon="ticket"
            title="Your PS Slots"
            subtitle={`${passes.length} ${passes.length === 1 ? "slot" : "slots"} logged`}
          />
          <ul className="grid gap-3 md:grid-cols-2">
            {passes.map((pass) => (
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
        </Card>
      )}

      {/* Book PS Slot Modal */}
      <Modal
        open={requestOpen}
        onClose={() => setRequestOpen(false)}
        title="Book PS Slot"
        description="Enter the course name with level, slot date, and timing. Course completion status opens automatically once the slot To time ends."
        footer={
          <div className="flex w-full items-center justify-end gap-2">
            <Button variant="secondary" onClick={() => setRequestOpen(false)} disabled={busy} className="flex-1 sm:flex-initial">
              Cancel
            </Button>
            <Button type="submit" form="ps-slot-form" loading={busy} icon={busy ? undefined : "check"} className="flex-1 sm:flex-initial">
              Save PS Slot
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
            <Input
              id="ps-course"
              value={form.courseName}
              onChange={(e) => setForm((prev) => ({ ...prev, courseName: e.target.value }))}
              placeholder="e.g. Python Programming / Data Structures & Algorithms"
              invalid={Boolean(errors.courseName)}
            />
          </Field>

          <Field label="Course Level" htmlFor="ps-level" required error={errors.level}>
            <div className="space-y-2">
              <div className="flex flex-wrap gap-1.5">
                {PS_LEVEL_SUGGESTIONS.map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => setForm((prev) => ({ ...prev, level: lvl }))}
                    className={cn(
                      "rounded-[8px] border px-2.5 py-1 text-[11.5px] font-semibold transition-colors cursor-pointer",
                      form.level.trim().toLowerCase() === lvl.toLowerCase()
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                        : "border-[var(--line-default)] bg-[var(--surface-raised)] text-[var(--text-muted)] hover:text-[var(--text-strong)]"
                    )}
                  >
                    {lvl}
                  </button>
                ))}
              </div>
              <Input
                id="ps-level"
                value={form.level}
                onChange={(e) => setForm((prev) => ({ ...prev, level: e.target.value }))}
                placeholder="e.g. Level 2 / Module 3"
                invalid={Boolean(errors.level)}
              />
            </div>
          </Field>

          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Date of Slot" htmlFor="ps-date" required error={errors.date}>
              <div className="space-y-1.5">
                <Input
                  id="ps-date"
                  type="date"
                  value={form.date}
                  onChange={(e) => setForm((prev) => ({ ...prev, date: e.target.value }))}
                  invalid={Boolean(errors.date)}
                />
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => setForm((prev) => ({ ...prev, date: today }))}
                    className={cn(
                      "rounded px-2 py-0.5 text-[10.5px] font-semibold border cursor-pointer",
                      form.date === today
                        ? "border-[var(--accent)] text-[var(--accent)] bg-[var(--accent-soft)]"
                        : "border-[var(--line-soft)] text-[var(--text-muted)]"
                    )}
                  >
                    Today
                  </button>
                  <button
                    type="button"
                    onClick={() => setForm((prev) => ({ ...prev, date: tomorrow }))}
                    className={cn(
                      "rounded px-2 py-0.5 text-[10.5px] font-semibold border cursor-pointer",
                      form.date === tomorrow
                        ? "border-[var(--accent)] text-[var(--accent)] bg-[var(--accent-soft)]"
                        : "border-[var(--line-soft)] text-[var(--text-muted)]"
                    )}
                  >
                    Tomorrow
                  </button>
                </div>
              </div>
            </Field>
            <Field label="Slot Timing From" htmlFor="ps-from" required>
              <Input
                id="ps-from"
                type="time"
                value={form.fromTime}
                onChange={(e) => setForm((prev) => ({ ...prev, fromTime: e.target.value }))}
              />
            </Field>
            <Field label="Slot Timing To" htmlFor="ps-to" required error={errors.toTime}>
              <Input
                id="ps-to"
                type="time"
                value={form.toTime}
                onChange={(e) => setForm((prev) => ({ ...prev, toTime: e.target.value }))}
                invalid={Boolean(errors.toTime)}
              />
            </Field>
          </div>

          <Field label="Slot Notes (Optional)" htmlFor="ps-notes">
            <Textarea
              id="ps-notes"
              value={form.reason}
              onChange={(e) => setForm((prev) => ({ ...prev, reason: e.target.value }))}
              placeholder="e.g. Assessment / lab session topics you plan to finish in this slot."
              rows={2}
            />
          </Field>
        </form>
      </Modal>

      {/* PS Slot Slip Modal */}
      <Modal
        open={Boolean(viewing)}
        onClose={() => setViewing(null)}
        title="PS Slot Slip"
        size="md"
        footer={
          <Button variant="secondary" icon="download" onClick={() => window.print()} className="no-print">
            Print / save as PDF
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
        title="Remove this PS slot?"
        message="This PS slot booking will be permanently removed from your list."
        confirmLabel="Remove slot"
      />

      <MobileFAB onClick={() => setRequestOpen(true)} label="Book PS Slot" />
    </>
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
      toast.warning("Enter course status", "Type whether you completed the course or what is pending.");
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
        toast.error("Could not update status", payload.error || "Try again.");
        return;
      }
      setSavedOverride({ status: completion, remark: cleanText });
      toast.success("Course status updated", completion === "COMPLETED" ? "Marked as completed." : "Marked as not completed.");
      setEditingStatus(false);
      onUpdated();
    } catch {
      toast.error("Network problem");
    } finally {
      setSavingStatus(false);
    }
  };

  const accent =
    state === "COMPLETED"
      ? "green"
      : state === "NOT_COMPLETED"
        ? "red"
        : state === "AWAITING_STATUS"
          ? "amber"
          : "blue";

  return (
    <li data-accent={accent} className="surface-flat overflow-hidden">
      <div className="flex items-stretch h-full">
        <span className="w-[3.5px] shrink-0" style={{ background: "var(--tone)" }} />
        <div className="flex min-w-0 flex-1 flex-col p-3.5">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate text-[14px] font-bold" style={{ color: "var(--text-strong)" }}>
                {courseName}
              </p>
              <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11.5px]" style={{ color: "var(--text-muted)" }}>
                {level ? <Badge tone="blue">{level}</Badge> : null}
                <span>
                  {formatDay(pass.date, "long")} · {pass.fromTime} – {pass.toTime}
                </span>
              </div>
            </div>

            {state === "COMPLETED" ? (
              <Badge tone="green" icon="check-circle">Completed</Badge>
            ) : state === "NOT_COMPLETED" ? (
              <Badge tone="red" icon="close">Not Completed</Badge>
            ) : state === "AWAITING_STATUS" ? (
              <Badge tone="amber" icon="clock">Update Status</Badge>
            ) : (
              <Badge tone="blue" icon="calendar">Scheduled</Badge>
            )}
          </div>

          {pass.reason && !pass.reason.startsWith("PS Slot") ? (
            <p className="mt-2 line-clamp-2 text-[12px] leading-snug" style={{ color: "var(--text-muted)" }}>
              {pass.reason}
            </p>
          ) : null}

          {/* Course Status Section (opens once slot To time ends) */}
          <div className="mt-3 rounded-[10px] border p-2.5" style={{ borderColor: "var(--line-soft)", background: "var(--surface-sunken)" }}>
            {state === "SCHEDULED" ? (
              <div className="flex items-center gap-2 text-[11.5px]" style={{ color: "var(--text-muted)" }}>
                <Icon name="clock" className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--color-brand-blue)" }} />
                <span>Course completion status opens once slot ends at <strong className="font-mono">{pass.toTime}</strong>.</span>
              </div>
            ) : showStatusEditor ? (
              <div className="space-y-2.5" data-testid={`ps-status-editor-${pass.id}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider" style={{ color: "var(--text-faint)" }}>
                    Course Status (Slot Ended)
                  </span>
                  <div className="flex items-center gap-1 rounded-[8px] border p-0.5" style={{ borderColor: "var(--line-default)", background: "var(--surface-raised)" }}>
                    <button
                      type="button"
                      onClick={() => setCompletion("COMPLETED")}
                      className={cn(
                        "rounded-[6px] px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer",
                        completion === "COMPLETED"
                          ? "bg-emerald-500 text-white"
                          : "text-[var(--text-muted)] hover:text-[var(--text-strong)]"
                      )}
                    >
                      Completed
                    </button>
                    <button
                      type="button"
                      onClick={() => setCompletion("NOT_COMPLETED")}
                      className={cn(
                        "rounded-[6px] px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer",
                        completion === "NOT_COMPLETED"
                          ? "bg-rose-500 text-white"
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
                    placeholder="Enter course status (e.g. Completed Level 2 / Pending module 3)"
                    aria-label="Course completion status"
                    className="flex-1"
                  />
                  <div className="flex items-center gap-1.5 shrink-0">
                    {hasSavedStatus ? (
                      <Button size="sm" variant="ghost" onClick={() => setEditingStatus(false)} disabled={savingStatus}>
                        Cancel
                      </Button>
                    ) : null}
                    <Button size="sm" variant="primary" loading={savingStatus} onClick={saveStatus}>
                      Save status
                    </Button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <span className="text-[10.5px] font-bold uppercase tracking-wider" style={{ color: "var(--text-faint)" }}>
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

          <div className="mt-auto pt-3 flex flex-wrap items-center gap-2">
            <span className="font-mono text-[11px]" style={{ color: "var(--text-faint)" }}>
              {pass.passCode} · {relativeTime(pass.createdAt)}
            </span>
            <span className="ml-auto flex items-center gap-1.5">
              <Button size="sm" variant="ghost" onClick={() => onRemove(pass)}>
                Remove
              </Button>
              <Button size="sm" variant="secondary" icon="ticket" onClick={() => onView(pass)}>
                Show slip
              </Button>
            </span>
          </div>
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
          <LogoLockup height={20} subtitle="PS Course Slot Slip" />
          <Badge tone={state === "COMPLETED" ? "green" : state === "NOT_COMPLETED" ? "red" : "blue"} solid>
            {state === "COMPLETED"
              ? "Completed"
              : state === "NOT_COMPLETED"
                ? "Not Completed"
                : state === "AWAITING_STATUS"
                  ? "Awaiting Status"
                  : "Scheduled"}
          </Badge>
        </div>
      </div>

      <div className="p-4">
        <dl>
          <DataRow label="Student" value={<strong>{holder.name}</strong>} />
          <DataRow label="Roll number" value={holder.rollNo} mono />
          <DataRow label="Department" value={holder.department} />
          <DataRow label="Domain" value={holder.domain} />
          <DataRow label="Course" value={<strong>{courseName}</strong>} />
          {level ? <DataRow label="Level" value={level} /> : null}
          <DataRow label="Slot Date" value={formatDay(pass.date, "long")} />
          <DataRow label="Slot Timing" value={`${pass.fromTime} – ${pass.toTime}`} mono />
          {pass.remark ? <DataRow label="Course Status" value={pass.remark} /> : null}
        </dl>

        <div className="mt-4 rounded-[12px] border p-3" style={{ borderColor: "var(--line-default)", background: "#fff" }}>
          <Barcode value={pass.passCode} height={54} />
        </div>
      </div>
    </div>
  );
}
