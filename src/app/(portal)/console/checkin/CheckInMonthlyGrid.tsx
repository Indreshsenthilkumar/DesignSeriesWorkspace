"use client";

import { useMemo, useState } from "react";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { formatDurationMinutes, formatIstTime } from "@/lib/checkin";
import { endOfMonth, formatDay, fromDayKey, monthLabel, rangeOfDays, toDayKey } from "@/lib/dates";
import { shortYear } from "@/lib/utils";
import type { AdminCheckInSession } from "./AdminCheckInConsole";

export type CheckInGridLeave = {
  id: string;
  userId: string;
  leaveType: string;
  fromDate: string;
  toDate: string;
  duration: string;
  reason: string;
};

export type CheckInGridStudent = {
  id: string;
  name: string;
  rollNo: string;
  role?: string;
  domain: string;
  year: string;
};

export type CheckInGridRecord = {
  id: string;
  userId: string;
  date: string;
  checkInAt: string | null;
  checkOutAt: string | null;
  totalMinutes: number | null;
  checkoutOverride: boolean;
  checkoutOverrideNote: string;
  checkoutOverrideAt: string | null;
  unlockerName: string | null;
  blockedCheckoutAt: string | null;
  rewardPenalty: number | null;
  status: string;
  completedSessionCount?: number;
  hasOpenSession?: boolean;
  isMultiSession?: boolean;
  sessions?: AdminCheckInSession[];
};

type CellState = "CHECKED_OUT" | "CHECKED_IN" | "LEAVE" | "MISSED" | "TODAY" | "FUTURE" | "SUNDAY";

function toIstHHMM(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function getCellState(
  rec: CheckInGridRecord | undefined,
  leave: CheckInGridLeave | undefined,
  day: string,
  today: string
): CellState {
  const isCheckedIn = Boolean(
    rec?.hasOpenSession ||
      rec?.status === "CHECKED_IN" ||
      rec?.status === "UNLOCKED" ||
      rec?.status === "BLOCKED_CHECKOUT" ||
      (rec?.checkInAt && !rec?.checkOutAt)
  );
  if (isCheckedIn) return "CHECKED_IN";

  const isCheckedOut = Boolean(rec?.checkOutAt || rec?.status === "CHECKED_OUT");
  if (isCheckedOut) return "CHECKED_OUT";

  if (leave) return "LEAVE";

  const isSun = fromDayKey(day).getDay() === 0;
  if (day > today) return "FUTURE";
  if (isSun) return "SUNDAY";
  if (day < today) return "MISSED";
  return "TODAY";
}

export function CheckInMonthlyGrid({
  students,
  records,
  leaves,
  month,
  loading,
  onMonthChange,
  onRefresh,
  options,
}: {
  students: CheckInGridStudent[];
  records: CheckInGridRecord[];
  leaves: CheckInGridLeave[];
  month: string;
  loading: boolean;
  onMonthChange: (nextMonth: string) => void;
  onRefresh: () => void;
  options: { domains: string[]; years: string[] };
}) {
  const toast = useToast();

  // Filter states matching WorklogMonthlyGrid
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState("ALL");
  const [domainFilter, setDomainFilter] = useState("ALL");
  const [yearFilter, setYearFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [hoursFilter, setHoursFilter] = useState<"ALL" | "GE_3H" | "LT_3H">("ALL");
  const [dateFilter, setDateFilter] = useState("ALL");

  // Modal state for manual check-in / check-out on any cell
  const [selectedCell, setSelectedCell] = useState<{
    student: CheckInGridStudent;
    date: string;
  } | null>(null);
  const [manualIn, setManualIn] = useState("");
  const [manualOut, setManualOut] = useState("");
  const [adminNote, setAdminNote] = useState("");
  const [saving, setSaving] = useState(false);

  // Session-level edit state inside cell modal
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [addingSession, setAddingSession] = useState(false);
  const [sessInTime, setSessInTime] = useState("");
  const [sessOutTime, setSessOutTime] = useState("");
  const [sessReason, setSessReason] = useState("");

  const today = toDayKey();
  const isCurrentMonth = month === today.slice(0, 7);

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

  const recordsByKey = useMemo(() => {
    const map = new Map<string, CheckInGridRecord>();
    for (const rec of records) {
      map.set(`${rec.userId}::${rec.date}`, rec);
    }
    return map;
  }, [records]);

  const leavesByKey = useMemo(() => {
    const map = new Map<string, CheckInGridLeave>();
    if (allMonthDays.length === 0) return map;
    const firstDay = allMonthDays[0];
    const lastDay = allMonthDays[allMonthDays.length - 1];
    for (const lv of leaves) {
      const start = lv.fromDate > firstDay ? lv.fromDate : firstDay;
      const end = lv.toDate < lastDay ? lv.toDate : lastDay;
      if (start > end) continue;
      const startIdx = Number(start.slice(8, 10)) - 1;
      const endIdx = Number(end.slice(8, 10)) - 1;
      for (let i = startIdx; i <= endIdx; i++) {
        map.set(`${lv.userId}::${allMonthDays[i]}`, lv);
      }
    }
    return map;
  }, [leaves, allMonthDays]);

  const prevMonth = () => {
    const [y, m] = month.split("-").map(Number);
    const d = new Date(y, (m ?? 1) - 2, 1);
    setDateFilter("ALL");
    onMonthChange(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  };

  const nextMonth = () => {
    const [y, m] = month.split("-").map(Number);
    const d = new Date(y, m ?? 1, 1);
    setDateFilter("ALL");
    onMonthChange(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  };

  const filteredStudents = useMemo(() => {
    const targetDate =
      dateFilter !== "ALL" && allMonthDays.includes(dateFilter)
        ? dateFilter
        : allMonthDays.includes(today)
        ? today
        : allMonthDays[allMonthDays.length - 1];

    return students.filter((s) => {
      const role = s.role || "STUDENT";
      if (roleFilter === "STUDENT_ONLY" && role !== "STUDENT") return false;
      if (roleFilter === "STUDENT" && role !== "STUDENT" && role !== "STUDENT_ADMIN") return false;
      if (roleFilter === "STUDENT_ADMIN" && role !== "STUDENT_ADMIN" && role !== "ADMIN") return false;

      if (domainFilter !== "ALL" && s.domain !== domainFilter) return false;
      if (yearFilter !== "ALL" && s.year !== yearFilter) return false;

      if (statusFilter !== "ALL" && targetDate) {
        const state = getCellState(
          recordsByKey.get(`${s.id}::${targetDate}`),
          leavesByKey.get(`${s.id}::${targetDate}`),
          targetDate,
          today
        );
        if (statusFilter === "CHECKED_OUT" && state !== "CHECKED_OUT") return false;
        if (statusFilter === "CHECKED_IN" && state !== "CHECKED_IN") return false;
        if (statusFilter === "LEAVE" && state !== "LEAVE") return false;
        if (statusFilter === "MISSED" && state !== "MISSED") return false;
      }

      if (hoursFilter !== "ALL") {
        const todayRec = recordsByKey.get(`${s.id}::${today}`);
        const mins = todayRec?.totalMinutes ?? 0;
        if (hoursFilter === "GE_3H" && mins < 180) return false;
        if (hoursFilter === "LT_3H" && mins >= 180) return false;
      }

      if (query.trim()) {
        const q = query.trim().toLowerCase();
        const haystack = `${s.name} ${s.rollNo} ${s.domain} ${s.year} ${role}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });
  }, [
    students,
    roleFilter,
    domainFilter,
    yearFilter,
    statusFilter,
    hoursFilter,
    query,
    dateFilter,
    allMonthDays,
    today,
    recordsByKey,
    leavesByKey,
  ]);

  const openCellModal = (student: CheckInGridStudent, date: string) => {
    const rec = recordsByKey.get(`${student.id}::${date}`);
    setSelectedCell({ student, date });
    setManualIn(toIstHHMM(rec?.checkInAt));
    setManualOut(toIstHHMM(rec?.checkOutAt));
    setAdminNote(rec?.checkoutOverrideNote || "");
    setEditingSessionId(null);
    setAddingSession(false);
    setSessInTime("");
    setSessOutTime("");
    setSessReason("");
  };

  const handleSaveSessionEdit = async () => {
    if (!selectedCell) return;
    if (!sessInTime) {
      toast.error("Check-In time is required");
      return;
    }
    if (sessReason.trim().length < 3) {
      toast.error("Correction reason required", "Enter at least 3 characters.");
      return;
    }
    setSaving(true);
    try {
      const payload = addingSession
        ? {
            action: "ADD_SESSION",
            userId: selectedCell.student.id,
            date: selectedCell.date,
            checkInTime: sessInTime,
            checkOutTime: sessOutTime,
            correctionReason: sessReason.trim(),
          }
        : {
            action: "CORRECT_SESSION",
            sessionId: editingSessionId,
            checkInTime: sessInTime,
            checkOutTime: sessOutTime,
            correctionReason: sessReason.trim(),
          };
      const res = await fetch("/api/console/checkin/records", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        toast.error("Could not save session", json.error);
        return;
      }
      setEditingSessionId(null);
      setAddingSession(false);
      setSessReason("");
      onRefresh();
    } catch {
      toast.error("Network problem");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleMarkPresent = async (student: CheckInGridStudent, date: string, nextMarked: boolean) => {
    setSaving(true);
    try {
      const res = await fetch("/api/console/checkin/records", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: student.id,
          date,
          marked: nextMarked,
        }),
      });
      const json = await res.json();
      if (!json.ok) {
        toast.error("Update failed", json.error);
        return;
      }
      toast.success(
        nextMarked ? "Marked Check-In & Check-Out" : "Unmarked",
        nextMarked
          ? `${student.name} marked Checked Out (0h) for ${formatDay(date, "medium")}.`
          : `Removed manual check-in/out for ${student.name} on ${formatDay(date, "medium")}.`
      );
      setSelectedCell(null);
      onRefresh();
    } catch {
      toast.error("Network error");
    } finally {
      setSaving(false);
    }
  };

  const handleSaveManualTimes = async (allowCheckout: boolean) => {
    if (!selectedCell) return;
    setSaving(true);
    try {
      const res = await fetch("/api/console/checkin/records", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: selectedCell.student.id,
          date: selectedCell.date,
          allowCheckout,
          note: adminNote.trim(),
          manualCheckInTime: allowCheckout ? manualIn.trim() : "",
          manualCheckOutTime: allowCheckout ? manualOut.trim() : "",
        }),
      });
      const json = await res.json();
      if (!json.ok) {
        toast.error("Update failed", json.error);
        return;
      }
      toast.success(
        allowCheckout ? "Attendance Updated" : "Lock Restored",
        allowCheckout
          ? `Saved manual check-in/out for ${selectedCell.student.name} on ${formatDay(selectedCell.date, "medium")}.`
          : `${selectedCell.student.name} locked back for ${formatDay(selectedCell.date, "medium")}.`
      );
      setSelectedCell(null);
      onRefresh();
    } catch {
      toast.error("Network error");
    } finally {
      setSaving(false);
    }
  };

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

    filteredStudents.forEach((s, idx) => {
      const isStudentAdmin = s.role === "STUDENT_ADMIN" || s.role === "ADMIN";
      const roleStr = isStudentAdmin ? "Student + Admin" : "Student";
      const dayValues = days.map((day) => {
        const rec = recordsByKey.get(`${s.id}::${day}`);
        const leave = leavesByKey.get(`${s.id}::${day}`);
        const state = getCellState(rec, leave, day, today);
        if (state === "CHECKED_OUT") return "Checked Out";
        if (state === "CHECKED_IN") return "Checked In";
        if (state === "LEAVE") return `Leave (${leave?.leaveType || "Approved"})`;
        if (state === "MISSED") return "Missed";
        if (state === "SUNDAY") return "Sunday";
        return "-";
      });

      const line = [
        idx + 1,
        `"${s.name.replace(/"/g, '""')}"`,
        `"${s.rollNo}"`,
        `"${roleStr}"`,
        `"${(s.domain || "").replace(/"/g, '""')}"`,
        `"${(s.year || "").replace(/"/g, '""')}"`,
        ...dayValues,
      ];
      csvLines.push(line.join(","));
    });

    const blob = new Blob([csvLines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `CheckIn-Overview-${month}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const selectedRec = selectedCell
    ? recordsByKey.get(`${selectedCell.student.id}::${selectedCell.date}`)
    : undefined;
  const selectedLeave = selectedCell
    ? leavesByKey.get(`${selectedCell.student.id}::${selectedCell.date}`)
    : undefined;
  const selectedIsCheckedOut = Boolean(selectedRec?.checkOutAt || selectedRec?.status === "CHECKED_OUT");
  const selectedHasScannedTimes = Boolean(selectedRec?.checkInAt || selectedRec?.checkOutAt);
  const selectedIsUnlocked = Boolean(
    selectedRec && !selectedRec.checkInAt && selectedRec.checkoutOverride && !selectedIsCheckedOut
  );

  return (
    <div className="flex flex-col gap-3">
      {/* Top Header Card */}
      <div
        className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border p-3 sm:p-4"
        style={{ background: "var(--surface-raised)", borderColor: "var(--line-soft)" }}
      >
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={prevMonth}
            className="grid h-8 w-8 place-items-center rounded-[8px] border transition-colors hover:bg-[var(--surface-hover)]"
            style={{ borderColor: "var(--line-soft)" }}
            aria-label="Previous month"
            title="Previous month"
          >
            <Icon name="chevron-down" className="h-4 w-4 rotate-90" style={{ color: "var(--text-muted)" }} />
          </button>
          <h2
            className="text-[16px] font-bold tracking-tight"
            style={{ color: "var(--text-strong)" }}
          >
            {monthLabel(`${month}-01`)} — Check-In / Out Overview
          </h2>
          <button
            type="button"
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

        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            icon="refresh"
            loading={loading}
            onClick={onRefresh}
          >
            Refresh
          </Button>
          <Button
            size="sm"
            variant="secondary"
            icon="download"
            onClick={exportGridCSV}
          >
            Export Monthly Grid
          </Button>
        </div>
      </div>

      {/* Search & Filter Toolbar */}
      <div
        className="grid gap-2.5 rounded-[12px] border p-3 sm:grid-cols-2 lg:grid-cols-6"
        style={{ background: "var(--surface-raised)", borderColor: "var(--line-soft)" }}
      >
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
          <option value="STUDENT">Students (incl. Student + Admin)</option>
          <option value="STUDENT_ADMIN">Student + Admin Only</option>
        </select>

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
          {options.domains.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>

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
          {options.years.map((y) => (
            <option key={y} value={y}>
              {shortYear(y)}
            </option>
          ))}
        </select>

        <select
          value={dateFilter}
          onChange={(e) => setDateFilter(e.target.value)}
          className="h-9 w-full rounded-[8px] border px-3 text-[12.5px] focus:outline-none focus:ring-2"
          style={{
            borderColor: "var(--line-default)",
            background: "var(--surface-sunken)",
            color: "var(--text-default)",
          }}
          aria-label="Filter by date column"
        >
          <option value="ALL">All Dates (Full Month)</option>
          {[...allMonthDays].reverse().map((day) => (
            <option key={day} value={day}>
              {formatDay(day, "medium")}
              {day === today ? " (Today)" : ""}
            </option>
          ))}
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-9 w-full rounded-[8px] border px-3 text-[12.5px] focus:outline-none focus:ring-2"
          style={{
            borderColor: "var(--line-default)",
            background: "var(--surface-sunken)",
            color: "var(--text-default)",
          }}
          aria-label="Filter by status"
        >
          <option value="ALL">All Statuses</option>
          <option value="CHECKED_OUT">Checked Out (Green)</option>
          <option value="CHECKED_IN">Checked In / Active (Blue)</option>
          <option value="LEAVE">Active Leave (Yellow)</option>
          <option value="MISSED">Missed (Red)</option>
        </select>

        <select
          value={hoursFilter}
          onChange={(e) => setHoursFilter(e.target.value as "ALL" | "GE_3H" | "LT_3H")}
          className="h-9 w-full rounded-[8px] border px-3 text-[12.5px] focus:outline-none focus:ring-2"
          style={{
            borderColor: "var(--line-default)",
            background: "var(--surface-sunken)",
            color: "var(--text-default)",
          }}
          aria-label="Filter by today hours"
        >
          <option value="ALL">Today Hours: All</option>
          <option value="GE_3H">3h+ Completed Today</option>
          <option value="LT_3H">Not Completed 3h Today</option>
        </select>
      </div>

      {/* Legend & Count Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-1 py-0.5 text-[12px]">
        <div className="flex flex-wrap items-center gap-4">
          <span className="flex items-center gap-1.5 font-medium" style={{ color: "var(--text-muted)" }}>
            <span
              className="flex h-5 w-5 items-center justify-center rounded-[5px]"
              style={{ background: "#dcfce7", border: "1.5px solid #86efac", color: "#15803d" }}
            >
              <CheckIcon className="h-3 w-3" strokeWidth={3} />
            </span>
            <span>Checked Out</span>
          </span>

          <span className="flex items-center gap-1.5 font-medium" style={{ color: "var(--text-muted)" }}>
            <span
              className="flex h-5 w-5 items-center justify-center rounded-[5px]"
              style={{ background: "#e0f2fe", border: "1.5px solid #7dd3fc", color: "#0284c7" }}
            >
              <CheckIcon className="h-3 w-3" strokeWidth={3} />
            </span>
            <span>Checked In</span>
          </span>

          <span className="flex items-center gap-1.5 font-medium" style={{ color: "var(--text-muted)" }}>
            <span
              className="flex h-5 w-5 items-center justify-center rounded-[5px] text-[10px] font-extrabold"
              style={{ background: "#fef08a", border: "1.5px solid #eab308", color: "#854d0e" }}
            >
              L
            </span>
            <span>Active Leave</span>
          </span>

          <span className="flex items-center gap-1.5 font-medium" style={{ color: "var(--text-muted)" }}>
            <span
              className="flex h-5 w-5 items-center justify-center rounded-[5px]"
              style={{ background: "#fee2e2", border: "1.5px solid #fca5a5", color: "#b91c1c" }}
            >
              <XIcon className="h-3 w-3" strokeWidth={2.8} />
            </span>
            <span>Missed</span>
          </span>

          <span className="flex items-center gap-1.5 font-medium" style={{ color: "var(--text-muted)" }}>
            <span
              className="inline-block h-5 w-5 rounded-[5px]"
              style={{ border: "1.5px solid #cbd5e1", background: "#ffffff" }}
            />
            <span>Pending / Click any box to edit</span>
          </span>
        </div>

        <span className="text-[11.5px] font-medium" style={{ color: "var(--text-faint)" }}>
          Showing <strong style={{ color: "var(--text-strong)" }}>{filteredStudents.length}</strong> of{" "}
          {students.length} students
        </span>
      </div>

      {/* Scrollable Matrix */}
      <div
        className="overflow-x-auto rounded-[12px] border"
        style={{ borderColor: "var(--line-soft)", background: "var(--surface-raised)" }}
      >
        <table
          className="border-collapse text-[11.5px]"
          style={{ minWidth: `max(100%, ${171 + days.length * 36}px)` }}
        >
          <thead>
            <tr>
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
            {loading && students.length === 0 ? (
              <tr>
                <td
                  colSpan={days.length + 2}
                  className="px-6 py-12 text-center text-[13px]"
                  style={{ color: "var(--text-faint)" }}
                >
                  Loading monthly check-in overview…
                </td>
              </tr>
            ) : filteredStudents.length === 0 ? (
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
              filteredStudents.map((student, idx) => {
                const isStudentAdmin = student.role === "STUDENT_ADMIN" || student.role === "ADMIN";
                const rowBg = idx % 2 === 0 ? "var(--surface-raised)" : "var(--surface-sunken)";

                return (
                  <tr
                    key={student.id}
                    className="group transition-colors hover:bg-[var(--surface-hover)]"
                    style={{ background: rowBg }}
                  >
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
                            title={student.name}
                          >
                            {student.name}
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
                          <span className="font-mono">{student.rollNo || "—"}</span>
                          {student.domain ? (
                            <span className="truncate max-w-[70px] sm:max-w-[120px]">· {student.domain}</span>
                          ) : null}
                        </div>
                      </div>
                    </td>

                    {days.map((day) => {
                      const rec = recordsByKey.get(`${student.id}::${day}`);
                      const leave = leavesByKey.get(`${student.id}::${day}`);
                      const state = getCellState(rec, leave, day, today);
                      const isSun = fromDayKey(day).getDay() === 0;

                      let cellBg = "#ffffff";
                      let cellBorder = "1.5px solid #cbd5e1";
                      let iconEl: React.ReactNode = null;

                      if (state === "CHECKED_OUT") {
                        cellBg = "#dcfce7";
                        cellBorder = "1.5px solid #86efac";
                        iconEl = (
                          <span style={{ color: "#15803d" }}>
                            <CheckIcon className="h-4 w-4" strokeWidth={3} />
                          </span>
                        );
                      } else if (state === "CHECKED_IN") {
                        cellBg = "#e0f2fe";
                        cellBorder = "1.5px solid #7dd3fc";
                        iconEl = (
                          <span style={{ color: "#0284c7" }}>
                            <CheckIcon className="h-4 w-4" strokeWidth={3} />
                          </span>
                        );
                      } else if (state === "LEAVE") {
                        cellBg = "#fef08a";
                        cellBorder = "1.5px solid #eab308";
                        iconEl = (
                          <span className="text-[11px] font-extrabold leading-none" style={{ color: "#854d0e" }}>
                            L
                          </span>
                        );
                      } else if (state === "MISSED") {
                        cellBg = "#fee2e2";
                        cellBorder = "1.5px solid #fca5a5";
                        iconEl = (
                          <span style={{ color: "#b91c1c" }}>
                            <XIcon className="h-3.5 w-3.5" strokeWidth={2.8} />
                          </span>
                        );
                      } else if (state === "FUTURE") {
                        cellBg = "transparent";
                        cellBorder = "1.5px dashed #e2e8f0";
                      } else if (state === "SUNDAY") {
                        cellBg = "var(--surface-sunken)";
                        cellBorder = "1.5px dashed var(--line-soft)";
                      }

                      const stateLabel =
                        state === "CHECKED_OUT"
                          ? "Checked Out"
                          : state === "CHECKED_IN"
                          ? "Checked In"
                          : state === "LEAVE"
                          ? `Active Leave (${leave?.leaveType || "Approved"})`
                          : state === "MISSED"
                          ? "Missed"
                          : state === "SUNDAY"
                          ? "Sunday"
                          : "Pending";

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
                            onClick={() => openCellModal(student, day)}
                            className="mx-auto flex h-[26px] w-[26px] items-center justify-center rounded-[6px] transition-all cursor-pointer hover:scale-110 hover:shadow-sm"
                            style={{ background: cellBg, border: cellBorder }}
                            aria-label={`${student.name} — ${formatDay(day, "medium")} — ${stateLabel}`}
                            title={`${student.name} · ${formatDay(day, "medium")} · ${stateLabel} (Click to edit)`}
                          >
                            {iconEl}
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

      {/* Manual Check-In / Check-Out & Quick Checkbox Modal */}
      <Modal
        open={Boolean(selectedCell)}
        onClose={() => {
          if (!saving) setSelectedCell(null);
        }}
        title={
          selectedCell
            ? `${selectedCell.student.name} — ${formatDay(selectedCell.date, "medium")}`
            : "Manage Check-In / Check-Out"
        }
        description={
          selectedCell
            ? `${selectedCell.student.rollNo} · ${selectedCell.student.domain || "Student"}`
            : undefined
        }
        footer={
          selectedCell ? (
            <div className="flex flex-wrap items-center justify-between gap-2 w-full">
              <div>
                {selectedIsUnlocked ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={saving}
                    onClick={() => void handleSaveManualTimes(false)}
                  >
                    Lock Back
                  </Button>
                ) : null}
              </div>
              <div className="flex items-center gap-2">
                <Button variant="ghost" disabled={saving} onClick={() => setSelectedCell(null)}>
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  loading={saving}
                  onClick={() => void handleSaveManualTimes(true)}
                >
                  Save Manual Check-In / Out
                </Button>
              </div>
            </div>
          ) : null
        }
      >
        {selectedCell ? (
          <div className="space-y-4">
            {/* Current Status Summary */}
            <div className="grid grid-cols-3 gap-2 rounded-xl border border-[var(--line-soft)] bg-[var(--surface-sunken)]/60 p-3 text-center">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-faint)]">
                  Check-In
                </p>
                <p className="mt-0.5 text-[13px] font-semibold text-[var(--text-strong)] tabular-nums">
                  {formatIstTime(selectedRec?.checkInAt)}
                </p>
              </div>
              <div className="border-x border-[var(--line-soft)]">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-faint)]">
                  Check-Out
                </p>
                <p className="mt-0.5 text-[13px] font-semibold text-[var(--text-strong)] tabular-nums">
                  {formatIstTime(selectedRec?.checkOutAt)}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-faint)]">
                  Duration
                </p>
                <p className="mt-0.5 text-[13px] font-bold text-[#1a73e8] tabular-nums">
                  {formatDurationMinutes(selectedRec?.totalMinutes)}
                </p>
              </div>
            </div>

            {selectedLeave ? (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-[12px] text-amber-900">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold">Approved Leave: {selectedLeave.leaveType}</span>
                  <Badge tone="amber">{selectedLeave.duration || "Full Day"}</Badge>
                </div>
                <p className="mt-1 text-[11.5px] opacity-90">
                  {formatDay(selectedLeave.fromDate, "short")} → {formatDay(selectedLeave.toDate, "short")}
                  {selectedLeave.reason ? ` · ${selectedLeave.reason}` : ""}
                </p>
              </div>
            ) : null}

            {/* Sessions List & Inline Admin Session Editor */}
            <div className="rounded-xl border border-[var(--line-soft)] bg-[var(--surface-raised)] p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[12.5px] font-bold text-[var(--text-strong)]">
                  Sessions ({selectedRec?.sessions?.length ?? 0})
                </p>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={saving}
                  onClick={() => {
                    setAddingSession(true);
                    setEditingSessionId(null);
                    setSessInTime("08:45");
                    setSessOutTime("");
                    setSessReason("");
                  }}
                >
                  + Add Session
                </Button>
              </div>

              {addingSession || editingSessionId ? (
                <div className="rounded-xl border border-[var(--line-default)] bg-[var(--surface-sunken)] p-3 space-y-2.5">
                  <p className="text-[12px] font-bold text-[var(--text-strong)]">
                    {addingSession ? "Add New Session" : "Edit Session Timestamps"}
                  </p>
                  <div className="grid grid-cols-2 gap-2.5">
                    <Field label="Check-In (IST)">
                      <Input
                        type="time"
                        value={sessInTime}
                        onChange={(e) => setSessInTime(e.target.value)}
                      />
                    </Field>
                    <Field label="Check-Out (IST)">
                      <Input
                        type="time"
                        value={sessOutTime}
                        onChange={(e) => setSessOutTime(e.target.value)}
                      />
                    </Field>
                  </div>
                  <Field label="Correction Reason (Required)">
                    <Input
                      value={sessReason}
                      onChange={(e) => setSessReason(e.target.value)}
                      placeholder="e.g. Missed exit scan"
                    />
                  </Field>
                  <div className="flex justify-end gap-2">
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={saving}
                      onClick={() => {
                        setAddingSession(false);
                        setEditingSessionId(null);
                      }}
                    >
                      Cancel
                    </Button>
                    <Button
                      size="sm"
                      variant="primary"
                      loading={saving}
                      onClick={() => void handleSaveSessionEdit()}
                    >
                      Save Session
                    </Button>
                  </div>
                </div>
              ) : null}

              {selectedRec?.sessions && selectedRec.sessions.length > 0 ? (
                <div className="space-y-1.5 max-h-[180px] overflow-y-auto">
                  {selectedRec.sessions.map((sess) => (
                    <div
                      key={sess.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-[var(--line-soft)] bg-[var(--surface-sunken)]/60 px-2.5 py-2 text-[11.5px]"
                    >
                      <div className="min-w-0">
                        <span className="font-bold text-[var(--text-strong)]">#{sess.sessionNumber}</span>{" "}
                        <span className="tabular-nums text-[var(--text-default)]">
                          {formatIstTime(sess.checkInAt)} →{" "}
                          {sess.checkOutAt ? formatIstTime(sess.checkOutAt) : "Open"}
                        </span>{" "}
                        <span className="text-[var(--text-muted)]">
                          ({sess.durationMinutes != null ? formatDurationMinutes(sess.durationMinutes) : "Active"})
                        </span>
                      </div>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={saving}
                        onClick={() => {
                          setAddingSession(false);
                          setEditingSessionId(sess.id);
                          setSessInTime(toIstHHMM(sess.checkInAt));
                          setSessOutTime(toIstHHMM(sess.checkOutAt));
                          setSessReason(sess.correctionReason || "");
                        }}
                      >
                        Edit
                      </Button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[11.5px] text-[var(--text-faint)]">
                  No individual session rows recorded for this date.
                </p>
              )}
            </div>

            {/* Quick Checkbox (0h mark In & Out) */}
            <div className="rounded-xl border border-[var(--line-soft)] bg-[var(--surface-raised)] p-3">
              <label className="flex items-center justify-between gap-3 cursor-pointer select-none">
                <div>
                  <p className="text-[12.5px] font-semibold text-[var(--text-strong)]">
                    Mark Check-In &amp; Check-Out (0h)
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    {selectedIsCheckedOut && selectedHasScannedTimes
                      ? "Already checked out with timestamps."
                      : "Quickly mark both Check-In and Check-Out as completed without timestamps."}
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={selectedIsCheckedOut}
                  disabled={saving || (selectedIsCheckedOut && selectedHasScannedTimes)}
                  onChange={(e) =>
                    void handleToggleMarkPresent(selectedCell.student, selectedCell.date, e.target.checked)
                  }
                  className="h-4.5 w-4.5 rounded border-[var(--line-default)] accent-[#1a73e8] cursor-pointer disabled:opacity-50"
                />
              </label>
            </div>

            {/* Manual Check-In & Check-Out Timestamps */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Manual Check-In Time (IST)">
                <Input
                  type="time"
                  value={manualIn}
                  onChange={(e) => setManualIn(e.target.value)}
                />
              </Field>
              <Field label="Manual Check-Out Time (IST)">
                <Input
                  type="time"
                  value={manualOut}
                  onChange={(e) => setManualOut(e.target.value)}
                />
              </Field>
            </div>

            <Field label="Admin Note (optional)">
              <Input
                value={adminNote}
                onChange={(e) => setAdminNote(e.target.value)}
                placeholder="e.g., Manual check-in/out approved by mentor"
              />
            </Field>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}

function CheckIcon({ className, strokeWidth = 2.5 }: { className?: string; strokeWidth?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

function XIcon({ className, strokeWidth = 2.5 }: { className?: string; strokeWidth?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  );
}
