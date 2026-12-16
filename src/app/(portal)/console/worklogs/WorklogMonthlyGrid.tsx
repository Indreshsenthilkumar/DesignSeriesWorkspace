"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/ui/Modal";
import { WORKLOG_SLOTS } from "@/lib/constants";
import { formatDay, rangeOfDays, endOfMonth, toDayKey, fromDayKey, monthLabel } from "@/lib/dates";
import { Icon } from "@/components/ui/Icon";
import { Button } from "@/components/ui/Button";
import { StatusBadge } from "@/components/ui/Badge";
import { Field, Textarea } from "@/components/ui/Field";
import { useToast } from "@/components/ui/Toast";
import { LinkedTaskDetailModal, type ReviewTaskInfo } from "./WorklogReview";

const QUICK_REMARKS = [
  "Need detailed log on what you have done",
  "Good detail — keep logging the blockers too.",
  "Clear progress. Link the task next time.",
  "Too vague. Say what you actually changed and why.",
  "Nice work this week.",
];

export type GridLeaveInfo = {
  id: string;
  leaveType: string;
  fromDate: string;
  toDate: string;
  duration: string;
  reason: string;
  windowLabel: string;
};

export type GridRow = {
  studentId: string;
  name: string;
  rollNo: string;
  role: string;
  domain: string;
  year: string;
  department?: string;
  /** date -> log info */
  logs: Record<
    string,
    {
      id: string;
      status: string;
      s1: string;
      s2: string;
      s3: string;
      s4: string;
      s5: string;
      mentorRemark: string;
      task?: ReviewTaskInfo | null;
    }
  >;
  leaves?: Record<string, GridLeaveInfo>;
};

export function WorklogMonthlyGrid({
  rows,
  month, // "YYYY-MM"
  onMonthChange,
  options,
}: {
  rows: GridRow[];
  month: string;
  onMonthChange: (m: string) => void;
  options?: { domains: string[]; years: string[] };
}) {
  const router = useRouter();
  const toast = useToast();

  const [popover, setPopover] = useState<{
    studentName: string;
    rollNo: string;
    domain: string;
    date: string;
    log: GridRow["logs"][string] | null;
    leave?: GridLeaveInfo;
  } | null>(null);
  const [localOverrides, setLocalOverrides] = useState<
    Record<string, { status: string; mentorRemark: string }>
  >({});
  const [busyId, setBusyId] = useState<string | null>(null);

  // ── Filters state ────────────────────────────────────────────────────────
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState("ALL");
  const [domainFilter, setDomainFilter] = useState("ALL");
  const [yearFilter, setYearFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [dateFilter, setDateFilter] = useState("ALL");

  const allMonthDays = useMemo(() => {
    const first = `${month}-01`;
    const last = endOfMonth(first);
    return rangeOfDays(first, last);
  }, [month]);

  const days = useMemo(() => {
    if (dateFilter !== "ALL" && allMonthDays.includes(dateFilter)) {
      return [dateFilter];
    }
    return allMonthDays;
  }, [allMonthDays, dateFilter]);

  // Navigate months
  const prevMonth = () => {
    const [y, m] = month.split("-").map(Number);
    const d = new Date(y, (m ?? 1) - 2, 1);
    onMonthChange(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  };
  const nextMonth = () => {
    const [y, m] = month.split("-").map(Number);
    const d = new Date(y, m ?? 1, 1);
    onMonthChange(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  };

  const today = toDayKey();
  const isCurrentMonth = month === today.slice(0, 7);

  const label = (() => {
    const first = `${month}-01`;
    return monthLabel(first);
  })();

  // ── Filtered students ───────────────────────────────────────────────────
  const filteredRows = useMemo(() => {
    return rows.filter((r) => {
      // Role filter
      if (roleFilter === "STUDENT_ONLY" && r.role !== "STUDENT") return false;
      if (roleFilter === "STUDENT" && r.role !== "STUDENT" && r.role !== "STUDENT_ADMIN") return false;
      if (
        roleFilter === "STUDENT_ADMIN" &&
        r.role !== "STUDENT_ADMIN" &&
        r.role !== "ADMIN"
      ) {
        return false;
      }

      // Domain filter
      if (domainFilter !== "ALL" && r.domain !== domainFilter) return false;

      // Year filter
      if (yearFilter !== "ALL" && r.year !== yearFilter) return false;

      // Submission status filter
      const logCount = Object.keys(r.logs).length;
      const targetDate = dateFilter !== "ALL" ? dateFilter : today;
      if (statusFilter === "TODAY_SUBMITTED" && !r.logs[today]) return false;
      if (statusFilter === "TODAY_NOT_SUBMITTED" && Boolean(r.logs[today])) return false;
      if (statusFilter === "SELECTED_SUBMITTED" && !r.logs[targetDate]) return false;
      if (statusFilter === "SELECTED_NOT_SUBMITTED" && Boolean(r.logs[targetDate])) return false;
      if (statusFilter === "WITH_LOGS" && logCount === 0) return false;
      if (statusFilter === "NO_LOGS" && logCount > 0) return false;

      // Search query
      if (query.trim()) {
        const q = query.trim().toLowerCase();
        const haystack = `${r.name} ${r.rollNo} ${r.domain} ${r.year} ${r.role}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });
  }, [rows, query, roleFilter, domainFilter, yearFilter, statusFilter, today, dateFilter]);

  // ── Export CSV handler ──────────────────────────────────────────────────
  const exportGridCSV = () => {
    const headers = [
      "S.No",
      "Student Name",
      "Roll No",
      "Role",
      "Domain",
      "Year",
      ...days.map((d) => d.slice(8)),
    ];
    const csvLines = [headers.join(",")];

    filteredRows.forEach((r, idx) => {
      const isStudentAdmin = r.role === "STUDENT_ADMIN" || r.role === "ADMIN";
      const roleStr = isStudentAdmin ? "Student + Admin" : "Student";
      const dayValues = days.map((day) => {
        const log = r.logs[day];
        const leave = r.leaves?.[day];
        if (log && leave) return `${log.status} (Leave)`;
        if (leave) return `Leave (${leave.leaveType})`;
        if (!log) {
          const isSun = fromDayKey(day).getDay() === 0;
          return isSun ? "Sunday" : "-";
        }
        return log.status;
      });

      const line = [
        idx + 1,
        `"${r.name.replace(/"/g, '""')}"`,
        `"${r.rollNo}"`,
        `"${roleStr}"`,
        `"${(r.domain || "").replace(/"/g, '""')}"`,
        `"${(r.year || "").replace(/"/g, '""')}"`,
        ...dayValues,
      ];
      csvLines.push(line.join(","));
    });

    const blob = new Blob([csvLines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Worklog-Overview-${month}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div id="admin-analytics-monthly-grid-container" className="flex flex-col gap-3">
      {/* Top Header Card */}
      <div
        className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border p-3 sm:p-4"
        style={{ background: "var(--surface-raised)", borderColor: "var(--line-soft)" }}
      >
        <div className="flex items-center gap-2.5">
          <button
            onClick={prevMonth}
            className="grid h-8 w-8 place-items-center rounded-[8px] border transition-colors hover:bg-[var(--surface-hover)]"
            style={{ borderColor: "var(--line-soft)" }}
            aria-label="Previous month"
            title="Previous month"
          >
            <Icon name="chevron-down" className="h-4 w-4 rotate-90" style={{ color: "var(--text-muted)" }} />
          </button>
          <h2
            id="monthly-overview-title"
            className="text-[16px] font-bold tracking-tight"
            style={{ color: "var(--text-strong)" }}
          >
            {label} — Worklog Overview
          </h2>
          <button
            onClick={nextMonth}
            disabled={isCurrentMonth}
            className="grid h-8 w-8 place-items-center rounded-[8px] border transition-colors hover:bg-[var(--surface-hover)] disabled:opacity-30"
            style={{ borderColor: "var(--line-soft)" }}
            aria-label="Next month"
            title="Next month"
          >
            <Icon name="chevron-down" className="h-4 w-4 -rotate-90" style={{ color: "var(--text-muted)" }} />
          </button>
        </div>

        <Button
          size="sm"
          variant="secondary"
          icon="download"
          onClick={exportGridCSV}
        >
          Export Monthly Grid
        </Button>
      </div>

      {/* Search & Filter Toolbar */}
      <div
        className="grid gap-2.5 rounded-[12px] border p-3 sm:grid-cols-2 lg:grid-cols-6"
        style={{ background: "var(--surface-raised)", borderColor: "var(--line-soft)" }}
      >
        {/* Text Search */}
        <div className="relative">
          <span
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2"
            style={{ color: "var(--text-faint)" }}
          >
            <Icon name="search" className="h-3.5 w-3.5" />
          </span>
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search student or roll no…"
            className="h-9 w-full rounded-[8px] border pl-8 pr-3 text-[12.5px] transition-colors focus:outline-none focus:ring-2"
            style={{
              borderColor: "var(--line-default)",
              background: "var(--surface-sunken)",
              color: "var(--text-default)",
            }}
            aria-label="Search students"
          />
        </div>

        {/* Role Filter */}
        <select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
          className="h-9 w-full rounded-[8px] border px-3 text-[12.5px] focus:outline-none focus:ring-2"
          style={{
            borderColor: "var(--line-default)",
            background: "var(--surface-sunken)",
            color: "var(--text-default)",
          }}
          aria-label="Filter by role"
        >
          <option value="ALL">All Roles</option>
          <option value="STUDENT_ONLY">Student</option>
          <option value="STUDENT">Students (incl. Student+ Admin)</option>
          <option value="STUDENT_ADMIN">Student + Admin Only</option>
        </select>

        {/* Domain Filter */}
        <select
          value={domainFilter}
          onChange={(e) => setDomainFilter(e.target.value)}
          className="h-9 w-full rounded-[8px] border px-3 text-[12.5px] focus:outline-none focus:ring-2"
          style={{
            borderColor: "var(--line-default)",
            background: "var(--surface-sunken)",
            color: "var(--text-default)",
          }}
          aria-label="Filter by domain"
        >
          <option value="ALL">All Domains</option>
          {(options?.domains || []).map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>

        {/* Year Filter */}
        <select
          value={yearFilter}
          onChange={(e) => setYearFilter(e.target.value)}
          className="h-9 w-full rounded-[8px] border px-3 text-[12.5px] focus:outline-none focus:ring-2"
          style={{
            borderColor: "var(--line-default)",
            background: "var(--surface-sunken)",
            color: "var(--text-default)",
          }}
          aria-label="Filter by year"
        >
          <option value="ALL">All Years</option>
          {(options?.years || []).map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>

        {/* Submissions filter */}
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-9 w-full rounded-[8px] border px-3 text-[12.5px] focus:outline-none focus:ring-2"
          style={{
            borderColor: "var(--line-default)",
            background: "var(--surface-sunken)",
            color: "var(--text-default)",
          }}
          aria-label="Filter by submissions"
        >
          <option value="ALL">All Submissions</option>
          <option value="TODAY_SUBMITTED">Today Submitted</option>
          <option value="TODAY_NOT_SUBMITTED">Today Not Submitted</option>
          {dateFilter !== "ALL" && (
            <>
              <option value="SELECTED_SUBMITTED">Selected Date Submitted</option>
              <option value="SELECTED_NOT_SUBMITTED">Selected Date Not Submitted</option>
            </>
          )}
          <option value="WITH_LOGS">Has Logs this Month</option>
          <option value="NO_LOGS">No Logs this Month</option>
        </select>

        {/* Calendar Date column filter */}
        <div className="flex items-center gap-1.5 w-full">
          <input
            type="date"
            value={dateFilter === "ALL" ? "" : dateFilter}
            onChange={(e) => {
              const v = e.target.value;
              if (!v) {
                setDateFilter("ALL");
                if (statusFilter === "SELECTED_SUBMITTED" || statusFilter === "SELECTED_NOT_SUBMITTED") {
                  setStatusFilter("ALL");
                }
                return;
              }
              setDateFilter(v);
              if (v.slice(0, 7) !== month) {
                onMonthChange(v.slice(0, 7));
              }
            }}
            className="h-9 w-full rounded-[8px] border px-3 text-[12.5px] focus:outline-none focus:ring-2"
            style={{
              borderColor: "var(--line-default)",
              background: "var(--surface-sunken)",
              color: "var(--text-default)",
            }}
            aria-label="Filter by calendar date"
          />
          {dateFilter !== "ALL" && (
            <button
              type="button"
              onClick={() => {
                setDateFilter("ALL");
                if (statusFilter === "SELECTED_SUBMITTED" || statusFilter === "SELECTED_NOT_SUBMITTED") {
                  setStatusFilter("ALL");
                }
              }}
              className="h-9 px-2.5 rounded-[8px] border text-[11.5px] font-medium shrink-0"
              style={{
                borderColor: "var(--line-default)",
                background: "var(--surface-sunken)",
                color: "var(--text-muted)",
              }}
            >
              Clear
            </button>
          )}
        </div>
      </div>

      {/* Legend & Count Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-1 py-0.5 text-[12px]">
        <div className="flex flex-wrap items-center gap-4">
          {/* Submitted (Awaiting Review) - Vibrant Blue */}
          <span className="flex items-center gap-1.5 font-medium" style={{ color: "var(--text-muted)" }}>
            <span
              className="flex h-5 w-5 items-center justify-center rounded-[5px]"
              style={{ background: "#e0f2fe", border: "1.5px solid #7dd3fc", color: "#0284c7" }}
            >
              <CheckIcon className="h-3 w-3" strokeWidth={3} />
            </span>
            <span>Submitted (Awaiting review)</span>
          </span>

          {/* Reviewed - Vibrant Green */}
          <span className="flex items-center gap-1.5 font-medium" style={{ color: "var(--text-muted)" }}>
            <span
              className="flex h-5 w-5 items-center justify-center rounded-[5px]"
              style={{ background: "#dcfce7", border: "1.5px solid #86efac", color: "#15803d" }}
            >
              <CheckIcon className="h-3 w-3" strokeWidth={3} />
            </span>
            <span>Reviewed (Signed off)</span>
          </span>

          {/* Flagged - Vibrant Red */}
          <span className="flex items-center gap-1.5 font-medium" style={{ color: "var(--text-muted)" }}>
            <span
              className="flex h-5 w-5 items-center justify-center rounded-[5px]"
              style={{ background: "#fee2e2", border: "1.5px solid #fca5a5", color: "#b91c1c" }}
            >
              <FlagIcon className="h-2.5 w-2.5" />
            </span>
            <span>Flagged</span>
          </span>

          {/* Approved Leave - Yellow */}
          <span className="flex items-center gap-1.5 font-medium" style={{ color: "var(--text-muted)" }}>
            <span
              className="flex h-5 w-5 items-center justify-center rounded-[5px] text-[10px] font-extrabold"
              style={{ background: "#fef08a", border: "1.5px solid #eab308", color: "#854d0e" }}
            >
              L
            </span>
            <span>Approved leave</span>
          </span>

          {/* Missing - Clean Outline Box */}
          <span className="flex items-center gap-1.5 font-medium" style={{ color: "var(--text-muted)" }}>
            <span
              className="inline-block h-5 w-5 rounded-[5px]"
              style={{ border: "1.5px solid #cbd5e1", background: "#ffffff" }}
            />
            <span>No worklog</span>
          </span>
        </div>

        <span className="text-[11.5px] font-medium" style={{ color: "var(--text-faint)" }}>
          Showing <strong style={{ color: "var(--text-strong)" }}>{filteredRows.length}</strong> of {rows.length} students
        </span>
      </div>

      {/* Scrollable matrix */}
      <div
        className="overflow-x-auto rounded-[12px] border"
        style={{ borderColor: "var(--line-soft)", background: "var(--surface-raised)" }}
      >
        <table className="border-collapse text-[11.5px]" style={{ minWidth: `max(100%, ${171 + days.length * 36}px)` }}>
          <thead>
            <tr>
              {/* Sticky S.No Column */}
              <th
                className="sticky z-20 border-b border-r px-1.5 sm:px-2 py-2 text-center text-[10px] font-bold uppercase tracking-[0.08em] left-0 w-[36px] min-w-[36px] max-w-[36px] sm:w-[44px] sm:min-w-[44px] sm:max-w-[44px]"
                style={{
                  borderColor: "var(--line-soft)",
                  background: "var(--surface-raised)",
                  color: "var(--text-faint)",
                }}
              >
                S.No
              </th>

              {/* Sticky Name Column */}
              <th
                className="sticky z-20 border-b border-r px-2 sm:px-3 py-2 text-left text-[10px] font-bold uppercase tracking-[0.08em] left-[36px] sm:left-[44px] w-[135px] min-w-[135px] max-w-[135px] sm:w-[236px] sm:min-w-[236px] sm:max-w-[236px]"
                style={{
                  borderColor: "var(--line-soft)",
                  background: "var(--surface-raised)",
                  color: "var(--text-faint)",
                  boxShadow: "2px 0 4px -2px rgba(0,0,0,0.08)",
                }}
              >
                Name
              </th>

              {/* Day Headers */}
              {days.map((day) => {
                const d = fromDayKey(day);
                const isSun = d.getDay() === 0;
                const isTod = day === today;
                return (
                  <th
                    key={day}
                    className="border-b border-r px-1 py-2 text-center font-bold"
                    style={{
                      width: 36,
                      minWidth: 36,
                      maxWidth: 36,
                      borderColor: "var(--line-soft)",
                      background: isTod
                        ? "#eff6ff"
                        : isSun
                        ? "var(--surface-sunken)"
                        : "var(--surface-raised)",
                      color: isSun ? "var(--text-faint)" : isTod ? "#2563eb" : "var(--text-muted)",
                    }}
                  >
                    <div className="flex flex-col items-center gap-0.5">
                      <span className="text-[9px] font-normal uppercase" style={{ opacity: 0.7 }}>
                        {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"][d.getDay()]}
                      </span>
                      <span className="tabular-nums text-[11px]">{d.getDate()}</span>
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {filteredRows.length === 0 ? (
              <tr>
                <td
                  colSpan={days.length + 2}
                  className="px-6 py-12 text-center text-[13px]"
                  style={{ color: "var(--text-faint)" }}
                >
                  No students match the current filters.
                </td>
              </tr>
            ) : (
              filteredRows.map((row, idx) => {
                const isStudentAdmin = row.role === "STUDENT_ADMIN" || row.role === "ADMIN";
                const rowBg = idx % 2 === 0 ? "var(--surface-raised)" : "var(--surface-sunken)";

                return (
                  <tr
                    key={row.studentId}
                    className="group transition-colors hover:bg-[var(--surface-hover)]"
                    style={{ background: rowBg }}
                  >
                    {/* Sticky S.No Cell */}
                    <td
                      className="sticky z-10 border-b border-r px-1.5 sm:px-2 py-2 text-center tabular-nums text-[11px] left-0 w-[36px] min-w-[36px] max-w-[36px] sm:w-[44px] sm:min-w-[44px] sm:max-w-[44px]"
                      style={{
                        borderColor: "var(--line-soft)",
                        background: rowBg,
                        color: "var(--text-faint)",
                      }}
                    >
                      {idx + 1}
                    </td>

                    {/* Sticky Name Cell with Student + Admin Role Badge */}
                    <td
                      className="sticky z-10 border-b border-r px-2 sm:px-3 py-2 left-[36px] sm:left-[44px] w-[135px] min-w-[135px] max-w-[135px] sm:w-[236px] sm:min-w-[236px] sm:max-w-[236px]"
                      style={{
                        borderColor: "var(--line-soft)",
                        background: rowBg,
                        boxShadow: "2px 0 4px -2px rgba(0,0,0,0.08)",
                      }}
                    >
                      <div className="flex flex-col gap-0.5">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            className="font-semibold text-[11.5px] sm:text-[12px] leading-snug truncate max-w-[115px] sm:max-w-[210px] block"
                            style={{ color: "var(--text-strong)" }}
                            title={row.name}
                          >
                            {row.name}
                          </span>
                          {isStudentAdmin ? (
                            <span
                              className="inline-flex shrink-0 items-center rounded px-1 py-0.2 sm:px-1.5 sm:py-0.5 text-[8.5px] sm:text-[9.5px] font-bold uppercase tracking-wider"
                              style={{
                                background: "#dcfce7",
                                color: "#166534",
                                border: "1px solid #86efac",
                              }}
                            >
                              Student + Admin
                            </span>
                          ) : null}
                        </div>
                        <div
                          className="flex items-center gap-1 text-[9.5px] sm:text-[10px]"
                          style={{ color: "var(--text-faint)" }}
                        >
                          <span className="font-mono">{row.rollNo || "—"}</span>
                          {row.domain ? <span className="truncate max-w-[70px] sm:max-w-[120px]">· {row.domain}</span> : null}
                        </div>
                      </div>
                    </td>

                    {/* Day Cells */}
                    {days.map((day) => {
                      const rawLog = row.logs[day];
                      const override = rawLog ? localOverrides[rawLog.id] : undefined;
                      const log = rawLog && override ? { ...rawLog, ...override } : rawLog;
                      const leave = row.leaves?.[day];
                      const isSun = fromDayKey(day).getDay() === 0;
                      const isFuture = day > today;
                      const clickable = Boolean(log || leave);

                      let cellBg = "#ffffff";
                      let cellBorder = "1.5px solid #cbd5e1";
                      let iconEl = null;

                      if (leave) {
                        cellBg = "#fef08a";
                        cellBorder = "1.5px solid #eab308";
                        if (log) {
                          const iconColor =
                            log.status === "REVIEWED"
                              ? "#15803d"
                              : log.status === "FLAGGED"
                                ? "#b91c1c"
                                : "#0284c7";
                          iconEl = (
                            <span style={{ color: iconColor }}>
                              {log.status === "FLAGGED" ? (
                                <FlagIcon className="h-3.5 w-3.5" />
                              ) : (
                                <CheckIcon className="h-4 w-4" strokeWidth={3} />
                              )}
                            </span>
                          );
                        } else {
                          iconEl = (
                            <span className="text-[11px] font-extrabold leading-none" style={{ color: "#854d0e" }}>
                              L
                            </span>
                          );
                        }
                      } else if (log) {
                        if (log.status === "REVIEWED") {
                          // Reviewed - Vibrant Green
                          cellBg = "#dcfce7";
                          cellBorder = "1.5px solid #86efac";
                          iconEl = (
                            <span style={{ color: "#15803d" }}>
                              <CheckIcon className="h-4 w-4" strokeWidth={3} />
                            </span>
                          );
                        } else if (log.status === "FLAGGED") {
                          // Flagged - Vibrant Red
                          cellBg = "#fee2e2";
                          cellBorder = "1.5px solid #fca5a5";
                          iconEl = (
                            <span style={{ color: "#b91c1c" }}>
                              <FlagIcon className="h-3.5 w-3.5" />
                            </span>
                          );
                        } else {
                          // Submitted (Awaiting review) - Vibrant Sky Blue
                          cellBg = "#e0f2fe";
                          cellBorder = "1.5px solid #7dd3fc";
                          iconEl = (
                            <span style={{ color: "#0284c7" }}>
                              <CheckIcon className="h-4 w-4" strokeWidth={3} />
                            </span>
                          );
                        }
                      } else if (isFuture) {
                        cellBg = "transparent";
                        cellBorder = "1px dashed #e2e8f0";
                      } else if (isSun) {
                        cellBg = "var(--surface-sunken)";
                        cellBorder = "1px dashed var(--line-soft)";
                      }

                      return (
                        <td
                          key={day}
                          className="border-b border-r p-1 text-center"
                          style={{
                            width: 36,
                            minWidth: 36,
                            maxWidth: 36,
                            borderColor: "var(--line-soft)",
                            background: isSun ? "rgba(0,0,0,0.015)" : undefined,
                          }}
                        >
                          <button
                            type="button"
                            disabled={!clickable}
                            onClick={() =>
                              clickable &&
                              setPopover({
                                studentName: row.name,
                                rollNo: row.rollNo,
                                domain: row.domain,
                                date: day,
                                log: log ?? null,
                                leave,
                              })
                            }
                            className="relative mx-auto flex h-7 w-7 items-center justify-center rounded-[6px] transition-all hover:scale-105 active:scale-95"
                            style={{
                              background: cellBg,
                              border: cellBorder,
                              cursor: clickable ? "pointer" : "default",
                              opacity: isFuture && !leave ? 0.35 : 1,
                              boxShadow: clickable ? "0 1px 2px rgba(0,0,0,0.06)" : "none",
                            }}
                            title={
                              leave && log
                                ? `${row.name} — ${formatDay(day, "medium")} · Approved Leave (${leave.leaveType}: ${leave.windowLabel}) · Worklog: ${log.status}${log.task ? ` · Task: ${log.task.title}` : ""}`
                                : leave
                                  ? `${row.name} — ${formatDay(day, "medium")} · Approved Leave (${leave.leaveType}: ${leave.windowLabel})`
                                  : log
                                    ? `${row.name} — ${formatDay(day, "medium")} (${
                                        log.status === "REVIEWED"
                                          ? "Reviewed"
                                          : log.status === "FLAGGED"
                                          ? "Flagged"
                                          : "Submitted"
                                      })${log.task ? ` · Task: ${log.task.title}` : ""}`
                                    : isSun
                                      ? "Sunday"
                                      : isFuture
                                        ? "Future Date"
                                        : "No worklog submitted"
                            }
                          >
                            {iconEl}
                            {log?.task ? (
                              <span
                                aria-hidden
                                className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-[#1a73e8] ring-1 ring-white dark:ring-slate-900"
                              />
                            ) : null}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Detail & Review / Leave Modal */}
      {popover ? (
        <LogDetailModal
          studentName={popover.studentName}
          rollNo={popover.rollNo}
          domain={popover.domain}
          date={popover.date}
          log={popover.log}
          leave={popover.leave}
          busy={popover.log ? busyId === popover.log.id : false}
          onClose={() => setPopover(null)}
          onReview={async (nextStatus, remark) => {
            if (!popover.log) return;
            const logId = popover.log.id;
            setBusyId(logId);
            try {
              const response = await fetch("/api/worklog", {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  id: logId,
                  status: nextStatus,
                  mentorRemark: remark,
                }),
              });
              const payload = await response.json();
              if (!payload.ok) {
                toast.error("Could not save the review", payload.error);
                return;
              }
              setLocalOverrides((prev) => ({
                ...prev,
                [logId]: { status: nextStatus, mentorRemark: remark },
              }));
              toast.success(
                nextStatus === "REVIEWED"
                  ? "Signed off"
                  : nextStatus === "FLAGGED"
                    ? "Sent back for revision"
                    : "Reopened for review",
                nextStatus === "FLAGGED"
                  ? "The student sees your remark on their worklog page."
                  : undefined
              );
              setPopover(null);
              router.refresh();
            } catch {
              toast.error("Network problem", "Could not update worklog status.");
            } finally {
              setBusyId(null);
            }
          }}
        />
      ) : null}
    </div>
  );
}

// ── Icons ──────────────────────────────────────────────────────────────────

function CheckIcon({ className, strokeWidth = 2.5 }: { className?: string; strokeWidth?: number }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

function FlagIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor">
      <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" />
      <line x1="4" y1="22" x2="4" y2="15" stroke="currentColor" strokeWidth="2.5" />
    </svg>
  );
}

// ── Modal ──────────────────────────────────────────────────────────────────

function LogDetailModal({
  studentName,
  rollNo,
  domain,
  date,
  log,
  leave,
  busy,
  onClose,
  onReview,
}: {
  studentName: string;
  rollNo: string;
  domain: string;
  date: string;
  log: GridRow["logs"][string] | null;
  leave?: GridLeaveInfo;
  busy: boolean;
  onClose: () => void;
  onReview: (status: "SUBMITTED" | "REVIEWED" | "FLAGGED", remark: string) => void;
}) {
  const [remark, setRemark] = useState(log?.mentorRemark || "");
  const [taskModalOpen, setTaskModalOpen] = useState(false);

  if (taskModalOpen && log?.task) {
    return (
      <LinkedTaskDetailModal
        task={log.task}
        student={{ name: studentName, rollNo, domain }}
        onClose={() => setTaskModalOpen(false)}
      />
    );
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={`${studentName} — ${formatDay(date, "long")}`}
      description={[rollNo, domain].filter(Boolean).join(" · ") || (leave && !log ? "Approved Leave Details" : "Worklog review")}
      footer={
        log ? (
          <div className="flex w-full flex-wrap items-center justify-end gap-2">
            <Button
              variant="danger"
              icon="flag"
              loading={busy}
              disabled={remark.trim().length < 4}
              onClick={() => onReview("FLAGGED", remark.trim())}
              title={remark.trim().length < 4 ? "Write at least 4 characters in remark before flagging" : undefined}
            >
              Flag for revision
            </Button>
            {log.status !== "SUBMITTED" ? (
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => onReview("SUBMITTED", remark.trim())}
              >
                Reopen
              </Button>
            ) : null}
            <Button variant="secondary" onClick={onClose} disabled={busy}>
              Close
            </Button>
            <Button
              variant="success"
              icon="check"
              loading={busy}
              onClick={() => onReview("REVIEWED", remark.trim())}
            >
              Sign off
            </Button>
          </div>
        ) : (
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        )
      }
    >
      <div className="flex flex-col gap-4">
        {leave ? (
          <div
            className="rounded-xl border border-amber-300 dark:border-amber-700/70 bg-amber-50/90 dark:bg-amber-950/35 p-3.5 text-[12.5px]"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-bold text-amber-900 dark:text-amber-200">
                <Icon name="calendar" className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                Active Approved Leave · {leave.leaveType}
              </span>
              <span className="rounded-full bg-amber-200/80 dark:bg-amber-900/70 px-2.5 py-0.5 text-[10.5px] font-bold text-amber-900 dark:text-amber-100">
                {leave.windowLabel}
              </span>
            </div>
            {leave.duration ? (
              <p className="mt-1.5 text-[12px] text-amber-800 dark:text-amber-300">
                Duration: <strong>{leave.duration}</strong>
              </p>
            ) : null}
            {leave.reason ? (
              <p className="mt-1 text-[12px] text-amber-900/85 dark:text-amber-200/90 whitespace-pre-wrap">
                Reason: {leave.reason}
              </p>
            ) : null}
            <p className="mt-2 text-[11px] text-amber-700 dark:text-amber-400">
              {log
                ? "Student submitted a worklog alongside their approved leave."
                : "No worklog submitted for this date yet — student can still log worklogs normally."}
            </p>
          </div>
        ) : null}

        {log ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={log.status} />
              {rollNo ? (
                <span className="text-[12px] font-medium" style={{ color: "var(--text-muted)" }}>
                  {rollNo} {domain ? `· ${domain}` : ""}
                </span>
              ) : null}
            </div>

            {log.task ? (
              <button
                type="button"
                onClick={() => setTaskModalOpen(true)}
                className="flex items-center justify-between gap-3 rounded-xl border border-[var(--color-brand-blue)]/35 bg-[var(--color-brand-blue-050)] px-3.5 py-2.5 text-left transition-colors hover:border-[var(--color-brand-blue)] dark:bg-blue-950/35 cursor-pointer"
              >
                <div className="min-w-0">
                  <span className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--color-brand-blue)]">
                    Linked Task
                  </span>
                  <p className="truncate text-[13.5px] font-semibold" style={{ color: "var(--text-strong)" }}>
                    {log.task.title}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <StatusBadge status={log.task.status} />
                  <span className="text-[11.5px] font-semibold text-[var(--color-brand-blue)]">View</span>
                </div>
              </button>
            ) : null}

            <dl className="flex flex-col gap-2.5">
              {WORKLOG_SLOTS.map((slot) => {
                const value = log[slot.key as keyof typeof log] as string;
                if (!value) return null;
                return (
                  <div key={slot.key} className="inset-panel p-3">
                    <dt className="flex items-baseline justify-between">
                      <span
                        className="text-[10.5px] font-bold uppercase tracking-[0.08em]"
                        style={{ color: "var(--text-faint)" }}
                      >
                        {slot.label}
                      </span>
                      <span className="font-mono text-[10.5px]" style={{ color: "var(--text-faint)" }}>
                        {slot.window}
                      </span>
                    </dt>
                    <dd
                      className="mt-1.5 whitespace-pre-wrap break-words text-[12.5px] leading-relaxed"
                      style={{ color: "var(--text-default)" }}
                    >
                      {value}
                    </dd>
                  </div>
                );
              })}
            </dl>

            <Field
              label="Mentor remark"
              htmlFor="monthly-review-remark"
              help="Required to flag a log for revision (min 4 characters). Optional when you sign off."
            >
              <Textarea
                id="monthly-review-remark"
                value={remark}
                onChange={(e) => setRemark(e.target.value)}
                rows={3}
                placeholder="What was good, and what should change next time?"
              />
            </Field>

            <div className="flex flex-wrap gap-1.5">
              {QUICK_REMARKS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setRemark(preset)}
                  className="rounded-full border px-2.5 py-1 text-[11.5px] font-medium transition-colors hover:border-[var(--accent)] cursor-pointer"
                  style={{ borderColor: "var(--line-default)", color: "var(--text-muted)" }}
                >
                  {preset}
                </button>
              ))}
            </div>

            <p className="flex items-start gap-2 text-[11.5px]" style={{ color: "var(--text-faint)" }}>
              <Icon name="info" className="mt-px h-3.5 w-3.5 shrink-0" />
              Flagging sends the log back to the student for revision so they can update and resubmit it.
            </p>
          </>
        ) : null}
      </div>
    </Modal>
  );
}
