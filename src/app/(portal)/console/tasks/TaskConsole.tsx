"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { PersonCell } from "@/components/ui/Avatar";
import { Badge, StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Field, Input, Select, Textarea } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { ConfirmDialog, Modal } from "@/components/ui/Modal";
import { MobileFAB } from "@/components/ui/MobileFAB";
import { TBody, TD, TH, THead, TR, Table, TableWrap } from "@/components/ui/Table";
import { useToast } from "@/components/ui/Toast";
import {
  TaskAttachmentsList,
  type TaskAttachmentItem,
} from "@/components/features/TaskAttachmentsList";
import {
  ALLOWED_ATTACHMENT_ACCEPT,
  MAX_NOTIFICATION_ATTACHMENTS,
  MAX_NOTIFICATION_ATTACHMENT_BYTES,
  formatFileSize,
  getAttachmentKindBadge,
} from "@/lib/notification-attachments";
import { TASK_PRIORITY, TASK_STATUS, TASK_STATUS_LABEL, type TaskStatus } from "@/lib/constants";
import { formatDay, toDayKey } from "@/lib/dates";
import { shortYear } from "@/lib/utils";

export type ConsoleTaskRow = {
  id: string;
  title: string;
  description: string;
  status: string;
  priority: string;
  dueDate: string | null;
  points: number;
  createdAt: string;
  assignee: { id: string; name: string; rollNo: string; domain: string; year: string } | null;
  authorName: string;
  attachments?: TaskAttachmentItem[];
};

function formatAssignedDay(iso: string, style: "short" | "medium" | "long" = "short"): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return formatDay(toDayKey(d), style);
}

export type Candidate = {
  id: string;
  name: string;
  rollNo: string;
  domain: string;
  year: string;
};

export function TaskConsole({
  tasks,
  students,
  options,
}: {
  tasks: ConsoleTaskRow[];
  students: Candidate[];
  options: { domains: string[]; years: string[] };
}) {
  const router = useRouter();
  const toast = useToast();

  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("OPEN");
  const [creating, setCreating] = useState(false);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<ConsoleTaskRow | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const selectedTask = useMemo(
    () => (selectedTaskId ? tasks.find((t) => t.id === selectedTaskId) ?? null : null),
    [tasks, selectedTaskId]
  );

  const today = toDayKey();
  const isOverdueTask = (t: ConsoleTaskRow) =>
    t.status === "OVERDUE" || (t.status !== "DONE" && t.status !== "SUBMITTED" && Boolean(t.dueDate && t.dueDate < today));

  const counts = useMemo(() => {
    let open = 0;
    let submitted = 0;
    let overdueCount = 0;
    let done = 0;
    for (const t of tasks) {
      if (t.status === "DONE") done++;
      else open++;
      if (t.status === "SUBMITTED") submitted++;
      if (isOverdueTask(t)) overdueCount++;
    }
    return { open, submitted, overdue: overdueCount, done };
  }, [tasks, today]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tasks.filter((task) => {
      if (status === "OPEN" && task.status === "DONE") return false;
      else if (status === "OVERDUE") {
        if (!isOverdueTask(task)) return false;
      } else if (status !== "OPEN" && status !== "ALL" && task.status !== status) {
        return false;
      }
      if (!q) return true;
      return `${task.title} ${task.description} ${task.authorName} ${task.assignee?.name ?? ""} ${task.assignee?.rollNo ?? ""}`
        .toLowerCase()
        .includes(q);
    });
  }, [tasks, query, status, today]);

  const setTaskStatus = async (task: ConsoleTaskRow, next: TaskStatus) => {
    setBusy(task.id);
    try {
      const response = await fetch("/api/tasks", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: task.id, status: next }),
      });
      const payload = await response.json();
      if (!payload.ok) {
        toast.error("Could not update the task", payload.error);
        return;
      }
      toast.success(
        next === "DONE" ? "Task signed off" : `Moved to ${TASK_STATUS_LABEL[next].toLowerCase()}`,
        next === "DONE" ? `${task.points} points awarded.` : undefined
      );
      router.refresh();
    } catch {
      toast.error("Network problem");
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!deleting) return;
    setBusy(deleting.id);
    try {
      await fetch("/api/tasks", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: deleting.id }),
      });
      toast.success("Task deleted");
      setDeleting(null);
      router.refresh();
    } catch {
      toast.error("Network problem");
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <Card className="mb-4">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="min-w-[220px] flex-1 sm:max-w-sm">
              <Input
                icon="search"
                placeholder="Search task or student…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Search tasks"
              />
            </div>
            <Select value={status} onChange={(e) => setStatus(e.target.value)} className="max-w-[190px]" aria-label="Filter by status">
              <option value="OPEN">Open tasks ({counts.open})</option>
              {TASK_STATUS.map((s) => (
                <option key={s} value={s}>
                  {TASK_STATUS_LABEL[s]}
                </option>
              ))}
              <option value="ALL">Every status ({tasks.length})</option>
            </Select>
            <Button icon="plus" onClick={() => setCreating(true)} className="ml-auto hidden sm:inline-flex">
              Assign task
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5" data-testid="console-task-status-tabs">
            {[
              { key: "OPEN", label: `Open (${counts.open})` },
              { key: "SUBMITTED", label: `Submitted (${counts.submitted})` },
              { key: "OVERDUE", label: `Overdue (${counts.overdue})` },
              { key: "DONE", label: `Done (${counts.done})` },
              { key: "ALL", label: `All (${tasks.length})` },
            ].map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setStatus(tab.key)}
                className="h-7 rounded-full border px-3 text-[11.5px] font-semibold transition-colors cursor-pointer"
                style={{
                  borderColor:
                    status === tab.key
                      ? tab.key === "OVERDUE"
                        ? "var(--color-brand-red)"
                        : "var(--accent)"
                      : "var(--line-default)",
                  background:
                    status === tab.key
                      ? tab.key === "OVERDUE"
                        ? "var(--color-brand-red)"
                        : "var(--accent)"
                      : "var(--surface-inset)",
                  color:
                    status === tab.key
                      ? "#fff"
                      : tab.key === "OVERDUE" && counts.overdue > 0
                        ? "var(--color-brand-red)"
                        : "var(--text-muted)",
                }}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </Card>

      {filtered.length === 0 ? (
        <EmptyState
          icon="target"
          title="No tasks here"
          description="Assign work to a single student, or broadcast it across a whole domain or year in one go."
          action={
            <Button icon="plus" onClick={() => setCreating(true)}>
              Assign a task
            </Button>
          }
        />
      ) : (
        <>
          <TableWrap className="hidden lg:block">
            <Table>
              <THead>
                <TR>
                  <TH className="px-2.5">Task &amp; Description</TH>
                  <TH className="px-2.5">Assignee</TH>
                  <TH className="px-2.5">Priority</TH>
                  <TH className="px-2.5">Dates</TH>
                  <TH numeric className="px-2.5">Pts</TH>
                  <TH className="px-2.5">Status</TH>
                  <TH className="px-2.5" />
                </TR>
              </THead>
              <TBody>
                {filtered.map((task) => {
                  const overdue = isOverdueTask(task);
                  const displayStatus = overdue ? "OVERDUE" : task.status;
                  return (
                    <TR key={task.id} interactive>
                      <TD className="px-2.5">
                        <button
                          type="button"
                          onClick={() => setSelectedTaskId(task.id)}
                          className="group block max-w-[230px] w-full text-left cursor-pointer focus:outline-none"
                        >
                          <span className="font-semibold break-words line-clamp-2 group-hover:underline" style={{ color: "var(--text-strong)" }}>
                            {task.title}
                          </span>
                          {task.description ? (
                            <span className="mt-0.5 line-clamp-2 text-[11px] leading-snug break-words" style={{ color: "var(--text-muted)" }}>
                              {task.description}
                            </span>
                          ) : null}
                          <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[10.5px]" style={{ color: "var(--text-faint)" }}>
                            <span>by {task.authorName}</span>
                            {task.attachments && task.attachments.length > 0 ? (
                              <span className="inline-flex items-center gap-0.5 font-semibold" style={{ color: "var(--text-muted)" }}>
                                <Icon name="link" className="h-3 w-3" />
                                {task.attachments.length}
                              </span>
                            ) : null}
                            {task.description ? (
                              <span className="font-semibold" style={{ color: "var(--color-brand-blue)" }}>
                                View description
                              </span>
                            ) : null}
                          </span>
                        </button>
                      </TD>
                      <TD className="px-2.5 max-w-[190px]">
                        {task.assignee ? (
                          <Link href={`/console/people/${task.assignee.id}`} className="block min-w-0">
                            <PersonCell
                              name={task.assignee.name}
                              seed={task.assignee.id}
                              meta={`${task.assignee.rollNo} · ${shortYear(task.assignee.year)}`}
                              size={26}
                            />
                          </Link>
                        ) : (
                          <span style={{ color: "var(--text-faint)" }}>Unassigned</span>
                        )}
                      </TD>
                      <TD className="px-2.5">
                        <StatusBadge status={task.priority} />
                      </TD>
                      <TD className="px-2.5">
                        <div className="flex flex-col gap-0.5 text-[11px] whitespace-nowrap">
                          <span style={{ color: "var(--text-faint)" }}>
                            Assigned {formatAssignedDay(task.createdAt, "short")}
                          </span>
                          <span style={{ color: overdue ? "var(--color-brand-red)" : "var(--text-muted)", fontWeight: overdue ? 600 : 400 }}>
                            {task.dueDate ? `Due ${formatDay(task.dueDate, "short")}` : "No due date"}
                            {overdue ? " · late" : ""}
                          </span>
                        </div>
                      </TD>
                      <TD numeric className="px-2.5">{task.points}</TD>
                      <TD className="px-2.5">
                        <StatusBadge status={displayStatus} />
                      </TD>
                      <TD className="px-2.5" onClick={(e) => e.stopPropagation()}>
                        <span className="flex justify-end gap-1">
                          <Button
                            size="sm"
                            variant="ghost"
                            icon="eye"
                            onClick={() => setSelectedTaskId(task.id)}
                            aria-label="View task details"
                            title="View full description & details"
                          />
                          {task.status !== "DONE" ? (
                            <Button
                              size="sm"
                              variant="success"
                              icon="check"
                              className="whitespace-nowrap"
                              loading={busy === task.id}
                              onClick={() => setTaskStatus(task, "DONE")}
                            >
                              Sign off
                            </Button>
                          ) : (
                            <Button size="sm" variant="ghost" className="whitespace-nowrap" loading={busy === task.id} onClick={() => setTaskStatus(task, "IN_PROGRESS")}>
                              Reopen
                            </Button>
                          )}
                          <Button size="sm" variant="ghost" icon="trash" onClick={() => setDeleting(task)} aria-label="Delete task" />
                        </span>
                      </TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          </TableWrap>

          <ul className="grid gap-2.5 sm:grid-cols-2 lg:hidden">
            {filtered.map((task) => {
              const overdue = isOverdueTask(task);
              const displayStatus = overdue ? "OVERDUE" : task.status;
              return (
                <li
                  key={task.id}
                  onClick={() => setSelectedTaskId(task.id)}
                  className="surface-flat p-3.5 cursor-pointer transition-colors hover:border-[var(--line-strong)]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-[13px] font-semibold leading-snug break-words" style={{ color: "var(--text-strong)" }}>
                      {task.title}
                    </p>
                    <StatusBadge status={displayStatus} />
                  </div>
                  {task.description ? (
                    <div className="mt-1.5">
                      <p className="line-clamp-2 whitespace-pre-line text-[11.5px] leading-relaxed break-words" style={{ color: "var(--text-muted)" }}>
                        {task.description}
                      </p>
                      <span className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-semibold" style={{ color: "var(--color-brand-blue)" }}>
                        View full description
                        <Icon name="chevron-right" className="h-3 w-3" />
                      </span>
                    </div>
                  ) : null}
                  {task.assignee ? (
                    <div className="mt-2.5" onClick={(e) => e.stopPropagation()}>
                      <Link href={`/console/people/${task.assignee.id}`}>
                        <PersonCell name={task.assignee.name} seed={task.assignee.id} meta={task.assignee.domain} size={28} />
                      </Link>
                    </div>
                  ) : null}
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                    <StatusBadge status={task.priority} />
                    <Badge tone="slate" icon="trophy">
                      {task.points}
                    </Badge>
                    <Badge tone="slate" icon="clock">
                      Assigned: {formatAssignedDay(task.createdAt, "short")}
                    </Badge>
                    {task.dueDate ? (
                      <Badge tone={overdue ? "red" : "slate"} icon="calendar">
                        Due: {formatDay(task.dueDate, "short")}
                      </Badge>
                    ) : (
                      <Badge tone="slate" icon="calendar">
                        Due: None
                      </Badge>
                    )}
                    {task.attachments && task.attachments.length > 0 ? (
                      <Badge tone="blue" icon="link">
                        {task.attachments.length} {task.attachments.length === 1 ? "file" : "files"}
                      </Badge>
                    ) : null}
                    {task.status !== "DONE" ? (
                      <Button
                        size="sm"
                        variant="success"
                        icon="check"
                        className="ml-auto"
                        loading={busy === task.id}
                        onClick={() => setTaskStatus(task, "DONE")}
                      >
                        Sign off
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant="ghost"
                        icon="eye"
                        className="ml-auto"
                        onClick={() => setSelectedTaskId(task.id)}
                      >
                        View
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {selectedTask ? (
        <AdminTaskDetailModal
          task={selectedTask}
          busy={busy === selectedTask.id}
          today={today}
          onClose={() => setSelectedTaskId(null)}
          onSetStatus={setTaskStatus}
          onDelete={() => {
            setDeleting(selectedTask);
            setSelectedTaskId(null);
          }}
        />
      ) : null}

      {creating ? (
        <AssignDialog students={students} options={options} onClose={() => setCreating(false)} />
      ) : null}

      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={remove}
        loading={Boolean(busy)}
        destructive
        title="Delete this task?"
        message="The task disappears from the student's board. Any points already awarded for it stay on their ledger."
        confirmLabel="Delete task"
      />

      <MobileFAB onClick={() => setCreating(true)} label="Assign task" />
    </>
  );
}

// ---------------------------------------------------------------------------

function AdminTaskDetailModal({
  task,
  busy,
  today,
  onClose,
  onSetStatus,
  onDelete,
}: {
  task: ConsoleTaskRow;
  busy: boolean;
  today: string;
  onClose: () => void;
  onSetStatus: (task: ConsoleTaskRow, next: TaskStatus) => void;
  onDelete: () => void;
}) {
  const overdue = task.status !== "DONE" && task.dueDate && task.dueDate < today;

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title="Assigned Task Details"
      footer={
        <>
          <Button
            variant="ghost"
            icon="trash"
            onClick={onDelete}
            disabled={busy}
            className="mr-auto"
            style={{ color: "var(--color-brand-red)" }}
          >
            Delete
          </Button>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Close
          </Button>
          {task.status !== "DONE" ? (
            <Button
              variant="success"
              icon="check"
              loading={busy}
              onClick={() => onSetStatus(task, "DONE")}
            >
              Sign off ({task.points} pts)
            </Button>
          ) : (
            <Button
              variant="secondary"
              loading={busy}
              onClick={() => onSetStatus(task, "IN_PROGRESS")}
            >
              Reopen task
            </Button>
          )}
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-1.5 mb-2">
            <StatusBadge status={task.status} />
            <StatusBadge status={task.priority} />
            <Badge tone="amber" icon="trophy">
              {task.points} points
            </Badge>
          </div>
          <h3 className="text-[16px] sm:text-[17px] font-bold leading-snug whitespace-pre-wrap break-words" style={{ color: "var(--text-strong)" }}>
            {task.title}
          </h3>
        </div>

        {/* Assignee & Dates grid */}
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border p-3.5" style={{ borderColor: "var(--line-soft)", background: "var(--surface-sunken)" }}>
          <div>
            <dt className="text-[10.5px] font-bold uppercase tracking-wider mb-1" style={{ color: "var(--text-faint)" }}>
              Assigned to
            </dt>
            <dd>
              {task.assignee ? (
                <Link href={`/console/people/${task.assignee.id}`} className="inline-block hover:opacity-80">
                  <PersonCell
                    name={task.assignee.name}
                    seed={task.assignee.id}
                    meta={`${task.assignee.rollNo} · ${task.assignee.domain || shortYear(task.assignee.year)}`}
                    size={30}
                  />
                </Link>
              ) : (
                <span className="text-[13px]" style={{ color: "var(--text-muted)" }}>Unassigned</span>
              )}
            </dd>
          </div>
          <div>
            <dt className="text-[10.5px] font-bold uppercase tracking-wider mb-1" style={{ color: "var(--text-faint)" }}>
              Assigned by
            </dt>
            <dd className="flex items-center gap-1.5 text-[13px] font-semibold" style={{ color: "var(--text-strong)" }}>
              <Icon name="user" className="h-3.5 w-3.5 text-[var(--text-muted)] shrink-0" />
              {task.authorName}
            </dd>
          </div>
          <div>
            <dt className="text-[10.5px] font-bold uppercase tracking-wider" style={{ color: "var(--text-faint)" }}>
              Assigned date
            </dt>
            <dd className="mt-0.5 flex items-center gap-1.5 text-[13px] font-semibold" style={{ color: "var(--text-strong)" }}>
              <Icon name="clock" className="h-3.5 w-3.5 text-[var(--text-muted)] shrink-0" />
              {formatAssignedDay(task.createdAt, "long")}
            </dd>
          </div>
          <div>
            <dt className="text-[10.5px] font-bold uppercase tracking-wider" style={{ color: "var(--text-faint)" }}>
              Due date
            </dt>
            <dd
              className="mt-0.5 flex items-center gap-1.5 text-[13px] font-semibold"
              style={{ color: overdue ? "var(--color-brand-red)" : "var(--text-strong)" }}
            >
              <Icon name="calendar" className="h-3.5 w-3.5 shrink-0" />
              {task.dueDate ? `${formatDay(task.dueDate, "long")}${overdue ? " (Overdue)" : ""}` : "No due date"}
            </dd>
          </div>
        </dl>

        {/* Full Description */}
        <div>
          <h4 className="mb-1.5 text-[11px] font-bold uppercase tracking-wider" style={{ color: "var(--text-faint)" }}>
            Full Description &amp; Instructions
          </h4>
          <div
            className="rounded-xl border p-3.5 text-[13.5px] leading-relaxed whitespace-pre-wrap break-words"
            style={{
              borderColor: "var(--line-soft)",
              background: "var(--surface-inset)",
              color: task.description ? "var(--text-default)" : "var(--text-faint)",
            }}
          >
            {task.description || "No description was added when assigning this task."}
          </div>
        </div>

        <TaskAttachmentsList attachments={task.attachments} />
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------

function AssignDialog({
  students,
  options,
  onClose,
}: {
  students: Candidate[];
  options: { domains: string[]; years: string[] };
  onClose: () => void;
}) {
  const router = useRouter();
  const toast = useToast();

  const [mode, setMode] = useState<"individual" | "cohort">("individual");
  const [form, setForm] = useState({
    title: "",
    description: "",
    priority: "MEDIUM",
    dueDate: "",
    points: 10,
    domain: "",
    year: "",
  });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return students.slice(0, 40);
    return students
      .filter((s) => `${s.name} ${s.rollNo} ${s.domain}`.toLowerCase().includes(q))
      .slice(0, 40);
  }, [students, search]);

  const cohortSize = useMemo(() => {
    if (mode !== "cohort") return selected.size;
    return students.filter(
      (s) => (!form.domain || s.domain === form.domain) && (!form.year || s.year === form.year)
    ).length;
  }, [mode, selected, students, form.domain, form.year]);

  const toggle = (id: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const onPickFiles = (incoming: FileList | null) => {
    if (!incoming) return;
    const next = [...files];
    for (const file of Array.from(incoming)) {
      if (next.length >= MAX_NOTIFICATION_ATTACHMENTS) {
        toast.warning(`Maximum ${MAX_NOTIFICATION_ATTACHMENTS} files per task`);
        break;
      }
      if (file.size <= 0) continue;
      if (file.size > MAX_NOTIFICATION_ATTACHMENT_BYTES) {
        toast.warning(`${file.name} exceeds 4 MB limit`);
        continue;
      }
      const dup = next.some((f) => f.name === file.name && f.size === file.size);
      if (!dup) next.push(file);
    }
    setFiles(next);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const removeFile = (index: number) => {
    setFiles((prev) => prev.filter((_, i) => i !== index));
  };

  const submit = async () => {
    if (form.title.trim().length < 4) {
      toast.warning("Give the task a title");
      return;
    }
    if (mode === "individual" && selected.size === 0) {
      toast.warning("Pick at least one student");
      return;
    }
    if (mode === "cohort" && !form.domain && !form.year) {
      toast.warning("Choose a domain or a year to broadcast to");
      return;
    }

    setSaving(true);
    try {
      const response = await fetch("/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: form.title.trim(),
          description: form.description.trim(),
          assigneeIds: mode === "individual" ? [...selected] : [],
          domain: mode === "cohort" ? form.domain : "",
          year: mode === "cohort" ? form.year : "",
          priority: form.priority,
          dueDate: form.dueDate || null,
          points: Number(form.points) || 0,
        }),
      });
      const payload = await response.json();
      if (!payload.ok) {
        toast.error("Could not assign the task", payload.error);
        return;
      }

      const taskIds: string[] = Array.isArray(payload.data?.ids) ? payload.data.ids : [];
      if (files.length > 0 && taskIds.length > 0) {
        let failedUploads = 0;
        for (const file of files) {
          const fd = new FormData();
          fd.append("taskIds", JSON.stringify(taskIds));
          fd.append("file", file);
          const upRes = await fetch("/api/tasks/attachments", {
            method: "POST",
            body: fd,
          });
          if (!upRes.ok) failedUploads++;
        }
        if (failedUploads > 0) {
          toast.warning(
            "Task assigned with partial attachments",
            `${failedUploads} attachment(s) could not be uploaded.`
          );
        }
      }

      toast.success(
        `Task assigned to ${payload.data.created} ${payload.data.created === 1 ? "student" : "students"}`
      );
      onClose();
      router.refresh();
    } catch {
      toast.error("Network problem");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title="Assign a task"
      description="Give it to specific students, or broadcast it across a domain or year in one action."
      footer={
        <>
          <span className="mr-auto text-[11.5px] font-medium" style={{ color: "var(--text-faint)" }}>
            {cohortSize} {cohortSize === 1 ? "student" : "students"} will receive this
          </span>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={submit} loading={saving} disabled={cohortSize === 0}>
            Assign task
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Title" htmlFor="t-title" required help="Enter task title or instructions (supports 1000+ characters)">
          <Textarea
            id="t-title"
            rows={2}
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
            placeholder="e.g. Ship the domain sprint deliverable"
          />
        </Field>

        <Field label="Description" htmlFor="t-desc" help="What does done look like? Be concrete.">
          <Textarea
            id="t-desc"
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            rows={3}
            placeholder="Acceptance criteria, links, anything the student needs to get started."
          />
        </Field>

        {/* Attachments */}
        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <label className="text-[12px] font-semibold" style={{ color: "var(--text-default)" }}>
              Attachments <span className="font-normal text-[var(--text-faint)]">(optional · up to {MAX_NOTIFICATION_ATTACHMENTS} files, 4 MB each)</span>
            </label>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept={ALLOWED_ATTACHMENT_ACCEPT}
              className="hidden"
              onChange={(e) => onPickFiles(e.target.files)}
            />
            <Button
              type="button"
              size="sm"
              variant="secondary"
              icon="link"
              onClick={() => fileInputRef.current?.click()}
              disabled={saving || files.length >= MAX_NOTIFICATION_ATTACHMENTS}
            >
              Attach files
            </Button>
          </div>
          {files.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 rounded-xl border border-[var(--line-soft)] bg-[var(--surface-sunken)] p-2.5">
              {files.map((file, idx) => {
                const kind = getAttachmentKindBadge(file.type || "", file.name);
                return (
                  <div
                    key={`${file.name}-${file.size}-${idx}`}
                    className="flex items-center gap-2 rounded-lg border border-[var(--line-soft)] bg-[var(--surface-raised)] px-2.5 py-2"
                  >
                    <span className={`grid h-7 w-7 shrink-0 place-items-center rounded text-[9px] font-extrabold ${kind.colorClass}`}>
                      {kind.label}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[12px] font-semibold text-[var(--text-strong)]">{file.name}</p>
                      <p className="text-[10px] text-[var(--text-faint)]">{formatFileSize(file.size)}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeFile(idx)}
                      aria-label={`Remove ${file.name}`}
                      className="grid h-6 w-6 place-items-center rounded-full text-[var(--text-faint)] hover:bg-[var(--surface-inset)] hover:text-[var(--color-brand-red)]"
                    >
                      <Icon name="close" className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--line-default)] bg-[var(--surface-sunken)]/50 px-3 py-3 text-[12px] font-medium text-[var(--text-muted)] transition-colors hover:border-[var(--color-brand-blue)] hover:text-[var(--color-brand-blue)]"
            >
              <Icon name="link" className="h-3.5 w-3.5" />
              Click to attach briefs, reference images, or PDFs
            </button>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Priority" htmlFor="t-priority">
            <Select id="t-priority" value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>
              {TASK_PRIORITY.map((p) => (
                <option key={p} value={p}>
                  {p.charAt(0)}
                  {p.slice(1).toLowerCase()}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Due date" htmlFor="t-due">
            <Input id="t-due" type="date" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} />
          </Field>
          <Field label="Points" htmlFor="t-points" help="Awarded on sign-off.">
            <Input
              id="t-points"
              type="number"
              min={0}
              max={200}
              value={form.points}
              onChange={(e) => setForm({ ...form, points: Number(e.target.value) })}
            />
          </Field>
        </div>

        <div>
          <p className="mb-2 text-[12px] font-semibold" style={{ color: "var(--text-default)" }}>
            Who gets it?
          </p>
          <div className="flex items-center gap-1 rounded-[10px] border p-0.5" style={{ borderColor: "var(--line-default)" }}>
            {(["individual", "cohort"] as const).map((option) => (
              <button
                key={option}
                onClick={() => setMode(option)}
                className="h-8 flex-1 rounded-[8px] px-3 text-[12.5px] font-semibold capitalize transition-colors"
                style={{
                  background: mode === option ? "var(--accent-soft)" : "transparent",
                  color: mode === option ? "var(--accent)" : "var(--text-muted)",
                }}
              >
                {option === "individual" ? "Specific students" : "Whole cohort"}
              </button>
            ))}
          </div>
        </div>

        {mode === "cohort" ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Domain" htmlFor="t-domain">
              <Select id="t-domain" value={form.domain} onChange={(e) => setForm({ ...form, domain: e.target.value })}>
                <option value="">Any domain</option>
                {options.domains.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Year / batch" htmlFor="t-year">
              <Select id="t-year" value={form.year} onChange={(e) => setForm({ ...form, year: e.target.value })}>
                <option value="">Any year</option>
                {options.years.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        ) : (
          <div>
            <Input
              icon="search"
              placeholder="Search students…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search students"
            />
            <div
              className="mt-2 max-h-56 overflow-y-auto rounded-[10px] border"
              style={{ borderColor: "var(--line-soft)" }}
            >
              {visible.map((student) => {
                const on = selected.has(student.id);
                return (
                  <button
                    key={student.id}
                    onClick={() => toggle(student.id)}
                    className="flex w-full items-center gap-3 border-b px-3 py-2 text-left last:border-0 transition-colors"
                    style={{
                      borderColor: "var(--line-soft)",
                      background: on ? "var(--accent-soft)" : "transparent",
                    }}
                  >
                    <span
                      className="grid h-4 w-4 shrink-0 place-items-center rounded-[4px] border"
                      style={{
                        borderColor: on ? "var(--accent)" : "var(--line-strong)",
                        background: on ? "var(--accent)" : "transparent",
                      }}
                    >
                      {on ? <Icon name="check" className="h-3 w-3 text-white" /> : null}
                    </span>
                    <PersonCell
                      name={student.name}
                      seed={student.id}
                      meta={`${student.rollNo} · ${student.domain}`}
                      size={26}
                    />
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
