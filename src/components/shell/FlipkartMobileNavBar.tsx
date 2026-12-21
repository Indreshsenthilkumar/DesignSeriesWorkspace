"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useMemo } from "react";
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

const PREFERRED_PRIMARY_ORDER = ["/dashboard", "/worklog", "/checkin", "/tasks"];

export function FlipkartMobileNavBar({
  studentNav = [],
  consoleNav = [],
  portalNavDisabled,
  badges = {},
  onMore,
  drawerOpen = false,
}: {
  studentNav?: NavItem[];
  consoleNav?: NavItem[];
  portalNavDisabled?: string | null;
  badges?: NavBadges;
  onMore: () => void;
  drawerOpen?: boolean;
}) {
  const pathname = usePathname();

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

    // 2. Backfill up to 4 allowed tabs from remaining studentNav or consoleNav (e.g., for Admins/Mentors)
    for (const item of [...allowedStudent, ...consoleNav]) {
      if (picked.length >= 4) break;
      if (usedHrefs.has(item.href)) continue;
      if (["/profile", "/notes"].includes(item.href)) continue;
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
      icon: LayoutGrid,
      isAction: true,
    });

    return picked;
  }, [studentNav, consoleNav, portalNavDisabled]);

  const activeIndex = useMemo(() => {
    if (drawerOpen) return tabs.length - 1;
    const matchIdx = tabs.findIndex(
      (t) =>
        !t.isAction &&
        t.baseHref &&
        (pathname === t.baseHref || pathname.startsWith(`${t.baseHref}/`))
    );
    return matchIdx >= 0 ? matchIdx : tabs.length - 1;
  }, [pathname, drawerOpen, tabs]);

  return (
    <nav
      aria-label="Mobile Bottom Navigation"
      className="fixed bottom-0 left-0 right-0 z-40 w-full md:hidden pointer-events-auto bg-[var(--surface-raised)] border-t border-[var(--line-default)] shadow-[0_-2px_12px_rgba(0,0,0,0.06)] pb-[env(safe-area-inset-bottom)]"
    >
      <div className="relative flex h-[58px] w-full items-center justify-around px-1.5">
        {tabs.map((tab, idx) => {
          const isActive = activeIndex === idx;
          const IconComponent = tab.icon;
          const badgeCount = tab.baseHref ? badges[tab.baseHref] : undefined;

          const content = (
            <div className="relative flex flex-col items-center justify-center gap-1 py-1 w-full">
              {/* Active Indicator Bar — shown ONLY on the active section */}
              {isActive ? (
                <span
                  aria-hidden="true"
                  className="absolute -top-1.5 h-[3px] w-8 rounded-b-full bg-[var(--color-brand-blue)]"
                />
              ) : null}

              {/* Icon — blue ONLY when user is in that section */}
              <div className="relative flex items-center justify-center">
                <IconComponent
                  className={`h-[20px] w-[20px] transition-transform duration-150 ${
                    isActive ? "scale-105" : "scale-100"
                  }`}
                  style={{
                    color: isActive ? "var(--color-brand-blue)" : "var(--text-muted)",
                    strokeWidth: isActive ? 2.3 : 1.8,
                  }}
                />

                {!isActive && badgeCount && badgeCount > 0 ? (
                  <span
                    aria-label={`${badgeCount} unread`}
                    className="absolute -right-1.5 -top-1 flex h-[7px] w-[7px] rounded-full bg-[var(--color-brand-red)]"
                  />
                ) : null}
              </div>

              {/* Text Label — blue ONLY when user is in that section */}
              <span
                className="truncate max-w-[68px] text-[10.5px] leading-tight tracking-tight transition-colors duration-150"
                style={{
                  color: isActive ? "var(--color-brand-blue)" : "var(--text-muted)",
                  fontWeight: isActive ? 650 : 500,
                }}
              >
                {tab.label}
              </span>
            </div>
          );

          if (tab.isAction) {
            return (
              <button
                key={tab.id}
                type="button"
                onClick={onMore}
                aria-label="Open More Menu"
                aria-pressed={isActive}
                className="flex h-full flex-1 flex-col items-center justify-center select-none touch-manipulation active:scale-95 transition-transform focus:outline-none"
              >
                {content}
              </button>
            );
          }

          return (
            <Link
              key={tab.id}
              href={tab.href!}
              prefetch={false}
              aria-current={isActive ? "page" : undefined}
              className="flex h-full flex-1 flex-col items-center justify-center select-none touch-manipulation active:scale-95 transition-transform focus:outline-none"
            >
              {content}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
