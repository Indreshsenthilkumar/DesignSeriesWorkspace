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
  onAdjusted,
}: {
  userId: string;
  onAdjusted?: () => void;
}) {
  const toast = useToast();
  const [data, setData] = useState<DetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [adjType, setAdjType] = useState<"CREDIT" | "DEDUCT">("DEDUCT");
  const [adjPoints, setAdjPoints] = useState("0.15");
  const [adjReason, setAdjReason] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/admin/rewards/student?userId=${encodeURIComponent(userId)}`);
      const json = await res.json();
      if (json.ok) setData(json.data);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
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
        await load();
        onAdjusted?.();
      }
    } catch {
      toast.error("Network error");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="py-8 text-center text-[13px] text-[var(--text-muted)]">
        Loading student compliance & reward breakdown…
      </div>
    );
  }
  if (!data) {
    return (
      <div className="py-6 text-center text-[13px] text-[var(--text-muted)]">
        Unable to load student reward breakdown.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header summary */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--line-soft)] bg-[var(--surface-sunken)] p-3.5">
        <div>
          <p className="text-[14px] font-semibold text-[var(--text-strong)]">
            {data.user.name} <span className="text-[12px] font-normal text-[var(--text-muted)]">({data.user.rollNo})</span>
          </p>
          <p className="text-[12px] text-[var(--text-muted)]">
            {data.user.year} · {data.user.domain}
          </p>
        </div>
        <Badge tone={data.user.rewardPoints >= 95 ? "green" : data.user.rewardPoints >= 85 ? "amber" : "red"}>
          Score: {Number(data.user.rewardPoints.toFixed(2))}%
        </Badge>
      </div>

      {/* 5-card compliance grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
        <div className="rounded-xl border border-[var(--line-soft)] bg-[var(--surface-elevated)] p-3">
          <p className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-faint)]">LinkedIn Week</p>
          <p className="mt-1 text-[16px] font-bold text-[var(--text-strong)]">
            {data.linkedin.weekCount} / {data.linkedin.target}
          </p>
        </div>
        <div className="rounded-xl border border-[var(--line-soft)] bg-[var(--surface-elevated)] p-3">
          <p className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-faint)]">Free Leave (Mo)</p>
          <p className="mt-1 text-[16px] font-bold text-[var(--text-strong)]">
            {data.leaveAllowance.used} / {data.leaveAllowance.limit}
          </p>
        </div>
        <div className="rounded-xl border border-[var(--line-soft)] bg-[var(--surface-elevated)] p-3">
          <p className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-faint)]">Extensions</p>
          <p className="mt-1 text-[16px] font-bold text-[var(--text-strong)]">
            {data.extensions.total} <span className="text-[11px] font-normal text-[var(--text-muted)]">({data.extensions.approved} appr)</span>
          </p>
        </div>
        <div className="rounded-xl border border-[var(--line-soft)] bg-[var(--surface-elevated)] p-3">
          <p className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-faint)]">Check-In Missing</p>
          <p className="mt-1 text-[16px] font-bold text-[var(--text-strong)]">{data.checkIns.missingCount}</p>
        </div>
        <div className="rounded-xl border border-[var(--line-soft)] bg-[var(--surface-elevated)] p-3">
          <p className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-faint)]">Worklog Missing</p>
          <p className="mt-1 text-[16px] font-bold text-[var(--text-strong)]">{data.worklogs.missingCount}</p>
        </div>
      </div>

      {/* Missing dates details */}
      {(data.checkIns.missingDates.length > 0 || data.worklogs.missingDates.length > 0) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[12px]">
          <div className="rounded-xl border border-[var(--line-soft)] bg-[var(--surface-sunken)] p-3">
            <p className="font-semibold text-[var(--text-strong)] mb-1">Missing Check-In / Out Dates (30d)</p>
            <p className="text-[var(--text-muted)] leading-relaxed">
              {data.checkIns.missingDates.length > 0 ? data.checkIns.missingDates.join(", ") : "None"}
            </p>
          </div>
          <div className="rounded-xl border border-[var(--line-soft)] bg-[var(--surface-sunken)] p-3">
            <p className="font-semibold text-[var(--text-strong)] mb-1">Missing Worklog Dates (30d)</p>
            <p className="text-[var(--text-muted)] leading-relaxed">
              {data.worklogs.missingDates.length > 0 ? data.worklogs.missingDates.join(", ") : "None"}
            </p>
          </div>
        </div>
      )}

      {/* Manual Adjustment */}
      <form onSubmit={handleAdjust} className="rounded-xl border border-[var(--line-soft)] bg-[var(--surface-sunken)] p-3 space-y-2.5">
        <p className="text-[12px] font-semibold text-[var(--text-strong)]">Manual Adjustment</p>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
          <select
            value={adjType}
            onChange={(e) => setAdjType(e.target.value as "CREDIT" | "DEDUCT")}
            className="h-9 rounded-[8px] border border-[var(--line-default)] bg-[var(--surface-elevated)] px-2.5 text-[12.5px]"
          >
            <option value="DEDUCT">Deduct (-)</option>
            <option value="CREDIT">Credit (+)</option>
          </select>
          <Input
            type="number"
            step="0.05"
            min="0.01"
            value={adjPoints}
            onChange={(e) => setAdjPoints(e.target.value)}
            placeholder="Points"
          />
          <Input
            value={adjReason}
            onChange={(e) => setAdjReason(e.target.value)}
            placeholder="Reason (optional)"
          />
          <Button type="submit" size="sm" loading={submitting}>
            Apply
          </Button>
        </div>
      </form>

      {/* Transaction History */}
      <div className="rounded-xl border border-[var(--line-soft)] overflow-hidden">
        <div className="bg-[var(--surface-sunken)] px-3 py-2 text-[12px] font-semibold text-[var(--text-strong)]">
          Transaction History ({data.transactions.length})
        </div>
        <div className="max-h-56 overflow-y-auto divide-y divide-[var(--line-soft)] text-[12px]">
          {data.transactions.length === 0 ? (
            <p className="p-3 text-center text-[var(--text-muted)]">No reward transactions recorded yet.</p>
          ) : (
            data.transactions.map((tx) => (
              <div key={tx.id} className="flex items-center justify-between gap-2 px-3 py-2">
                <div className="min-w-0">
                  <p className="font-medium text-[var(--text-strong)] truncate">{tx.reason}</p>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    {tx.category} · {new Date(tx.createdAt).toLocaleDateString("en-IN")}
                  </p>
                </div>
                <span className={tx.points < 0 ? "font-semibold text-red-600 shrink-0" : "font-semibold text-emerald-600 shrink-0"}>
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
