"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import {
  Home,
  Clock,
  QrCode,
  ClipboardList,
  ListTodo,
  Calendar,
  Ticket,
  Trophy,
  Award,
  Bell,
  Users,
  LayoutGrid,
  ShieldCheck,
  MessageSquare,
} from "lucide-react";
import { isPortalModuleEnabled, type NavItem } from "@/lib/nav";
import { SkillHead } from "@/components/ui/Icon";
import type { NavBadges } from "./Sidebar";

type NavTabItem = {
  id: string;
  label: string;
  href?: string;
  baseHref?: string;
  icon: typeof Home;
  isAction?: boolean;
};

function iconForHref(href: string): typeof Home {
  if (href === "/dashboard") return Home;
  if (href === "/checkin" || href === "/console/checkin" || href === "/console/scan") return QrCode;
  if (href === "/attendance" || href === "/console/attendance") return Clock;
  if (href === "/worklog" || href === "/console/worklogs") return ClipboardList;
  if (href === "/tasks" || href === "/console/tasks") return ListTodo;
  if (href === "/leaves" || href === "/console/leaves") return Calendar;
  if (href === "/personalized-skill" || href === "/console/personalized-skills" || href === "/passes" || href === "/console/passes") return SkillHead as unknown as typeof Home;
  if (href === "/console/extensions") return Ticket;
  if (href === "/rewards" || href === "/console/rewards") return Trophy;
  if (href === "/leaderboard") return Award;
  if (href === "/announcements" || href === "/console/announcements") return Bell;
  if (href === "/console/people") return Users;
  if (href === "/console/support") return MessageSquare;
  if (href === "/console") return ShieldCheck;
  return LayoutGrid;
}

const PREFERRED_PRIMARY_ORDER = ["/dashboard", "/worklog", "/checkin"];

export function FlipkartMobileNavBar({
  studentNav = [],
  consoleNav = [],
  portalNavDisabled,
  badges = {},
}: {
  studentNav?: NavItem[];
  consoleNav?: NavItem[];
  portalNavDisabled?: string | null;
  badges?: NavBadges;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const queryStr = searchParams.toString();
  const [pendingHref, setPendingHref] = useState<string | null>(null);

  useEffect(() => {
    setPendingHref(null);
  }, [pathname, queryStr]);

  // Build user-specific tabs strictly from allowed studentNav / consoleNav items
  const tabs = useMemo<NavTabItem[]>(() => {
    const allowedStudent = studentNav.filter((item) =>
      isPortalModuleEnabled(portalNavDisabled, item.href)
    );
    const byHref = new Map<string, NavItem>();
    for (const item of allowedStudent) {
      byHref.set(item.href, item);
    }

    const picked: NavTabItem[] = [];
    const usedHrefs = new Set<string>();

    // 1. Prefer primary portal shortcuts when enabled for this user
    for (const href of PREFERRED_PRIMARY_ORDER) {
      const item = byHref.get(href);
      if (!item) continue;
      usedHrefs.add(href);
      picked.push({
        id: href,
        label:
          href === "/checkin"
            ? "Scan QR"
            : href === "/tasks"
            ? "Task"
            : item.label,
        href: href === "/checkin" ? "/checkin?scan=1" : href,
        baseHref: href,
        icon: iconForHref(href),
      });
    }

    // Put Activity in the 4th slot (replacing Missed OTP /attendance) when /checkin is enabled
    if (byHref.has("/checkin") && picked.length < 4) {
      picked.push({
        id: "activity-schedule",
        label: "Activity",
        href: "/checkin?tab=activities",
        baseHref: "/checkin?tab=activities",
        icon: Calendar,
      });
    }

    // 2. Backfill up to 4 allowed tabs from remaining studentNav or consoleNav (e.g., for Admins/Mentors)
    for (const item of [...allowedStudent, ...consoleNav]) {
      if (picked.length >= 4) break;
      if (usedHrefs.has(item.href)) continue;
      if (["/profile", "/attendance"].includes(item.href)) continue;
      usedHrefs.add(item.href);
      picked.push({
        id: item.href,
        label: item.label,
        href: item.href,
        baseHref: item.href,
        icon: iconForHref(item.href),
      });
    }

    picked.push({
      id: "more",
      label: "More",
      href: "/more",
      baseHref: "/more",
      icon: LayoutGrid,
    });

    return picked;
  }, [studentNav, consoleNav, portalNavDisabled]);

  const activeIndex = useMemo(() => {
    const activePath = pendingHref ?? (queryStr ? `${pathname}?${queryStr}` : pathname);
    const matchIdx = tabs.findIndex((t) => {
      if (!t.baseHref) return false;
      if (t.baseHref === "/checkin?tab=activities") {
        return activePath.startsWith("/checkin") && !activePath.includes("scan=1");
      }
      if (t.baseHref === "/checkin") {
        return activePath.startsWith("/checkin?scan=1");
      }
      return activePath === t.baseHref || activePath.startsWith(`${t.baseHref}/`) || activePath.startsWith(`${t.baseHref}?`);
    });
    return matchIdx >= 0 ? matchIdx : tabs.length - 1;
  }, [pathname, queryStr, pendingHref, tabs]);

  return (
    <div className="mobile-hide-on-type pointer-events-none fixed inset-x-0 bottom-0 z-40 px-3.5 pb-[max(10px,env(safe-area-inset-bottom))] transition-all duration-150 md:hidden">
      <nav
        aria-label="Mobile Bottom Navigation"
        className="pointer-events-auto mx-auto max-w-md rounded-full border border-[var(--line-default)] bg-[var(--surface-raised)]/95 px-2 py-1.5 shadow-[0_10px_32px_rgba(15,23,42,0.12)] backdrop-blur-xl"
      >
        <div className="relative flex h-[52px] w-full items-center justify-around">
          {tabs.map((tab, idx) => {
            const isActive = activeIndex === idx;
            const IconComponent = tab.icon;
            const badgeCount = tab.baseHref ? badges[tab.baseHref] : undefined;

            const content = (
              <div className="relative flex flex-col items-center justify-center gap-0.5 w-full">
                <div
                  className={`relative flex items-center justify-center transition-all duration-200 ${
                    isActive
                      ? "h-10 w-10 rounded-full bg-[var(--color-brand-blue)] text-white shadow-[0_4px_14px_rgba(26,115,232,0.36)] scale-105"
                      : "h-7 w-7 text-[var(--text-muted)]"
                  }`}
                >
                  <IconComponent
                    className="h-[19px] w-[19px]"
                    style={{
                      strokeWidth: isActive ? 2.2 : 1.85,
                    }}
                  />

                  {!isActive && badgeCount && badgeCount > 0 ? (
                    <span
                      aria-label={`${badgeCount} unread`}
                      className="absolute -right-0.5 -top-0.5 flex h-[7px] w-[7px] rounded-full bg-[var(--color-brand-red)] ring-2 ring-[var(--surface-raised)]"
                    />
                  ) : null}
                </div>

                {!isActive ? (
                  <span className="truncate max-w-[60px] text-[10px] font-medium leading-tight tracking-tight text-[var(--text-muted)]">
                    {tab.label}
                  </span>
                ) : null}
              </div>
            );

            return (
              <Link
                key={tab.id}
                href={tab.href!}
                onClick={() => {
                  if (tab.baseHref && tab.baseHref !== pathname) {
                    setPendingHref(tab.baseHref);
                  }
                }}
                aria-label={tab.label}
                aria-current={isActive ? "page" : undefined}
                className="flex h-full flex-1 flex-col items-center justify-center select-none touch-manipulation active:scale-95 transition-transform focus:outline-none"
              >
                {content}
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
