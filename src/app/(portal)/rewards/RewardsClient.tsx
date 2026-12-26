"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";

import { PageHeader } from "@/components/shell/PageHeader";
import { Badge, type Tone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Modal } from "@/components/ui/Modal";
import { Icon, type IconName } from "@/components/ui/Icon";
import { GmailSectionSearch } from "@/components/ui/GmailSectionSearch";
import { Table, TableWrap, THead, TBody, TR, TH, TD } from "@/components/ui/Table";
import { useToast } from "@/components/ui/Toast";
import { formatRewardPercent, roundRewardScore } from "@/lib/constants";
import { formatDay, formatIstDateLabel, formatIstTimeLabel } from "@/lib/dates";
import type { StudentSheetRewardResult } from "@/lib/external-reward-sheet";
import type { RewardCategory } from "@/lib/rewards-engine";

type UserSummary = {
  user: {
    id: string;
    name: string;
    rollNo: string;
    department: string;
    year?: string | null;
    role?: string | null;
  };
  policy: {
    id: string;
    name: string;
    year?: string | null;
    isYearOverridden?: boolean;
    baseScore: number;
    maxScore: number;
    minScore: number;
    startDate?: string | null;
    endDate?: string | null;
    description: string;
    rules: Array<{
      id: string;
      code: string;
      name: string;
      category: string;
      type: string;
      points: number;
      gracePeriodDays?: number;
      isEnabled: boolean;
      description: string;
    }>;
  };
  score: number;
  maxScore: number;
  baseScore: number;
  minScore: number;
  percentage: number;
  tier: "OUTSTANDING" | "GOOD" | "SATISFACTORY" | "AT_RISK";
  tierLabel: string;
  breakdown: Record<
    RewardCategory,
    { additions: number; deductions: number; net: number; count: number }
  >;
  transactions: Array<{
    id: string;
    ruleCode: string;
    category: string;
    type: string;
    points: number;
    previousScore: number;
    newScore: number;
    reason: string;
    isManual: boolean;
    createdAt: Date | string;
    rule?: { name: string; code: string; category: string } | null;
    actor?: { id: string; name: string; role: string } | null;
  }>;
};

const CATEGORY_META: Record<
  RewardCategory,
  { label: string; shortLabel: string; icon: IconName; tone: Tone }
> = {
  CHECKIN: {
    label: "Check-In / Out",
    shortLabel: "Check-In",
    icon: "qr",
    tone: "red",
  },
  LINKEDIN: {
    label: "LinkedIn Target",
    shortLabel: "LinkedIn",
    icon: "linkedin",
    tone: "blue",
  },
  WORKLOG: {
    label: "Daily Worklog",
    shortLabel: "Worklog",
    icon: "clipboard",
    tone: "amber",
  },
  EXTENSION: {
    label: "Extension Used",
    shortLabel: "Extension",
    icon: "clock",
    tone: "red",
  },
  LEAVE: {
    label: "Excess Leave",
    shortLabel: "Leave",
    icon: "calendar",
    tone: "red",
  },
  TASK: {
    label: "Task Overdue",
    shortLabel: "Task",
    icon: "target",
    tone: "red",
  },
  MANUAL: {
    label: "Manual Adjust",
    shortLabel: "Manual",
    icon: "award",
    tone: "slate",
  },
};

export function RewardsClient({
  user,
  initialSummary,
}: {
  user: { id: string; name: string; rollNo: string; role?: string };
  initialSummary: UserSummary;
}) {
  const toast = useToast();
  const [summary, setSummary] = useState<UserSummary>(initialSummary);
  useEffect(() => {
    setSummary(initialSummary);
  }, [initialSummary]);
  const [selectedCategory, setSelectedCategory] = useState<string>("ALL");
  const [sheetReward, setSheetReward] = useState<StudentSheetRewardResult | null>(null);
  const [sheetLoading, setSheetLoading] = useState(true);

  useEffect(() => {
    let active = true;
    fetch("/api/rewards/sheet", { cache: "no-store" })
      .then((res) => res.json())
      .then((json) => {
        if (active && json?.ok && json.data) {
          setSheetReward(json.data as StudentSheetRewardResult);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setSheetLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);
  const [typeFilter, setTypeFilter] = useState<"ALL" | "DEDUCTIONS" | "MANUAL">("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [infoModalOpen, setInfoModalOpen] = useState(false);
  const [isRefreshing, startTransition] = useTransition();

  const handleRefresh = () => {
    startTransition(async () => {
      try {
        const res = await fetch("/api/rewards");
        const json = await res.json();
        if (json.ok) {
          setSummary(json.data);
          toast.success("Reward score updated");
        } else {
          toast.error(json.error || "Could not refresh reward score");
        }
      } catch {
        toast.error("Network error while refreshing reward score");
      }
    });
  };

  const filteredTransactions = summary.transactions.filter((tx) => {
    if (selectedCategory !== "ALL" && tx.category !== selectedCategory) return false;
    if (typeFilter === "DEDUCTIONS" && tx.points >= 0) return false;
    if (typeFilter === "MANUAL" && !tx.isManual) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchReason = tx.reason.toLowerCase().includes(q);
      const matchRule = (tx.rule?.name || tx.ruleCode).toLowerCase().includes(q);
      if (!matchReason && !matchRule) return false;
    }
    return true;
  });

  const totalDeducted = roundRewardScore(
    summary.transactions
      .filter((t) => t.points < 0)
      .reduce((sum, t) => sum + Math.abs(t.points), 0)
  );

  const getTierBadgeTone = (tier: string): Tone => {
    switch (tier) {
      case "OUTSTANDING":
        return "green";
      case "GOOD":
        return "blue";
      case "SATISFACTORY":
        return "amber";
      default:
        return "red";
    }
  };

  const windowLabel = summary.policy.startDate
    ? `${formatDay(summary.policy.startDate, "medium")} – ${
        summary.policy.endDate
          ? formatDay(summary.policy.endDate, "medium")
          : "Present"
      }`
    : "Current month";

  return (
    <div className="space-y-5 pb-12">
      <PageHeader
        title="Reward Points"
        description="Starts at 100% with deductions only for missed Check-In/Out, missed weekly LinkedIn targets, missed daily worklogs, or extension submissions. Scheduled holidays and approved leaves are exempt."
        actions={
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <Link href="/leaderboard" prefetch={false} className="flex-1 sm:flex-initial">
              <Button size="sm" variant="primary" icon="trophy" className="w-full justify-center rounded-full">
                Leaderboard
              </Button>
            </Link>
            <Button
              variant="secondary"
              size="sm"
              icon="info"
              onClick={() => setInfoModalOpen(true)}
              className="rounded-full"
            >
              Rules
            </Button>
            <Button
              variant="secondary"
              size="sm"
              icon="refresh"
              loading={isRefreshing}
              onClick={handleRefresh}
              className="rounded-full"
            >
              Refresh
            </Button>
          </div>
        }
      />

      {/* Google Workspace Hero Card */}
      <Card padded={false} thread className="overflow-hidden rounded-[20px]">
        <div className="flex flex-col gap-5 p-5 sm:p-6 md:flex-row md:items-center md:justify-between">
          <div className="space-y-2.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={getTierBadgeTone(summary.tier)} dot>
                {summary.tierLabel}
              </Badge>
              <Badge tone="slate">Baseline: {formatRewardPercent(summary.baseScore)}</Badge>
              <Badge tone="blue" icon="calendar">
                Window: {windowLabel}
              </Badge>
              {user.role === "STUDENT_ADMIN" ? (
                <Badge tone="green">Student + Admin</Badge>
              ) : null}
            </div>

            <div className="flex items-baseline gap-3">
              <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight text-[var(--text-strong)] tabular-nums">
                {formatRewardPercent(summary.score)}
              </h1>
              <span className="text-[14px] font-medium text-[var(--text-faint)] tabular-nums">
                of {formatRewardPercent(summary.baseScore)}
              </span>
            </div>

            <p className="max-w-xl text-[12.5px] text-[var(--text-muted)]">
              Approved Leaves (all leave types) and Scheduled Holidays never trigger missing Check-In / Worklog deductions. Personal, Sick &amp; Emergency leaves have a monthly free allowance before excess deductions apply.
            </p>
          </div>

          {/* Right Sheet Reward Points Card (Isolated from portal compliance engine) */}
          <div
            className="flex min-w-[250px] flex-col justify-center rounded-2xl border p-4"
            style={{
              background: "var(--surface-sunken)",
              borderColor: "var(--line-soft)",
            }}
          >
            <div className="flex items-center justify-between gap-2 text-[11.5px] font-semibold text-[var(--text-strong)]">
              <span>Reward Points {sheetReward?.tabName ? `(${sheetReward.tabName})` : ""}</span>
              {sheetReward?.sheetUrl ? (
                <a
                  href={sheetReward.sheetUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[11px] font-semibold text-[#1a73e8] hover:underline"
                >
                  Sheet
                </a>
              ) : null}
            </div>

            {sheetLoading ? (
              <div className="mt-2.5 text-[11.5px] text-[var(--text-faint)]">
                Fetching sheet points…
              </div>
            ) : sheetReward?.status === "OK" ? (
              <div className="mt-2.5 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-[var(--surface-raised)] border border-[var(--line-soft)] px-2 py-1.5">
                  <div className="text-[9.5px] font-semibold uppercase tracking-wide text-[var(--text-faint)]">
                    Cumulative
                  </div>
                  <div className="mt-0.5 text-[13.5px] font-bold text-[var(--text-strong)] tabular-nums">
                    {sheetReward.cumulativePoints}
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--surface-raised)] border border-[var(--line-soft)] px-2 py-1.5">
                  <div className="text-[9.5px] font-semibold uppercase tracking-wide text-[var(--text-faint)]">
                    Redeemed
                  </div>
                  <div className="mt-0.5 text-[13.5px] font-bold text-amber-600 tabular-nums">
                    {sheetReward.redeemedPoints}
                  </div>
                </div>
                <div className="rounded-xl bg-[var(--surface-raised)] border border-[var(--line-soft)] px-2 py-1.5">
                  <div className="text-[9.5px] font-semibold uppercase tracking-wide text-[var(--text-faint)]">
                    Balance
                  </div>
                  <div className="mt-0.5 text-[13.5px] font-bold text-emerald-600 tabular-nums">
                    {sheetReward.balancePoints}
                  </div>
                </div>
              </div>
            ) : (
              <div className="mt-2 text-[11.5px] text-[var(--text-muted)]">
                {sheetReward?.status === "AUTH_REQUIRED"
                  ? "Sheet requires @bitsathy.ac.in Google access — click Sheet above to view."
                  : sheetReward?.status === "NOT_FOUND"
                  ? `Roll No ${user.rollNo} not found in ${sheetReward.tabName} tab.`
                  : "Department sheet points unavailable."}
              </div>
            )}
          </div>
        </div>
      </Card>

      {/* Category Filter Strip */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-[14px] font-bold text-[var(--text-strong)]">
            Deduction &amp; Adjustment Breakdown
          </h2>
          {selectedCategory !== "ALL" ? (
            <button
              type="button"
              onClick={() => setSelectedCategory("ALL")}
              className="text-[12px] font-semibold text-[#1a73e8] hover:underline cursor-pointer"
            >
              Show all categories
            </button>
          ) : null}
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-7">
          {(
            ["CHECKIN", "LINKEDIN", "WORKLOG", "EXTENSION", "LEAVE", "TASK", "MANUAL"] as RewardCategory[]
          ).map((cat) => {
            const meta = CATEGORY_META[cat];
            const catData = summary.breakdown[cat] || {
              additions: 0,
              deductions: 0,
              net: 0,
              count: 0,
            };
            const isSelected = selectedCategory === cat;

            return (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(isSelected ? "ALL" : cat)}
                className={`flex flex-col justify-between rounded-2xl border p-3.5 text-left transition-all cursor-pointer ${
                  isSelected
                    ? "border-[#1a73e8] bg-[#1a73e8]/10 ring-2 ring-[#1a73e8]/25"
                    : "border-[var(--line-soft)] bg-[var(--surface-raised)] hover:bg-[var(--surface-sunken)]"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div
                    className={`flex h-8 w-8 items-center justify-center rounded-xl ${
                      isSelected
                        ? "bg-[#1a73e8] text-white"
                        : "bg-[var(--surface-sunken)] text-[var(--text-default)]"
                    }`}
                  >
                    <Icon name={meta.icon} className="h-4 w-4" />
                  </div>
                  <span
                    className={`text-[12px] font-bold tabular-nums ${
                      catData.net > 0
                        ? "text-emerald-600 dark:text-emerald-400"
                        : catData.net < 0
                        ? "text-rose-600 dark:text-rose-400"
                        : "text-[var(--text-faint)]"
                    }`}
                  >
                    {catData.net > 0
                      ? `+${formatRewardPercent(catData.net)}`
                      : catData.net < 0
                      ? formatRewardPercent(catData.net)
                      : "0%"}
                  </span>
                </div>

                <div className="mt-2.5">
                  <span className="block text-[12.5px] font-bold text-[var(--text-strong)]">
                    {meta.label}
                  </span>
                  <span className="mt-0.5 block text-[11px] text-[var(--text-faint)] tabular-nums">
                    {catData.count} {catData.count === 1 ? "event" : "events"}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Transaction Ledger */}
      <div className="surface rounded-[14px] p-4 sm:p-5 space-y-4 shadow-xs">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-[15px] font-bold text-[var(--text-strong)]">
              Reward Deduction Transactions
            </h3>
            <p className="text-[12px] text-[var(--text-faint)]">
              Every deduction and admin adjustment applied to your 100% score.
            </p>
          </div>

          <div
            className="inline-flex rounded-full border bg-[var(--surface-sunken)] p-0.5 text-[11.5px] self-start sm:self-auto"
            style={{ borderColor: "var(--line-soft)" }}
          >
            {(
              [
                { key: "ALL", label: "All" },
                { key: "DEDUCTIONS", label: "Deductions" },
                { key: "MANUAL", label: "Manual Adjust" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setTypeFilter(opt.key)}
                className={`rounded-full px-3 py-1 font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                  typeFilter === opt.key
                    ? "bg-[var(--surface-raised)] text-[var(--text-strong)] shadow-xs"
                    : "text-[var(--text-muted)] hover:text-[var(--text-strong)]"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <GmailSectionSearch
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          placeholder="Search transactions by rule or reason..."
          totalResults={filteredTransactions.length}
          hasActiveFilters={Boolean(searchQuery.trim() || selectedCategory !== "ALL")}
          onClearAll={() => {
            setSearchQuery("");
            setSelectedCategory("ALL");
          }}
        />

        {filteredTransactions.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--line-default)] bg-[var(--surface-sunken)]/40 py-10 px-4 text-center">
            <Icon name="check-circle" className="mx-auto h-7 w-7 text-emerald-500" />
            <p className="mt-2.5 text-[13.5px] font-bold text-[var(--text-strong)]">
              No deduction transactions match
            </p>
            <p className="mt-1 text-[12px] text-[var(--text-faint)]">
              Stay consistent with daily Check-In/Out, worklogs, and weekly LinkedIn targets to stay at 100%.
            </p>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block">
              <TableWrap>
                <Table>
                  <THead>
                    <TR>
                      <TH className="px-2.5">Date</TH>
                      <TH className="px-2.5">Time</TH>
                      <TH className="px-2.5">Category</TH>
                      <TH className="px-2.5">Reason</TH>
                      <TH className="px-2.5 text-right">Deducted</TH>
                      <TH className="px-2.5 text-right">Score Trail</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {filteredTransactions.map((tx) => {
                      const meta = CATEGORY_META[tx.category as RewardCategory] || CATEGORY_META.MANUAL;
                      const isNegative = tx.points < 0;

                      return (
                        <TR key={tx.id}>
                          <TD
                            className="px-2.5 text-[12px] font-medium text-[var(--text-strong)] whitespace-nowrap tabular-nums"
                            suppressHydrationWarning
                          >
                            {formatIstDateLabel(tx.createdAt)}
                          </TD>
                          <TD
                            className="px-2.5 text-[11.5px] text-[var(--text-muted)] whitespace-nowrap tabular-nums"
                            suppressHydrationWarning
                          >
                            {formatIstTimeLabel(tx.createdAt)}
                          </TD>
                          <TD className="px-2.5 whitespace-nowrap">
                            <Badge tone={meta.tone}>{meta.label}</Badge>
                          </TD>
                          <TD className="px-2.5 text-[12.5px] text-[var(--text-default)]">
                            {tx.reason}
                          </TD>
                          <TD className="px-2.5 text-right font-bold tabular-nums whitespace-nowrap">
                            <span
                              className={
                                isNegative
                                  ? "text-rose-600 dark:text-rose-400"
                                  : "text-emerald-600 dark:text-emerald-400"
                              }
                            >
                              {isNegative
                                ? formatRewardPercent(tx.points)
                                : `+${formatRewardPercent(tx.points)}`}
                            </span>
                          </TD>
                          <TD className="px-2.5 text-right text-[12px] text-[var(--text-faint)] tabular-nums whitespace-nowrap">
                            {formatRewardPercent(tx.previousScore)} →{" "}
                            <span className="font-bold text-[var(--text-strong)]">
                              {formatRewardPercent(tx.newScore)}
                            </span>
                          </TD>
                        </TR>
                      );
                    })}
                  </TBody>
                </Table>
              </TableWrap>
            </div>

            {/* Mobile Cards */}
            <div className="md:hidden space-y-2.5">
              {filteredTransactions.map((tx) => {
                const meta = CATEGORY_META[tx.category as RewardCategory] || CATEGORY_META.MANUAL;
                const isNegative = tx.points < 0;

                return (
                  <div
                    key={tx.id}
                    className="rounded-2xl border border-[var(--line-soft)] bg-[var(--surface-sunken)]/55 p-3.5 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <Badge tone={meta.tone}>{meta.shortLabel}</Badge>
                      <span
                        className={`text-[13px] font-bold tabular-nums ${
                          isNegative
                            ? "text-rose-600 dark:text-rose-400"
                            : "text-emerald-600 dark:text-emerald-400"
                        }`}
                      >
                        {isNegative
                          ? formatRewardPercent(tx.points)
                          : `+${formatRewardPercent(tx.points)}`}
                      </span>
                    </div>
                    <p className="text-[12.5px] font-medium text-[var(--text-strong)]">
                      {tx.reason}
                    </p>
                    <div className="flex items-center justify-between text-[11px] text-[var(--text-faint)] tabular-nums">
                      <span suppressHydrationWarning>
                        {formatIstDateLabel(tx.createdAt)} · {formatIstTimeLabel(tx.createdAt)}
                      </span>
                      <span>
                        {formatRewardPercent(tx.previousScore)} →{" "}
                        <strong className="text-[var(--text-strong)]">
                          {formatRewardPercent(tx.newScore)}
                        </strong>
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Active Rules Reference Modal */}
      <Modal
        open={infoModalOpen}
        onClose={() => setInfoModalOpen(false)}
        title="How Reward Points Are Calculated"
        description={`Baseline: ${formatRewardPercent(summary.baseScore)} · Window: ${windowLabel}`}
        size="md"
      >
        <div className="space-y-3 text-[12.5px]">
          {summary.policy.rules.map((r) => (
            <div
              key={r.id}
              className="rounded-xl border border-[var(--line-soft)] bg-[var(--surface-sunken)]/60 p-3 flex items-start justify-between gap-3"
            >
              <div className="min-w-0">
                <p className="font-bold text-[var(--text-strong)]">{r.name}</p>
                <p className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">
                  {r.description}
                </p>
                {r.code === "EXCESS_LEAVE_DEDUCTION" ? (
                  <p className="mt-1 text-[11px] font-semibold text-[#1a73e8]">
                    Monthly Free Allowance: {r.gracePeriodDays ?? 3} day{(r.gracePeriodDays ?? 3) === 1 ? "" : "s"}/month
                  </p>
                ) : null}
              </div>
              <Badge tone={r.isEnabled ? "red" : "slate"} className="shrink-0">
                {r.isEnabled ? `-${formatRewardPercent(r.points)}` : "Paused"}
              </Badge>
            </div>
          ))}
          <p className="text-[11.5px] text-[var(--text-faint)] pt-1">
            Scheduled holidays applicable to your account and all active approved Leave / On-Duty types exempt daily Check-In &amp; Worklog penalties{summary.policy.year ? ` (Configured for ${summary.policy.year})` : ""}.
          </p>
        </div>
      </Modal>
    </div>
  );
}
