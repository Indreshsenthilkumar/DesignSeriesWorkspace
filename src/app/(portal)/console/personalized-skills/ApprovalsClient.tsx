"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { PersonCell } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, DataRow } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Field, Input, Select } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { TBody, TD, TH, THead, TR, Table, TableWrap } from "@/components/ui/Table";
import { useToast } from "@/components/ui/Toast";
import { formatDay, relativeTime, toDayKey } from "@/lib/dates";
import { PS_COURSES, splitCourseAndLevel, type PsSlotDisplayState } from "@/lib/ps-slot";

export type ApprovalRow = {
  id: string;
  date: string;
  fromTime: string;
  toTime: string;
  destination: string;
  reason: string;
  category: string;
  status: string;
  displayState: PsSlotDisplayState;
  passCode: string;
  remark: string;
  createdAt: string;
  reviewerName: string | null;
  student: {
    id: string;
    name: string;
    rollNo: string;
    department?: string;
    domain: string;
    year: string;
    mobile: string;
  };
};

export function ApprovalsClient({
  passes,
  filter,
  students = [],
}: {
  passes: ApprovalRow[];
  filter: string;
  students?: Array<{ id: string; name: string; rollNo: string }>;
}) {
  const router = useRouter();
  const toast = useToast();
  const [query, setQuery] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const [viewing, setViewing] = useState<ApprovalRow | null>(null);
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);

  const [editForm, setEditForm] = useState({
    courseName: "",
    level: "",
    date: "",
    fromTime: "09:00",
    toTime: "11:00",
    status: "BOOKED",
    remark: "",
  });

  const [addOpen, setAddOpen] = useState(false);
  const [addForm, setAddForm] = useState({
    studentId: students[0]?.id ?? "",
    courseName: PS_COURSES[0]?.name ?? "",
    level: "Level 1",
    date: toDayKey(),
    fromTime: "09:00",
    toTime: "11:00",
    status: "BOOKED",
  });

  const openEntry = (pass: ApprovalRow) => {
    const parsed = splitCourseAndLevel(pass.destination);
    setViewing(pass);
    setEditing(false);
    setConfirmDelete(false);
    setEditForm({
      courseName: parsed.courseName,
      level: parsed.level,
      date: pass.date,
      fromTime: pass.fromTime,
      toTime: pass.toTime,
      status: pass.status === "COMPLETED" || pass.status === "NOT_COMPLETED" ? pass.status : "BOOKED",
      remark: pass.remark || "",
    });
  };

  const activeFilter = ["ALL", "SCHEDULED", "AWAITING_STATUS", "COMPLETED", "NOT_COMPLETED"].includes(filter)
    ? filter
    : "ALL";

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return passes.filter((pass) => {
      if (activeFilter !== "ALL" && pass.displayState !== activeFilter) return false;
      if (dateFilter && pass.date !== dateFilter) return false;
      if (q) {
        const hay = `${pass.student.name} ${pass.student.rollNo} ${pass.destination} ${pass.reason} ${pass.remark}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [passes, activeFilter, dateFilter, query]);

  const setFilter = (next: string) => router.push(`/console/personalized-skills?status=${next}`);

  const renderStateBadge = (state: PsSlotDisplayState) => {
    if (state === "COMPLETED") return <Badge tone="green" icon="check-circle">Completed</Badge>;
    if (state === "NOT_COMPLETED") return <Badge tone="red" icon="close">Not Completed</Badge>;
    if (state === "AWAITING_STATUS") return <Badge tone="amber" icon="clock">Awaiting Status</Badge>;
    return <Badge tone="blue" icon="calendar">Scheduled</Badge>;
  };

  return (
    <>
      <Card className="mb-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="min-w-[210px] flex-1 sm:max-w-xs">
            <Input
              icon="search"
              placeholder="Search student, roll no, course, status…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Search PS slots"
            />
          </div>
          <div className="w-[155px]">
            <Input
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              aria-label="Filter by slot date"
            />
          </div>
          {dateFilter ? (
            <Button size="sm" variant="ghost" onClick={() => setDateFilter("")}>
              All dates
            </Button>
          ) : null}
          <Button
            size="sm"
            variant="primary"
            icon="plus"
            onClick={() => {
              setAddForm((prev) => ({ ...prev, studentId: prev.studentId || students[0]?.id || "" }));
              setAddOpen(true);
            }}
            className="ml-auto"
          >
            Add Slot
          </Button>

          <div className="flex flex-wrap items-center gap-1 rounded-[10px] border p-0.5 ml-auto" style={{ borderColor: "var(--line-default)" }}>
            {[
              { key: "ALL", label: "All" },
              { key: "SCHEDULED", label: "Scheduled" },
              { key: "AWAITING_STATUS", label: "Pending Status" },
              { key: "COMPLETED", label: "Completed" },
              { key: "NOT_COMPLETED", label: "Not Completed" },
            ].map((option) => (
              <button
                key={option.key}
                type="button"
                onClick={() => setFilter(option.key)}
                className="h-8 rounded-[8px] px-2.5 text-[12px] font-semibold transition-colors cursor-pointer"
                style={{
                  background: activeFilter === option.key ? "var(--accent-soft)" : "transparent",
                  color: activeFilter === option.key ? "var(--accent)" : "var(--text-muted)",
                }}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
      </Card>

      {filtered.length === 0 ? (
        <EmptyState
          tone="slate"
          icon="ticket"
          title="No PS slot entries found"
          description="Try clearing the date filter or switching the status filter."
        />
      ) : (
        <>
          {/* Desktop List View Table */}
          <TableWrap className="hidden lg:block">
            <Table>
              <THead>
                <TR>
                  <TH>Student</TH>
                  <TH>Course &amp; Level</TH>
                  <TH>Date</TH>
                  <TH>Timing</TH>
                  <TH>Status</TH>
                  <TH>Course Status</TH>
                  <TH />
                </TR>
              </THead>
              <TBody>
                {filtered.map((pass) => {
                  const { courseName, level } = splitCourseAndLevel(pass.destination);
                  return (
                    <TR key={pass.id} interactive>
                      <TD>
                        <Link href={`/console/people/${encodeURIComponent(pass.student.rollNo?.trim() || pass.student.id)}`} prefetch={false}>
                          <PersonCell
                            name={pass.student.name}
                            seed={pass.student.id}
                            meta={`${pass.student.rollNo}`}
                            size={32}
                          />
                        </Link>
                      </TD>
                      <TD>
                        <div className="min-w-0 max-w-[190px]">
                          <p className="truncate text-[13px] font-semibold" style={{ color: "var(--text-strong)" }}>
                            {courseName}
                          </p>
                          {level ? (
                            <span className="mt-0.5 inline-block rounded bg-[var(--surface-inset)] px-1.5 py-0.5 text-[10.5px] font-semibold" style={{ color: "var(--text-muted)" }}>
                              {level}
                            </span>
                          ) : null}
                        </div>
                      </TD>
                      <TD>
                        <span className="text-[12.5px] whitespace-nowrap" style={{ color: "var(--text-default)" }}>
                          {formatDay(pass.date, "medium")}
                        </span>
                      </TD>
                      <TD>
                        <span className="font-mono text-[12px] whitespace-nowrap" style={{ color: "var(--text-muted)" }}>
                          {pass.fromTime} – {pass.toTime}
                        </span>
                      </TD>
                      <TD>{renderStateBadge(pass.displayState)}</TD>
                      <TD>
                        <p className="max-w-[180px] truncate text-[12px]" style={{ color: "var(--text-muted)" }}>
                          {pass.remark
                            ? pass.remark
                            : pass.displayState === "SCHEDULED"
                              ? `Opens at ${pass.toTime}`
                              : "Pending status"}
                        </p>
                      </TD>
                      <TD>
                        <Button size="sm" variant="ghost" onClick={() => openEntry(pass)}>
                          View
                        </Button>
                      </TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          </TableWrap>

          {/* Compact Mobile List View below lg */}
          <ul className="grid min-w-0 gap-2.5 sm:grid-cols-2 lg:hidden">
            {filtered.map((pass) => {
              const { courseName, level } = splitCourseAndLevel(pass.destination);
              return (
                <li key={pass.id} className="surface-flat min-w-0 overflow-hidden p-3.5">
                  <div className="flex min-w-0 items-start justify-between gap-2">
                    <Link href={`/console/people/${encodeURIComponent(pass.student.rollNo?.trim() || pass.student.id)}`} prefetch={false} className="min-w-0 flex-1">
                      <PersonCell
                        name={pass.student.name}
                        seed={pass.student.id}
                        meta={pass.student.rollNo}
                        size={32}
                      />
                    </Link>
                    <div className="shrink-0">{renderStateBadge(pass.displayState)}</div>
                  </div>

                  <div className="mt-2.5 space-y-1">
                    <p className="truncate text-[13.5px] font-bold" style={{ color: "var(--text-strong)" }}>
                      {courseName}
                      {level ? <span className="ml-1.5 text-[11.5px] font-medium text-[var(--text-muted)]">({level})</span> : null}
                    </p>
                    <p className="text-[12px]" style={{ color: "var(--text-muted)" }}>
                      {formatDay(pass.date, "medium")} · <span className="font-mono">{pass.fromTime} – {pass.toTime}</span>
                    </p>
                    <p className="text-[12px] rounded-[8px] border border-[var(--line-soft)] bg-[var(--surface-sunken)] px-2.5 py-1.5" style={{ color: "var(--text-default)" }}>
                      {pass.remark
                        ? pass.remark
                        : pass.displayState === "SCHEDULED"
                          ? `Status opens after ${pass.toTime}`
                          : "Awaiting student completion update"}
                    </p>
                  </div>

                  <div className="mt-2.5 flex items-center justify-between text-[11px]" style={{ color: "var(--text-faint)" }}>
                    <span>Booked {relativeTime(pass.createdAt)}</span>
                    <Button size="sm" variant="ghost" onClick={() => openEntry(pass)}>
                      View details
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {viewing ? (
        <Modal
          open
          onClose={() => {
            if (busy) return;
            setViewing(null);
            setEditing(false);
            setConfirmDelete(false);
          }}
          title="Personalized Skill Entry Details"
          size="md"
          footer={
            <div className="flex w-full flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {confirmDelete ? (
                  <>
                    <Button
                      size="sm"
                      variant="danger"
                      loading={busy}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          const res = await fetch("/api/passes", {
                            method: "DELETE",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ id: viewing.id }),
                          });
                          const json = await res.json();
                          if (!json.ok) {
                            toast.error("Delete failed", json.error);
                            return;
                          }
                          toast.success("Slot deleted");
                          setViewing(null);
                          setConfirmDelete(false);
                          router.refresh();
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      Confirm Delete
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busy}
                      onClick={() => setConfirmDelete(false)}
                    >
                      Cancel
                    </Button>
                  </>
                ) : (
                  <Button
                    size="sm"
                    variant="danger"
                    icon="trash"
                    disabled={busy}
                    onClick={() => setConfirmDelete(true)}
                  >
                    Delete
                  </Button>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                {editing ? (
                  <>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busy}
                      onClick={() => setEditing(false)}
                    >
                      Cancel Edit
                    </Button>
                    <Button
                      size="sm"
                      variant="primary"
                      loading={busy}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          const res = await fetch("/api/passes", {
                            method: "PATCH",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({
                              id: viewing.id,
                              courseName: editForm.courseName.trim(),
                              level: editForm.level.trim(),
                              date: editForm.date,
                              fromTime: editForm.fromTime,
                              toTime: editForm.toTime,
                              status: editForm.status,
                              remark: editForm.remark.trim(),
                            }),
                          });
                          const json = await res.json();
                          if (!json.ok) {
                            toast.error("Update failed", json.error);
                            return;
                          }
                          toast.success("Slot updated");
                          setViewing(null);
                          setEditing(false);
                          router.refresh();
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      Save Changes
                    </Button>
                  </>
                ) : (
                  <>
                    <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
                      Edit
                    </Button>
                    <Button variant="secondary" onClick={() => setViewing(null)}>
                      Close
                    </Button>
                  </>
                )}
              </div>
            </div>
          }
        >
          {editing ? (
            <div className="space-y-3">
              <Field label="Course Name" htmlFor="edit-course">
                <Input
                  id="edit-course"
                  value={editForm.courseName}
                  onChange={(e) => setEditForm((p) => ({ ...p, courseName: e.target.value }))}
                />
              </Field>
              <Field label="Level" htmlFor="edit-level">
                <Input
                  id="edit-level"
                  value={editForm.level}
                  onChange={(e) => setEditForm((p) => ({ ...p, level: e.target.value }))}
                />
              </Field>
              <div className="grid gap-2.5 sm:grid-cols-3">
                <Field label="Date" htmlFor="edit-date">
                  <Input
                    id="edit-date"
                    type="date"
                    value={editForm.date}
                    onChange={(e) => setEditForm((p) => ({ ...p, date: e.target.value }))}
                  />
                </Field>
                <Field label="From" htmlFor="edit-from">
                  <Input
                    id="edit-from"
                    type="time"
                    value={editForm.fromTime}
                    onChange={(e) => setEditForm((p) => ({ ...p, fromTime: e.target.value }))}
                  />
                </Field>
                <Field label="To" htmlFor="edit-to">
                  <Input
                    id="edit-to"
                    type="time"
                    value={editForm.toTime}
                    onChange={(e) => setEditForm((p) => ({ ...p, toTime: e.target.value }))}
                  />
                </Field>
              </div>
              <Field label="Status" htmlFor="edit-status">
                <Select
                  id="edit-status"
                  value={editForm.status}
                  onChange={(e) => setEditForm((p) => ({ ...p, status: e.target.value }))}
                >
                  <option value="BOOKED">Scheduled / Pending</option>
                  <option value="COMPLETED">Completed</option>
                  <option value="NOT_COMPLETED">Not Completed</option>
                </Select>
              </Field>
              <Field label="Completion Note" htmlFor="edit-remark">
                <Input
                  id="edit-remark"
                  value={editForm.remark}
                  onChange={(e) => setEditForm((p) => ({ ...p, remark: e.target.value }))}
                  placeholder="Optional completion note"
                />
              </Field>
            </div>
          ) : (
            <dl>
              <DataRow label="Student" value={<strong>{viewing.student.name}</strong>} />
              <DataRow label="Roll number" value={viewing.student.rollNo} mono />
              <DataRow label="Domain" value={viewing.student.domain} />
              <DataRow label="Course & Level" value={viewing.destination} />
              <DataRow label="Slot Date" value={formatDay(viewing.date, "long")} />
              <DataRow label="Slot Timing" value={`${viewing.fromTime} – ${viewing.toTime}`} mono />
              <DataRow label="Slot Status" value={renderStateBadge(viewing.displayState)} />
              <DataRow
                label="Course Completion Note"
                value={viewing.remark || "Not updated by student yet"}
              />
              {viewing.reason && !viewing.reason.startsWith("PS Slot") && !viewing.reason.startsWith("Personalized Skill") ? (
                <DataRow label="Slot Notes" value={viewing.reason} />
              ) : null}
              <DataRow label="Code" value={viewing.passCode} mono />
            </dl>
          )}
        </Modal>
      ) : null}

      {/* Add Slot Modal */}
      <Modal
        open={addOpen}
        onClose={() => !busy && setAddOpen(false)}
        title="Add Personalized Skill Slot"
        size="md"
        footer={
          <div className="flex w-full items-center justify-end gap-2">
            <Button variant="secondary" disabled={busy} onClick={() => setAddOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              icon="check"
              loading={busy}
              disabled={!addForm.studentId || !addForm.courseName.trim()}
              onClick={async () => {
                setBusy(true);
                try {
                  const res = await fetch("/api/passes", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      studentId: addForm.studentId,
                      courseName: addForm.courseName.trim(),
                      level: addForm.level.trim(),
                      date: addForm.date,
                      fromTime: addForm.fromTime,
                      toTime: addForm.toTime,
                      status: addForm.status,
                      category: "PS_SLOT",
                    }),
                  });
                  const json = await res.json();
                  if (!json.ok) {
                    toast.error("Could not add slot", json.error);
                    return;
                  }
                  toast.success("Personalized Skill slot added");
                  setAddOpen(false);
                  router.refresh();
                } finally {
                  setBusy(false);
                }
              }}
            >
              Add Slot
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          <Field label="Student" htmlFor="add-student" required>
            <Select
              id="add-student"
              value={addForm.studentId}
              onChange={(e) => setAddForm((p) => ({ ...p, studentId: e.target.value }))}
            >
              {students.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.rollNo})
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Course Name" htmlFor="add-course" required>
            <Select
              id="add-course"
              value={addForm.courseName}
              onChange={(e) => setAddForm((p) => ({ ...p, courseName: e.target.value }))}
            >
              {PS_COURSES.map((c) => (
                <option key={`${c.category}-${c.name}`} value={c.name}>
                  {c.name} ({c.category})
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Level" htmlFor="add-level" required>
            <Input
              id="add-level"
              value={addForm.level}
              onChange={(e) => setAddForm((p) => ({ ...p, level: e.target.value }))}
            />
          </Field>
          <div className="grid gap-2.5 sm:grid-cols-3">
            <Field label="Date" htmlFor="add-date" required>
              <Input
                id="add-date"
                type="date"
                value={addForm.date}
                onChange={(e) => setAddForm((p) => ({ ...p, date: e.target.value }))}
              />
            </Field>
            <Field label="From" htmlFor="add-from" required>
              <Input
                id="add-from"
                type="time"
                value={addForm.fromTime}
                onChange={(e) => setAddForm((p) => ({ ...p, fromTime: e.target.value }))}
              />
            </Field>
            <Field label="To" htmlFor="add-to" required>
              <Input
                id="add-to"
                type="time"
                value={addForm.toTime}
                onChange={(e) => setAddForm((p) => ({ ...p, toTime: e.target.value }))}
              />
            </Field>
          </div>
          <Field label="Initial Status" htmlFor="add-status">
            <Select
              id="add-status"
              value={addForm.status}
              onChange={(e) => setAddForm((p) => ({ ...p, status: e.target.value }))}
            >
              <option value="BOOKED">Scheduled / Pending</option>
              <option value="COMPLETED">Completed</option>
              <option value="NOT_COMPLETED">Not Completed</option>
            </Select>
          </Field>
        </div>
      </Modal>
    </>
  );
}
