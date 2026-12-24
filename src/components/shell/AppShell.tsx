"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { LogoLockup } from "@/components/brand/Logo";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Icon } from "@/components/ui/Icon";
import { ThemeToggle } from "@/components/ui/Theme";
import { useToast } from "@/components/ui/Toast";
import { isActive, isPortalModuleEnabled, titleFor, type NavItem } from "@/lib/nav";
import { formatRewardPercent, ROLE_LABEL, type Role } from "@/lib/constants";
import { cn, shortYear } from "@/lib/utils";
import { formatDay } from "@/lib/dates";

import { CommandPalette } from "./CommandPalette";
import { Sidebar, type NavBadges } from "./Sidebar";
import { FlipkartMobileNavBar } from "./FlipkartMobileNavBar";
import { GmailMobileSearch } from "./GmailMobileSearch";
import { SupportNotificationListener } from "@/components/features/SupportNotificationListener";
import { SupportFloatingWidget } from "@/components/features/SupportFloatingWidget";
import {
  PushNotificationManager,
  deactivateCurrentDevicePush,
} from "@/components/features/PushNotificationManager";

const QuickQrFloatingWidget = dynamic(
  () => import("@/components/features/QuickQrFloatingWidget").then((m) => m.QuickQrFloatingWidget),
  { ssr: false }
);

export type ShellUser = {
  id: string;
  name: string;
  email: string;
  rollNo: string;
  role: string;
  domain: string;
  year: string;
  rewardPoints: number;
  mustChangePassword: boolean;
  portalNavDisabled?: string | null;
};

export function AppShell({
  user,
  studentNav,
  consoleNav,
  badges,
  today,
  hasOpenSupportTickets = true,
  canQuickCheckInQr = false,
  children,
}: {
  user: ShellUser;
  studentNav: NavItem[];
  consoleNav: NavItem[];
  badges: NavBadges;
  today: string;
  hasOpenSupportTickets?: boolean;
  canQuickCheckInQr?: boolean;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [badgeOverrides, setBadgeOverrides] = useState<NavBadges | null>(null);

  useEffect(() => {
    setBadgeOverrides(null);
  }, [badges]);

  useEffect(() => {
    const onBadgeUpdate = (e: Event) => {
      const detail = (e as CustomEvent<{ href?: string; delta?: number; value?: number }>).detail;
      const href = detail?.href;
      if (!href) return;
      setBadgeOverrides((prev) => {
        const base = prev ?? badges;
        const current = base[href] ?? 0;
        const nextVal =
          typeof detail.value === "number"
            ? Math.max(0, detail.value)
            : Math.max(0, current + (detail.delta ?? 0));
        return { ...base, [href]: nextVal };
      });
    };
    window.addEventListener("ds:badge-update", onBadgeUpdate);
    return () => window.removeEventListener("ds:badge-update", onBadgeUpdate);
  }, [badges]);

  const allNav = [...studentNav, ...consoleNav];
  const canSearchPeople = consoleNav.length > 0;

  // ⌘K / Ctrl-K anywhere.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Hide mobile bottom nav & floating buttons while typing into any input/textarea/select
  useEffect(() => {
    let blurTimer: number | null = null;
    const isEditable = (el: Element | null): boolean => {
      if (!el || !(el instanceof HTMLElement)) return false;
      if (el.isContentEditable) return true;
      const tag = el.tagName;
      if (tag === "TEXTAREA" || tag === "SELECT") {
        return !(el as HTMLTextAreaElement).disabled && !(el as HTMLTextAreaElement).readOnly;
      }
      if (tag === "INPUT") {
        const input = el as HTMLInputElement;
        if (input.disabled || input.readOnly) return false;
        const t = (input.type || "text").toLowerCase();
        return !["checkbox", "radio", "button", "submit", "reset", "file", "hidden", "range", "color"].includes(t);
      }
      return false;
    };

    const updateTypingState = () => {
      if (window.innerWidth >= 768) {
        document.documentElement.classList.remove("mobile-typing");
        return;
      }
      if (isEditable(document.activeElement)) {
        document.documentElement.classList.add("mobile-typing");
      } else {
        document.documentElement.classList.remove("mobile-typing");
      }
    };

    const onFocusIn = () => {
      if (blurTimer) {
        window.clearTimeout(blurTimer);
        blurTimer = null;
      }
      updateTypingState();
    };

    const onFocusOut = () => {
      if (blurTimer) window.clearTimeout(blurTimer);
      blurTimer = window.setTimeout(updateTypingState, 80);
    };

    document.addEventListener("focusin", onFocusIn, true);
    document.addEventListener("focusout", onFocusOut, true);
    window.addEventListener("resize", updateTypingState);
    return () => {
      if (blurTimer) window.clearTimeout(blurTimer);
      document.removeEventListener("focusin", onFocusIn, true);
      document.removeEventListener("focusout", onFocusOut, true);
      window.removeEventListener("resize", updateTypingState);
      document.documentElement.classList.remove("mobile-typing");
    };
  }, []);

  const activeBadges = useMemo(() => {
    const next = { ...(badgeOverrides ?? badges) };
    if (pathname.startsWith("/announcements")) next["/announcements"] = 0;
    if (pathname.startsWith("/support")) next["/support"] = 0;
    if (pathname.startsWith("/console/support")) next["/console/support"] = 0;
    return next;
  }, [badges, badgeOverrides, pathname]);

  const primary = (
    studentNav.length > 0
      ? [...studentNav.filter((i) => i.primary)]
      : [
          {
            href: "/dashboard",
            label: "Dashboard",
            icon: "grid" as const,
            description: "Mentor dashboard overview",
            primary: true,
          },
          ...consoleNav.filter((i) => i.primary),
        ]
  ).slice(0, 4);

  return (
    <div className="min-h-dvh">
      <Sidebar
        studentNav={studentNav}
        consoleNav={consoleNav}
        badges={activeBadges}
        footer={<UserCard user={user} />}
      />

      <div className="lg:pl-[256px]">
        <TopBar
          user={user}
          today={today}
          title={titleFor(pathname)}
          onOpenPalette={() => setPaletteOpen(true)}
          unread={activeBadges["/announcements"] ?? 0}
        />

        <main
          id="main"
          className="mx-auto w-full max-w-[1420px] px-3.5 sm:px-6 pt-3 sm:pt-6 pb-[calc(env(safe-area-inset-bottom)+100px)] md:pb-12"
        >
          {children}
        </main>
      </div>

      <SupportNotificationListener userRole={user.role} hasOpenTickets={hasOpenSupportTickets} />
      <PushNotificationManager userId={user.id} />

      {["STUDENT", "STUDENT_ADMIN", "MENTOR"].includes(user.role) &&
      isPortalModuleEnabled(user.portalNavDisabled, "/support") ? (
        <SupportFloatingWidget
          userId={user.id}
          pageTitle={titleFor(pathname)}
          initialUnreadCount={activeBadges["/support"] ?? 0}
        />
      ) : null}

      {canQuickCheckInQr &&
      ["SUPER_ADMIN", "ADMIN", "MENTOR", "STUDENT_ADMIN"].includes(user.role) &&
      consoleNav.some((item) => item.href === "/console/checkin") ? (
        <QuickQrFloatingWidget
          hasSupportWidget={
            ["STUDENT", "STUDENT_ADMIN", "MENTOR"].includes(user.role) &&
            isPortalModuleEnabled(user.portalNavDisabled, "/support")
          }
        />
      ) : null}

      <FlipkartMobileNavBar
        studentNav={studentNav}
        consoleNav={consoleNav}
        portalNavDisabled={user.portalNavDisabled}
        badges={activeBadges}
      />

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        navItems={allNav}
        canSearchPeople={canSearchPeople}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Top bar
// ---------------------------------------------------------------------------

function TopBar({
  user,
  today,
  title,
  onOpenPalette,
  unread,
}: {
  user: ShellUser;
  today: string;
  title: string;
  onOpenPalette: () => void;
  unread: number;
}) {
  return (
    <header
      className="topbar-surface sticky top-0 z-30 lg:border-b pt-[env(safe-area-inset-top)] backdrop-blur-xl"
      style={{
        borderColor: "var(--line-default)",
      }}
    >
      <div className="mx-auto flex w-full max-w-[1420px] items-center px-3 sm:px-4 lg:h-16 lg:px-6">
        {/* Mobile View Only: Unified Gmail Floating Search Bar */}
        <div className="w-full lg:hidden">
          <GmailMobileSearch
            user={user}
            title={title}
            unreadAnnouncements={unread}
            onOpenDrawer={() => {}}
          />
        </div>

        {/* Desktop View: Title + Central Google Search Pill + Actions */}
        <div className="hidden w-full items-center justify-between gap-4 lg:flex">
          <div className="min-w-0 w-48 shrink-0">
            <h1 className="truncate text-[18px] font-bold leading-tight text-[var(--text-strong)]">{title}</h1>
            <p className="text-[12px] font-medium text-[var(--text-muted)]">
              {formatDay(today, "long")}
            </p>
          </div>

          {/* Central Google Search Bar Pill */}
          <div className="flex-1 max-w-[620px]">
            <button
              onClick={onOpenPalette}
              className="flex h-11 w-full items-center gap-3 rounded-full border border-transparent bg-[var(--surface-inset)] hover:bg-[var(--surface-sunken)] hover:shadow-xs px-4 text-left text-[14px] text-[var(--text-muted)] transition-all cursor-pointer select-none"
            >
              <Icon name="search" className="h-4 w-4 text-[var(--text-faint)] shrink-0" />
              <span className="flex-1 truncate">Search in DesignSeries, students, logs...</span>
              <kbd className="hidden sm:inline-flex items-center gap-0.5 rounded-[6px] border border-[var(--line-default)] bg-[var(--surface-raised)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-faint)]">
                ⌘K
              </kbd>
            </button>
          </div>

          <div className="ml-auto flex items-center gap-1.5 shrink-0">
            {isPortalModuleEnabled(user.portalNavDisabled, "/notes") ? (
              <Link
                href="/notes"
                prefetch={false}
                title="My Notes"
                className="grid h-10 w-10 place-items-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-inset)]"
              >
                <Icon name="note" className="h-[18px] w-[18px]" />
              </Link>
            ) : null}

            {isPortalModuleEnabled(user.portalNavDisabled, "/announcements") ? (
              <Link
                href="/announcements"
                prefetch={false}
                aria-label={unread ? `Announcements, ${unread} unread` : "Announcements"}
                className="relative grid h-10 w-10 place-items-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-inset)]"
              >
                <Icon name="bell" className="h-[18px] w-[18px]" />
                {unread > 0 ? (
                  <span
                    className="absolute right-2 top-2 grid h-4 min-w-4 place-items-center rounded-full px-1 text-[9px] font-bold text-white"
                    style={{ background: "var(--color-brand-red)" }}
                  >
                    {unread > 9 ? "9+" : unread}
                  </span>
                ) : null}
              </Link>
            ) : null}

            <ThemeToggle compact />

            <UserMenu user={user} />
          </div>
        </div>
      </div>
    </header>
  );
}

// ---------------------------------------------------------------------------
// User menu
// ---------------------------------------------------------------------------

function UserMenu({ user }: { user: ShellUser }) {
  const [open, setOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const router = useRouter();
  const toast = useToast();

  useEffect(() => {
    if (!open) return;
    const onClick = () => setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("click", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const signOut = async () => {
    setSigningOut(true);
    try {
      await deactivateCurrentDevicePush();
      await fetch("/api/auth/logout", { method: "POST" });
      router.push("/login");
      router.refresh();
    } catch {
      toast.error("Could not sign out", "Check your connection and try again.");
      setSigningOut(false);
    }
  };

  return (
    <div className="relative ml-0.5" onClick={(e) => e.stopPropagation()}>
      <button
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Account menu"
        className="flex items-center gap-2 rounded-full p-0.5 transition-colors hover:bg-[var(--surface-inset)]"
      >
        <Avatar name={user.name} seed={user.id} size={32} />
        <Icon name="chevron-down" className="mr-1 hidden h-3.5 w-3.5 sm:block" style={{ color: "var(--text-faint)" }} />
      </button>

      {open ? (
        <div
          role="menu"
          className="animate-scale-in absolute right-0 top-[calc(100%+8px)] w-64 overflow-hidden rounded-[14px] border"
          style={{
            background: "var(--surface-raised)",
            borderColor: "var(--line-default)",
            boxShadow: "var(--shadow-pop)",
          }}
        >
          <div className="flex items-center gap-3 p-3.5" style={{ background: "var(--surface-inset)" }}>
            <Avatar name={user.name} seed={user.id} size={40} />
            <div className="min-w-0">
              <p className="truncate text-[13.5px] font-semibold" style={{ color: "var(--text-strong)" }}>
                {user.name}
              </p>
              <p className="truncate text-[11.5px]" style={{ color: "var(--text-muted)" }}>
                {user.email}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5 px-3.5 py-2.5">
            <Badge tone="blue">{ROLE_LABEL[user.role as Role] ?? user.role}</Badge>
            {user.year ? <Badge tone="slate">{shortYear(user.year)}</Badge> : null}
            <Badge tone="amber" icon="trophy">
              {formatRewardPercent(user.rewardPoints)}
            </Badge>
          </div>

          <div className="border-t p-1.5" style={{ borderColor: "var(--line-soft)" }}>
            {isPortalModuleEnabled(user.portalNavDisabled, "/profile") ? (
              <>
                <MenuLink href="/profile" icon="user" label="My profile" />
                <MenuLink href="/profile#security" icon="lock" label="Password & security" />
              </>
            ) : null}
            {isPortalModuleEnabled(user.portalNavDisabled, "/notes") ? (
              <MenuLink href="/notes" icon="note" label="My notes" />
            ) : null}
            <button
              role="menuitem"
              onClick={signOut}
              disabled={signingOut}
              className="flex w-full items-center gap-2.5 rounded-[9px] px-2.5 py-2 text-[13px] font-medium transition-colors hover:bg-[var(--surface-inset)] disabled:opacity-60"
              style={{ color: "var(--color-brand-red)" }}
            >
              <Icon name={signingOut ? "spinner" : "logout"} className={cn("h-4 w-4", signingOut && "animate-spin")} />
              Sign out
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function MenuLink({ href, icon, label }: { href: string; icon: "user" | "lock" | "note"; label: string }) {
  return (
    <Link
      role="menuitem"
      href={href}
      prefetch={false}
      className="flex items-center gap-2.5 rounded-[9px] px-2.5 py-2 text-[13px] font-medium transition-colors hover:bg-[var(--surface-inset)]"
      style={{ color: "var(--text-default)" }}
    >
      <Icon name={icon} className="h-4 w-4" style={{ color: "var(--text-muted)" }} />
      {label}
    </Link>
  );
}

/** Sidebar footer card — identity at a glance without opening a menu. */
function UserCard({ user }: { user: ShellUser }) {
  return (
    <Link
      href="/profile"
      prefetch={false}
      className="flex items-center gap-2.5 rounded-[11px] p-2 transition-colors hover:bg-[var(--surface-inset)]"
    >
      <Avatar name={user.name} seed={user.id} size={34} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[12.5px] font-semibold" style={{ color: "var(--text-strong)" }}>
          {user.name}
        </span>
        <span className="block truncate text-[11px]" style={{ color: "var(--text-muted)" }}>
          {ROLE_LABEL[user.role as Role] ?? user.role} · {formatRewardPercent(user.rewardPoints)}
        </span>
      </span>
      <Icon name="chevron-right" className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--text-faint)" }} />
    </Link>
  );
}

// Mobile drawer removed in favor of dedicated /more hub page.
