"use client";

import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Field";
import { useToast } from "@/components/ui/Toast";

type DetailPayload = {
  user: {
    id: string;
    name: string;
    rollNo: string;
    email: string;
    year: string;
    domain: string;
    rewardPoints: number;
  };
  fromDate: string;
  weekStart: string;
  month: string;
  weekOptions: Array<{ weekStart: string; label: string }>;
  monthOptions: Array<{ month: string; label: string }>;
  linkedin: { weekCount: number; target: number };
  leaveAllowance: { used: number; limit: number; excess: number };
  extensions: { total: number; approved: number };
  checkIns: {
    logs: Array<{
      id: string;
      date: string;
      checkInAt: string | null;
      checkOutAt: string | null;
      totalMinutes: number | null;
      status: string;
    }>;
    missingCount: number;
    missingDates: string[];
  };
  worklogs: {
    missingCount: number;
    missingDates: string[];
  };
  transactions: Array<{
    id: string;
    category: string;
    type: string;
    points: number;
    previousScore: number;
    newScore: number;
    reason: string;
    isManual: boolean;
    createdAt: string;
  }>;
};

export function StudentRewardDetailCard({
  userId,
  initialData,
  onAdjusted,
}: {
  userId: string;
  initialData?: DetailPayload | null;
  onAdjusted?: () => void;
}) {
  const toast = useToast();
  const [data, setData] = useState<DetailPayload | null>(initialData ?? null);
  const [loading, setLoading] = useState(!initialData);
  const [adjType, setAdjType] = useState<"CREDIT" | "DEDUCT">("DEDUCT");
  const [adjPoints, setAdjPoints] = useState("0.15");
  const [adjReason, setAdjReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [selectedWeek, setSelectedWeek] = useState(initialData?.weekStart ?? "");
  const [selectedMonth, setSelectedMonth] = useState(initialData?.month ?? "");

  const load = async (wk = selectedWeek, mo = selectedMonth) => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ userId });
      if (wk) qs.set("weekStart", wk);
      if (mo) qs.set("month", mo);
      const res = await fetch(`/api/admin/rewards/student?${qs.toString()}`);
      const json = await res.json();
      if (json.ok) {
        setData(json.data);
        if (!wk && json.data.weekStart) setSelectedWeek(json.data.weekStart);
        if (!mo && json.data.month) setSelectedMonth(json.data.month);
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialData && initialData.user.id === userId) {
      return;
    }
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  const handleAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    const pts = Number(adjPoints);
    if (!Number.isFinite(pts) || pts <= 0) {
      toast.error("Enter a valid positive point amount");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/admin/rewards/adjust", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId,
          points: adjType === "DEDUCT" ? -Math.abs(pts) : Math.abs(pts),
          reason: adjReason.trim() || `Manual ${adjType.toLowerCase()} adjustment`,
        }),
      });
      const json = await res.json();
      if (!json.ok) {
        toast.error(json.error || "Adjustment failed");
      } else {
        toast.success("Reward points updated");
        setAdjReason("");
        await load(selectedWeek, selectedMonth);
        onAdjusted?.();
      }
    } catch {
      toast.error("Network error");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="py-8 text-center text-[13px] text-[var(--text-muted)]">
        Loading compliance summary…
      </div>
    );
  }
  if (!data) {
    return (
      <div className="py-6 text-center text-[13px] text-[var(--text-muted)]">
        Unable to load student compliance summary.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Identity Strip */}
      <div className="flex items-center justify-between gap-3 rounded-2xl bg-[var(--surface-sunken)] px-4 py-3">
        <div className="min-w-0">
          <p className="truncate text-[15px] font-semibold text-[var(--text-strong)]">
            {data.user.name}
          </p>
          <p className="truncate text-[12px] text-[var(--text-muted)]">
            {data.user.rollNo} · {data.user.year} · {data.user.domain}
          </p>
        </div>
        <Badge
          tone={
            data.user.rewardPoints >= 95
              ? "green"
              : data.user.rewardPoints >= 85
                ? "blue"
                : data.user.rewardPoints >= 70
                  ? "amber"
                  : "red"
          }
        >
          {Number(data.user.rewardPoints.toFixed(2))}%
        </Badge>
      </div>

      {/* Primary Period Cards (Google Material Surface) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="rounded-2xl border border-[var(--line-soft)] bg-[var(--surface-raised)] p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-faint)]">
              LinkedIn Week
            </span>
            <select
              value={selectedWeek || data.weekStart}
              onChange={(e) => {
                const v = e.target.value;
                setSelectedWeek(v);
                void load(v, selectedMonth);
              }}
              aria-label="Select LinkedIn week"
              className="h-7 max-w-[195px] rounded-full border border-[var(--line-default)] bg-[var(--surface-sunken)] px-2.5 text-[11px] font-medium text-[var(--text-default)] focus:outline-none"
            >
              {data.weekOptions.map((w) => (
                <option key={w.weekStart} value={w.weekStart}>
                  {w.label}
                </option>
              ))}
            </select>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-[22px] font-bold tracking-tight text-[var(--text-strong)] tabular-nums">
              {data.linkedin.weekCount} / {data.linkedin.target}
            </span>
            <span className="text-[11.5px] text-[var(--text-muted)]">
              posts verified
            </span>
          </div>
        </div>

        <div className="rounded-2xl border border-[var(--line-soft)] bg-[var(--surface-raised)] p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-faint)]">
              Free Leave (Mo)
            </span>
            <select
              value={selectedMonth || data.month}
              onChange={(e) => {
                const v = e.target.value;
                setSelectedMonth(v);
                void load(selectedWeek, v);
              }}
              aria-label="Select leave allowance month"
              className="h-7 max-w-[145px] rounded-full border border-[var(--line-default)] bg-[var(--surface-sunken)] px-2.5 text-[11px] font-medium text-[var(--text-default)] focus:outline-none"
            >
              {data.monthOptions.map((m) => (
                <option key={m.month} value={m.month}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-[22px] font-bold tracking-tight text-[var(--text-strong)] tabular-nums">
              {data.leaveAllowance.used} / {data.leaveAllowance.limit}
            </span>
            <span className="text-[11.5px] text-[var(--text-muted)]">
              {data.leaveAllowance.excess > 0 ? `${data.leaveAllowance.excess} excess` : "within limit"}
            </span>
          </div>
        </div>
      </div>

      {/* Unified Compact KPI Bar (Extensions · Check-In Missing · Worklog Missing) */}
      <div className="grid grid-cols-3 divide-x divide-[var(--line-soft)] rounded-2xl border border-[var(--line-soft)] bg-[var(--surface-raised)] py-2.5 text-center">
        <div className="px-2">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-faint)]">Extensions</p>
          <p className="mt-0.5 text-[16px] font-bold text-[var(--text-strong)] tabular-nums">
            {data.extensions.total}
            <span className="ml-1 text-[10.5px] font-normal text-[var(--text-muted)]">({data.extensions.approved})</span>
          </p>
        </div>
        <div className="px-2">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-faint)]">Missing In/Out</p>
          <p className="mt-0.5 text-[16px] font-bold text-[var(--text-strong)] tabular-nums">
            {data.checkIns.missingCount}
          </p>
        </div>
        <div className="px-2">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-faint)]">Missing Logs</p>
          <p className="mt-0.5 text-[16px] font-bold text-[var(--text-strong)] tabular-nums">
            {data.worklogs.missingCount}
          </p>
        </div>
      </div>

      {/* Missing Dates Pill Badges (from Calculate From Date) */}
      <div className="rounded-2xl border border-[var(--line-soft)] bg-[var(--surface-raised)] p-3.5 space-y-3 text-[12px]">
        <div>
          <p className="text-[11px] font-semibold text-[var(--text-muted)] mb-1.5">
            Missing Check-In / Out Dates (since {data.fromDate})
          </p>
          {data.checkIns.missingDates.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {data.checkIns.missingDates.map((d) => (
                <Badge key={d} tone="red">{d}</Badge>
              ))}
            </div>
          ) : (
            <p className="text-[var(--text-faint)]">All days checked in & out</p>
          )}
        </div>
        <div className="border-t border-[var(--line-soft)] pt-2.5">
          <p className="text-[11px] font-semibold text-[var(--text-muted)] mb-1.5">
            Missing Worklog Dates (since {data.fromDate})
          </p>
          {data.worklogs.missingDates.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {data.worklogs.missingDates.map((d) => (
                <Badge key={d} tone="amber">{d}</Badge>
              ))}
            </div>
          ) : (
            <p className="text-[var(--text-faint)]">No missed worklogs</p>
          )}
        </div>
      </div>

      {/* Compact Manual Adjustment */}
      <form
        onSubmit={handleAdjust}
        className="rounded-2xl border border-[var(--line-soft)] bg-[var(--surface-sunken)] p-3.5 space-y-2.5"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-[12px] font-semibold text-[var(--text-strong)]">Manual Adjustment</span>
          <div className="inline-flex rounded-full border border-[var(--line-default)] bg-[var(--surface-raised)] p-0.5 text-[11px] font-medium">
            <button
              type="button"
              onClick={() => setAdjType("DEDUCT")}
              className={`rounded-full px-2.5 py-0.5 transition-colors ${adjType === "DEDUCT" ? "bg-rose-600 text-white" : "text-[var(--text-muted)]"}`}
            >
              Deduct (-)
            </button>
            <button
              type="button"
              onClick={() => setAdjType("CREDIT")}
              className={`rounded-full px-2.5 py-0.5 transition-colors ${adjType === "CREDIT" ? "bg-emerald-600 text-white" : "text-[var(--text-muted)]"}`}
            >
              Credit (+)
            </button>
          </div>
        </div>
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="w-full sm:w-24 shrink-0">
            <Input
              type="number"
              step="any"
              min="0.01"
              value={adjPoints}
              onChange={(e) => setAdjPoints(e.target.value)}
              placeholder="0.15"
            />
          </div>
          <div className="flex-1 min-w-0">
            <Input
              value={adjReason}
              onChange={(e) => setAdjReason(e.target.value)}
              placeholder="Reason (optional)"
            />
          </div>
          <Button type="submit" size="sm" loading={submitting} className="rounded-full shrink-0">
            Apply
          </Button>
        </div>
      </form>

      {/* Clean Transaction Feed */}
      <div className="rounded-2xl border border-[var(--line-soft)] bg-[var(--surface-raised)] overflow-hidden">
        <div className="border-b border-[var(--line-soft)] px-4 py-2.5 text-[12px] font-semibold text-[var(--text-strong)]">
          Transaction History ({data.transactions.length})
        </div>
        <div className="max-h-52 overflow-y-auto divide-y divide-[var(--line-soft)] text-[12px]">
          {data.transactions.length === 0 ? (
            <p className="px-4 py-5 text-center text-[var(--text-muted)]">
              No reward transactions recorded yet.
            </p>
          ) : (
            data.transactions.map((tx) => (
              <div key={tx.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                <div className="min-w-0">
                  <p className="truncate font-medium text-[var(--text-strong)]">{tx.reason}</p>
                  <p className="text-[11px] text-[var(--text-faint)]">
                    {tx.category} · {new Date(tx.createdAt).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}
                  </p>
                </div>
                <span className={tx.points < 0 ? "font-semibold text-rose-500 shrink-0 tabular-nums" : "font-semibold text-emerald-500 shrink-0 tabular-nums"}>
                  {tx.points > 0 ? `+${tx.points}` : tx.points}%
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
