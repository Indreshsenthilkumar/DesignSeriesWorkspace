"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

import { LogoLockup } from "@/components/brand/Logo";
import { Badge } from "@/components/ui/Badge";
import { Barcode } from "@/components/ui/Barcode";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader, DataRow } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Field, Input, Select, Textarea } from "@/components/ui/Field";
import { MobileFAB } from "@/components/ui/MobileFAB";
import { ConfirmDialog, Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { PASS_CATEGORY, PASS_CATEGORY_LABEL } from "@/lib/constants";
import { formatDay, relativeTime, toDayKey } from "@/lib/dates";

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

  const today = toDayKey();
  const [form, setForm] = useState({
    date: today,
    fromTime: "10:00",
    toTime: "12:00",
    destination: "",
    reason: "",
    category: "ACTIVITY",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});

  const submit = async () => {
    const next: Record<string, string> = {};
    if (form.destination.trim().length < 3) next.destination = "Where are you going?";
    if (form.reason.trim().length < 10) next.reason = "Give a real reason — at least 10 characters.";
    if (form.toTime <= form.fromTime) next.toTime = "The return time has to be after departure.";
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setBusy(true);
    try {
      const response = await fetch("/api/passes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const payload = await response.json();

      if (!payload.ok) {
        toast.error("Could not create pass", payload.error);
        return;
      }

      toast.success("Activity pass created", "Your pass is ready immediately.");
      setRequestOpen(false);
      setForm((prev) => ({ ...prev, destination: "", reason: "" }));
      router.refresh();
    } catch {
      toast.error("Network problem", "The pass was not created.");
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
      toast.success("Pass removed");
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
          Create activity pass
        </Button>
      </div>

      {passes.length === 0 ? (
        <EmptyState
          title="No activity passes yet"
          description="Create a pass whenever you need one — it is issued immediately with no approval required."
          action={
            <Button icon="plus" onClick={() => setRequestOpen(true)}>
              Create activity pass
            </Button>
          }
        />
      ) : (
        <Card>
          <CardHeader
            icon="ticket"
            title="Your activity passes"
            subtitle={`${passes.length} ${passes.length === 1 ? "pass" : "passes"} issued`}
          />
          <ul className="grid gap-2.5 md:grid-cols-2">
            {passes.map((pass) => (
              <PassCard key={pass.id} pass={pass} onView={setViewing} onRemove={setRemoving} />
            ))}
          </ul>
        </Card>
      )}

      {/* Create Activity Pass Modal */}
      <Modal
        open={requestOpen}
        onClose={() => setRequestOpen(false)}
        title="Create activity pass"
        description="Fill in your trip details — your pass slip is issued immediately."
        footer={
          <div className="flex w-full items-center justify-end gap-2">
            <Button variant="secondary" onClick={() => setRequestOpen(false)} disabled={busy} className="flex-1 sm:flex-initial">
              Cancel
            </Button>
            <Button type="submit" form="pass-request-form" loading={busy} icon={busy ? undefined : "check"} className="flex-1 sm:flex-initial">
              Create pass
            </Button>
          </div>
        }
      >
        <form
          id="pass-request-form"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
          className="flex flex-col gap-4"
        >
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Date" htmlFor="pass-date" required>
              <Input
                id="pass-date"
                type="date"
                value={form.date}
                onChange={(e) => setForm((prev) => ({ ...prev, date: e.target.value }))}
              />
            </Field>
            <Field label="Leaving at" htmlFor="pass-from" required>
              <Input
                id="pass-from"
                type="time"
                value={form.fromTime}
                onChange={(e) => setForm((prev) => ({ ...prev, fromTime: e.target.value }))}
              />
            </Field>
            <Field label="Back by" htmlFor="pass-to" required error={errors.toTime}>
              <Input
                id="pass-to"
                type="time"
                value={form.toTime}
                onChange={(e) => setForm((prev) => ({ ...prev, toTime: e.target.value }))}
                invalid={Boolean(errors.toTime)}
              />
            </Field>
          </div>

          <Field label="Category" htmlFor="pass-category" required>
            <Select
              id="pass-category"
              value={form.category}
              onChange={(e) => setForm((prev) => ({ ...prev, category: e.target.value }))}
            >
              {PASS_CATEGORY.map((category) => (
                <option key={category} value={category}>
                  {PASS_CATEGORY_LABEL[category]}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Where are you going?" htmlFor="pass-destination" required error={errors.destination}>
            <Input
              id="pass-destination"
              value={form.destination}
              onChange={(e) => setForm((prev) => ({ ...prev, destination: e.target.value }))}
              placeholder="e.g. Seminar Hall / College Health Centre"
              invalid={Boolean(errors.destination)}
            />
          </Field>

          <Field
            label="Reason"
            htmlFor="pass-reason"
            required
            error={errors.reason}
          >
            <Textarea
              id="pass-reason"
              value={form.reason}
              onChange={(e) => setForm((prev) => ({ ...prev, reason: e.target.value }))}
              placeholder="e.g. Participating in sprint demo / attending department event."
              rows={3}
              invalid={Boolean(errors.reason)}
            />
          </Field>
        </form>
      </Modal>

      {/* Activity Gate Pass Slip Modal */}
      <Modal
        open={Boolean(viewing)}
        onClose={() => setViewing(null)}
        title="Activity pass"
        size="md"
        footer={
          <Button variant="secondary" icon="download" onClick={() => window.print()} className="no-print">
            Print / save as PDF
          </Button>
        }
      >
        {viewing ? <GatePass pass={viewing} holder={holder} /> : null}
      </Modal>

      <ConfirmDialog
        open={Boolean(removing)}
        onClose={() => setRemoving(null)}
        onConfirm={removePass}
        loading={busy}
        destructive
        title="Remove this pass?"
        message="This activity pass will be removed from your list."
        confirmLabel="Remove pass"
      />

      <MobileFAB onClick={() => setRequestOpen(true)} label="Create activity pass" />
    </>
  );
}

// ---------------------------------------------------------------------------

function PassCard({
  pass,
  onView,
  onRemove,
}: {
  pass: PassRow;
  onView: (pass: PassRow) => void;
  onRemove: (pass: PassRow) => void;
}) {
  return (
    <li data-accent="blue" className="surface-flat overflow-hidden">
      <div className="flex items-stretch">
        <span className="w-[3px] shrink-0" style={{ background: "var(--tone)" }} />
        <div className="min-w-0 flex-1 p-3.5">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate text-[13.5px] font-semibold" style={{ color: "var(--text-strong)" }}>
                {pass.destination}
              </p>
              <p className="mt-0.5 text-[11.5px]" style={{ color: "var(--text-muted)" }}>
                {formatDay(pass.date, "long")} · {pass.fromTime}–{pass.toTime}
              </p>
            </div>
            <Badge tone="blue" icon="ticket">
              {PASS_CATEGORY_LABEL[pass.category] ?? pass.category}
            </Badge>
          </div>

          <p className="mt-2 line-clamp-2 text-[12px] leading-snug" style={{ color: "var(--text-muted)" }}>
            {pass.reason}
          </p>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="font-mono text-[11px]" style={{ color: "var(--text-faint)" }}>
              {pass.passCode} · {relativeTime(pass.createdAt)}
            </span>
            <span className="ml-auto flex items-center gap-1.5">
              <Button size="sm" variant="ghost" onClick={() => onRemove(pass)}>
                Remove
              </Button>
              <Button size="sm" variant="secondary" icon="ticket" onClick={() => onView(pass)}>
                Show pass
              </Button>
            </span>
          </div>
        </div>
      </div>
    </li>
  );
}

function GatePass({ pass, holder }: { pass: PassRow; holder: PassHolder }) {
  return (
    <div className="print-sheet overflow-hidden rounded-[14px] border" style={{ borderColor: "var(--line-default)" }}>
      <span aria-hidden className="brand-thread-bar block h-[4px] w-full" />

      <div className="p-4" style={{ background: "var(--surface-inset)" }}>
        <div className="flex items-start justify-between gap-3">
          <LogoLockup height={20} subtitle="Activity Gate Pass" />
          <Badge tone="green" solid icon="check-circle">
            Issued
          </Badge>
        </div>
      </div>

      <div className="p-4">
        <dl>
          <DataRow label="Student" value={<strong>{holder.name}</strong>} />
          <DataRow label="Roll number" value={holder.rollNo} mono />
          <DataRow label="Department" value={holder.department} />
          <DataRow label="Year / batch" value={holder.year} />
          <DataRow label="Domain" value={holder.domain} />
          <DataRow label="Mentor" value={holder.mentorName} />
          <DataRow label="Date" value={formatDay(pass.date, "long")} />
          <DataRow label="Window" value={`${pass.fromTime} — ${pass.toTime}`} mono />
          <DataRow label="Destination" value={pass.destination} />
          <DataRow label="Category" value={PASS_CATEGORY_LABEL[pass.category] ?? pass.category} />
          <DataRow label="Reason" value={pass.reason} />
        </dl>

        <div className="mt-4 rounded-[12px] border p-3" style={{ borderColor: "var(--line-default)", background: "#fff" }}>
          <Barcode value={pass.passCode} height={54} />
        </div>

        <p className="mt-3 text-center text-[10.5px] leading-relaxed" style={{ color: "var(--text-faint)" }}>
          Issued by the DesignSeries Portal for the time window shown above.
        </p>
      </div>
    </div>
  );
}
