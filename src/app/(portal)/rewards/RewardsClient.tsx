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
import { ProgressBar } from "@/components/ui/Progress";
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
      const now = Date.now();
      if (now - lastSyncRef.current < 3000) return;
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
        } else {
          toast.error("Could not load leaderboard", json.error || "Please try again.");
        }
      } catch {
        toast.error("Network error", "Could not load cohort leaderboard.");
      } finally {
        setLoadingLeaderboard(false);
      }
    },
    [leaderboardData, toast]
  );

  useEffect(() => {
    if (openLeaderboardInitially) {
      void loadLeaderboard();
    }
  }, [openLeaderboardInitially, loadLeaderboard]);

  const openLeaderboardModal = () => {
    setLeaderboardOpen(true);
    void loadLeaderboard();
  };

  const handleRefresh = () => {
    startTransition(async () => {
      try {
        const res = await fetch("/api/rewards", { cache: "no-store" });
        const json = await res.json();
        if (json.ok) {
          setSummary(json.data);
          if (leaderboardData) {
            void loadLeaderboard(true);
          }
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
        summary.policy.endDate ? formatDay(summary.policy.endDate, "medium") : "Present"
      }`
    : "Current month";

  const podium = leaderboardData?.rows.slice(0, 3) ?? [];

  return (
    <div className="space-y-4 pb-12">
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

      {/* Simplified 2-Column Top Summary: Score Card + Leaderboard Overlay Card */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card padded={false} thread className="overflow-hidden rounded-[20px] lg:col-span-2">
          <div className="flex h-full flex-col justify-between gap-4 p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={getTierBadgeTone(summary.tier)} dot>
                  {summary.tierLabel}
                </Badge>
                <Badge tone="blue" icon="calendar">
                  {windowLabel}
                </Badge>
              </div>
              <span className="text-[12px] font-medium tabular-nums text-[var(--text-muted)]">
                Deducted: -{formatRewardPercent(totalDeducted)} · {summary.transactions.length} events
              </span>
            </div>

            <div>
              <div className="flex items-baseline gap-2.5">
                <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight text-[var(--text-strong)] tabular-nums">
                  {formatRewardPercent(summary.score)}
                </h1>
                <span className="text-[14px] font-medium text-[var(--text-faint)] tabular-nums">
                  of {formatRewardPercent(summary.baseScore)}
                </span>
              </div>
              <div className="mt-3">
                <ProgressBar
                  value={summary.percentage}
                  tone={summary.score >= 85 ? "green" : summary.score >= 70 ? "amber" : "red"}
                />
              </div>
            </div>
          </div>
        </Card>

        {/* Leaderboard Overlay Trigger Card */}
        <button
          type="button"
          onClick={openLeaderboardModal}
          className="group flex flex-col justify-between rounded-[20px] border border-[var(--line-soft)] bg-[var(--surface-raised)] p-5 text-left transition-all hover:border-[#1a73e8] hover:shadow-sm cursor-pointer"
        >
          <div className="flex items-start justify-between gap-3">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-[#fef7e0] text-[#ea8600]">
              <Icon name="trophy" className="h-5 w-5" />
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-[#e8f0fe] px-2.5 py-1 text-[11px] font-semibold text-[#1a73e8] group-hover:bg-[#1a73e8] group-hover:text-white transition-colors">
              Open
              <Icon name="arrow-up-right" className="h-3 w-3" />
            </span>
          </div>

          <div className="mt-4">
            <p className="text-[15px] font-bold text-[var(--text-strong)]">
              Cohort Leaderboard
            </p>
            <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
              {leaderboardData?.rank
                ? `Your rank: #${leaderboardData.rank.position} of ${leaderboardData.rank.total} (${leaderboardData.batchLabel})`
                : "Tap to view batch rankings & top performers"}
            </p>
          </div>
        </button>
      </div>

      {/* Compact Category Filter Strip */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setSelectedCategory("ALL")}
          className={cn(
            "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12px] font-semibold transition-colors cursor-pointer",
            selectedCategory === "ALL"
              ? "border-[#1a73e8] bg-[#e8f0fe] text-[#1a73e8]"
              : "border-[var(--line-soft)] bg-[var(--surface-raised)] text-[var(--text-muted)] hover:text-[var(--text-strong)]"
          )}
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
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12px] font-medium transition-colors cursor-pointer",
                isSelected
                  ? "border-[#1a73e8] bg-[#e8f0fe] text-[#1a73e8]"
                  : "border-[var(--line-soft)] bg-[var(--surface-raised)] text-[var(--text-muted)] hover:text-[var(--text-strong)]"
              )}
            >
              <span>{meta.shortLabel}</span>
              {catData.net !== 0 && (
                <span
                  className={cn(
                    "tabular-nums font-semibold",
                    catData.net < 0 ? "text-rose-600" : "text-emerald-600"
                  )}
                >
                  {catData.net > 0 ? `+${formatRewardPercent(catData.net)}` : formatRewardPercent(catData.net)}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Transaction History */}
      <Card className="p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <h3 className="text-[14.5px] font-bold text-[var(--text-strong)]">
            Transactions ({filteredTransactions.length})
          </h3>

          <div
            className="inline-flex rounded-full border bg-[var(--surface-sunken)] p-0.5 text-[11.5px]"
            style={{ borderColor: "var(--line-soft)" }}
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
                className={cn(
                  "rounded-full px-3 py-1 font-semibold transition-colors cursor-pointer whitespace-nowrap",
                  typeFilter === opt.key
                    ? "bg-[var(--surface-raised)] text-[var(--text-strong)] shadow-xs"
                    : "text-[var(--text-muted)] hover:text-[var(--text-strong)]"
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <Input
          icon="search"
          placeholder="Search reason or rule..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />

        {filteredTransactions.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--line-default)] bg-[var(--surface-sunken)]/40 py-8 px-4 text-center">
            <Icon name="check-circle" className="mx-auto h-6 w-6 text-emerald-500" />
            <p className="mt-2 text-[13px] font-bold text-[var(--text-strong)]">
              No matching transactions
            </p>
            <p className="mt-0.5 text-[12px] text-[var(--text-faint)]">
              Keep up your attendance, worklogs, and weekly targets to stay at 100%.
            </p>
          </div>
        ) : (
          <>
            <div className="hidden md:block">
              <TableWrap>
                <Table>
                  <THead>
                    <TR>
                      <TH className="px-2.5">Date &amp; Time</TH>
                      <TH className="px-2.5">Category</TH>
                      <TH className="px-2.5">Reason</TH>
                      <TH className="px-2.5 text-right">Points</TH>
                      <TH className="px-2.5 text-right">Trail</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {(showAllTx ? filteredTransactions : filteredTransactions.slice(0, 15)).map((tx) => {
                      const meta = CATEGORY_META[tx.category as RewardCategory] || CATEGORY_META.MANUAL;
                      const isNegative = tx.points < 0;

                      return (
                        <TR key={tx.id}>
                          <TD
                            className="px-2.5 text-[12px] text-[var(--text-muted)] whitespace-nowrap tabular-nums"
                            suppressHydrationWarning
                          >
                            <span className="font-medium text-[var(--text-strong)]">
                              {formatIstDateLabel(tx.createdAt)}
                            </span>{" "}
                            · {formatIstTimeLabel(tx.createdAt)}
                          </TD>
                          <TD className="px-2.5 whitespace-nowrap">
                            <Badge tone={meta.tone}>{meta.shortLabel}</Badge>
                          </TD>
                          <TD className="px-2.5 text-[12.5px] text-[var(--text-default)]">
                            {tx.reason}
                          </TD>
                          <TD className="px-2.5 text-right font-bold tabular-nums whitespace-nowrap">
                            <span className={isNegative ? "text-rose-600" : "text-emerald-600"}>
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

            <div className="md:hidden space-y-2">
              {(showAllTx ? filteredTransactions : filteredTransactions.slice(0, 15)).map((tx) => {
                const meta = CATEGORY_META[tx.category as RewardCategory] || CATEGORY_META.MANUAL;
                const isNegative = tx.points < 0;

                return (
                  <div
                    key={tx.id}
                    className="rounded-xl border border-[var(--line-soft)] bg-[var(--surface-sunken)]/50 p-3 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <Badge tone={meta.tone}>{meta.shortLabel}</Badge>
                      <span
                        className={cn(
                          "text-[12.5px] font-bold tabular-nums",
                          isNegative ? "text-rose-600" : "text-emerald-600"
                        )}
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

            {filteredTransactions.length > 15 && (
              <div className="flex justify-center pt-1">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setShowAllTx((v) => !v)}
                >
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
          <div className="py-12 text-center text-[13px] text-[var(--text-muted)]">
            Loading leaderboard...
          </div>
        ) : leaderboardData ? (
          <div className="space-y-4">
            {leaderboardData.rank && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#1a73e8]/25 bg-[#e8f0fe]/60 px-3.5 py-2.5">
                <div className="flex items-center gap-2">
                  <Icon name="trophy" className="h-4 w-4 text-[#1a73e8]" />
                  <span className="text-[12.5px] font-semibold text-[var(--text-strong)]">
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
                      className={cn(
                        "flex flex-col items-center rounded-xl border p-3 text-center",
                        place === 1
                          ? "border-[#fbbc04] bg-[#fef7e0]/50"
                          : "border-[var(--line-soft)] bg-[var(--surface-sunken)]/50"
                      )}
                    >
                      <span className="relative">
                        <Avatar name={person.name} seed={person.id} size={place === 1 ? 46 : 38} ring />
                        <span className="absolute -bottom-1 left-1/2 grid h-5 w-5 -translate-x-1/2 place-items-center rounded-full bg-[#1a73e8] text-[10px] font-bold text-white">
                          {place}
                        </span>
                      </span>
                      <p className="mt-2.5 line-clamp-1 text-[12px] font-semibold text-[var(--text-strong)]">
                        {person.name}
                      </p>
                      <p className="text-[10.5px] text-[var(--text-muted)]">
                        {shortYear(person.year)}
                      </p>
                      <p className="mt-1 text-[15px] font-bold tabular-nums text-[#1a73e8]">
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

            <div className="max-h-80 overflow-y-auto divide-y divide-[var(--line-soft)] rounded-xl border border-[var(--line-soft)]">
              {filteredLeaderboardRows.map((row) => {
                const rankIndex = leaderboardData.rows.findIndex((r) => r.id === row.id) + 1;
                const isMe = row.id === user.id;
                return (
                  <div
                    key={row.id}
                    className={cn(
                      "flex items-center justify-between gap-3 px-3.5 py-2.5 text-[12.5px]",
                      isMe ? "bg-[#e8f0fe]/60" : ""
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="w-6 shrink-0 text-center text-[12px] font-bold tabular-nums text-[var(--text-muted)]">
                        #{rankIndex}
                      </span>
                      <Avatar name={row.name} seed={row.id} size={30} />
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-[var(--text-strong)]">
                          {row.name} {isMe && <span className="text-[#1a73e8]">(You)</span>}
                        </p>
                        <p className="truncate text-[11px] text-[var(--text-muted)]">
                          {row.rollNo} · {row.domain}
                        </p>
                      </div>
                    </div>
                    <span className="shrink-0 font-bold tabular-nums text-[var(--text-strong)]">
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
          {summary.policy.rules.map((r) => (
            <div
              key={r.id}
              className="rounded-xl border border-[var(--line-soft)] bg-[var(--surface-sunken)]/60 p-3 flex items-start justify-between gap-3"
            >
              <div className="min-w-0">
                <p className="font-bold text-[var(--text-strong)]">{r.name}</p>
                <p className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">{r.description}</p>
              </div>
              <Badge tone={r.isEnabled ? "red" : "slate"} className="shrink-0">
                {r.isEnabled ? `-${formatRewardPercent(r.points)}` : "Paused"}
              </Badge>
            </div>
          ))}
        </div>
      </Modal>
    </div>
  );
}
