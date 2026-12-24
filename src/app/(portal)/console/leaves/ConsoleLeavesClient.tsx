"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/ui/Icon";
import { formatLeaveDateTime, isLeaveTypeOnDuty } from "@/lib/leaves";
import { LeaveDetailsModal, type LeaveRecord } from "@/components/leaves/LeaveDetailsModal";
import type { HolidayWithDate } from "@/lib/leave-allowance";
import { MobileFAB } from "@/components/ui/MobileFAB";

export type LeaveAllowanceInfo = {
  used: number;
  limit: number;
  excess: number;
  monthKey: string;
};

export function ConsoleLeavesClient({
  initialLeaves,
  allowanceByLeaveId = {},
  scheduledHolidays = [],
  isStaff,
  isGlobalAdmin = false,
  canApprove = false,
  mentorName = "",
}: {
  initialLeaves: LeaveRecord[];
  allowanceByLeaveId?: Record<string, LeaveAllowanceInfo>;
  scheduledHolidays?: HolidayWithDate[];
  isStaff: boolean;
  isGlobalAdmin?: boolean;
  canApprove?: boolean;
  mentorName?: string;
}) {
  const router = useRouter();
  const [leaves, setLeaves] = useState<LeaveRecord[]>(initialLeaves);
  useEffect(() => {
    setLeaves(initialLeaves);
  }, [initialLeaves]);
  const [filter, setFilter] = useState<string>("ALL");
  const [selectedMentor, setSelectedMentor] = useState<string>("ALL");
  const [leaveTypeFilter, setLeaveTypeFilter] = useState<string>("ALL");
  const [yearFilter, setYearFilter] = useState<string>("ALL");
  const [deptFilter, setDeptFilter] = useState<string>("ALL");
  const [genderFilter, setGenderFilter] = useState<string>("ALL");
  const [scholarFilter, setScholarFilter] = useState<string>("ALL");
  const [dateFromFilter, setDateFromFilter] = useState<string>("");
  const [dateToFilter, setDateToFilter] = useState<string>("");
  const [showAdvanced, setShowAdvanced] = useState<boolean>(false);
  const [query, setQuery] = useState<string>("");
  const [selectedLeave, setSelectedLeave] = useState<LeaveRecord | null>(null);

  // Available filter options from loaded leaves
  const mentorOptions = Array.from(
    new Set(
      leaves
        .map((l) => l.user?.mentorName?.trim())
        .filter((m): m is string => Boolean(m))
    )
  ).sort();

  const leaveTypeOptions = Array.from(
    new Set(leaves.map((l) => l.leaveType.trim()).filter(Boolean))
  ).sort();

  const yearOptions = Array.from(
    new Set(
      leaves
        .map((l) => (l.user?.year || l.year || "").trim())
        .filter(Boolean)
    )
  ).sort();

  const deptOptions = Array.from(
    new Set(
      leaves
        .map((l) => (l.user?.department || l.department || "").trim())
        .filter(Boolean)
    )
  ).sort();

  const activeAdvancedCount =
    (leaveTypeFilter !== "ALL" ? 1 : 0) +
    (yearFilter !== "ALL" ? 1 : 0) +
    (deptFilter !== "ALL" ? 1 : 0) +
    (genderFilter !== "ALL" ? 1 : 0) +
    (scholarFilter !== "ALL" ? 1 : 0) +
    (dateFromFilter ? 1 : 0) +
    (dateToFilter ? 1 : 0);

  const resetAllFilters = () => {
    setFilter("ALL");
    setSelectedMentor("ALL");
    setLeaveTypeFilter("ALL");
    setYearFilter("ALL");
    setDeptFilter("ALL");
    setGenderFilter("ALL");
    setScholarFilter("ALL");
    setDateFromFilter("");
    setDateToFilter("");
    setQuery("");
  };

  const filteredLeaves = leaves.filter((item) => {
    if (filter !== "ALL" && item.status !== filter) return false;
    if (selectedMentor !== "ALL" && item.user?.mentorName?.trim() !== selectedMentor) return false;
    if (leaveTypeFilter !== "ALL" && item.leaveType !== leaveTypeFilter) return false;
    if (yearFilter !== "ALL" && (item.user?.year || item.year || "").trim() !== yearFilter) return false;
    if (deptFilter !== "ALL" && (item.user?.department || item.department || "").trim() !== deptFilter) return false;
    if (
      genderFilter !== "ALL" &&
      (item.user?.gender || "").trim().toLowerCase() !== genderFilter.toLowerCase()
    ) {
      return false;
    }
    if (scholarFilter !== "ALL") {
      const modeVal = (item.user?.scholarMode || "").trim().toUpperCase();
      if (scholarFilter === "NOT_SET") {
        if (modeVal !== "") return false;
      } else if (modeVal !== scholarFilter) {
        return false;
      }
    }
    const itemFromDay = (item.fromDate || "").slice(0, 10);
    const itemToDay = (item.toDate || itemFromDay).slice(0, 10);
    if (dateFromFilter && itemToDay < dateFromFilter) return false;
    if (dateToFilter && itemFromDay > dateToFilter) return false;
    if (query.trim()) {
      const q = query.toLowerCase();
      const matchName = item.user?.name?.toLowerCase().includes(q);
      const matchRoll = item.user?.rollNo?.toLowerCase().includes(q) || item.rollNo?.toLowerCase().includes(q);
      const matchType = item.leaveType.toLowerCase().includes(q);
      const matchReason = (item.reason || item.remarks || "").toLowerCase().includes(q);
      const matchDept = (item.department || item.user?.department || "").toLowerCase().includes(q);
      const matchMentor = (item.user?.mentorName || "").toLowerCase().includes(q);
      return matchName || matchRoll || matchType || matchReason || matchDept || matchMentor;
    }
    return true;
  });

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "APPROVED":
        return (
          <span className="inline-flex items-center rounded-md bg-[#107c41] px-2 py-0.5 text-xs font-semibold text-white shadow-sm">
            Approved
          </span>
        );
      case "REJECTED":
        return (
          <span className="inline-flex items-center rounded-md bg-rose-600 px-2 py-0.5 text-xs font-semibold text-white shadow-sm">
            Rejected
          </span>
        );
      case "CANCELLED":
        return (
          <span className="inline-flex items-center rounded-md bg-slate-500 px-2 py-0.5 text-xs font-semibold text-white shadow-sm">
            Cancelled
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center rounded-md bg-amber-500 px-2 py-0.5 text-xs font-semibold text-white shadow-sm">
            Pending
          </span>
        );
    }
  };

  const getTypeBadge = (type: string) => {
    const isOD = isLeaveTypeOnDuty(type);
    return (
      <span
        className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium text-white shadow-sm ${
          isOD ? "bg-[#2563eb]" : "bg-[#6366f1]"
        }`}
      >
        {type}
      </span>
    );
  };

  const tabs = [
    { id: "ALL", label: canApprove ? "All Requests" : "All Mentees" },
    { id: "PENDING", label: "Pending" },
    { id: "APPROVED", label: "Approved" },
    { id: "REJECTED", label: "Rejected" },
  ];

  return (
    <div className="space-y-5">
      {/* Top Filter & Search Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        {/* Filter Tabs */}
        <div className="flex max-w-full items-center gap-1.5 overflow-x-auto scrollbar-none rounded-lg bg-[var(--surface-sunken)] p-1 border border-[var(--line-soft)]">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setFilter(tab.id)}
              className={`shrink-0 whitespace-nowrap rounded-md px-3.5 py-1.5 text-xs font-semibold transition-all ${
                filter === tab.id
                  ? "bg-[var(--surface-raised)] text-[var(--text-strong)] shadow-sm"
                  : "text-[var(--text-muted)] hover:text-[var(--text-strong)]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          {/* Active mentor badge for mentors */}
          {!isGlobalAdmin && mentorName && (
            <div className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--surface-sunken)] px-3 py-2 text-xs font-medium text-[var(--text-muted)] border border-[var(--line-soft)]">
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              <span>Assigned Mentees of <strong className="text-[var(--text-strong)]">{mentorName}</strong></span>
            </div>
          )}

          {/* Mentor filter dropdown for global admins */}
          {isGlobalAdmin && mentorOptions.length > 0 && (
            <select
              aria-label="Filter by Mentor"
              value={selectedMentor}
              onChange={(e) => setSelectedMentor(e.target.value)}
              className="rounded-lg border border-[var(--line-default)] bg-[var(--surface-sunken)] px-3 py-2 text-xs text-[var(--text-strong)] focus:border-[var(--color-brand-blue)] focus:outline-none transition-colors"
            >
              <option value="ALL">All Mentors ({leaves.length})</option>
              {mentorOptions.map((m) => {
                const count = leaves.filter((l) => l.user?.mentorName?.trim() === m).length;
                return (
                  <option key={m} value={m}>
                    {m.split(" - ")[0]} ({count})
                  </option>
                );
              })}
            </select>
          )}

          {/* Search */}
          <div className="relative w-full sm:w-64">
            <Icon
              name="search"
              className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--text-muted)]"
            />
            <input
              type="text"
              placeholder="Search student, roll, mentor..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="w-full rounded-lg border border-[var(--line-default)] bg-[var(--surface-sunken)] pl-9 pr-3.5 py-2 text-xs text-[var(--text-strong)] placeholder:text-[var(--text-faint)] focus:border-[var(--color-brand-blue)] focus:outline-none transition-colors"
            />
          </div>

          {/* Advanced Filters Toggle */}
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
              showAdvanced || activeAdvancedCount > 0
                ? "border-[var(--color-brand-blue)] bg-[var(--color-brand-blue)]/10 text-[var(--color-brand-blue)]"
                : "border-[var(--line-default)] bg-[var(--surface-raised)] text-[var(--text-strong)] hover:bg-[var(--surface-sunken)]"
            }`}
          >
            <Icon name="filter" className="h-3.5 w-3.5" />
            <span>Filters</span>
            {activeAdvancedCount > 0 && (
              <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--color-brand-blue)] px-1 text-[10px] font-bold text-white">
                {activeAdvancedCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Collapsible Advanced Filters Panel */}
      {showAdvanced && (
        <div className="rounded-xl border border-[var(--line-default)] bg-[var(--surface-raised)] p-4 shadow-xs space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-[var(--text-muted)]">
                Leave Type
              </label>
              <select
                value={leaveTypeFilter}
                onChange={(e) => setLeaveTypeFilter(e.target.value)}
                className="w-full rounded-lg border border-[var(--line-default)] bg-[var(--surface-sunken)] px-2.5 py-2 text-xs text-[var(--text-strong)] focus:border-[var(--color-brand-blue)] focus:outline-none"
              >
                <option value="ALL">All Types</option>
                {leaveTypeOptions.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-[var(--text-muted)]">
                Year / Batch
              </label>
              <select
                value={yearFilter}
                onChange={(e) => setYearFilter(e.target.value)}
                className="w-full rounded-lg border border-[var(--line-default)] bg-[var(--surface-sunken)] px-2.5 py-2 text-xs text-[var(--text-strong)] focus:border-[var(--color-brand-blue)] focus:outline-none"
              >
                <option value="ALL">All Years</option>
                {yearOptions.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-[var(--text-muted)]">
                Department
              </label>
              <select
                value={deptFilter}
                onChange={(e) => setDeptFilter(e.target.value)}
                className="w-full rounded-lg border border-[var(--line-default)] bg-[var(--surface-sunken)] px-2.5 py-2 text-xs text-[var(--text-strong)] focus:border-[var(--color-brand-blue)] focus:outline-none"
              >
                <option value="ALL">All Departments</option>
                {deptOptions.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-[var(--text-muted)]">
                Gender
              </label>
              <select
                value={genderFilter}
                onChange={(e) => setGenderFilter(e.target.value)}
                className="w-full rounded-lg border border-[var(--line-default)] bg-[var(--surface-sunken)] px-2.5 py-2 text-xs text-[var(--text-strong)] focus:border-[var(--color-brand-blue)] focus:outline-none"
              >
                <option value="ALL">All Genders</option>
                <option value="Male">Male</option>
                <option value="Female">Female</option>
                <option value="Other">Other</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-[var(--text-muted)]">
                Scholar Mode
              </label>
              <select
                value={scholarFilter}
                onChange={(e) => setScholarFilter(e.target.value)}
                className="w-full rounded-lg border border-[var(--line-default)] bg-[var(--surface-sunken)] px-2.5 py-2 text-xs text-[var(--text-strong)] focus:border-[var(--color-brand-blue)] focus:outline-none"
              >
                <option value="ALL">All Scholar Modes</option>
                <option value="DAY SCHOLAR">Day Scholar</option>
                <option value="HOSTELLER">Hosteller</option>
                <option value="NOT_SET">Not Set</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-[var(--text-muted)]">
                From Date
              </label>
              <input
                type="date"
                value={dateFromFilter}
                onChange={(e) => setDateFromFilter(e.target.value)}
                className="w-full rounded-lg border border-[var(--line-default)] bg-[var(--surface-sunken)] px-2.5 py-1.5 text-xs text-[var(--text-strong)] focus:border-[var(--color-brand-blue)] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-[var(--text-muted)]">
                To Date
              </label>
              <input
                type="date"
                value={dateToFilter}
                onChange={(e) => setDateToFilter(e.target.value)}
                className="w-full rounded-lg border border-[var(--line-default)] bg-[var(--surface-sunken)] px-2.5 py-1.5 text-xs text-[var(--text-strong)] focus:border-[var(--color-brand-blue)] focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[var(--line-soft)] text-xs text-[var(--text-muted)]">
            <span>
              Showing <strong className="text-[var(--text-strong)]">{filteredLeaves.length}</strong> of{" "}
              {leaves.length} leave requests
            </span>
            {(activeAdvancedCount > 0 || filter !== "ALL" || selectedMentor !== "ALL" || query.trim()) && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="font-semibold text-[var(--color-brand-blue)] hover:underline cursor-pointer"
              >
                Reset all filters
              </button>
            )}
          </div>
        </div>
      )}

      {/* Requests Table */}
      {filteredLeaves.length === 0 ? (
        <div className="rounded-lg border border-[var(--line-default)] bg-[var(--surface-raised)] p-12 text-center">
          <div className="mx-auto grid h-12 w-12 place-items-center rounded-lg bg-[var(--surface-sunken)] text-[var(--text-muted)] mb-3">
            <Icon name="calendar" className="h-6 w-6" />
          </div>
          <h3 className="text-base font-semibold text-[var(--text-strong)]">No leave requests found</h3>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            {query.trim()
              ? "No requests match your search criteria."
              : selectedMentor !== "ALL"
              ? `No requests for mentor "${selectedMentor}".`
              : `No requests with status "${filter}".`}
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border border-[var(--line-default)] bg-[var(--surface-raised)] shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--line-soft)] bg-[var(--surface-sunken)] text-[var(--text-muted)] uppercase tracking-wider font-semibold">
                <tr>
                  <th className="px-5 py-3.5">Student</th>
                  <th className="px-4 py-3.5">Leave Type</th>
                  <th className="px-4 py-3.5">From & To</th>
                  <th className="px-4 py-3.5">Duration</th>
                  <th className="px-4 py-3.5 whitespace-nowrap">Free Allowance</th>
                  <th className="px-4 py-3.5">Status</th>
                  <th className="px-4 py-3.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line-soft)]">
                {filteredLeaves.map((item) => {
                  const allow = allowanceByLeaveId[item.id] ?? {
                    used: 0,
                    limit: 3,
                    excess: 0,
                    monthKey: "",
                  };
                  const pillClass =
                    allow.excess > 0
                      ? "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-900"
                      : allow.used >= allow.limit
                      ? "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-900"
                      : "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900";
                  return (
                  <tr
                    key={item.id}
                    className="hover:bg-[var(--surface-sunken)]/60 transition-colors cursor-pointer"
                    onClick={() => setSelectedLeave(item)}
                  >
                    <td className="px-5 py-4">
                      <div className="font-bold text-[var(--text-strong)]">
                        {item.user?.name || item.name || "Student"}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        {item.user?.rollNo || item.rollNo} • {item.user?.department || item.department || item.user?.year || ""}
                      </div>
                    </td>
                    <td className="px-4 py-4">{getTypeBadge(item.leaveType)}</td>
                    <td className="px-4 py-4 space-y-0.5">
                      <div className="font-medium text-[var(--text-strong)]">
                        {formatLeaveDateTime(item.fromDate)}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        to {formatLeaveDateTime(item.toDate)}
                      </div>
                    </td>
                    <td className="px-4 py-4 font-semibold text-[var(--text-strong)]">
                      {item.duration || "1 day"}
                    </td>
                    <td className="px-4 py-4 whitespace-nowrap">
                      <div className="inline-flex flex-col gap-0.5">
                        <span
                          className={`inline-flex items-center justify-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold tabular-nums w-fit ${pillClass}`}
                        >
                          {allow.used}/{allow.limit}
                        </span>
                        {allow.excess > 0 ? (
                          <span className="text-[10px] font-semibold text-rose-600 dark:text-rose-400">
                            +{allow.excess} excess
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td className="px-4 py-4">{getStatusBadge(item.status)}</td>
                    <td className="px-4 py-4 text-right">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedLeave(item);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--line-default)] bg-[var(--surface-sunken)] px-3 py-1.5 font-semibold text-[var(--text-strong)] hover:border-[var(--color-brand-blue)] hover:text-[var(--color-brand-blue)] transition-colors"
                      >
                        {item.status === "PENDING" && canApprove ? "Review" : "Details"}
                        <Icon name="chevron-right" className="h-3 w-3" />
                      </button>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Leave Details / Approval Modal */}
      {selectedLeave && (
        <LeaveDetailsModal
          leave={selectedLeave}
          scheduledHolidays={scheduledHolidays}
          isOwner={false}
          canReview={canApprove}
          onClose={() => setSelectedLeave(null)}
          onReviewed={(updated) => {
            setLeaves((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
            setSelectedLeave(updated);
            router.refresh();
          }}
        />
      )}

      {/* Floating Action Button (FAB) for mobile view */}
      <MobileFAB href="/leaves" label="Apply Leave" />
    </div>
  );
}
