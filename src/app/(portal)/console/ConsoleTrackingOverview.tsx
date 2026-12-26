"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Input, Select } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { formatRewardPercent } from "@/lib/constants";

type Student360Row = {
  userId: string;
  name: string;
  email: string;
  rollNo: string;
  department: string;
  year: string;
  domain: string;
  scholarMode: string;
  rewardPoints: number;
  riskLevel: "HIGH" | "WATCH" | "HEALTHY";
  riskScore: number;
  today: {
    checkedIn: boolean;
    checkedOut: boolean;
    notCheckedIn: boolean;
    notCheckedOut: boolean;
    onLeaveType: string | null;
    hasLeaveOverride: boolean;
    hasCheckoutOverride: boolean;
    missedActivities: string[];
    hasActivityMissed: boolean;
  };
  checkIn30d: { daysIn: number; daysOut: number };
  worklog: {
    consecutiveMissed: number;
    totalMissed14d: number;
    submitted30d: number;
    flagged30d: number;
  };
  leaves30d: { count: number; approved: number; pending: number; odCount: number };
  extensions30d: {
    extensions: number;
    approvedExt: number;
    worklogExt: number;
    checkoutExt: number;
    overrides: number;
  };
  activities30d: { assigned: number; attended: number; missed: number };
  tasks: { open: number; overdue: number };
  linkedinPosts30d: number;
  pSkillCount: number;
  deductions30d: {
    total: number;
    attendance: number;
    worklog: number;
    leave: number;
    activity: number;
    other: number;
  };
};

type TrackingPayload = {
  selectedDate: string;
  isSelectedSunday: boolean;
  filters: { years: string[]; departments: string[] };
  dailySummary: {
    notCheckedInCount: number;
    notCheckedOutCount: number;
    leaveOverrideCount: number;
    activityMissedCount: number;
    totalFlagged: number;
    highRiskCount: number;
  };
  students: Student360Row[];
};

type TrackingTab = "all360" | "daily" | "leaves" | "worklogs" | "extensions" | "deductions";
type DailyFilter = "ALL" | "NOT_IN" | "NOT_OUT" | "OVERRIDE" | "ACTIVITY_MISSED";

export function ConsoleTrackingOverview({ today }: { today: string }) {
  const [tab, setTab] = useState<TrackingTab>("all360");
  const [date, setDate] = useState(today);
  const [yearFilter, setYearFilter] = useState("ALL");
  const [deptFilter, setDeptFilter] = useState("ALL");
  const [riskFilter, setRiskFilter] = useState<"ALL" | "HIGH" | "WATCH">("ALL");
  const [dailyFilter, setDailyFilter] = useState<DailyFilter>("ALL");
  const [search, setSearch] = useState("");
  const [data, setData] = useState<TrackingPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [inspected, setInspected] = useState<Student360Row | null>(null);

  const loadTracking = useCallback(async (targetDate: string) => {
    setLoading((prev) => (data === null ? true : prev));
    try {
      const res = await fetch(`/api/console/overview-tracking?date=${encodeURIComponent(targetDate)}`, {
        cache: "no-store",
      });
      const json = await res.json();
      if (res.ok && json.ok) {
        setData(json.data as TrackingPayload);
      }
    } finally {
      setLoading(false);
    }
  }, [data]);

  useEffect(() => {
    void loadTracking(date);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date]);

  const baseFiltered = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return data.students.filter((s) => {
      if (yearFilter !== "ALL" && s.year !== yearFilter) return false;
      if (deptFilter !== "ALL" && s.department !== deptFilter) return false;
      if (q) {
        const hay = `${s.name} ${s.rollNo} ${s.email} ${s.department} ${s.domain} ${s.year}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data, yearFilter, deptFilter, search]);

  const all360Rows = useMemo(() => {
    return baseFiltered
      .filter((s) => (riskFilter === "ALL" ? true : s.riskLevel === riskFilter))
      .sort((a, b) => b.riskScore - a.riskScore || b.deductions30d.total - a.deductions30d.total);
  }, [baseFiltered, riskFilter]);

  const dailyRows = useMemo(() => {
    return baseFiltered.filter((s) => {
      const t = s.today;
      const flagged =
        t.notCheckedIn ||
        t.notCheckedOut ||
        t.hasLeaveOverride ||
        t.hasCheckoutOverride ||
        t.hasActivityMissed;
      if (!flagged) return false;
      if (dailyFilter === "NOT_IN" && !t.notCheckedIn) return false;
      if (dailyFilter === "NOT_OUT" && !t.notCheckedOut) return false;
      if (dailyFilter === "OVERRIDE" && !t.hasLeaveOverride && !t.hasCheckoutOverride) return false;
      if (dailyFilter === "ACTIVITY_MISSED" && !t.hasActivityMissed) return false;
      return true;
    });
  }, [baseFiltered, dailyFilter]);

  const topLeaveRows = useMemo(
    () =>
      [...baseFiltered]
        .filter((s) => s.leaves30d.count > 0)
        .sort((a, b) => b.leaves30d.count - a.leaves30d.count || b.deductions30d.leave - a.deductions30d.leave),
    [baseFiltered]
  );

  const worklogRows = useMemo(
    () =>
      [...baseFiltered]
        .filter((s) => s.worklog.consecutiveMissed > 0 || s.worklog.flagged30d > 0)
        .sort(
          (a, b) =>
            b.worklog.consecutiveMissed - a.worklog.consecutiveMissed ||
            b.worklog.totalMissed14d - a.worklog.totalMissed14d
        ),
    [baseFiltered]
  );

  const extOverrideRows = useMemo(
    () =>
      [...baseFiltered]
        .filter((s) => s.extensions30d.extensions + s.extensions30d.overrides > 0)
        .sort(
          (a, b) =>
            b.extensions30d.extensions +
            b.extensions30d.overrides -
            (a.extensions30d.extensions + a.extensions30d.overrides)
        ),
    [baseFiltered]
  );

  const deductionRows = useMemo(
    () =>
      [...baseFiltered]
        .filter((s) => s.deductions30d.total > 0)
        .sort((a, b) => b.deductions30d.total - a.deductions30d.total),
    [baseFiltered]
  );

  return (
    <Card className="mt-4 sm:mt-5">
      <CardHeader
        icon="sparkle"
        title="Advanced Cohort Tracking Overview"
        subtitle="Cross-module depth search across Check-In/Out, Worklogs, Leaves, Activities, Tasks, Extensions, P-Skills & Reward Deductions."
      />

      {/* Clean Single-Row Filter Bar */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-12 mb-4">
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Deep search name, roll no, mail, domain…"
          className="sm:col-span-5 h-9 text-xs"
        />
        <Select
          value={yearFilter}
          onChange={(e) => setYearFilter(e.target.value)}
          className="sm:col-span-2 h-9 text-xs"
          aria-label="Filter by year"
        >
          <option value="ALL">All Years</option>
          {(data?.filters.years ?? []).map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </Select>
        <Select
          value={deptFilter}
          onChange={(e) => setDeptFilter(e.target.value)}
          className="sm:col-span-3 h-9 text-xs"
          aria-label="Filter by department"
        >
          <option value="ALL">All Departments</option>
          {(data?.filters.departments ?? []).map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </Select>
        <Input
          type="date"
          value={date}
          max={today}
          onChange={(e) => setDate(e.target.value || today)}
          className="sm:col-span-2 h-9 text-xs"
          aria-label="Tracking date"
        />
      </div>

      {/* Clean Tab Strip */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[var(--line-default)] bg-[var(--surface-sunken)] p-1 mb-4">
        {(
          [
            { key: "all360", label: `360° All-Module (${all360Rows.length})` },
            { key: "daily", label: `Check-In / Out & Overrides (${dailyRows.length})` },
            { key: "leaves", label: `Most Leaves (${topLeaveRows.length})` },
            { key: "worklogs", label: `Worklog Misses (${worklogRows.length})` },
            { key: "extensions", label: `Extensions & Overrides (${extOverrideRows.length})` },
            { key: "deductions", label: `Reward Deductions (${deductionRows.length})` },
          ] as const
        ).map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setTab(item.key)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              tab === item.key
                ? "bg-[var(--surface-raised)] text-[var(--color-brand-blue)] shadow-xs"
                : "text-[var(--text-muted)] hover:text-[var(--text-strong)]"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {loading && !data ? (
        <div className="py-10 text-center text-xs text-[var(--text-faint)]">
          Loading cross-module tracking…
        </div>
      ) : !data ? (
        <div className="py-8 text-center text-xs text-[var(--text-faint)]">
          Could not load tracking metrics.
        </div>
      ) : tab === "all360" ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { key: "ALL", label: `All Students (${baseFiltered.length})` },
                { key: "HIGH", label: `High Risk (${baseFiltered.filter((s) => s.riskLevel === "HIGH").length})` },
                { key: "WATCH", label: `Watch (${baseFiltered.filter((s) => s.riskLevel === "WATCH").length})` },
              ] as const
            ).map((chip) => (
              <button
                key={chip.key}
                type="button"
                onClick={() => setRiskFilter(chip.key)}
                className={`rounded-full border px-3 py-1 text-[11.5px] font-semibold transition-colors cursor-pointer ${
                  riskFilter === chip.key
                    ? "border-[var(--color-brand-blue)] bg-[var(--color-brand-blue-050)] text-[var(--color-brand-blue)]"
                    : "border-[var(--line-default)] bg-[var(--surface-raised)] text-[var(--text-muted)]"
                }`}
              >
                {chip.label}
              </button>
            ))}
            <span className="ml-auto text-[11px] text-[var(--text-faint)]">
              Click any student row for full 360° audit
            </span>
          </div>

          <div className="max-h-96 overflow-y-auto overflow-x-auto rounded-xl border border-[var(--line-soft)]">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 bg-[var(--surface-sunken)] text-[11px] uppercase tracking-wider text-[var(--text-faint)]">
                <tr>
                  <th className="px-3 py-2.5">Student</th>
                  <th className="px-3 py-2.5">Risk</th>
                  <th className="px-3 py-2.5">Today Check-In</th>
                  <th className="px-3 py-2.5">Worklog Streak</th>
                  <th className="px-3 py-2.5">Leaves / Ext</th>
                  <th className="px-3 py-2.5">Activities / Tasks</th>
                  <th className="px-3 py-2.5">Score / Deducted</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line-soft)]">
                {all360Rows.slice(0, 60).map((s) => (
                  <tr
                    key={s.userId}
                    onClick={() => setInspected(s)}
                    className="hover:bg-[var(--surface-sunken)]/60 cursor-pointer"
                  >
                    <td className="px-3 py-2.5">
                      <div className="font-semibold text-[var(--text-strong)]">{s.name}</div>
                      <div className="text-[11px] text-[var(--text-faint)]">
                        {s.rollNo} · {s.department} {s.year}
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <Badge
                        tone={s.riskLevel === "HIGH" ? "red" : s.riskLevel === "WATCH" ? "amber" : "green"}
                      >
                        {s.riskLevel}
                      </Badge>
                    </td>
                    <td className="px-3 py-2.5">
                      {s.today.checkedIn ? (
                        <Badge tone={s.today.checkedOut ? "green" : "amber"}>
                          {s.today.checkedOut ? "In & Out" : "No Out"}
                        </Badge>
                      ) : s.today.onLeaveType ? (
                        <Badge tone="blue">{s.today.onLeaveType}</Badge>
                      ) : (
                        <Badge tone="red">Absent</Badge>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      {s.worklog.consecutiveMissed > 0 ? (
                        <span className="font-semibold text-rose-600">
                          {s.worklog.consecutiveMissed}d missed
                        </span>
                      ) : (
                        <span className="text-emerald-600 font-medium">On track</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      {s.leaves30d.count} leaves · {s.extensions30d.extensions} ext · {s.extensions30d.overrides} ov
                    </td>
                    <td className="px-3 py-2.5">
                      {s.activities30d.missed > 0 ? (
                        <span className="text-rose-600 font-semibold">{s.activities30d.missed} act missed</span>
                      ) : (
                        <span>{s.activities30d.attended}/{s.activities30d.assigned} act</span>
                      )}
                      {s.tasks.overdue > 0 ? ` · ${s.tasks.overdue} overdue` : ` · ${s.tasks.open} open`}
                    </td>
                    <td className="px-3 py-2.5 font-mono">
                      <span className="font-semibold">{formatRewardPercent(s.rewardPoints)}</span>
                      {s.deductions30d.total > 0 ? (
                        <span className="ml-1.5 text-rose-600">(-{s.deductions30d.total}%)</span>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : tab === "daily" ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { key: "ALL", label: `All Flagged (${dailyRows.length})` },
                { key: "NOT_IN", label: `Not Checked In (${baseFiltered.filter((s) => s.today.notCheckedIn).length})` },
                { key: "NOT_OUT", label: `Not Checked Out (${baseFiltered.filter((s) => s.today.notCheckedOut).length})` },
                {
                  key: "OVERRIDE",
                  label: `Leave / Checkout Overrides (${baseFiltered.filter((s) => s.today.hasLeaveOverride || s.today.hasCheckoutOverride).length})`,
                },
                {
                  key: "ACTIVITY_MISSED",
                  label: `Activity Missed (${baseFiltered.filter((s) => s.today.hasActivityMissed).length})`,
                },
              ] as const
            ).map((chip) => (
              <button
                key={chip.key}
                type="button"
                onClick={() => setDailyFilter(chip.key)}
                className={`rounded-full border px-3 py-1 text-[11.5px] font-semibold transition-colors cursor-pointer ${
                  dailyFilter === chip.key
                    ? "border-[var(--color-brand-blue)] bg-[var(--color-brand-blue-050)] text-[var(--color-brand-blue)]"
                    : "border-[var(--line-default)] bg-[var(--surface-raised)] text-[var(--text-muted)]"
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>

          {dailyRows.length === 0 ? (
            <div className="rounded-xl border border-[var(--line-soft)] p-6 text-center text-xs text-[var(--text-faint)]">
              {data.isSelectedSunday
                ? "Sunday — regular check-in/out is not required."
                : "No check-in/out gaps or overrides recorded for this filter."}
            </div>
          ) : (
            <div className="max-h-96 overflow-y-auto overflow-x-auto rounded-xl border border-[var(--line-soft)]">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="sticky top-0 bg-[var(--surface-sunken)] text-[11px] uppercase tracking-wider text-[var(--text-faint)]">
                  <tr>
                    <th className="px-3 py-2.5">Student</th>
                    <th className="px-3 py-2.5">Check-In</th>
                    <th className="px-3 py-2.5">Check-Out</th>
                    <th className="px-3 py-2.5">Overrides / Activity</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--line-soft)]">
                  {dailyRows.slice(0, 60).map((s) => (
                    <tr
                      key={s.userId}
                      onClick={() => setInspected(s)}
                      className="hover:bg-[var(--surface-sunken)]/50 cursor-pointer"
                    >
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-[var(--text-strong)]">{s.name}</div>
                        <div className="text-[11px] text-[var(--text-faint)]">
                          {s.rollNo} · {s.department} {s.year}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        {s.today.checkedIn ? (
                          <Badge tone="green">Checked In</Badge>
                        ) : s.today.onLeaveType ? (
                          <Badge tone="blue">{s.today.onLeaveType}</Badge>
                        ) : (
                          <Badge tone="red">Not Checked In</Badge>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        {s.today.checkedOut ? (
                          <Badge tone="green">Checked Out</Badge>
                        ) : s.today.notCheckedOut ? (
                          <Badge tone="amber">Pending Out</Badge>
                        ) : (
                          <span className="text-[var(--text-faint)]">—</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-wrap gap-1">
                          {s.today.hasLeaveOverride ? <Badge tone="amber">Leave Override</Badge> : null}
                          {s.today.hasCheckoutOverride ? <Badge tone="blue">Checkout Override</Badge> : null}
                          {s.today.hasActivityMissed ? (
                            <Badge tone="red">Activity Missed ({s.today.missedActivities.length})</Badge>
                          ) : null}
                          {!s.today.hasLeaveOverride && !s.today.hasCheckoutOverride && !s.today.hasActivityMissed ? (
                            <span className="text-[var(--text-faint)]">—</span>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : tab === "leaves" ? (
        <div className="max-h-96 overflow-y-auto overflow-x-auto rounded-xl border border-[var(--line-soft)]">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 bg-[var(--surface-sunken)] text-[11px] uppercase tracking-wider text-[var(--text-faint)]">
              <tr>
                <th className="px-3 py-2.5">Student</th>
                <th className="px-3 py-2.5">Total Leaves (30d)</th>
                <th className="px-3 py-2.5">Approved</th>
                <th className="px-3 py-2.5">On-Duty</th>
                <th className="px-3 py-2.5">Leave Points Deducted</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line-soft)]">
              {topLeaveRows.slice(0, 40).map((s) => (
                <tr key={s.userId} onClick={() => setInspected(s)} className="hover:bg-[var(--surface-sunken)]/50 cursor-pointer">
                  <td className="px-3 py-2.5">
                    <div className="font-semibold">{s.name}</div>
                    <div className="text-[11px] text-[var(--text-faint)]">{s.rollNo} · {s.department}</div>
                  </td>
                  <td className="px-3 py-2.5 font-bold">{s.leaves30d.count}</td>
                  <td className="px-3 py-2.5"><Badge tone="green">{s.leaves30d.approved}</Badge></td>
                  <td className="px-3 py-2.5"><Badge tone="blue">{s.leaves30d.odCount}</Badge></td>
                  <td className="px-3 py-2.5 font-mono text-rose-600">
                    {s.deductions30d.leave > 0 ? `-${formatRewardPercent(s.deductions30d.leave)}` : "0%"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : tab === "worklogs" ? (
        <div className="max-h-96 overflow-y-auto overflow-x-auto rounded-xl border border-[var(--line-soft)]">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 bg-[var(--surface-sunken)] text-[11px] uppercase tracking-wider text-[var(--text-faint)]">
              <tr>
                <th className="px-3 py-2.5">Student</th>
                <th className="px-3 py-2.5">Continuous Streak Missed</th>
                <th className="px-3 py-2.5">Missed (14d)</th>
                <th className="px-3 py-2.5">Flagged (30d)</th>
                <th className="px-3 py-2.5">Worklog Deducted</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line-soft)]">
              {worklogRows.slice(0, 40).map((s) => (
                <tr key={s.userId} onClick={() => setInspected(s)} className="hover:bg-[var(--surface-sunken)]/50 cursor-pointer">
                  <td className="px-3 py-2.5">
                    <div className="font-semibold">{s.name}</div>
                    <div className="text-[11px] text-[var(--text-faint)]">{s.rollNo} · {s.department}</div>
                  </td>
                  <td className="px-3 py-2.5">
                    <Badge tone={s.worklog.consecutiveMissed >= 3 ? "red" : "amber"}>
                      {s.worklog.consecutiveMissed} day(s)
                    </Badge>
                  </td>
                  <td className="px-3 py-2.5 font-semibold">{s.worklog.totalMissed14d} / 14</td>
                  <td className="px-3 py-2.5">{s.worklog.flagged30d}</td>
                  <td className="px-3 py-2.5 font-mono text-rose-600">
                    {s.deductions30d.worklog > 0 ? `-${formatRewardPercent(s.deductions30d.worklog)}` : "0%"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : tab === "extensions" ? (
        <div className="max-h-96 overflow-y-auto overflow-x-auto rounded-xl border border-[var(--line-soft)]">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 bg-[var(--surface-sunken)] text-[11px] uppercase tracking-wider text-[var(--text-faint)]">
              <tr>
                <th className="px-3 py-2.5">Student</th>
                <th className="px-3 py-2.5">Worklog Ext</th>
                <th className="px-3 py-2.5">Checkout Ext</th>
                <th className="px-3 py-2.5">Checkout Overrides</th>
                <th className="px-3 py-2.5">Total Deducted (30d)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line-soft)]">
              {extOverrideRows.slice(0, 40).map((s) => (
                <tr key={s.userId} onClick={() => setInspected(s)} className="hover:bg-[var(--surface-sunken)]/50 cursor-pointer">
                  <td className="px-3 py-2.5">
                    <div className="font-semibold">{s.name}</div>
                    <div className="text-[11px] text-[var(--text-faint)]">{s.rollNo} · {s.department}</div>
                  </td>
                  <td className="px-3 py-2.5">{s.extensions30d.worklogExt}</td>
                  <td className="px-3 py-2.5">{s.extensions30d.checkoutExt}</td>
                  <td className="px-3 py-2.5 font-bold">{s.extensions30d.overrides}</td>
                  <td className="px-3 py-2.5 font-mono text-rose-600">
                    {s.deductions30d.total > 0 ? `-${formatRewardPercent(s.deductions30d.total)}` : "0%"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="max-h-96 overflow-y-auto overflow-x-auto rounded-xl border border-[var(--line-soft)]">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 bg-[var(--surface-sunken)] text-[11px] uppercase tracking-wider text-[var(--text-faint)]">
              <tr>
                <th className="px-3 py-2.5">Student</th>
                <th className="px-3 py-2.5">Current Score</th>
                <th className="px-3 py-2.5">Total Deducted</th>
                <th className="px-3 py-2.5">Check-In</th>
                <th className="px-3 py-2.5">Worklog</th>
                <th className="px-3 py-2.5">Leaves</th>
                <th className="px-3 py-2.5">Activity</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line-soft)]">
              {deductionRows.slice(0, 40).map((s) => (
                <tr key={s.userId} onClick={() => setInspected(s)} className="hover:bg-[var(--surface-sunken)]/50 cursor-pointer">
                  <td className="px-3 py-2.5">
                    <div className="font-semibold">{s.name}</div>
                    <div className="text-[11px] text-[var(--text-faint)]">{s.rollNo} · {s.department}</div>
                  </td>
                  <td className="px-3 py-2.5 font-semibold">{formatRewardPercent(s.rewardPoints)}</td>
                  <td className="px-3 py-2.5 font-mono font-bold text-rose-600">
                    -{formatRewardPercent(s.deductions30d.total)}
                  </td>
                  <td className="px-3 py-2.5 font-mono">{s.deductions30d.attendance ? `-${s.deductions30d.attendance}` : "0"}</td>
                  <td className="px-3 py-2.5 font-mono">{s.deductions30d.worklog ? `-${s.deductions30d.worklog}` : "0"}</td>
                  <td className="px-3 py-2.5 font-mono">{s.deductions30d.leave ? `-${s.deductions30d.leave}` : "0"}</td>
                  <td className="px-3 py-2.5 font-mono">{s.deductions30d.activity ? `-${s.deductions30d.activity}` : "0"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Student 360° Cross-Module Deep Audit Modal */}
      <Modal
        open={Boolean(inspected)}
        onClose={() => setInspected(null)}
        title={inspected ? `${inspected.name} (${inspected.rollNo})` : "Student 360° Audit"}
        description={
          inspected
            ? `${inspected.department} · ${inspected.year} · ${inspected.domain}${inspected.scholarMode ? ` · ${inspected.scholarMode}` : ""}`
            : undefined
        }
        size="lg"
      >
        {inspected ? (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="rounded-xl border border-[var(--line-soft)] bg-[var(--surface-sunken)]/60 p-3">
                <div className="text-[11px] text-[var(--text-faint)]">Reward Score</div>
                <div className="mt-1 text-base font-bold text-[var(--text-strong)]">
                  {formatRewardPercent(inspected.rewardPoints)}
                </div>
                <div className="text-[11px] text-rose-600">
                  -{inspected.deductions30d.total}% deducted (30d)
                </div>
              </div>
              <div className="rounded-xl border border-[var(--line-soft)] bg-[var(--surface-sunken)]/60 p-3">
                <div className="text-[11px] text-[var(--text-faint)]">Check-In (30d)</div>
                <div className="mt-1 text-base font-bold text-[var(--text-strong)]">
                  {inspected.checkIn30d.daysIn} in · {inspected.checkIn30d.daysOut} out
                </div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  {inspected.extensions30d.overrides} checkout overrides
                </div>
              </div>
              <div className="rounded-xl border border-[var(--line-soft)] bg-[var(--surface-sunken)]/60 p-3">
                <div className="text-[11px] text-[var(--text-faint)]">Worklogs (30d)</div>
                <div className="mt-1 text-base font-bold text-[var(--text-strong)]">
                  {inspected.worklog.submitted30d} submitted
                </div>
                <div className="text-[11px] text-rose-600">
                  {inspected.worklog.consecutiveMissed}d streak missed · {inspected.worklog.flagged30d} flagged
                </div>
              </div>
              <div className="rounded-xl border border-[var(--line-soft)] bg-[var(--surface-sunken)]/60 p-3">
                <div className="text-[11px] text-[var(--text-faint)]">Activities & Tasks</div>
                <div className="mt-1 text-base font-bold text-[var(--text-strong)]">
                  {inspected.activities30d.attended}/{inspected.activities30d.assigned} activities
                </div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  {inspected.tasks.open} open tasks ({inspected.tasks.overdue} overdue)
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-xl border border-[var(--line-soft)] p-3 space-y-1.5">
                <div className="font-semibold text-[var(--text-strong)]">Leaves, Extensions & Portfolio (30d)</div>
                <div>Leaves: {inspected.leaves30d.count} total ({inspected.leaves30d.approved} approved, {inspected.leaves30d.odCount} On-Duty)</div>
                <div>Extensions: {inspected.extensions30d.extensions} total ({inspected.extensions30d.worklogExt} worklog, {inspected.extensions30d.checkoutExt} checkout)</div>
                <div>LinkedIn Posts: {inspected.linkedinPosts30d} · P-Skills Recorded: {inspected.pSkillCount}</div>
              </div>
              <div className="rounded-xl border border-[var(--line-soft)] p-3 space-y-1.5">
                <div className="font-semibold text-[var(--text-strong)]">Module Deduction Breakdown (30d)</div>
                <div>Check-In / Attendance: <span className="font-mono text-rose-600">-{inspected.deductions30d.attendance}%</span></div>
                <div>Worklogs: <span className="font-mono text-rose-600">-{inspected.deductions30d.worklog}%</span></div>
                <div>Leaves: <span className="font-mono text-rose-600">-{inspected.deductions30d.leave}%</span> · Activities: <span className="font-mono text-rose-600">-{inspected.deductions30d.activity}%</span></div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <Link href={`/console/people/${inspected.userId}`}>
                <Button size="sm" variant="primary">
                  Open Full Student Profile
                </Button>
              </Link>
            </div>
          </div>
        ) : null}
      </Modal>
    </Card>
  );
}
