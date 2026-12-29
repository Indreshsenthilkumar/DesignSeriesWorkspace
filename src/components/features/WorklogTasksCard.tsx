"use client";

import { useEffect, useMemo, useState } from "react";

import {
  TaskAttachmentsList,
  type TaskAttachmentItem,
} from "@/components/features/TaskAttachmentsList";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import {
  addDays,
  formatDay,
  formatIstDateLabel,
  formatIstTimeLabel,
  toDayKey,
} from "@/lib/dates";
import { cn } from "@/lib/utils";

export type WorklogAssignedTask = {
  id: string;
  title: string;
  description: string;
  status?: string;
  priority: string;
  dueDate: string | null;
  points: number;
  createdAt: string;
  authorName: string;
  attachments?: TaskAttachmentItem[];
  linkedWorklogDates: string[];
};

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"] as const;

function buildTaskCalGrid(monthKey: string) {
  const [yStr, mStr] = monthKey.split("-");
  const year = Number(yStr);
  const monthIdx = Number(mStr) - 1;
  const firstDay = new Date(year, monthIdx, 1);
  const offset = firstDay.getDay();
  const days = new Date(year, monthIdx + 1, 0).getDate();
  const label = firstDay.toLocaleDateString("en-IN", { month: "long", year: "numeric" });
  const cells: Array<{ key: string; day: number } | null> = [];
  for (let i = 0; i < offset; i++) cells.push(null);
  for (let d = 1; d <= days; d++) {
    cells.push({ key: `${monthKey}-${String(d).padStart(2, "0")}`, day: d });
  }
  return { label, cells };
}

function shiftCalMonth(monthKey: string, delta: number): string {
  const [yStr, mStr] = monthKey.split("-");
  const d = new Date(Number(yStr), Number(mStr) - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export function WorklogTasksCard({
  tasks,
  onLogTask,
}: {
  tasks: WorklogAssignedTask[];
  onLogTask: (taskId: string) => void;
}) {
  const today = toDayKey();
  const tomorrow = addDays(today, 1);
  const [calOpen, setCalOpen] = useState(false);
  const [calMonth, setCalMonth] = useState(() => today.slice(0, 7));
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [detailTask, setDetailTask] = useState<WorklogAssignedTask | null>(null);

  useEffect(() => {
    if (!calOpen) return;
    const onDown = (e: MouseEvent) => {
      if (!(e.target as HTMLElement | null)?.closest("[data-task-cal-popover]")) {
        setCalOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setCalOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [calOpen]);

  // Only active & NOT yet linked to a worklog appear in the main card
  const activeUnloggedTasks = useMemo(
    () =>
      tasks.filter(
        (t) => t.status !== "DONE" && t.linkedWorklogDates.length === 0
      ),
    [tasks]
  );

  // Completed or already linked tasks go to Task History
  const historyTasks = useMemo(
    () =>
      tasks.filter(
        (t) => t.status === "DONE" || t.linkedWorklogDates.length > 0
      ),
    [tasks]
  );

  const taskDates = useMemo(() => {
    const set = new Set<string>();
    for (const t of tasks) {
      if (t.dueDate) set.add(t.dueDate);
      set.add(toDayKey(new Date(t.createdAt)));
    }
    return set;
  }, [tasks]);

  const visibleActiveTasks = useMemo(() => {
    if (!selectedDate) return activeUnloggedTasks;
    return activeUnloggedTasks.filter((t) => {
      const assignedDay = toDayKey(new Date(t.createdAt));
      return t.dueDate === selectedDate || assignedDay === selectedDate;
    });
  }, [activeUnloggedTasks, selectedDate]);

  const visibleHistoryTasks = useMemo(() => {
    if (!selectedDate) return historyTasks;
    return historyTasks.filter((t) => {
      const assignedDay = toDayKey(new Date(t.createdAt));
      return (
        t.dueDate === selectedDate ||
        assignedDay === selectedDate ||
        t.linkedWorklogDates.includes(selectedDate)
      );
    });
  }, [historyTasks, selectedDate]);

  const calGrid = useMemo(() => buildTaskCalGrid(calMonth), [calMonth]);

  const getDueBadge = (t: WorklogAssignedTask) => {
    if (!t.dueDate) return { label: "No due date", tone: "slate" as const };
    const isLogged = t.linkedWorklogDates.length > 0;
    if (!isLogged && t.status !== "DONE" && t.dueDate < today) {
      return { label: `Overdue · ${formatDay(t.dueDate, "short")}`, tone: "red" as const };
    }
    if (t.dueDate === today) {
      return { label: `Due Today · ${formatDay(t.dueDate, "short")}`, tone: "amber" as const };
    }
    if (t.dueDate === tomorrow) {
      return { label: `Due Tomorrow · ${formatDay(t.dueDate, "short")}`, tone: "amber" as const };
    }
    return { label: `Due ${formatDay(t.dueDate, "short")}`, tone: "blue" as const };
  };

  return (
    <Card className="mb-4 overflow-visible relative">
      {/* Compact Header with History + Top-Right Calendar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#e8f0fe] text-[#1a73e8]">
            <Icon name="target" className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-[14.5px] font-bold text-[var(--text-strong)] truncate">
                Active Tasks
              </h2>
              <Badge tone={visibleActiveTasks.length > 0 ? "blue" : "green"}>
                {visibleActiveTasks.length}
              </Badge>
            </div>
            {selectedDate && (
              <p className="text-[11.5px] text-[#1a73e8] font-medium">
                Date: {formatDay(selectedDate, "medium")}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {historyTasks.length > 0 && (
            <button
              type="button"
              onClick={() => setHistoryOpen(true)}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--line-soft)] bg-[var(--surface-raised)] px-3 text-[12px] font-semibold text-[var(--text-muted)] hover:text-[var(--text-strong)] transition-colors cursor-pointer"
            >
              <Icon name="clock" className="h-3.5 w-3.5" />
              <span>History ({historyTasks.length})</span>
            </button>
          )}

          <div className="relative" data-task-cal-popover>
            <button
              type="button"
              onClick={() => setCalOpen((v) => !v)}
              aria-label="Filter tasks by calendar date"
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12px] font-semibold transition-colors cursor-pointer",
                selectedDate || calOpen
                  ? "border-[#1a73e8] bg-[#e8f0fe] text-[#1a73e8]"
                  : "border-[var(--line-soft)] bg-[var(--surface-raised)] text-[var(--text-muted)] hover:text-[var(--text-strong)]"
              )}
            >
              <Icon name="calendar" className="h-3.5 w-3.5" />
              <span>{selectedDate ? formatDay(selectedDate, "short") : "Date"}</span>
            </button>

            {calOpen && (
              <div
                className="absolute right-0 top-10 z-40 w-72 rounded-2xl border bg-[var(--surface-raised)] p-3.5 shadow-xl"
                style={{ borderColor: "var(--line-default)" }}
              >
                <div className="mb-2.5 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => setCalMonth((m) => shiftCalMonth(m, -1))}
                    className="grid h-7 w-7 place-items-center rounded-full hover:bg-[var(--surface-inset)] cursor-pointer"
                  >
                    <Icon name="chevron-left" className="h-4 w-4" />
                  </button>
                  <span className="text-[12.5px] font-bold text-[var(--text-strong)]">
                    {calGrid.label}
                  </span>
                  <button
                    type="button"
                    onClick={() => setCalMonth((m) => shiftCalMonth(m, 1))}
                    className="grid h-7 w-7 place-items-center rounded-full hover:bg-[var(--surface-inset)] cursor-pointer"
                  >
                    <Icon name="chevron-right" className="h-4 w-4" />
                  </button>
                </div>

                <div className="mb-1 grid grid-cols-7 text-center text-[10px] font-semibold text-[var(--text-faint)]">
                  {WEEKDAYS.map((w) => (
                    <span key={w}>{w}</span>
                  ))}
                </div>

                <div className="grid grid-cols-7 gap-1">
                  {calGrid.cells.map((cell, i) => {
                    if (!cell) return <span key={`empty-${i}`} className="h-8" />;
                    const hasTask = taskDates.has(cell.key);
                    const isSelected = selectedDate === cell.key;
                    const isToday = cell.key === today;
                    return (
                      <button
                        key={cell.key}
                        type="button"
                        onClick={() => {
                          setSelectedDate(isSelected ? null : cell.key);
                          setCalOpen(false);
                        }}
                        className={cn(
                          "relative flex h-8 flex-col items-center justify-center rounded-lg text-[11.5px] font-medium transition-colors cursor-pointer",
                          isSelected
                            ? "bg-[#1a73e8] text-white font-bold"
                            : isToday
                              ? "border border-[#1a73e8]/50 text-[#1a73e8] font-bold"
                              : "hover:bg-[var(--surface-inset)] text-[var(--text-strong)]"
                        )}
                      >
                        <span className="tabular-nums leading-none">{cell.day}</span>
                        {hasTask && (
                          <span
                            className={cn(
                              "mt-0.5 h-1 w-1 rounded-full",
                              isSelected ? "bg-white" : "bg-[#1a73e8]"
                            )}
                          />
                        )}
                      </button>
                    );
                  })}
                </div>

                {selectedDate && (
                  <div
                    className="mt-2.5 border-t pt-2 flex justify-end"
                    style={{ borderColor: "var(--line-soft)" }}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedDate(null);
                        setCalOpen(false);
                      }}
                      className="text-[11.5px] font-semibold text-[#1a73e8] hover:underline cursor-pointer"
                    >
                      Clear date
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Active Unlogged Tasks */}
      {visibleActiveTasks.length === 0 ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-[var(--line-soft)] bg-[var(--surface-sunken)]/40 px-3.5 py-3">
          <div className="flex items-center gap-2 text-[12.5px] text-[var(--text-muted)]">
            <Icon name="check-circle" className="h-4 w-4 text-emerald-500 shrink-0" />
            <span>
              {selectedDate
                ? `No pending tasks for ${formatDay(selectedDate, "medium")}.`
                : "No pending active tasks."}
            </span>
          </div>
          {selectedDate && (
            <button
              type="button"
              onClick={() => setSelectedDate(null)}
              className="text-[12px] font-semibold text-[#1a73e8] hover:underline cursor-pointer"
            >
              Clear date
            </button>
          )}
        </div>
      ) : (
        <div
          className={cn(
            "mt-3.5 grid gap-3",
            visibleActiveTasks.length === 1 ? "grid-cols-1" : "grid-cols-1 lg:grid-cols-2"
          )}
        >
          {visibleActiveTasks.map((t) => {
            const priorityTone =
              t.priority === "HIGH" || t.priority === "CRITICAL"
                ? "red"
                : t.priority === "MEDIUM"
                  ? "amber"
                  : "slate";
            const due = getDueBadge(t);
            const attachCount = t.attachments?.length ?? 0;

            return (
              <div
                key={t.id}
                role="button"
                tabIndex={0}
                onClick={() => setDetailTask(t)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setDetailTask(t);
                  }
                }}
                className="group flex flex-col justify-between gap-3 rounded-2xl border border-[var(--line-soft)] bg-[var(--surface-sunken)]/45 p-3.5 sm:p-4 text-left transition-all hover:border-[#1a73e8] hover:bg-[var(--surface-raised)] cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <p className="text-[14px] font-bold text-[var(--text-strong)] group-hover:text-[#1a73e8] transition-colors leading-snug">
                      {t.title}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <Badge tone={due.tone} icon="calendar">
                        {due.label}
                      </Badge>
                      <Badge tone={priorityTone}>{t.priority}</Badge>
                    </div>
                  </div>

                  {t.description ? (
                    <p className="mt-1.5 text-[12.5px] text-[var(--text-muted)] line-clamp-2">
                      {t.description}
                    </p>
                  ) : null}
                </div>

                <div
                  className="flex flex-wrap items-center justify-between gap-2 border-t pt-2.5 text-[11.5px]"
                  style={{ borderColor: "var(--line-soft)" }}
                >
                  <div className="flex flex-wrap items-center gap-2 text-[var(--text-faint)]">
                    <span suppressHydrationWarning>
                      Assigned {formatIstDateLabel(t.createdAt)} · {formatIstTimeLabel(t.createdAt)}
                    </span>
                    {attachCount > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#e8f0fe] px-2 py-0.5 text-[11px] font-semibold text-[#1a73e8]">
                        <Icon name="link" className="h-3 w-3" />
                        {attachCount}
                      </span>
                    )}
                  </div>

                  <Button
                    size="sm"
                    variant="secondary"
                    icon="edit"
                    onClick={(e) => {
                      e.stopPropagation();
                      onLogTask(t.id);
                    }}
                  >
                    Log in Worklog
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Full Task Details & Attachments Modal */}
      <Modal
        open={Boolean(detailTask)}
        onClose={() => setDetailTask(null)}
        title={detailTask?.title ?? "Task Details"}
        description={
          detailTask
            ? `Assigned by ${detailTask.authorName} · ${formatIstDateLabel(detailTask.createdAt)} at ${formatIstTimeLabel(detailTask.createdAt)}`
            : undefined
        }
        size="md"
        footer={
          detailTask ? (
            <>
              <Button variant="secondary" onClick={() => setDetailTask(null)}>
                Close
              </Button>
              {detailTask.linkedWorklogDates.length === 0 && detailTask.status !== "DONE" && (
                <Button
                  icon="edit"
                  onClick={() => {
                    const id = detailTask.id;
                    setDetailTask(null);
                    onLogTask(id);
                  }}
                >
                  Log in Worklog
                </Button>
              )}
            </>
          ) : undefined
        }
      >
        {detailTask ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              {(() => {
                const due = getDueBadge(detailTask);
                return (
                  <Badge tone={due.tone} icon="calendar">
                    {due.label}
                  </Badge>
                );
              })()}
              <Badge
                tone={
                  detailTask.priority === "HIGH" || detailTask.priority === "CRITICAL"
                    ? "red"
                    : detailTask.priority === "MEDIUM"
                      ? "amber"
                      : "slate"
                }
              >
                {detailTask.priority}
              </Badge>
              {detailTask.linkedWorklogDates.length > 0 && (
                <Badge tone="green">
                  Logged ({formatDay(detailTask.linkedWorklogDates[0], "short")})
                </Badge>
              )}
            </div>

            <div className="rounded-xl border border-[var(--line-soft)] bg-[var(--surface-sunken)]/50 p-3.5">
              <p className="mb-1 text-[11px] font-bold uppercase tracking-wider text-[var(--text-faint)]">
                Description
              </p>
              <p className="whitespace-pre-wrap text-[13px] leading-relaxed text-[var(--text-strong)]">
                {detailTask.description || "No description provided."}
              </p>
            </div>

            {detailTask.attachments && detailTask.attachments.length > 0 && (
              <div>
                <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-[var(--text-faint)]">
                  Attachments ({detailTask.attachments.length})
                </p>
                <TaskAttachmentsList attachments={detailTask.attachments} />
              </div>
            )}
          </div>
        ) : null}
      </Modal>

      {/* Task History Modal (Completed / Logged Tasks) */}
      <Modal
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        title="Task History"
        description={`${visibleHistoryTasks.length} completed or worklog-linked tasks`}
        size="md"
      >
        <div className="space-y-2.5">
          {visibleHistoryTasks.length === 0 ? (
            <p className="py-6 text-center text-[12.5px] text-[var(--text-muted)]">
              No completed or logged tasks for this filter.
            </p>
          ) : (
            visibleHistoryTasks.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setHistoryOpen(false);
                  setDetailTask(t);
                }}
                className="flex w-full flex-col gap-1.5 rounded-xl border border-[var(--line-soft)] bg-[var(--surface-sunken)]/45 p-3 text-left transition-colors hover:border-[#1a73e8] cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-bold text-[var(--text-strong)]">
                    {t.title}
                  </span>
                  <Badge tone="green">
                    {t.linkedWorklogDates.length > 0
                      ? `Logged ${formatDay(t.linkedWorklogDates[0], "short")}`
                      : "Done"}
                  </Badge>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-faint)]">
                  <span suppressHydrationWarning>
                    Assigned {formatIstDateLabel(t.createdAt)} · {formatIstTimeLabel(t.createdAt)}
                  </span>
                  {t.dueDate && <span>Due {formatDay(t.dueDate, "short")}</span>}
                </div>
              </button>
            ))
          )}
        </div>
      </Modal>
    </Card>
  );
}
