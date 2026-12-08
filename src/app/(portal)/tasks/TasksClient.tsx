"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { Badge, StatusBadge } from "@/components/ui/Badge";
import { Button, LinkButton } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import {
  TaskAttachmentsList,
  type TaskAttachmentItem,
} from "@/components/features/TaskAttachmentsList";
import { TASK_STATUS_LABEL, type TaskStatus } from "@/lib/constants";
import { formatDay, toDayKey } from "@/lib/dates";
import { cn } from "@/lib/utils";

export type TaskRow = {
  id: string;
  title: string;
  description: string;
  status: string;
  priority: string;
  dueDate: string | null;
  points: number;
  createdAt: string;
  authorName: string;
  attachments?: TaskAttachmentItem[];
};

function formatAssignedDay(iso: string, style: "short" | "medium" | "long" = "short"): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return formatDay(toDayKey(d), style);
}

/** Board columns. DONE is terminal and only a mentor can set it. */
const COLUMNS: Array<{ status: TaskStatus; tone: "slate" | "blue" | "amber" | "green" | "red" }> = [
  { status: "TODO", tone: "slate" },
  { status: "IN_PROGRESS", tone: "blue" },
  { status: "SUBMITTED", tone: "amber" },
  { status: "DONE", tone: "green" },
];

export function TasksClient({ tasks, today: initialToday }: { tasks: TaskRow[]; today?: string }) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [view, setView] = useState<"board" | "list">("board");
  const [filter, setFilter] = useState<"all" | "open" | "submitted" | "overdue">("open");
  const [mobileColumn, setMobileColumn] = useState<string>("ALL");
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [submittedPromptTask, setSubmittedPromptTask] = useState<TaskRow | null>(null);

  const selectedTask = useMemo(
    () => (selectedTaskId ? tasks.find((t) => t.id === selectedTaskId) ?? null : null),
    [tasks, selectedTaskId]
  );

  const today = initialToday || toDayKey();
  const getWorklogTargetDate = (task: TaskRow) =>
    task.dueDate && task.dueDate <= today ? task.dueDate : today;
  const getWorklogHref = (task: TaskRow) =>
    `/worklog?write=1&taskId=${encodeURIComponent(task.id)}&date=${encodeURIComponent(getWorklogTargetDate(task))}`;
  const isOverdueTask = (t: TaskRow) =>
    t.status === "OVERDUE" || (t.status !== "DONE" && t.status !== "SUBMITTED" && Boolean(t.dueDate && t.dueDate < today));

  const filtered = useMemo(() => {
    if (filter === "all") return tasks;
    if (filter === "submitted") return tasks.filter((t) => t.status === "SUBMITTED");
    if (filter === "overdue") return tasks.filter(isOverdueTask);
    return tasks.filter((t) => t.status !== "DONE");
  }, [tasks, filter, today]);

  const move = async (task: TaskRow, status: TaskStatus) => {
    setBusy(task.id);
    try {
      const response = await fetch("/api/tasks", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: task.id, status }),
      });
      const payload = await response.json();

      if (!payload.ok) {
        toast.error("Could not update the task", payload.error);
        return;
      }

      toast.success(
        `Moved to ${TASK_STATUS_LABEL[status].toLowerCase()}`,
        status === "SUBMITTED" ? "Your mentor will review it — submit a linked worklog next." : undefined
      );
      if (status === "SUBMITTED") {
        setSubmittedPromptTask(task);
      } else if (submittedPromptTask?.id === task.id) {
        setSubmittedPromptTask(null);
      }
      router.refresh();
    } catch {
      toast.error("Network problem", "The task was not updated.");
    } finally {
      setBusy(null);
    }
  };

  const overdueCount = tasks.filter(isOverdueTask).length;
  const submittedCount = tasks.filter((t) => t.status === "SUBMITTED").length;

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Segment value={filter} onChange={setFilter} options={[
          { key: "open", label: `Open (${tasks.filter((t) => t.status !== "DONE").length})` },
          { key: "submitted", label: `Submitted (${submittedCount})` },
          { key: "overdue", label: `Overdue (${overdueCount})` },
          { key: "all", label: `All (${tasks.length})` },
        ]} />

        <div className="ml-auto flex items-center gap-1 rounded-[10px] border p-0.5" style={{ borderColor: "var(--line-default)" }}>
          <ViewButton active={view === "board"} onClick={() => setView("board")} icon="layers" label="Board" />
          <ViewButton active={view === "list"} onClick={() => setView("list")} icon="menu" label="List" />
        </div>
      </div>

      {submittedPromptTask ? (
        <div
          className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 animate-rise"
          style={{
            borderColor: "color-mix(in srgb, var(--color-brand-blue) 35%, transparent)",
            background: "color-mix(in srgb, var(--color-brand-blue) 8%, var(--surface-raised))",
          }}
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <span
              className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full text-white"
              style={{ background: "var(--color-brand-blue)" }}
            >
              <Icon name="clipboard" className="h-3.5 w-3.5" />
            </span>
            <div className="min-w-0">
              <p className="text-[13px] font-bold text-[var(--text-strong)]">
                Task submitted! Log your worklog for {formatDay(getWorklogTargetDate(submittedPromptTask), "medium")}
              </p>
              <p className="text-[12px] text-[var(--text-muted)] truncate">
                Pre-link &ldquo;{submittedPromptTask.title}&rdquo; directly inside your worklog for this task date.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <LinkButton href={getWorklogHref(submittedPromptTask)} size="sm" icon="clipboard">
              Submit worklog
            </LinkButton>
            <Button
              size="sm"
              variant="ghost"
              icon="close"
              onClick={() => setSubmittedPromptTask(null)}
              aria-label="Dismiss shortcut"
            />
          </div>
        </div>
      ) : null}

      {filtered.length === 0 ? (
        <EmptyState
          tone="green"
          title={filter === "overdue" ? "Nothing is overdue" : "No tasks here"}
          description={
            filter === "overdue"
              ? "You are on top of every deadline. Keep it that way."
              : "Your mentor has not assigned anything yet, or you have finished everything."
          }
        />
      ) : view === "board" ? (
        <>
          {/* Mobile column switcher tab bar */}
          <div className="md:hidden mb-3 flex items-center gap-1.5 overflow-x-auto scrollbar-none rounded-[10px] bg-[var(--surface-sunken)] p-1 border border-[var(--line-soft)]">
            <button
              type="button"
              onClick={() => setMobileColumn("ALL")}
              className={cn(
                "shrink-0 rounded-[8px] px-2.5 py-1.5 text-[11.5px] font-semibold transition-all cursor-pointer",
                mobileColumn === "ALL"
                  ? "bg-[var(--surface-raised)] text-[var(--text-strong)] shadow-xs"
                  : "text-[var(--text-muted)] hover:text-[var(--text-strong)]"
              )}
            >
              All Stages ({filtered.length})
            </button>
            {COLUMNS.map((col) => {
              const colCount = filtered.filter(
                (t) => t.status === col.status || (col.status === "TODO" && (t.status === "BLOCKED" || t.status === "OVERDUE"))
              ).length;
              return (
                <button
                  key={col.status}
                  type="button"
                  onClick={() => setMobileColumn(col.status)}
                  className={cn(
                    "shrink-0 rounded-[8px] px-2.5 py-1.5 text-[11.5px] font-semibold transition-all cursor-pointer",
                    mobileColumn === col.status
                      ? "bg-[var(--surface-raised)] text-[var(--text-strong)] shadow-xs"
                      : "text-[var(--text-muted)] hover:text-[var(--text-strong)]"
                  )}
                >
                  {TASK_STATUS_LABEL[col.status]} ({colCount})
                </button>
              );
            })}
          </div>

          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            {COLUMNS.map((column) => {
              const isHiddenOnMobile = mobileColumn !== "ALL" && mobileColumn !== column.status;
              const items = filtered.filter((t) => t.status === column.status);
              const extra =
                column.status === "TODO"
                  ? filtered.filter((t) => t.status === "BLOCKED" || t.status === "OVERDUE")
                  : [];
              const all = [...extra, ...items];

              return (
                <div
                  key={column.status}
                  data-accent={column.tone}
                  className={cn("min-w-0", isHiddenOnMobile && "hidden md:block")}
                >
                  <div className="mb-2 flex items-center gap-2 px-1">
                    <span className="h-2 w-2 rounded-full" style={{ background: "var(--tone)" }} />
                    <h2 className="text-[12.5px] font-bold uppercase tracking-[0.07em]" style={{ color: "var(--text-muted)" }}>
                      {TASK_STATUS_LABEL[column.status]}
                    </h2>
                    <span className="ml-auto text-[11.5px] font-bold tabular-nums" style={{ color: "var(--text-faint)" }}>
                      {all.length}
                    </span>
                  </div>

                  <div className="flex flex-col gap-2">
                    {all.length === 0 ? (
                      <div
                        className="rounded-[11px] border border-dashed py-6 text-center text-[11.5px]"
                        style={{ borderColor: "var(--line-default)", color: "var(--text-faint)" }}
                      >
                        Empty
                      </div>
                    ) : (
                      all.map((task) => (
                        <TaskCard
                          key={task.id}
                          task={task}
                          busy={busy === task.id}
                          onMove={move}
                          onSelect={() => setSelectedTaskId(task.id)}
                          today={today}
                        />
                      ))
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      ) : (
        <Card padded={false}>
          <ul>
            {filtered.map((task, index) => {
              const overdue =
    task.status === "OVERDUE" || (task.status !== "DONE" && task.status !== "SUBMITTED" && task.dueDate && task.dueDate < today);
              return (
                <li
                  key={task.id}
                  onClick={() => setSelectedTaskId(task.id)}
                  className={cn(
                    "flex flex-wrap items-center gap-3 p-3.5 cursor-pointer transition-colors hover:bg-[var(--surface-sunken)]/60",
                    index > 0 && "border-t"
                  )}
                  style={{ borderColor: "var(--line-soft)" }}
                >
                  <span
                    data-accent={priorityTone(task.priority)}
                    className="h-9 w-[3px] shrink-0 rounded-full"
                    style={{ background: "var(--tone)" }}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-[13.5px] font-semibold break-words" style={{ color: "var(--text-strong)" }}>
                      {task.title}
                    </p>
                    {task.description ? (
                      <p className="mt-0.5 line-clamp-2 text-[12px] leading-snug break-words" style={{ color: "var(--text-muted)" }}>
                        {task.description}
                      </p>
                    ) : null}
                    <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11.5px]" style={{ color: "var(--text-faint)" }}>
                      <span>Assigned {formatAssignedDay(task.createdAt, "medium")}</span>
                      <span>·</span>
                      <span style={{ color: overdue ? "var(--color-brand-red)" : undefined, fontWeight: overdue ? 600 : undefined }}>
                        {task.dueDate ? `Due ${formatDay(task.dueDate, "medium")}${overdue ? " (overdue)" : ""}` : "No due date"}
                      </span>
                      <span>·</span>
                      <span>{task.points} pts</span>
                      <span>·</span>
                      <span>{task.authorName}</span>
                      {task.attachments && task.attachments.length > 0 ? (
                        <>
                          <span>·</span>
                          <span className="inline-flex items-center gap-1 font-medium text-[var(--text-muted)]">
                            <Icon name="link" className="h-3 w-3" />
                            {task.attachments.length} {task.attachments.length === 1 ? "file" : "files"}
                          </span>
                        </>
                      ) : null}
                    </div>
                  </div>
                  <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                    <StatusBadge status={task.status} />
                    <Button
                      size="sm"
                      variant="ghost"
                      icon="eye"
                      onClick={() => setSelectedTaskId(task.id)}
                      aria-label="View full task details"
                    >
                      View
                    </Button>
                    <TaskActions task={task} today={today} busy={busy === task.id} onMove={move} />
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      {selectedTask ? (
        <TaskDetailModal
          task={selectedTask}
          busy={busy === selectedTask.id}
          today={today}
          onClose={() => setSelectedTaskId(null)}
          onMove={move}
        />
      ) : null}
    </>
  );
}

// ---------------------------------------------------------------------------

function TaskCard({
  task,
  busy,
  onMove,
  onSelect,
  today,
}: {
  task: TaskRow;
  busy: boolean;
  onMove: (task: TaskRow, status: TaskStatus) => void;
  onSelect: () => void;
  today: string;
}) {
  const overdue =
    task.status === "OVERDUE" || (task.status !== "DONE" && task.status !== "SUBMITTED" && task.dueDate && task.dueDate < today);

  return (
    <article
      onClick={onSelect}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect();
        }
      }}
      className="surface-flat overflow-hidden p-3 cursor-pointer transition-all hover:border-[var(--line-strong)] focus:outline-none focus:ring-2 focus:ring-[var(--ring)]"
      style={{ opacity: busy ? 0.6 : 1, transition: "opacity 150ms, border-color 150ms" }}
    >
      <div className="flex items-start justify-between gap-2">
        <h3 className="text-[13px] font-semibold leading-snug break-words" style={{ color: "var(--text-strong)" }}>
          {task.title}
        </h3>
        {task.status === "BLOCKED" || task.status === "OVERDUE" ? <StatusBadge status={task.status} /> : null}
      </div>

      {task.description ? (
        <div className="mt-1.5">
          <p className="line-clamp-3 whitespace-pre-line text-[11.5px] leading-relaxed break-words" style={{ color: "var(--text-muted)" }}>
            {task.description}
          </p>
          <span
            className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold"
            style={{ color: "var(--color-brand-blue)" }}
          >
            View full description
            <Icon name="chevron-right" className="h-3 w-3" />
          </span>
        </div>
      ) : null}

      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        <Badge tone={priorityTone(task.priority)}>{task.priority.toLowerCase()}</Badge>
        <Badge tone="slate" icon="trophy">
          {task.points}
        </Badge>
        <Badge tone="slate" icon="clock">
          Assigned: {formatAssignedDay(task.createdAt, "short")}
        </Badge>
        <Badge tone={overdue ? "red" : "slate"} icon="calendar">
          {overdue ? "Overdue · " : "Due: "}
          {task.dueDate ? formatDay(task.dueDate, "short") : "None"}
        </Badge>
        {task.attachments && task.attachments.length > 0 ? (
          <Badge tone="blue" icon="link">
            {task.attachments.length} {task.attachments.length === 1 ? "file" : "files"}
          </Badge>
        ) : null}
      </div>

      <div className="mt-3" onClick={(e) => e.stopPropagation()}>
        <TaskActions task={task} today={today} busy={busy} onMove={onMove} block />
      </div>
    </article>
  );
}

function TaskDetailModal({
  task,
  busy,
  today,
  onClose,
  onMove,
}: {
  task: TaskRow;
  busy: boolean;
  today: string;
  onClose: () => void;
  onMove: (task: TaskRow, status: TaskStatus) => void;
}) {
  const overdue =
    task.status === "OVERDUE" || (task.status !== "DONE" && task.status !== "SUBMITTED" && task.dueDate && task.dueDate < today);

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title="Task details"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Close
          </Button>
          <TaskActions task={task} today={today} busy={busy} onMove={onMove} />
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {/* Title & Status badges */}
        <div>
          <div className="flex flex-wrap items-center gap-1.5 mb-2">
            <StatusBadge status={task.status} />
            <Badge tone={priorityTone(task.priority)}>{task.priority.toLowerCase()} priority</Badge>
            <Badge tone="amber" icon="trophy">
              {task.points} points
            </Badge>
          </div>
          <h3 className="text-[16px] sm:text-[17px] font-bold leading-snug whitespace-pre-wrap break-words" style={{ color: "var(--text-strong)" }}>
            {task.title}
          </h3>
        </div>

        {/* Assigned Date, Due Date, and Mentor metadata */}
        <dl className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 rounded-xl border p-3" style={{ borderColor: "var(--line-soft)", background: "var(--surface-sunken)" }}>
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
          <div>
            <dt className="text-[10.5px] font-bold uppercase tracking-wider" style={{ color: "var(--text-faint)" }}>
              Assigned by
            </dt>
            <dd className="mt-0.5 flex items-center gap-1.5 text-[13px] font-semibold" style={{ color: "var(--text-strong)" }}>
              <Icon name="user" className="h-3.5 w-3.5 text-[var(--text-muted)] shrink-0" />
              {task.authorName}
            </dd>
          </div>
        </dl>

        {/* Full Description */}
        <div>
          <h4 className="mb-1.5 text-[11px] font-bold uppercase tracking-wider" style={{ color: "var(--text-faint)" }}>
            Description &amp; Instructions
          </h4>
          <div
            className="rounded-xl border p-3.5 text-[13.5px] leading-relaxed whitespace-pre-wrap break-words"
            style={{
              borderColor: "var(--line-soft)",
              background: "var(--surface-inset)",
              color: task.description ? "var(--text-default)" : "var(--text-faint)",
            }}
          >
            {task.description || "No additional description was provided for this task."}
          </div>
        </div>

        <TaskAttachmentsList attachments={task.attachments} />
      </div>
    </Modal>
  );
}

function TaskActions({
  task,
  today,
  busy,
  onMove,
  block = false,
}: {
  task: TaskRow;
  today: string;
  busy: boolean;
  onMove: (task: TaskRow, status: TaskStatus) => void;
  block?: boolean;
}) {
  const worklogDate = task.dueDate && task.dueDate <= today ? task.dueDate : today;
  const worklogHref = `/worklog?write=1&taskId=${encodeURIComponent(task.id)}&date=${encodeURIComponent(worklogDate)}`;

  if (task.status === "DONE") {
    return (
      <span className="flex items-center gap-1.5 text-[11.5px] font-semibold" style={{ color: "var(--color-brand-green)" }}>
        <Icon name="check-circle" className="h-3.5 w-3.5" />
        Signed off
      </span>
    );
  }

  const next: TaskStatus =
    task.status === "TODO"
      ? "IN_PROGRESS"
      : task.status === "IN_PROGRESS" || task.status === "OVERDUE"
        ? "SUBMITTED"
        : "IN_PROGRESS";
  const label =
    task.status === "TODO"
      ? "Start"
      : task.status === "IN_PROGRESS" || task.status === "OVERDUE"
        ? block
          ? "Submit review"
          : "Submit for review"
        : "Resume";

  return (
    <div className={cn("flex items-center gap-1.5", block && "w-full flex-wrap")}>
      {task.status === "SUBMITTED" ? (
        <Link
          href={worklogHref}
          className={cn(
            "inline-flex h-8 items-center justify-center gap-1.5 rounded-[10px] px-3 text-[12px] font-semibold text-white transition-opacity hover:opacity-95 whitespace-nowrap",
            block && "flex-1"
          )}
          style={{ background: "var(--color-brand-blue)" }}
          title={`Submit worklog for ${formatDay(worklogDate, "medium")}`}
        >
          <Icon name="clipboard" className="h-3.5 w-3.5" />
          Submit worklog
        </Link>
      ) : null}
      <Button
        size="sm"
        variant="secondary"
        block={block && task.status !== "SUBMITTED"}
        loading={busy}
        className="whitespace-nowrap"
        onClick={() => onMove(task, next)}
      >
        {label}
      </Button>
      {task.status !== "BLOCKED" && task.status !== "SUBMITTED" ? (
        <Button
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={() => onMove(task, "BLOCKED")}
          title="Flag as blocked so your mentor sees it"
        >
          Blocked
        </Button>
      ) : null}
    </div>
  );
}

function Segment<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (next: T) => void;
  options: Array<{ key: T; label: string }>;
}) {
  return (
    <div className="flex items-center gap-1 rounded-[10px] border p-0.5" style={{ borderColor: "var(--line-default)" }}>
      {options.map((option) => (
        <button
          key={option.key}
          onClick={() => onChange(option.key)}
          className="h-8 rounded-[8px] px-3 text-[12.5px] font-semibold transition-colors"
          style={{
            background: value === option.key ? "var(--accent-soft)" : "transparent",
            color: value === option.key ? "var(--accent)" : "var(--text-muted)",
          }}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function ViewButton({
  active,
  onClick,
  icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon: "layers" | "menu";
  label: string;
}) {
  return (
    <button
      onClick={onClick}
      aria-label={`${label} view`}
      title={`${label} view`}
      className="grid h-8 w-8 place-items-center rounded-[8px] transition-colors"
      style={{
        background: active ? "var(--accent-soft)" : "transparent",
        color: active ? "var(--accent)" : "var(--text-muted)",
      }}
    >
      <Icon name={icon} className="h-4 w-4" />
    </button>
  );
}

function priorityTone(priority: string): "slate" | "blue" | "amber" | "red" {
  if (priority === "CRITICAL") return "red";
  if (priority === "HIGH") return "amber";
  if (priority === "MEDIUM") return "blue";
  return "slate";
}
