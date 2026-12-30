"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";

import { PageHeader } from "@/components/shell/PageHeader";
import { Avatar } from "@/components/ui/Avatar";
import { Badge, type Tone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Field";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { ProgressRing } from "@/components/ui/Progress";
import { Table, TableWrap, TBody, TD, TH, THead, TR } from "@/components/ui/Table";
import { useToast } from "@/components/ui/Toast";
import { formatRewardPercent, roundRewardScore } from "@/lib/constants";
import { formatDay, formatIstDateLabel, formatIstTimeLabel } from "@/lib/dates";
import type { RewardCategory } from "@/lib/rewards-engine";
import { cn, shortYear } from "@/lib/utils";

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

type LeaderboardPayload = {
  batchLabel: string;
  rank: { position: number; total: number } | null;
  rows: Array<{
    id: string;
    name: string;
    rollNo: string;
    domain: string;
    year: string;
    rewardPoints: number;
  }>;
};

const CATEGORY_META: Record<
  RewardCategory,
  { label: string; shortLabel: string; icon: IconName; tone: Tone }
> = {
  CHECKIN: { label: "Check-In / Out", shortLabel: "Check-In", icon: "qr", tone: "red" },
  LINKEDIN: { label: "LinkedIn", shortLabel: "LinkedIn", icon: "linkedin", tone: "blue" },
  WORKLOG: { label: "Worklog", shortLabel: "Worklog", icon: "clipboard", tone: "amber" },
  EXTENSION: { label: "Extension", shortLabel: "Extension", icon: "clock", tone: "red" },
  LEAVE: { label: "Excess Leave", shortLabel: "Leave", icon: "calendar", tone: "red" },
  TASK: { label: "Task", shortLabel: "Task", icon: "target", tone: "red" },
  MANUAL: { label: "Manual", shortLabel: "Manual", icon: "award", tone: "slate" },
};

const CATEGORIES: RewardCategory[] = [
  "CHECKIN",
  "WORKLOG",
  "LINKEDIN",
  "EXTENSION",
  "LEAVE",
  "TASK",
  "MANUAL",
];

export function RewardsClient({
  user,
  initialSummary,
  openLeaderboardInitially = false,
}: {
  user: { id: string; name: string; rollNo: string; role?: string };
  initialSummary: UserSummary;
  openLeaderboardInitially?: boolean;
}) {
  const toast = useToast();
  const [summary, setSummary] = useState<UserSummary>(initialSummary);
  useEffect(() => {
    setSummary(initialSummary);
  }, [initialSummary]);

  const [selectedCategory, setSelectedCategory] = useState<string>("ALL");
  const [typeFilter, setTypeFilter] = useState<"ALL" | "DEDUCTIONS" | "MANUAL">("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [showAllTx, setShowAllTx] = useState(false);
  const [infoModalOpen, setInfoModalOpen] = useState(false);

  const [leaderboardOpen, setLeaderboardOpen] = useState(openLeaderboardInitially);
  const [leaderboardData, setLeaderboardData] = useState<LeaderboardPayload | null>(null);
  const [loadingLeaderboard, setLoadingLeaderboard] = useState(false);
  const [leaderboardQuery, setLeaderboardQuery] = useState("");

  const [isRefreshing, startTransition] = useTransition();
  const lastSyncRef = useRef<number>(0);

  // Keep reward score, rules, and transactions live when switching back from admin edits
  useEffect(() => {
    const syncOnFocus = async () => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - lastSyncRef.current < 60_000) return;
      lastSyncRef.current = now;
      try {
        const res = await fetch("/api/rewards", { cache: "no-store" });
        const json = await res.json();
        if (json.ok && json.data) {
          setSummary(json.data);
        }
      } catch {
        /* ignore background refresh errors */
      }
    };
    window.addEventListener("focus", syncOnFocus);
    return () => window.removeEventListener("focus", syncOnFocus);
  }, []);

  const loadLeaderboard = useCallback(
    async (force = false) => {
      if (leaderboardData && !force) return;
      setLoadingLeaderboard(true);
      try {
        const res = await fetch("/api/rewards/leaderboard", { cache: "no-store" });
        const json = await res.json();
        if (json.ok && json.data) {
          setLeaderboardData(json.data);
        } else if (force) {
          toast.error("Could not load leaderboard", json.error || "Please try again.");
        }
      } catch {
        if (force) {
          toast.error("Network error", "Could not load cohort leaderboard.");
        }
      } finally {
        setLoadingLeaderboard(false);
      }
    },
    [leaderboardData, toast]
  );

  // Only fetch leaderboard on mount if deep-linked directly (?leaderboard=1)
  useEffect(() => {
    if (openLeaderboardInitially) {
      void loadLeaderboard(false);
    }
  }, [openLeaderboardInitially, loadLeaderboard]);

  const openLeaderboardModal = () => {
    setLeaderboardOpen(true);
    void loadLeaderboard(false);
  };

  const handleRefresh = () => {
    startTransition(async () => {
      try {
        const res = await fetch("/api/rewards", { cache: "no-store" });
        const json = await res.json();
        if (json.ok) {
          setSummary(json.data);
          void loadLeaderboard(true);
          toast.success("Reward score updated");
        } else {
          toast.error(json.error || "Could not refresh reward score");
        }
      } catch {
        toast.error("Network error while refreshing reward score");
      }
    });
  };

  const filteredTransactions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return summary.transactions.filter((tx) => {
      if (selectedCategory !== "ALL" && tx.category !== selectedCategory) return false;
      if (typeFilter === "DEDUCTIONS" && tx.points >= 0) return false;
      if (typeFilter === "MANUAL" && !tx.isManual) return false;
      if (q) {
        const matchReason = tx.reason.toLowerCase().includes(q);
        const matchRule = (tx.rule?.name || tx.ruleCode).toLowerCase().includes(q);
        if (!matchReason && !matchRule) return false;
      }
      return true;
    });
  }, [summary.transactions, selectedCategory, typeFilter, searchQuery]);

  const filteredLeaderboardRows = useMemo(() => {
    if (!leaderboardData) return [];
    const q = leaderboardQuery.trim().toLowerCase();
    if (!q) return leaderboardData.rows;
    return leaderboardData.rows.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.rollNo.toLowerCase().includes(q) ||
        r.domain.toLowerCase().includes(q)
    );
  }, [leaderboardData, leaderboardQuery]);

  const totalDeducted = roundRewardScore(
    summary.transactions
      .filter((t) => t.points < 0)
      .reduce((sum, t) => sum + Math.abs(t.points), 0)
  );

  const totalAdded = roundRewardScore(
    summary.transactions
      .filter((t) => t.points > 0)
      .reduce((sum, t) => sum + t.points, 0)
  );

  const hasActiveFilters =
    selectedCategory !== "ALL" || typeFilter !== "ALL" || Boolean(searchQuery.trim());

  const resetFilters = () => {
    setSelectedCategory("ALL");
    setTypeFilter("ALL");
    setSearchQuery("");
  };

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

  const scoreTone: "green" | "amber" | "red" =
    summary.score >= 85 ? "green" : summary.score >= 70 ? "amber" : "red";

  const windowLabel = summary.policy.startDate
    ? `${formatDay(summary.policy.startDate, "medium")} – ${
        summary.policy.endDate ? formatDay(summary.policy.endDate, "medium") : "Present"
      }`
    : "Current month";

  const podium = leaderboardData?.rows.slice(0, 3) ?? [];

  return (
    <div className="space-y-4 sm:space-y-5 pb-12">
      <PageHeader
        title="Reward Points"
        description="Starts at 100% — approved leaves and scheduled holidays are exempt."
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              icon="info"
              onClick={() => setInfoModalOpen(true)}
            >
              Rules
            </Button>
            <Button
              variant="secondary"
              size="sm"
              icon="refresh"
              loading={isRefreshing}
              onClick={handleRefresh}
            >
              Refresh
            </Button>
          </div>
        }
      />

      {/* Top Hero Row: Standing Score Card + Cohort Leaderboard Trigger */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <Card padded={false} thread className="overflow-hidden lg:col-span-8 animate-rise">
          <div className="flex flex-col gap-5 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
            <div className="flex items-center gap-4 sm:gap-5 min-w-0">
              <div className="shrink-0">
                <ProgressRing
                  value={summary.percentage}
                  size={96}
                  thickness={8}
                  tone={scoreTone}
                  sublabel="standing"
                />
              </div>

              <div className="min-w-0 space-y-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge tone={getTierBadgeTone(summary.tier)} dot>
                    {summary.tierLabel}
                  </Badge>
                  <Badge tone="blue" icon="calendar">
                    {windowLabel}
                  </Badge>
                </div>

                <div className="flex items-baseline gap-2">
                  <span
                    className="text-3xl sm:text-4xl font-extrabold tracking-tight tabular-nums"
                    style={{ color: "var(--text-strong)" }}
                  >
                    {formatRewardPercent(summary.score)}
                  </span>
                  <span
                    className="text-[12.5px] font-medium tabular-nums"
                    style={{ color: "var(--text-faint)" }}
                  >
                    of {formatRewardPercent(summary.baseScore)} baseline
                  </span>
                </div>
              </div>
            </div>

            {/* Compact 3-Metric Strip */}
            <div className="grid grid-cols-3 gap-2 sm:w-[270px] shrink-0">
              <div className="inset-panel px-3 py-2.5 text-center">
                <p
                  className="text-[10px] font-bold uppercase tracking-wider"
                  style={{ color: "var(--text-faint)" }}
                >
                  Deducted
                </p>
                <p
                  className="mt-0.5 text-[14px] font-bold tabular-nums"
                  style={{
                    color: totalDeducted > 0 ? "var(--color-brand-red)" : "var(--text-strong)",
                  }}
                >
                  {totalDeducted > 0 ? `-${formatRewardPercent(totalDeducted)}` : "0%"}
                </p>
              </div>

              <div className="inset-panel px-3 py-2.5 text-center">
                <p
                  className="text-[10px] font-bold uppercase tracking-wider"
                  style={{ color: "var(--text-faint)" }}
                >
                  Bonus
                </p>
                <p
                  className="mt-0.5 text-[14px] font-bold tabular-nums"
                  style={{
                    color: totalAdded > 0 ? "var(--color-brand-green)" : "var(--text-strong)",
                  }}
                >
                  {totalAdded > 0 ? `+${formatRewardPercent(totalAdded)}` : "0%"}
                </p>
              </div>

              <div className="inset-panel px-3 py-2.5 text-center">
                <p
                  className="text-[10px] font-bold uppercase tracking-wider"
                  style={{ color: "var(--text-faint)" }}
                >
                  Events
                </p>
                <p
                  className="mt-0.5 text-[14px] font-bold tabular-nums"
                  style={{ color: "var(--text-strong)" }}
                >
                  {summary.transactions.length}
                </p>
              </div>
            </div>
          </div>
        </Card>

        {/* Cohort Leaderboard Card */}
        <button
          type="button"
          onClick={openLeaderboardModal}
          data-accent="amber"
          className="group lg:col-span-4 flex flex-col justify-between rounded-[16px] border p-5 text-left transition-all hover:border-[var(--color-brand-blue)] cursor-pointer animate-rise"
          style={{
            background: "var(--surface-raised)",
            borderColor: "var(--line-default)",
          }}
        >
          <div className="flex items-start justify-between gap-3">
            <span
              className="grid h-10 w-10 place-items-center rounded-[12px]"
              style={{ background: "var(--tone-soft)", color: "var(--tone)" }}
            >
              <Icon name="trophy" className="h-5 w-5" />
            </span>
            <span
              className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors"
              style={{
                background: "var(--accent-soft)",
                color: "var(--accent)",
              }}
            >
              View Rankings
              <Icon name="arrow-up-right" className="h-3 w-3 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
            </span>
          </div>

          <div className="mt-4">
            <p className="text-[15px] font-bold" style={{ color: "var(--text-strong)" }}>
              Cohort Leaderboard
            </p>
            <p className="mt-1 text-[12.5px]" style={{ color: "var(--text-muted)" }}>
              {leaderboardData?.rank ? (
                <>
                  Rank{" "}
                  <span className="font-bold tabular-nums" style={{ color: "var(--text-strong)" }}>
                    #{leaderboardData.rank.position}
                  </span>{" "}
                  of {leaderboardData.rank.total} · {leaderboardData.batchLabel}
                </>
              ) : loadingLeaderboard ? (
                "Loading batch standings..."
              ) : (
                "Tap to view batch rankings & top performers"
              )}
            </p>
          </div>
        </button>
      </div>

      {/* Category Filter Strip — Horizontally scrollable on mobile, wraps cleanly on desktop */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0">
        <button
          type="button"
          onClick={() => setSelectedCategory("ALL")}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-[12px] font-semibold transition-colors cursor-pointer"
          style={{
            borderColor: selectedCategory === "ALL" ? "var(--accent)" : "var(--line-default)",
            background: selectedCategory === "ALL" ? "var(--accent)" : "var(--surface-raised)",
            color: selectedCategory === "ALL" ? "#fff" : "var(--text-muted)",
          }}
        >
          All ({summary.transactions.length})
        </button>

        {CATEGORIES.map((cat) => {
          const meta = CATEGORY_META[cat];
          const catData = summary.breakdown[cat] || { additions: 0, deductions: 0, net: 0, count: 0 };
          const isSelected = selectedCategory === cat;
          return (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(isSelected ? "ALL" : cat)}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[12px] font-medium transition-colors cursor-pointer"
              style={{
                borderColor: isSelected ? "var(--accent)" : "var(--line-default)",
                background: isSelected ? "var(--accent-soft)" : "var(--surface-raised)",
                color: isSelected ? "var(--accent)" : "var(--text-muted)",
              }}
            >
              <Icon name={meta.icon} className="h-3.5 w-3.5 shrink-0" />
              <span>{meta.shortLabel}</span>
              {catData.net !== 0 ? (
                <span
                  className="tabular-nums font-bold"
                  style={{
                    color:
                      catData.net < 0 ? "var(--color-brand-red)" : "var(--color-brand-green)",
                  }}
                >
                  {catData.net > 0
                    ? `+${formatRewardPercent(catData.net)}`
                    : formatRewardPercent(catData.net)}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {/* Transaction History */}
      <Card className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2 className="text-[15px] font-bold" style={{ color: "var(--text-strong)" }}>
                Activity Ledger
              </h2>
              <Badge tone="slate">{filteredTransactions.length}</Badge>
            </div>
            {hasActiveFilters ? (
              <button
                type="button"
                onClick={resetFilters}
                className="text-[12px] font-semibold hover:underline sm:hidden cursor-pointer"
                style={{ color: "var(--color-brand-blue)" }}
              >
                Reset
              </button>
            ) : null}
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div
              className="inline-flex self-start rounded-full border p-0.5 text-[11.5px]"
              style={{
                borderColor: "var(--line-soft)",
                background: "var(--surface-sunken)",
              }}
            >
              {(
                [
                  { key: "ALL", label: "All" },
                  { key: "DEDUCTIONS", label: "Deductions" },
                  { key: "MANUAL", label: "Manual" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setTypeFilter(opt.key)}
                  className="rounded-full px-3 py-1 font-semibold transition-colors cursor-pointer whitespace-nowrap"
                  style={{
                    background:
                      typeFilter === opt.key ? "var(--surface-raised)" : "transparent",
                    color:
                      typeFilter === opt.key ? "var(--text-strong)" : "var(--text-muted)",
                    boxShadow: typeFilter === opt.key ? "0 1px 2px rgba(0,0,0,0.06)" : "none",
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="w-full sm:w-64">
              <Input
                icon="search"
                placeholder="Search reason or rule..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Search reward transactions"
              />
            </div>

            {hasActiveFilters ? (
              <button
                type="button"
                onClick={resetFilters}
                className="hidden sm:inline-block text-[12px] font-semibold hover:underline whitespace-nowrap cursor-pointer"
                style={{ color: "var(--color-brand-blue)" }}
              >
                Reset
              </button>
            ) : null}
          </div>
        </div>

        {filteredTransactions.length === 0 ? (
          <div
            className="rounded-2xl border border-dashed py-10 px-4 text-center"
            style={{
              borderColor: "var(--line-default)",
              background: "var(--surface-inset)",
            }}
          >
            <Icon
              name="check-circle"
              className="mx-auto h-7 w-7"
              style={{ color: "var(--color-brand-green)" }}
            />
            <p className="mt-2 text-[13.5px] font-bold" style={{ color: "var(--text-strong)" }}>
              {hasActiveFilters ? "No matching transactions" : "Clean record — no deductions yet"}
            </p>
            <p className="mt-1 text-[12px]" style={{ color: "var(--text-faint)" }}>
              {hasActiveFilters
                ? "Try clearing your category or search filters."
                : "Keep up your attendance, worklogs, and weekly targets to stay at 100%."}
            </p>
            {hasActiveFilters ? (
              <div className="mt-3">
                <Button size="sm" variant="ghost" onClick={resetFilters}>
                  Clear filters
                </Button>
              </div>
            ) : null}
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block">
              <TableWrap>
                <Table>
                  <THead>
                    <TR>
                      <TH className="px-3">Date &amp; Time</TH>
                      <TH className="px-3">Category</TH>
                      <TH className="px-3">Reason</TH>
                      <TH className="px-3 text-right">Points</TH>
                      <TH className="px-3 text-right">Balance Trail</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {(showAllTx ? filteredTransactions : filteredTransactions.slice(0, 15)).map(
                      (tx) => {
                        const meta =
                          CATEGORY_META[tx.category as RewardCategory] || CATEGORY_META.MANUAL;
                        const isNegative = tx.points < 0;

                        return (
                          <TR key={tx.id}>
                            <TD
                              className="px-3 text-[12px] whitespace-nowrap tabular-nums"
                              style={{ color: "var(--text-muted)" }}
                              suppressHydrationWarning
                            >
                              <span className="font-semibold" style={{ color: "var(--text-strong)" }}>
                                {formatIstDateLabel(tx.createdAt)}
                              </span>{" "}
                              · {formatIstTimeLabel(tx.createdAt)}
                            </TD>
                            <TD className="px-3 whitespace-nowrap">
                              <div className="flex items-center gap-1.5">
                                <Badge tone={meta.tone}>{meta.shortLabel}</Badge>
                                {tx.isManual ? <Badge tone="slate">Manual</Badge> : null}
                              </div>
                            </TD>
                            <TD className="px-3 text-[12.5px]" style={{ color: "var(--text-default)" }}>
                              {tx.reason}
                            </TD>
                            <TD className="px-3 text-right font-bold tabular-nums whitespace-nowrap">
                              <span
                                style={{
                                  color: isNegative
                                    ? "var(--color-brand-red)"
                                    : "var(--color-brand-green)",
                                }}
                              >
                                {isNegative
                                  ? formatRewardPercent(tx.points)
                                  : `+${formatRewardPercent(tx.points)}`}
                              </span>
                            </TD>
                            <TD
                              className="px-3 text-right text-[12px] tabular-nums whitespace-nowrap"
                              style={{ color: "var(--text-faint)" }}
                            >
                              {formatRewardPercent(tx.previousScore)} →{" "}
                              <span className="font-bold" style={{ color: "var(--text-strong)" }}>
                                {formatRewardPercent(tx.newScore)}
                              </span>
                            </TD>
                          </TR>
                        );
                      }
                    )}
                  </TBody>
                </Table>
              </TableWrap>
            </div>

            {/* Mobile Card List */}
            <div className="md:hidden space-y-2.5">
              {(showAllTx ? filteredTransactions : filteredTransactions.slice(0, 15)).map((tx) => {
                const meta = CATEGORY_META[tx.category as RewardCategory] || CATEGORY_META.MANUAL;
                const isNegative = tx.points < 0;

                return (
                  <div
                    key={tx.id}
                    className="rounded-2xl border p-3.5 space-y-2"
                    style={{
                      borderColor: "var(--line-soft)",
                      background: "var(--surface-inset)",
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Badge tone={meta.tone}>{meta.shortLabel}</Badge>
                        {tx.isManual ? <Badge tone="slate">Manual</Badge> : null}
                      </div>
                      <span
                        className="text-[13px] font-bold tabular-nums shrink-0"
                        style={{
                          color: isNegative
                            ? "var(--color-brand-red)"
                            : "var(--color-brand-green)",
                        }}
                      >
                        {isNegative
                          ? formatRewardPercent(tx.points)
                          : `+${formatRewardPercent(tx.points)}`}
                      </span>
                    </div>

                    <p
                      className="text-[13px] font-medium leading-snug"
                      style={{ color: "var(--text-strong)" }}
                    >
                      {tx.reason}
                    </p>

                    <div
                      className="flex items-center justify-between text-[11px] tabular-nums pt-0.5"
                      style={{ color: "var(--text-faint)" }}
                    >
                      <span suppressHydrationWarning>
                        {formatIstDateLabel(tx.createdAt)} · {formatIstTimeLabel(tx.createdAt)}
                      </span>
                      <span>
                        {formatRewardPercent(tx.previousScore)} →{" "}
                        <strong style={{ color: "var(--text-strong)" }}>
                          {formatRewardPercent(tx.newScore)}
                        </strong>
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {filteredTransactions.length > 15 && (
              <div className="flex justify-center pt-1">
                <Button size="sm" variant="ghost" onClick={() => setShowAllTx((v) => !v)}>
                  {showAllTx ? "Show recent 15" : `Show all (${filteredTransactions.length})`}
                </Button>
              </div>
            )}
          </>
        )}
      </Card>

      {/* Leaderboard Overlay Modal */}
      <Modal
        open={leaderboardOpen}
        onClose={() => setLeaderboardOpen(false)}
        title="Cohort Leaderboard"
        description={
          leaderboardData
            ? `${leaderboardData.batchLabel} · Top ${leaderboardData.rows.length} standings`
            : "Loading cohort standings..."
        }
        size="lg"
      >
        {loadingLeaderboard && !leaderboardData ? (
          <div className="py-12 text-center text-[13px]" style={{ color: "var(--text-muted)" }}>
            Loading leaderboard...
          </div>
        ) : leaderboardData ? (
          <div className="space-y-4">
            {leaderboardData.rank && (
              <div
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5"
                style={{
                  borderColor: "var(--line-default)",
                  background: "var(--accent-soft)",
                }}
              >
                <div className="flex items-center gap-2">
                  <Icon name="trophy" className="h-4 w-4" style={{ color: "var(--accent)" }} />
                  <span className="text-[12.5px] font-semibold" style={{ color: "var(--text-strong)" }}>
                    Your Standing: #{leaderboardData.rank.position} of {leaderboardData.rank.total}
                  </span>
                </div>
                <Badge tone="blue">{formatRewardPercent(summary.score)}</Badge>
              </div>
            )}

            {podium.length === 3 && (
              <div className="grid grid-cols-3 gap-2.5">
                {[podium[1], podium[0], podium[2]].map((person, index) => {
                  const place = index === 0 ? 2 : index === 1 ? 1 : 3;
                  return (
                    <div
                      key={person.id}
                      data-accent={place === 1 ? "amber" : undefined}
                      className="flex flex-col items-center rounded-xl border p-3 text-center"
                      style={{
                        borderColor:
                          place === 1 ? "var(--color-brand-amber)" : "var(--line-soft)",
                        background:
                          place === 1 ? "var(--tone-soft)" : "var(--surface-sunken)",
                      }}
                    >
                      <span className="relative">
                        <Avatar
                          name={person.name}
                          seed={person.id}
                          size={place === 1 ? 46 : 38}
                          ring
                        />
                        <span
                          className="absolute -bottom-1 left-1/2 grid h-5 w-5 -translate-x-1/2 place-items-center rounded-full text-[10px] font-bold text-white"
                          style={{ background: "var(--accent)" }}
                        >
                          {place}
                        </span>
                      </span>
                      <p
                        className="mt-2.5 line-clamp-1 text-[12px] font-semibold"
                        style={{ color: "var(--text-strong)" }}
                      >
                        {person.name}
                      </p>
                      <p className="text-[10.5px]" style={{ color: "var(--text-muted)" }}>
                        {shortYear(person.year)}
                      </p>
                      <p
                        className="mt-1 text-[14.5px] font-bold tabular-nums"
                        style={{ color: "var(--accent)" }}
                      >
                        {formatRewardPercent(person.rewardPoints)}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}

            <Input
              icon="search"
              placeholder="Search student, roll no, or domain..."
              value={leaderboardQuery}
              onChange={(e) => setLeaderboardQuery(e.target.value)}
            />

            <div
              className="max-h-80 overflow-y-auto divide-y rounded-xl border"
              style={{ borderColor: "var(--line-soft)" }}
            >
              {filteredLeaderboardRows.map((row) => {
                const rankIndex = leaderboardData.rows.findIndex((r) => r.id === row.id) + 1;
                const isMe = row.id === user.id;
                return (
                  <div
                    key={row.id}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-[12.5px]"
                    style={{
                      background: isMe ? "var(--accent-soft)" : "transparent",
                      borderColor: "var(--line-soft)",
                    }}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        className="w-7 shrink-0 text-center text-[12px] font-bold tabular-nums"
                        style={{ color: "var(--text-muted)" }}
                      >
                        #{rankIndex}
                      </span>
                      <Avatar name={row.name} seed={row.id} size={30} />
                      <div className="min-w-0">
                        <p className="truncate font-semibold" style={{ color: "var(--text-strong)" }}>
                          {row.name}{" "}
                          {isMe ? (
                            <span style={{ color: "var(--accent)" }}>(You)</span>
                          ) : null}
                        </p>
                        <p className="truncate text-[11px]" style={{ color: "var(--text-muted)" }}>
                          {row.rollNo} · {row.domain}
                        </p>
                      </div>
                    </div>
                    <span
                      className="shrink-0 font-bold tabular-nums"
                      style={{ color: "var(--text-strong)" }}
                    >
                      {formatRewardPercent(row.rewardPoints)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Active Rules Reference Modal */}
      <Modal
        open={infoModalOpen}
        onClose={() => setInfoModalOpen(false)}
        title="How Reward Points Are Calculated"
        description={`Baseline: ${formatRewardPercent(summary.baseScore)} · Window: ${windowLabel}`}
        size="md"
      >
        <div className="space-y-2.5 text-[12.5px]">
          {summary.policy.rules.map((r) => {
            const isAddition = r.type === "ADDITION";
            return (
              <div
                key={r.id}
                className="rounded-xl border p-3 flex items-start justify-between gap-3"
                style={{
                  borderColor: "var(--line-soft)",
                  background: "var(--surface-sunken)",
                }}
              >
                <div className="min-w-0">
                  <p className="font-bold" style={{ color: "var(--text-strong)" }}>
                    {r.name}
                  </p>
                  <p className="mt-0.5 text-[11.5px]" style={{ color: "var(--text-muted)" }}>
                    {r.description}
                  </p>
                </div>
                <Badge
                  tone={!r.isEnabled ? "slate" : isAddition ? "green" : "red"}
                  className="shrink-0"
                >
                  {!r.isEnabled
                    ? "Paused"
                    : isAddition
                      ? `+${formatRewardPercent(r.points)}`
                      : `-${formatRewardPercent(r.points)}`}
                </Badge>
              </div>
            );
          })}
        </div>
      </Modal>
    </div>
  );
}
