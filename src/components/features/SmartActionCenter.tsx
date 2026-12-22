"use client";

import { useState } from "react";
import Link from "next/link";

import { Badge } from "@/components/ui/Badge";
import { Icon, type IconName } from "@/components/ui/Icon";
import { cn } from "@/lib/utils";

export type SmartActionTone = "blue" | "green" | "amber" | "red";

export type SmartActionItem = {
  id: string;
  group: "ACTION" | "UPDATE";
  categoryLabel: string;
  title: string;
  subtitle: string;
  ctaLabel: string;
  href: string;
  tone: SmartActionTone;
  icon: IconName;
  badgeText?: string;
};

type RichSwatch = {
  bg: string;
  hoverRing: string;
  badgeBg: string;
};

const RICH_SWATCHES: Record<string, RichSwatch> = {
  violet: {
    bg: "#6d28d9",
    hoverRing: "hover:ring-2 hover:ring-[#8b5cf6]/60",
    badgeBg: "rgba(255,255,255,0.18)",
  },
  pink: {
    bg: "#be185d",
    hoverRing: "hover:ring-2 hover:ring-[#f472b6]/60",
    badgeBg: "rgba(255,255,255,0.18)",
  },
  blue: {
    bg: "#1d4ed8",
    hoverRing: "hover:ring-2 hover:ring-[#60a5fa]/60",
    badgeBg: "rgba(255,255,255,0.18)",
  },
  green: {
    bg: "#15803d",
    hoverRing: "hover:ring-2 hover:ring-[#4ade80]/60",
    badgeBg: "rgba(255,255,255,0.18)",
  },
  amber: {
    bg: "#b45309",
    hoverRing: "hover:ring-2 hover:ring-[#fbbf24]/60",
    badgeBg: "rgba(255,255,255,0.2)",
  },
  red: {
    bg: "#c81e1e",
    hoverRing: "hover:ring-2 hover:ring-[#f87171]/60",
    badgeBg: "rgba(255,255,255,0.18)",
  },
  maroon: {
    bg: "#881337",
    hoverRing: "hover:ring-2 hover:ring-[#fb7185]/60",
    badgeBg: "rgba(255,255,255,0.18)",
  },
  teal: {
    bg: "#0f766e",
    hoverRing: "hover:ring-2 hover:ring-[#2dd4bf]/60",
    badgeBg: "rgba(255,255,255,0.18)",
  },
  indigo: {
    bg: "#4338ca",
    hoverRing: "hover:ring-2 hover:ring-[#818cf8]/60",
    badgeBg: "rgba(255,255,255,0.18)",
  },
};

const FALLBACK_ORDER = ["pink", "amber", "violet", "blue", "teal", "green", "maroon", "indigo", "red"] as const;

function preferredSwatchKey(item: SmartActionItem): (typeof FALLBACK_ORDER)[number] | null {
  const key = item.id.toLowerCase();
  if (key.includes("task")) return "violet";
  if (key.includes("ps-status")) return "pink";
  if (key.includes("ps-upcoming")) return "teal";
  if (key.includes("activity")) return "pink";
  if (key.includes("reward")) return "maroon";
  if (key.includes("leave")) return "green";
  if (key.includes("ext")) return "indigo";
  if (key.includes("worklog")) return "amber";
  if (key.includes("checkout-cutoff") || key.includes("flagged")) return "red";
  if (key.includes("checkin")) return "amber";
  if (key.includes("checkout")) return "blue";
  if (key.includes("linkedin")) return "indigo";
  if (key.includes("ticket")) return "teal";
  return null;
}

export function SmartActionCenter({ items }: { items: SmartActionItem[] }) {
  const [filter, setFilter] = useState<"ALL" | "ACTION" | "UPDATE">("ALL");

  const actionCount = items.filter((i) => i.group === "ACTION").length;
  const updateCount = items.filter((i) => i.group === "UPDATE").length;

  const visibleItems = items.filter((item) => {
    if (filter === "ALL") return true;
    return item.group === filter;
  });

  const usedSwatchKeys = new Set<string>();
  const itemSwatches = visibleItems.map((item, idx) => {
    const preferred = preferredSwatchKey(item);
    if (preferred && !usedSwatchKeys.has(preferred)) {
      usedSwatchKeys.add(preferred);
      return RICH_SWATCHES[preferred];
    }
    const nextUnused = FALLBACK_ORDER.find((k) => !usedSwatchKeys.has(k));
    const chosen = nextUnused ?? FALLBACK_ORDER[idx % FALLBACK_ORDER.length];
    usedSwatchKeys.add(chosen);
    return RICH_SWATCHES[chosen];
  });

  return (
    <section
      aria-label="Smart Action Center"
      data-testid="smart-action-center"
      className="animate-rise rounded-[18px] border border-[var(--line-default)] bg-[var(--surface-raised)] p-3.5 sm:p-4 shadow-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-[#e8f0fe] text-[#1a73e8] dark:bg-blue-950/60 dark:text-blue-300">
            <Icon name="sparkle" className="h-3.5 w-3.5" />
          </div>
          <h2 className="text-[13.5px] sm:text-[14px] font-bold tracking-tight text-[var(--text-strong)]">
            Smart Action Center
          </h2>
          {items.length > 0 ? (
            <Badge tone={actionCount > 0 ? "amber" : "blue"}>
              {items.length}
            </Badge>
          ) : (
            <Badge tone="green">All caught up</Badge>
          )}
        </div>

        {items.length > 0 ? (
          <div className="flex items-center gap-0.5 rounded-full border border-[var(--line-default)] bg-[var(--surface-sunken)] p-0.5">
            {(
              [
                { key: "ALL", label: `All (${items.length})` },
                ...(actionCount > 0
                  ? [{ key: "ACTION" as const, label: `Action (${actionCount})` }]
                  : []),
                ...(updateCount > 0
                  ? [{ key: "UPDATE" as const, label: `Updates (${updateCount})` }]
                  : []),
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setFilter(tab.key)}
                className={cn(
                  "rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer",
                  filter === tab.key
                    ? "bg-[var(--surface-raised)] text-[var(--text-strong)] shadow-xs"
                    : "text-[var(--text-muted)] hover:text-[var(--text-strong)]"
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>
        ) : (
          <span className="text-[11.5px] text-[var(--text-muted)]">
            No pending reminders right now.
          </span>
        )}
      </div>

      {visibleItems.length > 0 ? (
        <div className="mt-2.5 flex flex-nowrap gap-2.5 overflow-x-auto pb-1 snap-x snap-mandatory scrollbar-none sm:grid sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 sm:overflow-visible sm:pb-0">
          {visibleItems.map((item, idx) => {
            const swatch = itemSwatches[idx] ?? RICH_SWATCHES.blue;
            return (
              <Link
                key={item.id}
                href={item.href}
                prefetch={false}
                style={{ backgroundColor: swatch.bg, color: "#ffffff" }}
                className={cn(
                  "group relative flex-none flex w-[174px] max-w-[174px] snap-start sm:flex-initial sm:w-auto sm:max-w-none min-h-[112px] sm:min-h-[118px] flex-col justify-between gap-2 rounded-[16px] p-3 text-white shadow-sm transition-transform hover:-translate-y-0.5",
                  swatch.hoverRing
                )}
              >
                <div className="min-w-0 flex flex-1 flex-col justify-between gap-1.5">
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-white truncate min-w-0"
                      style={{ backgroundColor: swatch.badgeBg, color: "#ffffff" }}
                    >
                      <Icon name={item.icon} className="h-2.5 w-2.5 shrink-0" />
                      <span className="truncate">{item.categoryLabel}</span>
                    </span>
                    {item.badgeText ? (
                      <span
                        className="shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-bold text-white"
                        style={{ backgroundColor: "rgba(0,0,0,0.28)", color: "#ffffff" }}
                      >
                        {item.badgeText}
                      </span>
                    ) : null}
                  </div>

                  <div className="flex flex-1 items-center py-0.5">
                    <h3
                      className="text-[13.5px] sm:text-[14px] font-bold leading-[1.3] tracking-[-0.01em] line-clamp-2"
                      style={{ color: "#ffffff" }}
                    >
                      {item.title}
                    </h3>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-white/15 pt-2">
                  <span
                    className="text-[11px] font-semibold truncate"
                    style={{ color: "rgba(255,255,255,0.95)" }}
                  >
                    {item.ctaLabel}
                  </span>
                  <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-black/25 text-white transition-transform group-hover:scale-105 group-hover:bg-black/35">
                    <Icon name="arrow-up-right" className="h-3.5 w-3.5" />
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}
