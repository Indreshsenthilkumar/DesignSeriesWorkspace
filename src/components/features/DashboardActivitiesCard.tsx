"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Icon } from "@/components/ui/Icon";
import { format12hTime, getBookingCategoryMeta } from "@/lib/activity-booking";
import { formatDay } from "@/lib/dates";

export type DashboardActivityItem = {
  id: string;
  source: "admin" | "booking";
  date: string;
  startTime: string;
  endTime: string;
  title: string;
  subtitle: string;
  statusLabel: string;
  tone: "blue" | "green" | "amber" | "red" | "slate";
};

export function DashboardActivitiesCard({
  today,
  items,
}: {
  today: string;
  items: DashboardActivityItem[];
}) {
  const [tab, setTab] = useState<"today" | "past">("today");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const { todayItems, pastItems } = useMemo(() => {
    const t: DashboardActivityItem[] = [];
    const p: DashboardActivityItem[] = [];
    for (const item of items) {
      if (item.date >= today) {
        t.push(item);
      } else {
        p.push(item);
      }
    }
    t.sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime));
    p.sort((a, b) => b.date.localeCompare(a.date) || b.startTime.localeCompare(a.startTime));
    return { todayItems: t, pastItems: p };
  }, [items, today]);

  const list = tab === "today" ? todayItems : pastItems;

  return (
    <div
      className="surface rounded-[20px] border border-[var(--line-default)] p-4 sm:p-5 shadow-card space-y-4"
      style={{ fontFamily: "'Google Sans', 'Google Sans Text', sans-serif" }}
    >
      {/* Header matching attached screenshot in website's Google Material 3 theme */}
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-[17px] font-bold text-[var(--text-strong)]">Activities</h2>
          <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
            {tab === "today"
              ? `Schedule for ${formatDay(today, "medium")}`
              : "Previous activity & booking history"}
          </p>
        </div>

        <Link
          href="/checkin?tab=activities"
          prefetch={false}
          className="inline-flex items-center gap-1.5 rounded-full bg-[#e8f0fe] px-3 py-1.5 text-[12.5px] font-semibold text-[#1a73e8] hover:bg-[#d2e3fc] transition-colors"
          title="Open full Activity Schedule"
        >
          <Icon name="sparkle" className="h-3.5 w-3.5" />
          <span className="tabular-nums">{todayItems.length}</span>
        </Link>
      </div>

      {/* Today / Past Pill Tabs */}
      <div className="grid grid-cols-2 rounded-full border border-[var(--line-default)] bg-[var(--surface-sunken)] p-1">
        <button
          type="button"
          onClick={() => setTab("today")}
          className={`flex items-center justify-center gap-1.5 rounded-full py-1.5 text-[12.5px] font-semibold transition-colors cursor-pointer ${
            tab === "today"
              ? "bg-[#1a73e8] text-white shadow-xs"
              : "text-[var(--text-muted)] hover:text-[var(--text-strong)]"
          }`}
        >
          <span>Today</span>
          <span
            className={`rounded-full px-1.5 py-0.2 text-[11px] tabular-nums ${
              tab === "today"
                ? "bg-white/20 text-white"
                : "bg-[var(--surface-raised)] text-[var(--text-muted)]"
            }`}
          >
            {todayItems.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setTab("past")}
          className={`flex items-center justify-center gap-1.5 rounded-full py-1.5 text-[12.5px] font-semibold transition-colors cursor-pointer ${
            tab === "past"
              ? "bg-[#1a73e8] text-white shadow-xs"
              : "text-[var(--text-muted)] hover:text-[var(--text-strong)]"
          }`}
        >
          <span>Past</span>
          <span
            className={`rounded-full px-1.5 py-0.2 text-[11px] tabular-nums ${
              tab === "past"
                ? "bg-white/20 text-white"
                : "bg-[var(--surface-raised)] text-[var(--text-muted)]"
            }`}
          >
            {pastItems.length}
          </span>
        </button>
      </div>

      {/* Vertical Timeline List */}
      {list.length === 0 ? (
        <div className="rounded-[14px] border border-dashed border-[var(--line-default)] bg-[var(--surface-sunken)]/50 px-4 py-8 text-center space-y-2.5">
          <p className="text-[13px] font-medium text-[var(--text-muted)]">
            {tab === "today"
              ? "No activities scheduled or booked for today."
              : "No past activities recorded yet."}
          </p>
          <Link
            href="/checkin?tab=activities"
            prefetch={false}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#1a73e8] px-4 py-1.5 text-[12.5px] font-semibold text-white hover:bg-[#1967d2] transition-colors"
          >
            <Icon name="plus" className="h-3.5 w-3.5" />
            <span>Book Activity Slot</span>
          </Link>
        </div>
      ) : (
        <div className="relative pl-5 space-y-3">
          {/* Vertical Timeline Connector */}
          <div
            className="pointer-events-none absolute left-[7px] top-3 bottom-3 w-[2px] rounded-full"
            style={{ background: "var(--line-default)" }}
          />

          {list.slice(0, 12).map((item, idx) => {
            const isOpen = expandedId ? expandedId === item.id : idx === 0;
            return (
              <div key={item.id} className="relative space-y-2">
                {/* Timeline Dot */}
                <span
                  className="absolute -left-5 top-4 h-3 w-3 rounded-full border-2 border-[var(--surface-raised)]"
                  style={{ background: "#1a73e8" }}
                />

                {/* Slot Header Row */}
                <div className="flex items-center justify-between gap-2 rounded-[14px] border border-[var(--line-soft)] bg-[var(--surface-raised)] px-3.5 py-2.5 shadow-xs">
                  <button
                    type="button"
                    onClick={() => setExpandedId(isOpen ? "__none__" : item.id)}
                    className="min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <div className="text-[13px] font-semibold text-[var(--text-strong)] tabular-nums truncate">
                      {format12hTime(item.startTime)} to {format12hTime(item.endTime)}
                    </div>
                    <div className="text-[11.5px] text-[var(--text-muted)] truncate">
                      {tab === "past" ? `${formatDay(item.date, "medium")} · ` : ""}
                      {item.source === "admin" ? "Admin Activity" : "Self-Booked"}
                    </div>
                  </button>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <Link
                      href="/checkin?tab=activities"
                      prefetch={false}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#1a73e8] text-white hover:bg-[#1967d2] transition-colors"
                      title="Open in Activity Schedule"
                    >
                      <Icon name="plus" className="h-3.5 w-3.5" />
                    </Link>
                    <button
                      type="button"
                      onClick={() => setExpandedId(isOpen ? "__none__" : item.id)}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[var(--line-soft)] text-[var(--text-muted)] hover:bg-[var(--surface-sunken)] cursor-pointer"
                      aria-label={isOpen ? "Collapse details" : "Expand details"}
                    >
                      <Icon
                        name="chevron-down"
                        className={`h-3.5 w-3.5 transition-transform ${
                          isOpen ? "rotate-180" : ""
                        }`}
                      />
                    </button>
                  </div>
                </div>

                {/* Expanded Detail Card */}
                {isOpen && (
                  <Link
                    href="/checkin?tab=activities"
                    prefetch={false}
                    className="block rounded-[14px] border border-[#1a73e8]/25 bg-[#e8f0fe]/60 px-4 py-3 transition-colors hover:bg-[#e8f0fe]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[14px] font-semibold text-[#1967d2] truncate">
                        {item.title}
                      </span>
                      <Badge tone={item.tone}>{item.statusLabel}</Badge>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-[var(--text-muted)]">
                      <span className="inline-flex items-center gap-1">
                        <Icon name="clock" className="h-3 w-3 text-[#1a73e8]" />
                        {format12hTime(item.startTime)} – {format12hTime(item.endTime)}
                      </span>
                      <span className="truncate">{item.subtitle}</span>
                    </div>
                  </Link>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Footer Quick Book Link */}
      <div className="flex items-center justify-end pt-1">
        <Link
          href="/checkin?tab=activities"
          prefetch={false}
          className="inline-flex items-center gap-1.5 rounded-full bg-[#1a73e8] px-4 py-2 text-[12.5px] font-semibold text-white shadow-xs hover:bg-[#1967d2] transition-colors"
        >
          <Icon name="plus" className="h-4 w-4" />
          <span>Book Activity</span>
        </Link>
      </div>
    </div>
  );
}

export function buildDashboardBookingTitle(category: string, course: string, level: string, remarks: string): string {
  if (course) return level ? `${course} · ${level}` : course;
  if (remarks) return remarks;
  return getBookingCategoryMeta(category).label;
}
