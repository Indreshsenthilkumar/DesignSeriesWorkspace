"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ArrowUpToLine, Pin } from "lucide-react";

import { Avatar } from "@/components/ui/Avatar";
import { Icon } from "@/components/ui/Icon";
import { deactivateCurrentDevicePush } from "@/components/features/PushNotificationManager";
import { formatRewardPercent, ROLE_LABEL, type Role } from "@/lib/constants";
import type { NavItem } from "@/lib/nav";

type AccentTone = {
  card: string;
  iconBox: string;
  title: string;
  sub: string;
};

const TONES: Record<"blue" | "indigo" | "green" | "amber" | "teal" | "slate", AccentTone> = {
  blue: {
    card: "border-[#c7dcfa] bg-[#f4f8ff] hover:border-[#1a73e8] dark:border-blue-500/25 dark:bg-blue-500/10",
    iconBox: "bg-[#1a73e8] text-white",
    title: "text-[#174ea6] dark:text-blue-200",
    sub: "text-[#3c65a6] dark:text-blue-300/80",
  },
  indigo: {
    card: "border-[#d8cdfc] bg-[#f7f4ff] hover:border-[#7c3aed] dark:border-purple-500/25 dark:bg-purple-500/10",
    iconBox: "bg-[#7c3aed] text-white",
    title: "text-[#4c1d95] dark:text-purple-200",
    sub: "text-[#6d4aa8] dark:text-purple-300/80",
  },
  green: {
    card: "border-[#bde5ca] bg-[#f2fbf5] hover:border-[#137333] dark:border-emerald-500/25 dark:bg-emerald-500/10",
    iconBox: "bg-[#137333] text-white",
    title: "text-[#0d652d] dark:text-emerald-200",
    sub: "text-[#2e7d4b] dark:text-emerald-300/80",
  },
  amber: {
    card: "border-[#f6dca8] bg-[#fffaf0] hover:border-[#b06000] dark:border-amber-500/25 dark:bg-amber-500/10",
    iconBox: "bg-[#e37400] text-white",
    title: "text-[#8a4b00] dark:text-amber-200",
    sub: "text-[#9a6318] dark:text-amber-300/80",
  },
  teal: {
    card: "border-[#b5e4dc] bg-[#f1fbf9] hover:border-[#007b83] dark:border-teal-500/25 dark:bg-teal-500/10",
    iconBox: "bg-[#007b83] text-white",
    title: "text-[#00575d] dark:text-teal-200",
    sub: "text-[#2a757b] dark:text-teal-300/80",
  },
  slate: {
    card: "border-[var(--line-default)] bg-[var(--surface-sunken)] hover:border-[var(--color-brand-blue)]",
    iconBox: "bg-[#5f6368] text-white",
    title: "text-[var(--text-strong)]",
    sub: "text-[var(--text-muted)]",
  },
};

const TONE_FOR_HREF: Record<string, keyof typeof TONES> = {
  "/dashboard": "blue",
  "/checkin": "teal",
  "/attendance": "blue",
  "/worklog": "indigo",
  "/tasks": "amber",
  "/personalized-skill": "indigo",
  "/leaves": "green",
  "/rewards": "amber",
  "/leaderboard": "blue",
  "/linkedin": "blue",
  "/announcements": "teal",
  "/notes": "slate",
  "/profile": "slate",
  "/console": "blue",
  "/console/checkin": "teal",
  "/console/people": "indigo",
  "/console/personalized-skills": "indigo",
  "/console/leaves": "green",
  "/console/attendance": "blue",
  "/console/worklogs": "indigo",
  "/console/tasks": "amber",
  "/console/extensions": "amber",
  "/console/linkedin": "blue",
  "/console/announcements": "teal",
  "/console/rewards": "amber",
  "/console/support": "green",
  "/console/database": "slate",
};

type CategoryGroup = {
  id: string;
  title: string;
  items: NavItem[];
};

export function MoreHubClient({
  user,
  studentNav,
  consoleNav,
}: {
  user: {
    id: string;
    name: string;
    rollNo: string;
    role: string;
    rewardPoints: number;
  };
  studentNav: NavItem[];
  consoleNav: NavItem[];
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [signingOut, setSigningOut] = useState(false);
  const [pinnedHrefs, setPinnedHrefs] = useState<string[]>([]);

  const storageKey = `ds_more_pinned_${user.id}`;

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          setPinnedHrefs(parsed.filter((x): x is string => typeof x === "string"));
        }
      }
    } catch {
      // ignore storage errors
    }
  }, [storageKey]);

  const persistPinned = (next: string[]) => {
    setPinnedHrefs(next);
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  };

  const togglePin = (href: string) => {
    if (pinnedHrefs.includes(href)) {
      persistPinned(pinnedHrefs.filter((h) => h !== href));
    } else {
      persistPinned([href, ...pinnedHrefs]);
    }
  };

  const moveToTop = (href: string) => {
    persistPinned([href, ...pinnedHrefs.filter((h) => h !== href)]);
  };

  const pinnedItems = useMemo(() => {
    const byHref = new Map<string, NavItem>();
    for (const item of [...studentNav, ...consoleNav]) {
      byHref.set(item.href, item);
    }
    const q = query.trim().toLowerCase();
    return pinnedHrefs
      .map((h) => byHref.get(h))
      .filter((item): item is NavItem => {
        if (!item) return false;
        if (!q) return true;
        return (
          item.label.toLowerCase().includes(q) ||
          item.description.toLowerCase().includes(q)
        );
      });
  }, [studentNav, consoleNav, pinnedHrefs, query]);

  const categories = useMemo<CategoryGroup[]>(() => {
    const byHref = new Map<string, NavItem>();
    for (const item of [...studentNav, ...consoleNav]) {
      byHref.set(item.href, item);
    }

    const pick = (hrefs: string[]) =>
      hrefs.map((h) => byHref.get(h)).filter((x): x is NavItem => Boolean(x));

    const groups: CategoryGroup[] = [
      {
        id: "daily",
        title: "Attendance & Daily Work",
        items: pick(["/dashboard", "/checkin", "/attendance", "/worklog", "/tasks"]),
      },
      {
        id: "growth",
        title: "Skills, Leaves & Rewards",
        items: pick(["/personalized-skill", "/leaves", "/rewards", "/leaderboard", "/linkedin"]),
      },
      {
        id: "personal",
        title: "Updates & Account",
        items: pick(["/announcements", "/notes", "/profile"]),
      },
      {
        id: "console-ops",
        title: "Admin · People & Operations",
        items: pick(["/console", "/console/checkin", "/console/people", "/console/personalized-skills"]),
      },
      {
        id: "console-reviews",
        title: "Admin · Reviews & Approvals",
        items: pick([
          "/console/leaves",
          "/console/attendance",
          "/console/worklogs",
          "/console/tasks",
          "/console/extensions",
          "/console/linkedin",
        ]),
      },
      {
        id: "console-system",
        title: "Admin · Engagement & System",
        items: pick(["/console/announcements", "/console/rewards", "/console/support", "/console/database"]),
      },
    ];

    const q = query.trim().toLowerCase();
    return groups
      .map((g) => ({
        ...g,
        items: q
          ? g.items.filter(
              (item) =>
                item.label.toLowerCase().includes(q) ||
                item.description.toLowerCase().includes(q) ||
                g.title.toLowerCase().includes(q)
            )
          : g.items,
      }))
      .filter((g) => g.items.length > 0);
  }, [studentNav, consoleNav, query]);

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await deactivateCurrentDevicePush();
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      router.push("/login");
      router.refresh();
    }
  };

  return (
    <div className="space-y-4 sm:space-y-5 pb-4">
      {/* Search Bar Only */}
      <div className="relative">
        <Icon
          name="search"
          className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--text-muted)]"
        />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search sections..."
          className="w-full rounded-2xl border border-[var(--line-default)] bg-[var(--surface-raised)] pl-10 pr-9 py-3 text-[13.5px] text-[var(--text-strong)] placeholder:text-[var(--text-faint)] shadow-xs focus:border-[var(--color-brand-blue)] focus:outline-none"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery("")}
            aria-label="Clear search"
            className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text-strong)]"
          >
            ✕
          </button>
        )}
      </div>

      {/* Pinned Sections */}
      {pinnedItems.length > 0 && (
        <section className="rounded-[20px] border border-[#c7dcfa] bg-[var(--surface-raised)] p-4 sm:p-5 shadow-xs space-y-3 dark:border-blue-500/30">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Pin className="h-4 w-4 text-[#1a73e8]" />
              <h2 className="text-[14.5px] sm:text-[15.5px] font-bold text-[var(--text-strong)]">
                Pinned
              </h2>
              <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[#e8f0fe] px-1.5 text-[11px] font-bold text-[#1a73e8] dark:bg-blue-500/20 dark:text-blue-300">
                {pinnedItems.length}
              </span>
            </div>
            <button
              type="button"
              onClick={() => persistPinned([])}
              className="text-[11.5px] font-semibold text-[var(--text-muted)] hover:text-[var(--text-strong)] cursor-pointer"
            >
              Clear
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
            {pinnedItems.map((item, idx) => {
              const tone = TONES[TONE_FOR_HREF[item.href] ?? "blue"];
              return (
                <Link
                  key={`pinned-${item.href}`}
                  href={item.href}
                  prefetch={false}
                  className={`group flex flex-col justify-between gap-3 rounded-2xl border p-3.5 transition-all active:scale-[0.98] ${tone.card}`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span
                      className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl shadow-xs ${tone.iconBox}`}
                    >
                      <Icon name={item.icon} className="h-[18px] w-[18px]" />
                    </span>
                    <div className="flex items-center gap-1">
                      {idx > 0 && (
                        <button
                          type="button"
                          aria-label={`Move ${item.label} to first`}
                          title="Move to top"
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            moveToTop(item.href);
                          }}
                          className="grid h-7 w-7 place-items-center rounded-lg bg-white/80 text-[#1a73e8] hover:bg-white dark:bg-black/25 dark:text-blue-300 cursor-pointer"
                        >
                          <ArrowUpToLine className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        aria-label={`Unpin ${item.label}`}
                        title="Unpin"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          togglePin(item.href);
                        }}
                        className="grid h-7 w-7 place-items-center rounded-lg bg-[#1a73e8] text-white hover:opacity-90 cursor-pointer"
                      >
                        <Pin className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="min-w-0">
                    <p className={`text-[13.5px] font-bold leading-snug line-clamp-2 ${tone.title}`}>
                      {item.label}
                    </p>
                    <p className={`mt-0.5 text-[11px] font-medium ${tone.sub}`}>
                      Open section
                    </p>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {/* Category Cards */}
      {categories.length === 0 ? (
        <div className="rounded-[18px] border border-[var(--line-default)] bg-[var(--surface-raised)] p-8 text-center">
          <p className="text-sm font-semibold text-[var(--text-strong)]">
            No matching sections found
          </p>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Try searching for Leave, Check-In, Worklog, Tasks, or Rewards.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {categories.map((group) => (
            <section
              key={group.id}
              className="rounded-[20px] border border-[var(--line-default)] bg-[var(--surface-raised)] p-4 sm:p-5 shadow-xs space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[14.5px] sm:text-[15.5px] font-bold text-[var(--text-strong)]">
                  {group.title}
                </h2>
                <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-[#e8f0fe] px-2 text-[11px] font-bold text-[#1a73e8] dark:bg-blue-500/20 dark:text-blue-300">
                  {group.items.length}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
                {group.items.map((item) => {
                  const tone = TONES[TONE_FOR_HREF[item.href] ?? "blue"];
                  const isPinned = pinnedHrefs.includes(item.href);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      prefetch={false}
                      className={`group flex flex-col justify-between gap-3 rounded-2xl border p-3.5 transition-all active:scale-[0.98] ${tone.card}`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl shadow-xs ${tone.iconBox}`}
                        >
                          <Icon name={item.icon} className="h-[18px] w-[18px]" />
                        </span>
                        <button
                          type="button"
                          aria-label={isPinned ? `Unpin ${item.label}` : `Pin ${item.label} to top`}
                          title={isPinned ? "Pinned to top" : "Pin to top"}
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            togglePin(item.href);
                          }}
                          className={`grid h-7 w-7 place-items-center rounded-lg transition-colors cursor-pointer ${
                            isPinned
                              ? "bg-[#1a73e8] text-white"
                              : "bg-white/70 text-[var(--text-faint)] hover:text-[#1a73e8] hover:bg-white dark:bg-black/20"
                          }`}
                        >
                          <Pin className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="min-w-0">
                        <p className={`text-[13.5px] font-bold leading-snug line-clamp-2 ${tone.title}`}>
                          {item.label}
                        </p>
                        <p className={`mt-0.5 text-[11px] font-medium ${tone.sub}`}>
                          Open section
                        </p>
                      </div>
                    </Link>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Account & Sign Out Card */}
      <div className="rounded-[20px] border border-[var(--line-default)] bg-[var(--surface-raised)] p-4 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <Link href="/profile" prefetch={false} className="flex items-center gap-3 min-w-0">
          <Avatar name={user.name} seed={user.id} size={40} />
          <div className="min-w-0">
            <p className="text-[13.5px] font-bold text-[var(--text-strong)] truncate">
              {user.name}
            </p>
            <p className="text-[11.5px] text-[var(--text-muted)] truncate">
              {user.rollNo} · {ROLE_LABEL[user.role as Role] ?? user.role} ·{" "}
              {formatRewardPercent(user.rewardPoints)}
            </p>
          </div>
        </Link>

        <button
          type="button"
          disabled={signingOut}
          onClick={handleSignOut}
          className="inline-flex items-center gap-2 rounded-xl border border-rose-500/25 bg-rose-500/10 px-3.5 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-500/15 disabled:opacity-50 cursor-pointer"
        >
          <Icon name={signingOut ? "spinner" : "logout"} className="h-3.5 w-3.5" />
          {signingOut ? "Signing out..." : "Sign out"}
        </button>
      </div>
    </div>
  );
}
