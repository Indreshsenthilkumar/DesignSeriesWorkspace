"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { LinkedinEmbedFrame } from "@/components/features/LinkedinEmbedFrame";
import {
  type AdminPeerOverviewData,
  LinkedinPeerAdminPanel,
} from "@/components/features/LinkedinPeerAdminPanel";
import { PersonCell } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Field, Input, Select, Textarea } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { formatDay, relativeTime } from "@/lib/dates";
import type { FeedPostItem, WeeklyStudentSummary } from "@/lib/linkedin-queries";
import { cn, shortYear, titleCase, truncate } from "@/lib/utils";

type WeekInfo = {
  sunday: string;
  saturday: string;
  prevSunday: string;
  nextSunday: string;
  isCurrentWeek: boolean;
  label: string;
};

type ReviewStatus = "PENDING" | "APPROVED" | "FLAGGED";

const QUICK_REMARKS = [
  "Great build-in-public post — clear visuals and takeaway.",
  "Nice work this week! Keep maintaining the 2/week streak.",
  "Please share a valid public embed link or set post visibility to Everyone.",
  "Add brief context on what you built or learned.",
];

export function LinkedinConsole({
  posts: initialPosts,
  weeklyRoster,
  week,
  target,
  filters,
  initialView,
  options,
  peerOverview,
}: {
  posts: FeedPostItem[];
  weeklyRoster: WeeklyStudentSummary[];
  week: WeekInfo;
  target: number;
  filters: { scope: string; status: string; domain: string; year: string };
  initialView: "LIST" | "EMBEDDED" | "PEER";
  options: { domains: string[]; years: string[] };
  peerOverview: AdminPeerOverviewData;
}) {
  const router = useRouter();
  const toast = useToast();

  const [posts, setPosts] = useState<FeedPostItem[]>(initialPosts);
  const [view, setView] = useState<"LIST" | "EMBEDDED" | "PEER">(initialView);
  const [rosterOpen, setRosterOpen] = useState(true);
  const [query, setQuery] = useState("");
  const [targetFilter, setTargetFilter] = useState<"ALL" | "MET" | "IN_PROGRESS" | "ZERO" | "OVERDUE">("ALL");
  const [overdueWeeks, setOverdueWeeks] = useState<number>(2);
  const [neverPostedOnly, setNeverPostedOnly] = useState(false);

  // Calendar Week Picker state (Month + Year -> select any Sun–Sat week)
  const [weekPickerOpen, setWeekPickerOpen] = useState(false);
  const [calYear, setCalYear] = useState<number>(() => Number(week.sunday.slice(0, 4)));
  const [calMonth, setCalMonth] = useState<number>(() => Number(week.sunday.slice(5, 7)) - 1);

  const [reviewing, setReviewing] = useState<FeedPostItem | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [remarkDrafts, setRemarkDrafts] = useState<Record<string, string>>({});

  useEffect(() => {
    setPosts(initialPosts);
  }, [initialPosts]);

  useEffect(() => {
    setCalYear(Number(week.sunday.slice(0, 4)));
    setCalMonth(Number(week.sunday.slice(5, 7)) - 1);
  }, [week.sunday]);

  useEffect(() => {
    if (!weekPickerOpen) return;
    const onDown = (e: MouseEvent) => {
      if (!(e.target as HTMLElement | null)?.closest("[data-week-calendar]")) {
        setWeekPickerOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setWeekPickerOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [weekPickerOpen]);

  const calendarWeeks = useMemo(() => buildCalendarMonthWeeks(calYear, calMonth), [calYear, calMonth]);

  const rosterCounts = useMemo(() => {
    let completed = 0;
    let partial = 0;
    let notCompleted = 0;
    let overdue = 0;
    for (const s of weeklyRoster) {
      if (s.submittedCount >= target) completed += 1;
      else if (s.submittedCount > 0) partial += 1;
      else notCompleted += 1;

      const matchesOverdue = neverPostedOnly
        ? s.totalPostsCount === 0
        : s.missedWeeksStreak >= overdueWeeks;
      if (matchesOverdue) overdue += 1;
    }
    return { completed, partial, notCompleted, overdue };
  }, [weeklyRoster, target, overdueWeeks, neverPostedOnly]);

  const weeklyMap = useMemo(() => {
    const map = new Map<string, WeeklyStudentSummary>();
    for (const row of weeklyRoster) map.set(row.id, row);
    return map;
  }, [weeklyRoster]);

  const filteredPosts = useMemo(() => {
    const q = query.trim().toLowerCase();
    return posts.filter((post) => {
      const stuSummary = weeklyMap.get(post.author.id);
      const wc = stuSummary?.submittedCount ?? post.authorWeeklyCount;
      if (targetFilter === "MET" && wc < target) return false;
      if (targetFilter === "IN_PROGRESS" && (wc === 0 || wc >= target)) return false;
      if (targetFilter === "ZERO" && wc > 0) return false;
      if (targetFilter === "OVERDUE") {
        if (!stuSummary) return false;
        if (neverPostedOnly ? stuSummary.totalPostsCount > 0 : stuSummary.missedWeeksStreak < overdueWeeks) {
          return false;
        }
      }

      if (!q) return true;
      return `${post.author.name} ${post.author.rollNo} ${post.author.domain} ${post.caption} ${post.url} ${post.adminRemark}`
        .toLowerCase()
        .includes(q);
    });
  }, [posts, query, targetFilter, weeklyMap, target, overdueWeeks, neverPostedOnly]);

  const filteredRoster = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = weeklyRoster.filter((s) => {
      if (targetFilter === "MET" && s.submittedCount < target) return false;
      if (targetFilter === "IN_PROGRESS" && (s.submittedCount === 0 || s.submittedCount >= target)) return false;
      if (targetFilter === "ZERO" && s.submittedCount > 0) return false;
      if (targetFilter === "OVERDUE") {
        if (neverPostedOnly && s.totalPostsCount > 0) return false;
        if (!neverPostedOnly && s.missedWeeksStreak < overdueWeeks) return false;
      }
      if (!q) return true;
      return `${s.name} ${s.rollNo} ${s.domain} ${s.department}`.toLowerCase().includes(q);
    });

    if (targetFilter === "OVERDUE") {
      return [...list].sort(
        (a, b) =>
          b.missedWeeksStreak - a.missedWeeksStreak ||
          a.totalPostsCount - b.totalPostsCount ||
          a.name.localeCompare(b.name)
      );
    }
    return list;
  }, [weeklyRoster, query, targetFilter, target, overdueWeeks, neverPostedOnly]);

  const pushFilters = (patch: Record<string, string | undefined>) => {
    const next = new URLSearchParams();
    const merged: Record<string, string> = {
      week: week.sunday,
      scope: filters.scope,
      status: filters.status,
      domain: filters.domain,
      year: filters.year,
      view: view.toLowerCase(),
      ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined) as Array<[string, string]>),
    };
    for (const [k, v] of Object.entries(merged)) {
      if (v && !(k === "domain" && v === "ALL") && !(k === "year" && v === "ALL")) {
        next.set(k, v);
      }
    }
    router.push(`/console/linkedin?${next.toString()}`);
  };

  const submitDecision = async (
    post: FeedPostItem,
    nextStatus: ReviewStatus,
    remarkText: string
  ) => {
    if (nextStatus === "FLAGGED" && !remarkText.trim()) {
      toast.warning("Remark required when flagging", "Write a quick note so the student knows what to fix.");
      return false;
    }

    setBusyId(post.id);
    try {
      const response = await fetch("/api/linkedin", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: post.id,
          reviewStatus: nextStatus,
          adminRemark: remarkText.trim(),
        }),
      });
      const payload = await response.json();
      if (!payload.ok) {
        toast.error("Could not save review", payload.error);
        return false;
      }

      const d = payload.data as {
        reviewStatus: string;
        verified: boolean;
        adminRemark: string;
        reviewedByName: string;
        reviewedAt: string;
      };

      setPosts((prev) =>
        prev.map((p) =>
          p.id === post.id
            ? {
              ...p,
              reviewStatus: d.reviewStatus,
              verified: d.verified,
              adminRemark: d.adminRemark,
              reviewerName: d.reviewedByName,
              reviewedAt: d.reviewedAt,
            }
            : p
        )
      );

      toast.success(
        nextStatus === "APPROVED"
          ? "Signed off"
          : nextStatus === "FLAGGED"
            ? "Flagged for revision"
            : "Updated review",
        nextStatus === "FLAGGED" || d.adminRemark
          ? "The student can now view your remark in their LinkedIn Tracker."
          : undefined
      );
      router.refresh();
      return true;
    } catch {
      toast.error("Network problem", "Failed to save review.");
      return false;
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Top Controls Card: View Switcher + Sun-Sat Week Picker + Filters */}
      <Card className="overflow-visible relative z-20">
        <div className="flex flex-col gap-3.5">
          {/* Row 1: View Mode Tabs + Sun-Sat Week Stepper + Roster Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <div
                className="inline-flex rounded-xl border p-0.5"
                style={{ borderColor: "var(--line-default)", background: "var(--surface-inset)" }}
              >
                <button
                  type="button"
                  onClick={() => setView("LIST")}
                  className={cn(
                    "inline-flex h-8 items-center gap-1.5 rounded-[10px] px-3 text-[12.5px] font-semibold transition-all cursor-pointer",
                    view === "LIST"
                      ? "bg-[var(--surface-raised)] text-[var(--color-brand-blue)] shadow-xs"
                      : "text-[var(--text-muted)] hover:text-[var(--text-strong)]"
                  )}
                >
                  <Icon name="clipboard" className="h-3.5 w-3.5" />
                  List View
                </button>
                <button
                  type="button"
                  onClick={() => setView("EMBEDDED")}
                  className={cn(
                    "inline-flex h-8 items-center gap-1.5 rounded-[10px] px-3 text-[12.5px] font-semibold transition-all cursor-pointer",
                    view === "EMBEDDED"
                      ? "bg-[var(--surface-raised)] text-[var(--color-brand-blue)] shadow-xs"
                      : "text-[var(--text-muted)] hover:text-[var(--text-strong)]"
                  )}
                >
                  <Icon name="linkedin" className="h-3.5 w-3.5" />
                  Embedded View
                </button>
                <button
                  type="button"
                  onClick={() => setView("PEER")}
                  className={cn(
                    "inline-flex h-8 items-center gap-1.5 rounded-[10px] px-3 text-[12.5px] font-semibold transition-all cursor-pointer",
                    view === "PEER"
                      ? "bg-[var(--surface-raised)] text-[var(--color-brand-blue)] shadow-xs"
                      : "text-[var(--text-muted)] hover:text-[var(--text-strong)]"
                  )}
                >
                  <Icon name="users" className="h-3.5 w-3.5" />
                  Peer Evaluation
                </button>
              </div>

              <button
                type="button"
                onClick={() => setRosterOpen((v) => !v)}
                className={cn(
                  "inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-[12.5px] font-semibold transition-colors cursor-pointer",
                  rosterOpen
                    ? "border-[var(--color-brand-blue)] bg-[var(--color-brand-blue-050)] text-[var(--color-brand-blue)] dark:bg-blue-950/35"
                    : "border-[var(--line-default)] bg-[var(--surface-raised)] text-[var(--text-strong)] hover:border-[var(--color-brand-blue)]"
                )}
              >
                <Icon name="users" className="h-3.5 w-3.5" />
                Weekly Target Roster ({weeklyRoster.filter((s) => s.submittedCount >= target).length}/{weeklyRoster.length})
              </button>
            </div>

            {/* Sun -> Sat Week Stepper + Calendar Month/Year Picker + Week/All toggle */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative" data-week-calendar>
                <div
                  className="inline-flex items-center rounded-full border p-0.5"
                  style={{ borderColor: "var(--line-default)", background: "var(--surface-inset)" }}
                >
                  <button
                    type="button"
                    onClick={() => pushFilters({ week: week.prevSunday, scope: "WEEK" })}
                    className="grid h-7 w-7 place-items-center rounded-full hover:bg-[var(--surface-raised)] cursor-pointer"
                    title="Previous Sun–Sat week"
                  >
                    <Icon name="chevron-left" className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setWeekPickerOpen((v) => !v)}
                    aria-expanded={weekPickerOpen}
                    aria-label="Choose week from calendar"
                    className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-semibold text-[var(--text-strong)] hover:bg-[var(--surface-raised)] cursor-pointer"
                  >
                    <Icon name="calendar" className="h-3.5 w-3.5 text-[var(--color-brand-blue)]" />
                    <span>{week.label}</span>
                    <Icon name="chevron-down" className="h-3 w-3 text-[var(--text-faint)]" />
                  </button>
                  <button
                    type="button"
                    disabled={week.isCurrentWeek}
                    onClick={() => pushFilters({ week: week.nextSunday, scope: "WEEK" })}
                    className="grid h-7 w-7 place-items-center rounded-full hover:bg-[var(--surface-raised)] disabled:opacity-40 cursor-pointer"
                    title="Next Sun–Sat week"
                  >
                    <Icon name="chevron-right" className="h-4 w-4" />
                  </button>
                </div>

                {weekPickerOpen ? (
                  <div
                    className="absolute left-0 top-[calc(100%+8px)] z-50 w-[296px] sm:w-[320px] max-w-[calc(100vw-2rem)] rounded-2xl border p-3.5 shadow-2xl"
                    style={{ borderColor: "var(--line-default)", background: "var(--surface-raised)" }}
                  >
                    <div className="mb-2.5 flex items-center justify-between gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          if (calMonth === 0) {
                            setCalYear((y) => y - 1);
                            setCalMonth(11);
                          } else {
                            setCalMonth((m) => m - 1);
                          }
                        }}
                        className="grid h-7 w-7 place-items-center rounded-lg border border-[var(--line-soft)] hover:bg-[var(--surface-inset)] cursor-pointer"
                        aria-label="Previous month"
                      >
                        <Icon name="chevron-left" className="h-3.5 w-3.5" />
                      </button>

                      <div className="flex items-center gap-1.5">
                        <select
                          value={calMonth}
                          onChange={(e) => setCalMonth(Number(e.target.value))}
                          className="h-7 rounded-lg border border-[var(--line-default)] bg-[var(--surface-inset)] px-2 text-[12px] font-semibold text-[var(--text-strong)]"
                          aria-label="Calendar month"
                        >
                          {CALENDAR_MONTHS.map((name, idx) => (
                            <option key={name} value={idx}>{name}</option>
                          ))}
                        </select>
                        <select
                          value={calYear}
                          onChange={(e) => setCalYear(Number(e.target.value))}
                          className="h-7 rounded-lg border border-[var(--line-default)] bg-[var(--surface-inset)] px-2 text-[12px] font-semibold text-[var(--text-strong)]"
                          aria-label="Calendar year"
                        >
                          {Array.from({ length: 5 }, (_, idx) => new Date().getFullYear() - 2 + idx).map((yr) => (
                            <option key={yr} value={yr}>{yr}</option>
                          ))}
                        </select>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          if (calMonth === 11) {
                            setCalYear((y) => y + 1);
                            setCalMonth(0);
                          } else {
                            setCalMonth((m) => m + 1);
                          }
                        }}
                        className="grid h-7 w-7 place-items-center rounded-lg border border-[var(--line-soft)] hover:bg-[var(--surface-inset)] cursor-pointer"
                        aria-label="Next month"
                      >
                        <Icon name="chevron-right" className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="mb-1 grid grid-cols-7 gap-1 text-center text-[10px] font-bold uppercase text-[var(--text-faint)]">
                      {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((d) => (
                        <span key={d}>{d}</span>
                      ))}
                    </div>

                    <div className="space-y-1">
                      {calendarWeeks.map((cw) => {
                        const isSelected = cw.sunday === week.sunday;
                        return (
                          <button
                            key={cw.sunday}
                            type="button"
                            onClick={() => {
                              setWeekPickerOpen(false);
                              pushFilters({ week: cw.sunday, scope: "WEEK" });
                            }}
                            className={cn(
                              "grid w-full grid-cols-7 gap-1 rounded-lg p-1 text-center transition-colors cursor-pointer",
                              isSelected
                                ? "bg-[var(--color-brand-blue)] text-white shadow-xs"
                                : "hover:bg-[var(--surface-inset)] text-[var(--text-default)]"
                            )}
                            title={cw.label}
                          >
                            {cw.days.map((d) => (
                              <span
                                key={d.key}
                                className={cn(
                                  "grid h-7 place-items-center rounded text-[11.5px] font-semibold tabular-nums",
                                  !d.inMonth && !isSelected && "opacity-35"
                                )}
                              >
                                {d.day}
                              </span>
                            ))}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : null}
              </div>

              <div
                className="inline-flex rounded-full border p-0.5"
                style={{ borderColor: "var(--line-default)", background: "var(--surface-inset)" }}
              >
                <button
                  type="button"
                  onClick={() => pushFilters({ scope: "WEEK" })}
                  className={cn(
                    "h-7 rounded-full px-3 text-[11.5px] font-semibold transition-all cursor-pointer",
                    filters.scope === "WEEK"
                      ? "bg-[var(--color-brand-blue)] text-white"
                      : "text-[var(--text-muted)]"
                  )}
                >
                  Selected Week
                </button>
                <button
                  type="button"
                  onClick={() => pushFilters({ scope: "ALL" })}
                  className={cn(
                    "h-7 rounded-full px-3 text-[11.5px] font-semibold transition-all cursor-pointer",
                    filters.scope === "ALL"
                      ? "bg-[var(--color-brand-blue)] text-white"
                      : "text-[var(--text-muted)]"
                  )}
                >
                  All Time
                </button>
              </div>
            </div>
          </div>

          {/* Row 2: Search + Status + Domain + Year + Weekly Target Filter */}
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
            <Input
              icon="search"
              placeholder="Search student, roll no, link, remark…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Search submissions"
            />
            <Select
              value={filters.status}
              onChange={(e) => pushFilters({ status: e.target.value })}
              aria-label="Filter by review status"
            >
              <option value="ALL">All review statuses</option>
              <option value="PENDING">Pending review</option>
              <option value="APPROVED">Signed off (Approved)</option>
              <option value="FLAGGED">Flagged for revision</option>
            </Select>
            <Select
              value={targetFilter}
              onChange={(e) => setTargetFilter(e.target.value as typeof targetFilter)}
              aria-label="Filter by weekly target"
            >
              <option value="ALL">All weekly targets ({weeklyRoster.length})</option>
              <option value="MET">Completed 2/2 ({rosterCounts.completed})</option>
              <option value="IN_PROGRESS">Partial 1/2 ({rosterCounts.partial})</option>
              <option value="ZERO">Not Completed 0/2 ({rosterCounts.notCompleted})</option>
              <option value="OVERDUE">Overdue Students ({rosterCounts.overdue})</option>
            </Select>
            <Select
              value={filters.domain}
              onChange={(e) => pushFilters({ domain: e.target.value })}
              aria-label="Filter by domain"
            >
              <option value="ALL">All domains</option>
              {options.domains.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </Select>
            <Select
              value={filters.year}
              onChange={(e) => pushFilters({ year: e.target.value })}
              aria-label="Filter by year"
            >
              <option value="ALL">All years</option>
              {options.years.map((y) => (
                <option key={y} value={y}>{shortYear(y)}</option>
              ))}
            </Select>
          </div>
        </div>
      </Card>

      {/* Expandable Weekly Target Roster Panel */}
      {view !== "PEER" && rosterOpen ? (
        <Card>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2.5">
            <div>
              <h2 className="text-[14.5px] font-bold text-[var(--text-strong)]">
                Weekly Target Roster ({week.label}) — Target: {target} Posts
              </h2>
            </div>

            {/* Interactive Count Pills: Completed (2/2), Partial (1/2), Not Completed (0/2), Overdue */}
            <div className="flex flex-wrap items-center gap-1.5" data-testid="weekly-roster-counts">
              <button
                type="button"
                onClick={() => setTargetFilter("ALL")}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] font-semibold transition-colors cursor-pointer",
                  targetFilter === "ALL"
                    ? "border-[var(--color-brand-blue)] bg-[var(--color-brand-blue)] text-white"
                    : "border-[var(--line-default)] bg-[var(--surface-inset)] text-[var(--text-default)]"
                )}
              >
                All <span className="tabular-nums opacity-85">({weeklyRoster.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setTargetFilter("MET")}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] font-semibold transition-colors cursor-pointer",
                  targetFilter === "MET"
                    ? "border-emerald-600 bg-emerald-600 text-white"
                    : "border-emerald-300/80 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                )}
              >
                Completed (2/2) <span className="tabular-nums font-bold">{rosterCounts.completed}</span>
              </button>
              <button
                type="button"
                onClick={() => setTargetFilter("IN_PROGRESS")}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] font-semibold transition-colors cursor-pointer",
                  targetFilter === "IN_PROGRESS"
                    ? "border-amber-600 bg-amber-600 text-white"
                    : "border-amber-300/80 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                )}
              >
                Partial (1/2) <span className="tabular-nums font-bold">{rosterCounts.partial}</span>
              </button>
              <button
                type="button"
                onClick={() => setTargetFilter("ZERO")}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] font-semibold transition-colors cursor-pointer",
                  targetFilter === "ZERO"
                    ? "border-rose-600 bg-rose-600 text-white"
                    : "border-rose-300/80 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                )}
              >
                Not Completed (0/2) <span className="tabular-nums font-bold">{rosterCounts.notCompleted}</span>
              </button>
              <button
                type="button"
                onClick={() => setTargetFilter("OVERDUE")}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] font-semibold transition-colors cursor-pointer",
                  targetFilter === "OVERDUE"
                    ? "border-red-700 bg-red-700 text-white"
                    : "border-red-400/70 bg-red-500/10 text-red-700 dark:text-red-300"
                )}
              >
                <Icon name="alert" className="h-3 w-3" />
                Overdue <span className="tabular-nums font-bold">{rosterCounts.overdue}</span>
              </button>
            </div>
          </div>

          {targetFilter === "OVERDUE" ? (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-300/60 bg-rose-500/5 px-3 py-2">
              <span className="text-[12px] font-semibold text-rose-700 dark:text-rose-300">
                Overdue Filter · Students missing consecutive weekly posts
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {[1, 2, 3, 4].map((w) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => {
                      setNeverPostedOnly(false);
                      setOverdueWeeks(w);
                    }}
                    className={cn(
                      "rounded-lg border px-2.5 py-1 text-[11px] font-semibold cursor-pointer",
                      !neverPostedOnly && overdueWeeks === w
                        ? "border-rose-600 bg-rose-600 text-white"
                        : "border-[var(--line-default)] bg-[var(--surface-raised)] text-[var(--text-default)]"
                    )}
                  >
                    {w}+ wks missed
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setNeverPostedOnly((v) => !v)}
                  className={cn(
                    "rounded-lg border px-2.5 py-1 text-[11px] font-semibold cursor-pointer",
                    neverPostedOnly
                      ? "border-rose-700 bg-rose-700 text-white"
                      : "border-[var(--line-default)] bg-[var(--surface-raised)] text-[var(--text-default)]"
                  )}
                >
                  Never posted
                </button>
              </div>
            </div>
          ) : null}

          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 max-h-[360px] overflow-y-auto pr-1">
            {filteredRoster.map((s) => {
              const met = s.submittedCount >= target;
              const partial = s.submittedCount > 0 && s.submittedCount < target;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setQuery(s.rollNo || s.name)}
                  className="flex items-center justify-between gap-2 rounded-xl border p-2.5 text-left transition-colors hover:border-[var(--color-brand-blue)] cursor-pointer"
                  style={{ borderColor: "var(--line-soft)", background: "var(--surface-inset)" }}
                >
                  <div className="min-w-0">
                    <p className="truncate text-[12.5px] font-bold text-[var(--text-strong)]">{titleCase(s.name)}</p>
                    <p className="truncate text-[11px] text-[var(--text-muted)]">
                      {s.rollNo} · {s.domain || shortYear(s.year)}
                    </p>
                    {targetFilter === "OVERDUE" || s.missedWeeksStreak >= 2 ? (
                      <p className="mt-0.5 truncate text-[10.5px] font-medium text-rose-600 dark:text-rose-400">
                        {s.totalPostsCount === 0
                          ? `Never posted (${s.missedWeeksStreak}+ wks)`
                          : `${s.missedWeeksStreak} wks missed · Last: ${formatDay(s.lastPostedOn!, "short")}`}
                      </p>
                    ) : null}
                  </div>
                  <Badge tone={met ? "green" : partial ? "amber" : "red"}>
                    {s.submittedCount}/{target}
                  </Badge>
                </button>
              );
            })}
          </div>
        </Card>
      ) : null}

      {/* Main Content: Peer Evaluation, Empty, or List / Embedded View */}
      {view === "PEER" ? (
        <LinkedinPeerAdminPanel initialOverview={peerOverview} options={options} />
      ) : filteredPosts.length === 0 ? (
        <EmptyState
          tone="green"
          icon="linkedin"
          title="No submissions match these filters"
          description={
            filters.scope === "WEEK"
              ? `No posts found for ${week.label} with the active filters. Try switching to All Time.`
              : "Adjust your search or status filter."
          }
        />
      ) : view === "LIST" ? (
        /* ── WORKLOG-STYLE LIST VIEW ─────────────────────────────────────── */
        <ul className="flex flex-col gap-2.5">
          {filteredPosts.map((post) => {
            const status = post.verified ? "APPROVED" : (post.reviewStatus as ReviewStatus) || "PENDING";
            const wc = weeklyMap.get(post.author.id)?.submittedCount ?? post.authorWeeklyCount;
            return (
              <li
                key={post.id}
                data-accent={status === "APPROVED" ? "green" : status === "FLAGGED" ? "red" : "blue"}
                className="surface-flat overflow-hidden rounded-[14px] border border-[var(--line-default)]"
              >
                <div className="flex items-stretch">
                  <span className="w-[3.5px] shrink-0" style={{ background: "var(--tone)" }} />
                  <div className="min-w-0 flex-1 p-3.5 sm:p-4">
                    {/* Top Row: Student + Date + Weekly Target + Status + Quick Actions */}
                    <div className="flex flex-wrap items-center justify-between gap-2.5">
                      <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                        <Link href={`/console/people/${post.author.id}`} prefetch={false} className="min-w-0 hover:underline">
                          <PersonCell
                            name={post.author.name}
                            seed={post.author.id}
                            meta={`${post.author.rollNo} · ${post.author.domain || shortYear(post.author.year)}`}
                          />
                        </Link>
                        <Badge tone={wc >= target ? "green" : wc > 0 ? "amber" : "red"}>
                          Week: {wc}/{target}
                        </Badge>
                        <Badge tone="slate" icon="calendar">
                          {formatDay(post.postedOn, "medium")}
                        </Badge>
                        <Badge
                          tone={status === "APPROVED" ? "green" : status === "FLAGGED" ? "red" : "amber"}
                          icon={status === "APPROVED" ? "check-circle" : status === "FLAGGED" ? "flag" : "clock"}
                        >
                          {status === "APPROVED" ? "Signed off" : status === "FLAGGED" ? "Flagged" : "Pending"}
                        </Badge>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <a
                          href={post.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex h-8 items-center gap-1 rounded-full border px-3 text-[12px] font-semibold transition-colors hover:border-[var(--color-brand-blue)] hover:text-[var(--color-brand-blue)]"
                          style={{ borderColor: "var(--line-default)", color: "var(--text-strong)" }}
                        >
                          <Icon name="arrow-up-right" className="h-3.5 w-3.5" />
                          Open
                        </a>
                        <Button
                          size="sm"
                          variant="secondary"
                          icon="eye"
                          onClick={() => setReviewing(post)}
                        >
                          Review
                        </Button>
                        {status !== "APPROVED" ? (
                          <Button
                            size="sm"
                            variant="success"
                            icon="check"
                            loading={busyId === post.id}
                            onClick={() => submitDecision(post, "APPROVED", post.adminRemark)}
                          >
                            Sign off
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="ghost"
                            loading={busyId === post.id}
                            onClick={() => submitDecision(post, "PENDING", post.adminRemark)}
                          >
                            Reopen
                          </Button>
                        )}
                      </div>
                    </div>

                    {/* Content Summary + Social + Remarks */}
                    <div className="mt-2.5 flex flex-col gap-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
                        <p className="text-[var(--text-default)] leading-snug">
                          {post.caption ? truncate(post.caption, 200) : "No caption submitted."}
                        </p>
                        <div className="flex items-center gap-3 text-[11.5px] text-[var(--text-muted)] shrink-0 tabular-nums">
                          <span>👍 {post.reactions.total}</span>
                          <span>💬 {post.comments.length}</span>
                          <span suppressHydrationWarning>Sent {relativeTime(post.createdAt)}</span>
                        </div>
                      </div>

                      <p className="truncate font-mono text-[11px] text-[var(--color-brand-blue)]">
                        {post.embedUrl || post.url}
                      </p>

                      {post.adminRemark ? (
                        <div
                          className={cn(
                            "rounded-xl border px-3 py-2 text-[12px]",
                            status === "FLAGGED"
                              ? "border-rose-300 bg-rose-50/70 text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/25 dark:text-rose-200"
                              : "border-[var(--line-soft)] bg-[var(--surface-inset)] text-[var(--text-default)]"
                          )}
                        >
                          <span className="font-bold">Admin Remark: </span>
                          <span>{post.adminRemark}</span>
                          {post.reviewerName ? (
                            <span className="ml-2 text-[11px] opacity-75" suppressHydrationWarning>
                              ({titleCase(post.reviewerName)} {post.reviewedAt ? `· ${relativeTime(post.reviewedAt)}` : ""})
                            </span>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        /* ── EMBEDDED VIEW (User Details -> Embedded Post -> Admin Review & Sign Off) ── */
        <div className="grid gap-5 xl:grid-cols-2">
          {filteredPosts.map((post) => {
            const status = post.verified ? "APPROVED" : (post.reviewStatus as ReviewStatus) || "PENDING";
            const wc = weeklyMap.get(post.author.id)?.submittedCount ?? post.authorWeeklyCount;
            const currentRemark = remarkDrafts[post.id] ?? post.adminRemark;

            return (
              <Card
                key={post.id}
                data-accent={status === "APPROVED" ? "green" : status === "FLAGGED" ? "red" : "amber"}
                className="flex flex-col gap-4"
              >
                {/* 1. User Name & Details */}
                <div className="flex flex-wrap items-start justify-between gap-2.5 border-b pb-3" style={{ borderColor: "var(--line-soft)" }}>
                  <Link href={`/console/people/${post.author.id}`} prefetch={false} className="min-w-0 hover:underline">
                    <PersonCell
                      name={post.author.name}
                      seed={post.author.id}
                      meta={`${post.author.rollNo} · ${post.author.department || "—"} · ${shortYear(post.author.year)}`}
                    />
                  </Link>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone={wc >= target ? "green" : wc > 0 ? "amber" : "red"}>
                      Week: {wc}/{target}
                    </Badge>
                    <Badge
                      tone={status === "APPROVED" ? "green" : status === "FLAGGED" ? "red" : "amber"}
                      icon={status === "APPROVED" ? "check-circle" : status === "FLAGGED" ? "flag" : "clock"}
                    >
                      {status === "APPROVED" ? "Signed off (+15 pts)" : status === "FLAGGED" ? "Flagged" : "Pending"}
                    </Badge>
                  </div>
                </div>

                {/* Submission Metadata */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[var(--text-muted)]">
                  <span>
                    Posted: <strong className="text-[var(--text-strong)]">{formatDay(post.postedOn, "medium")}</strong> · Sent{" "}
                    <span suppressHydrationWarning>{relativeTime(post.createdAt)}</span>
                  </span>
                  <span className="tabular-nums">
                    👍 {post.reactions.total} reactions · 💬 {post.comments.length} comments
                  </span>
                </div>

                {post.caption ? (
                  <p className="whitespace-pre-wrap text-[12.5px] leading-relaxed text-[var(--text-default)]">
                    {post.caption}
                  </p>
                ) : null}

                {/* 2. Embedded Post */}
                <LinkedinEmbedFrame
                  embedUrl={post.embedUrl}
                  url={post.url}
                  title={`${post.author.name}'s embedded post`}
                  compact
                />

                {/* 3. Admin Decision / Review / Remarks / Sign Off */}
                <div
                  className="flex flex-col gap-3 rounded-2xl border p-3.5"
                  style={{ borderColor: "var(--line-soft)", background: "var(--surface-inset)" }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[12px] font-bold uppercase tracking-wider text-[var(--text-strong)]">
                      Admin Review &amp; Sign Off
                    </span>
                    {post.reviewerName ? (
                      <span className="text-[11px] text-[var(--text-faint)]" suppressHydrationWarning>
                        Last reviewed by {titleCase(post.reviewerName)} {post.reviewedAt ? `· ${relativeTime(post.reviewedAt)}` : ""}
                      </span>
                    ) : null}
                  </div>

                  {/* Quick Remark Chips */}
                  <div className="flex flex-wrap gap-1.5">
                    {QUICK_REMARKS.map((qr) => (
                      <button
                        key={qr}
                        type="button"
                        onClick={() => setRemarkDrafts((prev) => ({ ...prev, [post.id]: qr }))}
                        className="rounded-full border px-2.5 py-0.5 text-[11px] text-[var(--text-muted)] transition-colors hover:border-[var(--color-brand-blue)] hover:text-[var(--color-brand-blue)] cursor-pointer"
                        style={{ borderColor: "var(--line-default)", background: "var(--surface-raised)" }}
                      >
                        {qr}
                      </button>
                    ))}
                  </div>

                  <Textarea
                    rows={2}
                    placeholder="Write mentor feedback or remarks (visible to the student)…"
                    value={currentRemark}
                    onChange={(e) => setRemarkDrafts((prev) => ({ ...prev, [post.id]: e.target.value }))}
                  />

                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={busyId === post.id}
                      onClick={() => submitDecision(post, status, currentRemark)}
                    >
                      Save Remark
                    </Button>
                    {status !== "FLAGGED" ? (
                      <Button
                        size="sm"
                        variant="danger"
                        icon="flag"
                        loading={busyId === post.id}
                        onClick={() => submitDecision(post, "FLAGGED", currentRemark)}
                      >
                        Flag
                      </Button>
                    ) : null}
                    {status !== "APPROVED" ? (
                      <Button
                        size="sm"
                        variant="success"
                        icon="check"
                        loading={busyId === post.id}
                        onClick={() => submitDecision(post, "APPROVED", currentRemark)}
                      >
                        Sign off
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant="ghost"
                        loading={busyId === post.id}
                        onClick={() => submitDecision(post, "PENDING", currentRemark)}
                      >
                        Reopen to Pending
                      </Button>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Modal Review Dialog (used from List View's Review button) */}
      {reviewing ? (
        <ReviewPostModal
          post={reviewing}
          weeklyCount={weeklyMap.get(reviewing.author.id)?.submittedCount ?? reviewing.authorWeeklyCount}
          target={target}
          busy={busyId === reviewing.id}
          onClose={() => setReviewing(null)}
          onSubmit={async (status, remark) => {
            const ok = await submitDecision(reviewing, status, remark);
            if (ok) setReviewing(null);
          }}
        />
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------

function ReviewPostModal({
  post,
  weeklyCount,
  target,
  busy,
  onClose,
  onSubmit,
}: {
  post: FeedPostItem;
  weeklyCount: number;
  target: number;
  busy: boolean;
  onClose: () => void;
  onSubmit: (status: ReviewStatus, remark: string) => void;
}) {
  const [remark, setRemark] = useState(post.adminRemark);
  const status = post.verified ? "APPROVED" : (post.reviewStatus as ReviewStatus) || "PENDING";

  return (
    <Modal
      open
      onClose={onClose}
      title={`Review ${titleCase(post.author.name)}'s submission`}
      description={`${post.author.rollNo} · ${post.author.domain || shortYear(post.author.year)} · Week target: ${weeklyCount}/${target}`}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Close
          </Button>
          <Button
            variant="danger"
            icon="flag"
            loading={busy}
            onClick={() => onSubmit("FLAGGED", remark)}
          >
            Flag for Revision
          </Button>
          <Button
            variant="success"
            icon="check"
            loading={busy}
            onClick={() => onSubmit("APPROVED", remark)}
          >
            Sign off
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--text-muted)]">
          <span>
            Post date: <strong className="text-[var(--text-strong)]">{formatDay(post.postedOn, "medium")}</strong>
          </span>
          <Badge
            tone={status === "APPROVED" ? "green" : status === "FLAGGED" ? "red" : "amber"}
          >
            {status === "APPROVED" ? "Signed off" : status === "FLAGGED" ? "Flagged" : "Pending review"}
          </Badge>
        </div>

        {post.caption ? (
          <div className="rounded-xl border p-3 text-[13px] leading-relaxed" style={{ borderColor: "var(--line-soft)", background: "var(--surface-inset)" }}>
            {post.caption}
          </div>
        ) : null}

        <LinkedinEmbedFrame embedUrl={post.embedUrl} url={post.url} compact />

        <div className="flex flex-wrap gap-1.5">
          {QUICK_REMARKS.map((qr) => (
            <button
              key={qr}
              type="button"
              onClick={() => setRemark(qr)}
              className="rounded-full border px-2.5 py-0.5 text-[11px] text-[var(--text-muted)] transition-colors hover:border-[var(--color-brand-blue)] hover:text-[var(--color-brand-blue)] cursor-pointer"
              style={{ borderColor: "var(--line-default)", background: "var(--surface-raised)" }}
            >
              {qr}
            </button>
          ))}
        </div>

        <Field
          label="Mentor / Admin Remarks"
          htmlFor="review-remark"
          help="Visible to the student on their LinkedIn Tracker page. Required when flagging."
        >
          <Textarea
            id="review-remark"
            rows={3}
            placeholder="Write feedback, appreciation, or revision instructions…"
            value={remark}
            onChange={(e) => setRemark(e.target.value)}
          />
        </Field>
      </div>
    </Modal>
  );
}

const CALENDAR_MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
] as const;

function toLocalKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function buildCalendarMonthWeeks(year: number, monthIdx: number) {
  const firstOfMonth = new Date(year, monthIdx, 1, 12, 0, 0);
  const lastOfMonth = new Date(year, monthIdx + 1, 0, 12, 0, 0);

  // Back up to Sunday of the first week touching this month
  const start = new Date(firstOfMonth);
  start.setDate(start.getDate() - start.getDay());

  const end = new Date(lastOfMonth);
  end.setDate(end.getDate() + (6 - end.getDay()));

  const weeks: Array<{
    sunday: string;
    label: string;
    days: Array<{ key: string; day: number; inMonth: boolean }>;
  }> = [];

  const cur = new Date(start);
  while (cur <= end) {
    const days: Array<{ key: string; day: number; inMonth: boolean }> = [];
    for (let i = 0; i < 7; i++) {
      days.push({
        key: toLocalKey(cur),
        day: cur.getDate(),
        inMonth: cur.getMonth() === monthIdx,
      });
      cur.setDate(cur.getDate() + 1);
    }
    const sunday = days[0].key;
    const saturday = days[6].key;
    weeks.push({
      sunday,
      label: `${formatDay(sunday, "short")} – ${formatDay(saturday, "short")}`,
      days,
    });
  }

  return weeks;
}
