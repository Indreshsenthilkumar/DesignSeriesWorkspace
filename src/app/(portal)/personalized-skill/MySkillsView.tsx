"use client";

import { useMemo, useState } from "react";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/Field";
import { Icon, type IconName } from "@/components/ui/Icon";
import { StatGrid, StatTile } from "@/components/ui/StatTile";
import { formatDay } from "@/lib/dates";
import {
  SKILL_CATEGORIES,
  type SkillCategory,
  type StudentSkillProfile,
} from "@/lib/ps-skills";
import { cn } from "@/lib/utils";

const CATEGORY_STYLE: Record<
  SkillCategory,
  { color: string; softBg: string; icon: IconName; badgeTone: "blue" | "green" | "amber" | "slate" }
> = {
  "Software Skills": {
    color: "var(--color-brand-blue, #1A73E8)",
    softBg: "var(--color-brand-blue-050, #E8F0FE)",
    icon: "layers",
    badgeTone: "blue",
  },
  "Hardware Skills": {
    color: "var(--color-brand-green, #1E8E3E)",
    softBg: "#E6F4EA",
    icon: "shield",
    badgeTone: "green",
  },
  "General Skills": {
    color: "var(--color-brand-yellow, #F9AB00)",
    softBg: "#FEF7E0",
    icon: "book",
    badgeTone: "amber",
  },
  "Advanced Skills": {
    color: "#9334E6",
    softBg: "#F3E8FD",
    icon: "trophy",
    badgeTone: "blue",
  },
  "Beginner Skills": {
    color: "#00ACC1",
    softBg: "#E0F7FA",
    icon: "check-circle",
    badgeTone: "green",
  },
  "Other Skills": {
    color: "var(--text-muted, #5F6368)",
    softBg: "var(--surface-inset, #F1F3F4)",
    icon: "clipboard",
    badgeTone: "slate",
  },
};

export function MySkillsView({
  profile,
  holder,
  onGoToSlots,
}: {
  profile: StudentSkillProfile;
  holder: { name: string; rollNo: string; department: string; year: string };
  onGoToSlots?: () => void;
}) {
  const [selectedCategory, setSelectedCategory] = useState<"ALL" | SkillCategory>("ALL");
  const [searchQuery, setSearchQuery] = useState("");

  const filteredSkills = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return profile.skills.filter((skill) => {
      if (selectedCategory !== "ALL" && skill.category !== selectedCategory) return false;
      if (q) {
        const hay = `${skill.name} ${skill.category} ${skill.levels.join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [profile.skills, selectedCategory, searchQuery]);

  const groupedSkills = useMemo(() => {
    const groups = new Map<SkillCategory, typeof filteredSkills>();
    for (const cat of SKILL_CATEGORIES) {
      const items = filteredSkills.filter((s) => s.category === cat);
      if (items.length > 0) groups.set(cat, items);
    }
    return groups;
  }, [filteredSkills]);

  return (
    <div className="space-y-4">
      {/* Header Card with signature 4-colour brand thread */}
      <Card thread>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h2 className="text-[17px] sm:text-[18px] font-semibold tracking-tight text-[var(--text-strong)]">
              My Skills
            </h2>
            <p className="mt-0.5 text-[13px] text-[var(--text-muted)]">
              Your skill profile based on your P-Skill assessment.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {holder.year ? <Badge tone="blue">{holder.year}</Badge> : null}
            {holder.department ? <Badge tone="slate">{holder.department}</Badge> : null}
          </div>
        </div>
      </Card>

      {/* Scenario 1: No booking */}
      {profile.assessmentStatus === "NO_BOOKING" ? (
        <EmptyState
          icon="ticket"
          title="No P-Skill assessment completed yet."
          description="Book a slot in My Slots and mark it Completed once your assessment finishes to build your skill profile."
          action={
            onGoToSlots ? (
              <Button variant="primary" icon="calendar" onClick={onGoToSlots} className="rounded-full">
                Go to My Slots
              </Button>
            ) : undefined
          }
        />
      ) : null}

      {/* Scenario 2: Booking exists, pending completion */}
      {profile.assessmentStatus === "PENDING" ? (
        <Card>
          <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
            <div className="space-y-1.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="amber">Assessment Pending</Badge>
                <span className="text-[12px] text-[var(--text-faint)]">
                  {profile.totalBookings} {profile.totalBookings === 1 ? "slot" : "slots"} recorded
                </span>
              </div>
              <h3 className="text-[15px] font-semibold text-[var(--text-strong)]">
                Your skills will be available after completion and processing.
              </h3>
              <p className="text-[13px] text-[var(--text-muted)]">
                {profile.pendingAssessments > 0
                  ? `${profile.pendingAssessments} pending ${profile.pendingAssessments === 1 ? "slot" : "slots"}`
                  : ""}
                {profile.pendingAssessments > 0 && profile.notCompletedAssessments > 0 ? " · " : ""}
                {profile.notCompletedAssessments > 0
                  ? `${profile.notCompletedAssessments} marked not completed`
                  : ""}
                . Once a P-Skill slot is marked Completed, your verified skills will appear here automatically.
              </p>
            </div>
            {onGoToSlots ? (
              <Button variant="secondary" icon="arrow-right" onClick={onGoToSlots} className="shrink-0 rounded-full">
                View My Slots
              </Button>
            ) : null}
          </div>
        </Card>
      ) : null}

      {/* Scenario 3-5: Completed assessments */}
      {profile.assessmentStatus === "COMPLETED" ? (
        <>
          {/* Summary KPI Tiles using native StatGrid + StatTile */}
          <StatGrid>
            <StatTile
              label="Total Skills"
              value={profile.totalSkills}
              icon="award"
              tone="blue"
              caption={
                profile.lastAssessmentDate
                  ? `${profile.completedAssessments} done · ${formatDay(profile.lastAssessmentDate, "short")}`
                  : `${profile.completedAssessments} completed`
              }
            />
            <StatTile
              label="Software Skills"
              value={profile.countsByCategory["Software Skills"]}
              icon="layers"
              tone="blue"
              caption={
                profile.totalSkills > 0
                  ? `${Math.round((profile.countsByCategory["Software Skills"] / profile.totalSkills) * 100)}% of profile`
                  : "0% of profile"
              }
            />
            <StatTile
              label="Hardware Skills"
              value={profile.countsByCategory["Hardware Skills"]}
              icon="shield"
              tone="green"
              caption={
                profile.totalSkills > 0
                  ? `${Math.round((profile.countsByCategory["Hardware Skills"] / profile.totalSkills) * 100)}% of profile`
                  : "0% of profile"
              }
            />
            <StatTile
              label="General Skills"
              value={profile.countsByCategory["General Skills"]}
              icon="book"
              tone="amber"
              caption={
                profile.totalSkills > 0
                  ? `${Math.round((profile.countsByCategory["General Skills"] / profile.totalSkills) * 100)}% of profile`
                  : "0% of profile"
              }
            />
          </StatGrid>

          {/* Distribution Chart + Category Overview */}
          <div className="grid gap-4 lg:grid-cols-5">
            <Card className="lg:col-span-2">
              <CardHeader title="Skill Distribution" icon="award" />
              <SkillDonutChart
                breakdown={profile.categoryBreakdown}
                total={profile.totalSkills}
              />
            </Card>

            <Card className="lg:col-span-3">
              <CardHeader
                title="Category Overview"
                icon="layers"
                action={
                  profile.pendingAssessments > 0 ? (
                    <Badge tone="amber">{profile.pendingAssessments} pending</Badge>
                  ) : null
                }
              />

              <div className="space-y-3">
                {profile.categoryBreakdown.map((item) => {
                  const cfg = CATEGORY_STYLE[item.category];
                  return (
                    <div key={item.category} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-[12.5px]">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[8px]"
                            style={{ background: cfg.softBg, color: cfg.color }}
                          >
                            <Icon name={cfg.icon} className="h-3.5 w-3.5" />
                          </span>
                          <span className="truncate font-medium text-[var(--text-strong)]">
                            {item.category}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0 tabular-nums">
                          <span className="font-semibold text-[var(--text-strong)]">
                            {item.count}
                          </span>
                          <span className="w-10 text-right text-[11.5px] text-[var(--text-faint)]">
                            {item.percentage.toFixed(0)}%
                          </span>
                        </div>
                      </div>
                      <div
                        className="h-2 w-full overflow-hidden rounded-full"
                        style={{ background: "var(--surface-inset)" }}
                      >
                        <div
                          className="h-full rounded-full transition-all duration-300"
                          style={{
                            width: `${Math.min(100, item.percentage)}%`,
                            background: cfg.color,
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>
          </div>

          {/* Filters + Skill List */}
          <Card>
            <div className="space-y-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <CardHeader
                  title={`Recorded Skills (${filteredSkills.length})`}
                  icon="check-circle"
                  className="mb-0"
                />
                <div className="w-full sm:w-64">
                  <Input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search skills…"
                    aria-label="Search skills"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setSelectedCategory("ALL")}
                  className={cn(
                    "rounded-full border px-3 py-1 text-[12px] font-medium transition-colors cursor-pointer",
                    selectedCategory === "ALL"
                      ? "border-[var(--color-brand-blue)] bg-[var(--color-brand-blue)] text-white"
                      : "border-[var(--line-default)] bg-[var(--surface-raised)] text-[var(--text-muted)] hover:text-[var(--text-strong)]"
                  )}
                >
                  All Categories ({profile.totalSkills})
                </button>
                {SKILL_CATEGORIES.map((cat) => {
                  const count = profile.countsByCategory[cat];
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setSelectedCategory(cat)}
                      className={cn(
                        "rounded-full border px-3 py-1 text-[12px] font-medium transition-colors cursor-pointer",
                        selectedCategory === cat
                          ? "border-[var(--color-brand-blue)] bg-[var(--color-brand-blue)] text-white"
                          : "border-[var(--line-default)] bg-[var(--surface-raised)] text-[var(--text-muted)] hover:text-[var(--text-strong)]"
                      )}
                    >
                      {cat} ({count})
                    </button>
                  );
                })}
              </div>

              {filteredSkills.length === 0 ? (
                <EmptyState
                  title="No matching skills"
                  description="Try clearing the search or selecting All Categories."
                />
              ) : (
                <div className="space-y-4">
                  {Array.from(groupedSkills.entries()).map(([cat, items]) => {
                    const cfg = CATEGORY_STYLE[cat];
                    return (
                      <div key={cat} className="space-y-2">
                        <div className="flex items-center gap-2 text-[11.5px] font-bold uppercase tracking-[0.06em] text-[var(--text-faint)]">
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ background: cfg.color }}
                          />
                          <span>{cat}</span>
                          <span>({items.length})</span>
                        </div>

                        <div
                          className="divide-y rounded-[14px] border overflow-hidden"
                          style={{ borderColor: "var(--line-soft)" }}
                        >
                          {items.map((skill) => (
                            <div
                              key={`${cat}-${skill.name}`}
                              className="flex flex-col gap-2 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between"
                            >
                              <div className="min-w-0">
                                <p className="text-[13.5px] font-medium text-[var(--text-strong)] break-words">
                                  {skill.name}
                                </p>
                                <p className="mt-0.5 text-[11.5px] text-[var(--text-faint)]">
                                  Completed {formatDay(skill.latestDate, "medium")}
                                  {skill.completedCount > 1 ? ` · ${skill.completedCount} assessments` : ""}
                                </p>
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                {skill.levels.length > 0 ? (
                                  skill.levels.map((lvl) => (
                                    <Badge key={lvl} tone="blue">
                                      {lvl}
                                    </Badge>
                                  ))
                                ) : (
                                  <Badge tone="slate">Completed</Badge>
                                )}
                                <Badge tone={cfg.badgeTone}>{skill.category}</Badge>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </Card>
        </>
      ) : null}
    </div>
  );
}

function SkillDonutChart({
  breakdown,
  total,
}: {
  breakdown: StudentSkillProfile["categoryBreakdown"];
  total: number;
}) {
  const radius = 56;
  const strokeWidth = 18;
  const circumference = 2 * Math.PI * radius;

  const segments = useMemo(() => {
    if (total <= 0) return [];
    let offset = 0;
    return breakdown
      .filter((b) => b.count > 0)
      .map((b) => {
        const len = (b.count / total) * circumference;
        const seg = {
          category: b.category,
          count: b.count,
          percentage: b.percentage,
          color: CATEGORY_STYLE[b.category].color,
          dasharray: `${len} ${circumference - len}`,
          dashoffset: -offset,
        };
        offset += len;
        return seg;
      });
  }, [breakdown, total, circumference]);

  return (
    <div className="flex flex-col items-center gap-5 sm:flex-row lg:flex-col xl:flex-row">
      <div className="relative h-36 w-36 shrink-0">
        <svg viewBox="0 0 150 150" className="h-full w-full -rotate-90">
          <circle
            cx="75"
            cy="75"
            r={radius}
            fill="none"
            stroke="var(--surface-inset)"
            strokeWidth={strokeWidth}
          />
          {segments.map((seg) => (
            <circle
              key={seg.category}
              cx="75"
              cy="75"
              r={radius}
              fill="none"
              stroke={seg.color}
              strokeWidth={strokeWidth}
              strokeDasharray={seg.dasharray}
              strokeDashoffset={seg.dashoffset}
            />
          ))}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="text-[22px] font-semibold text-[var(--text-strong)] tabular-nums">
            {total}
          </span>
          <span className="text-[11px] text-[var(--text-faint)]">Skills</span>
        </div>
      </div>

      <div className="w-full min-w-0 space-y-2">
        {breakdown.map((b) => (
          <div
            key={b.category}
            className="flex items-center justify-between gap-2 text-[12px]"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ background: CATEGORY_STYLE[b.category].color }}
              />
              <span className="truncate text-[var(--text-muted)]">{b.category}</span>
            </div>
            <span className="shrink-0 font-medium text-[var(--text-strong)] tabular-nums">
              {b.count} ({b.percentage.toFixed(0)}%)
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
