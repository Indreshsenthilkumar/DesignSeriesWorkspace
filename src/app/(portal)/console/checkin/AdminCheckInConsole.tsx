"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import QRCode from "qrcode";

import { PersonCell } from "@/components/ui/Avatar";
import { Badge, StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Field, Input, Select } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { StatGrid, StatTile } from "@/components/ui/StatTile";
import { TBody, TD, TH, THead, TR, Table, TableWrap } from "@/components/ui/Table";
import { useToast } from "@/components/ui/Toast";
import { formatDurationMinutes, formatIstTime, formatSixDigitCode } from "@/lib/checkin";
import { formatRewardPercent } from "@/lib/constants";
import { formatDay } from "@/lib/dates";
import { rotatingCodeAt, rotationWindow, secondsUntilNextRotation } from "@/lib/qr-rotation";
import { cn, shortYear } from "@/lib/utils";
import {
  CheckInMonthlyGrid,
  type CheckInGridLeave,
  type CheckInGridRecord,
  type CheckInGridStudent,
} from "./CheckInMonthlyGrid";

export type AdminQrSession = {
  id: string;
  date: string;
  type: "CHECK_IN" | "CHECK_OUT";
  token: string;
  label: string;
  isActive: boolean;
  autoRotateSec: number;
  /** Present for auto-rotating sessions: the live code is derived from it in the browser. */
  rotatingSecret: string | null;
  createdByName: string;
  updatedAt: string;
};

export type AdminCheckInSessionRow = {
  id: string;
  sessionNumber: number;
  checkInAt: string;
  checkOutAt: string | null;
  durationMinutes: number | null;
  status: string;
  source: string;
  correctionReason: string;
  correctedBy: string | null;
  correctedByName: string | null;
  correctedAt: string | null;
};

export type AdminCheckInRosterRow = {
  student: {
    id: string;
    name: string;
    rollNo: string;
    domain: string;
    year: string;
  };
  record: {
    id: string;
    date: string;
    checkInAt: string | null;
    checkOutAt: string | null;
    totalMinutes: number | null;
    completedSessionCount?: number;
    hasOpenSession?: boolean;
    isMultiSession?: boolean;
    checkoutOverride: boolean;
    checkoutOverrideNote: string;
    checkoutOverrideAt: string | null;
    unlockerName: string | null;
    blockedCheckoutAt: string | null;
    rewardPenalty: number | null;
    status: string;
    sessions?: AdminCheckInSessionRow[];
  } | null;
};

type RosterSegment = "ALL" | "CHECKED_IN" | "CHECKED_OUT" | "NEEDS_UNLOCK" | "NOT_CHECKED_IN";

function filterCheckInRows<T extends AdminCheckInRosterRow>(
  source: T[],
  filters: {
    search: string;
    domainFilter: string;
    yearFilter: string;
    statusSegment: RosterSegment;
  }
): T[] {
  const q = filters.search.trim().toLowerCase();
  return source.filter((r) => {
    if (filters.domainFilter !== "ALL" && r.student.domain !== filters.domainFilter) return false;
    if (filters.yearFilter !== "ALL" && r.student.year !== filters.yearFilter) return false;
    if (filters.statusSegment !== "ALL") {
      const rec = r.record;
      const done = Boolean(rec?.checkOutAt || rec?.status === "CHECKED_OUT");
      if (filters.statusSegment === "CHECKED_OUT" && !done) return false;
      if (filters.statusSegment === "CHECKED_IN" && (!rec?.checkInAt || done)) return false;
      if (filters.statusSegment === "NEEDS_UNLOCK") {
        const isAlert = Boolean(!rec?.checkInAt && !done && (rec?.blockedCheckoutAt || rec?.checkoutOverride));
        if (!isAlert) return false;
      }
      if (filters.statusSegment === "NOT_CHECKED_IN" && Boolean(rec?.checkInAt || done)) return false;
    }
    if (!q) return true;
    return `${r.student.name} ${r.student.rollNo} ${r.student.domain}`.toLowerCase().includes(q);
  });
}

export function AdminCheckInConsole({
  today,
  serverNow,
  initialSessions,
  initialRows,
  options,
}: {
  today: string;
  serverNow: number;
  initialSessions: AdminQrSession[];
  initialRows: AdminCheckInRosterRow[];
  options: { domains: string[]; years: string[] };
}) {
  const toast = useToast();

  const [tab, setTab] = useState<"qr" | "roster" | "monthly">("qr");
  const [qrMode, setQrMode] = useState<"CHECK_IN" | "CHECK_OUT">("CHECK_IN");
  const [createdInTab, setCreatedInTab] = useState<{ CHECK_IN: boolean; CHECK_OUT: boolean }>({
    CHECK_IN: false,
    CHECK_OUT: false,
  });
  const [sessions, setSessions] = useState<AdminQrSession[]>(initialSessions);
  const [autoRotateSec, setAutoRotateSec] = useState<number>(0);
  const [qrSvgUrl, setQrSvgUrl] = useState<string>("");
  const [kioskOpen, setKioskOpen] = useState(false);
  const [qrBusy, setQrBusy] = useState(false);
  const [countdown, setCountdown] = useState<number>(0);
  // Live code for auto-rotating sessions, computed locally (no API call per rotation).
  const [liveCode, setLiveCode] = useState<{ sessionId: string; code: string } | null>(null);
  // Correct for a kiosk whose clock is off; ignore small offsets that are just render latency.
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  useEffect(() => {
    const offset = serverNow - Date.now();
    setClockOffsetMs(Math.abs(offset) > 5_000 ? offset : 0);
  }, [serverNow]);

  // Roster state (People-page UI pattern)
  const [rosterDate, setRosterDate] = useState(today);
  const [rows, setRows] = useState<AdminCheckInRosterRow[]>(initialRows);
  useEffect(() => {
    setSessions(initialSessions);
  }, [initialSessions]);
  useEffect(() => {
    setRows(initialRows);
  }, [initialRows]);
  const [loadingRoster, setLoadingRoster] = useState(false);
  const [search, setSearch] = useState("");
  const [domainFilter, setDomainFilter] = useState("ALL");
  const [yearFilter, setYearFilter] = useState("ALL");
  const [statusSegment, setStatusSegment] = useState<RosterSegment>("ALL");

  // Monthly View state
  const [monthlyMonth, setMonthlyMonth] = useState(today.slice(0, 7));
  const [monthlyStudents, setMonthlyStudents] = useState<CheckInGridStudent[]>([]);
  const [monthlyRecords, setMonthlyRecords] = useState<CheckInGridRecord[]>([]);
  const [monthlyLeaves, setMonthlyLeaves] = useState<CheckInGridLeave[]>([]);
  const [loadingMonthly, setLoadingMonthly] = useState(false);

  // Unlock Check-Out Modal state
  const [unlockTarget, setUnlockTarget] = useState<AdminCheckInRosterRow | null>(null);
  const [unlockTargetDate, setUnlockTargetDate] = useState<string>(today);
  const [unlockNote, setUnlockNote] = useState("");
  const [manualCheckInTime, setManualCheckInTime] = useState("");
  const [unlockSaving, setUnlockSaving] = useState(false);
  const [markingUserId, setMarkingUserId] = useState<string | null>(null);

  // Student Session Timeline & Correction Modal state
  const [sessionModalTarget, setSessionModalTarget] = useState<AdminCheckInRosterRow | null>(null);
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [editInTime, setEditInTime] = useState("");
  const [editOutTime, setEditOutTime] = useState("");
  const [editReason, setEditReason] = useState("");
  const [newInTime, setNewInTime] = useState("");
  const [newOutTime, setNewOutTime] = useState("");
  const [newReason, setNewReason] = useState("");
  const [sessionSaving, setSessionSaving] = useState(false);

  const activeSession = useMemo(() => {
    if (!createdInTab[qrMode]) return null;
    const active = sessions.find((s) => s.type === qrMode && s.isActive);
    return active ?? null;
  }, [sessions, qrMode, createdInTab]);

  // Deactivate any QR generated in this tab if the admin closes or leaves the tab
  useEffect(() => {
    const handleTabClose = () => {
      const toClose = sessions.filter((s) => s.isActive && createdInTab[s.type]);
      for (const s of toClose) {
        try {
          void fetch("/api/console/checkin/qr", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: s.id, isActive: false }),
            keepalive: true,
          });
        } catch {
          // ignore
        }
      }
    };
    window.addEventListener("pagehide", handleTabClose);
    return () => window.removeEventListener("pagehide", handleTabClose);
  }, [sessions, createdInTab]);

  const isRotating = Boolean(activeSession?.autoRotateSec && activeSession.rotatingSecret);
  const displayCode = !activeSession
    ? ""
    : isRotating
      ? liveCode?.sessionId === activeSession.id
        ? liveCode.code
        : ""
      : activeSession.token;

  const qrPayloadUrl = useMemo(() => {
    if (!activeSession || !displayCode) return "";
    if (typeof window === "undefined") return displayCode;
    return `${window.location.origin}/checkin?qr=${encodeURIComponent(displayCode)}`;
  }, [activeSession, displayCode]);

  useEffect(() => {
    if (!activeSession || !qrPayloadUrl) {
      setQrSvgUrl("");
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(qrPayloadUrl, {
      width: 360,
      margin: 2,
      color: { dark: "#111827", light: "#ffffff" },
      errorCorrectionLevel: "M",
    })
      .then((url) => {
        if (!cancelled) setQrSvgUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrSvgUrl("");
      });
    return () => {
      cancelled = true;
    };
  }, [activeSession, qrPayloadUrl]);

  const mapApiSession = (s: {
    id: string;
    date: string;
    type: string;
    token: string;
    label: string;
    isActive: boolean;
    autoRotateSec: number;
    rotatingSecret?: string | null;
    createdBy?: { name: string };
    updatedAt: string;
  }): AdminQrSession => ({
    id: s.id,
    date: s.date,
    type: s.type as "CHECK_IN" | "CHECK_OUT",
    token: s.token,
    label: s.label,
    isActive: s.isActive,
    autoRotateSec: s.autoRotateSec,
    rotatingSecret: s.rotatingSecret ?? null,
    createdByName: s.createdBy?.name ?? "Admin",
    updatedAt: s.updatedAt,
  });

  const handleGenerateQr = async (type: "CHECK_IN" | "CHECK_OUT") => {
    setQrBusy(true);
    try {
      const res = await fetch("/api/console/checkin/qr", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type,
          date: today,
          autoRotateSec: activeSession?.autoRotateSec ?? autoRotateSec,
        }),
      });
      const json = await res.json();
      if (!json.ok) {
        toast.error("Could not generate QR", json.error);
        return;
      }
      const next = mapApiSession(json.data.session);
      setSessions((prev) => [
        next,
        ...prev.map((s) => (s.type === type ? { ...s, isActive: false } : s)),
      ]);
      setCreatedInTab((prev) => ({ ...prev, [type]: true }));
      setQrMode(type);
      toast.success(
        type === "CHECK_IN" ? "Dynamic Check-In QR Ready" : "Dynamic Check-Out QR Ready",
        next.autoRotateSec > 0
          ? `Code rotates every ${next.autoRotateSec}s`
          : `Live code: ${formatSixDigitCode(next.token)}`
      );
    } catch {
      toast.error("Network error");
    } finally {
      setQrBusy(false);
    }
  };

  const handleRotateQr = useCallback(
    async (session: AdminQrSession, silent = false) => {
      setQrBusy(true);
      try {
        const res = await fetch("/api/console/checkin/qr", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: session.id, action: "ROTATE" }),
        });
        const json = await res.json();
        if (!json.ok) {
          if (!silent) toast.error("Could not rotate QR", json.error);
          return;
        }
        const next = mapApiSession(json.data.session);
        setSessions((prev) => prev.map((s) => (s.id === next.id ? next : s)));
        if (!silent) {
          toast.success(
            "6-digit code refreshed",
            next.autoRotateSec > 0 ? "Previous codes are no longer valid" : formatSixDigitCode(next.token)
          );
        }
      } catch {
        if (!silent) toast.error("Network error");
      } finally {
        setQrBusy(false);
      }
    },
    [toast]
  );

  const handleToggleActive = async (session: AdminQrSession) => {
    setQrBusy(true);
    try {
      const res = await fetch("/api/console/checkin/qr", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: session.id,
          action: "TOGGLE_ACTIVE",
          isActive: !session.isActive,
        }),
      });
      const json = await res.json();
      if (!json.ok) {
        toast.error("Could not update QR status", json.error);
        return;
      }
      const next = mapApiSession(json.data.session);
      setSessions((prev) =>
        prev.map((s) =>
          s.id === next.id
            ? next
            : next.isActive && s.type === next.type
            ? { ...s, isActive: false }
            : s
        )
      );
      toast.success(next.isActive ? "QR activated" : "QR paused");
    } catch {
      toast.error("Network error");
    } finally {
      setQrBusy(false);
    }
  };

  const handleChangeAutoRotate = async (sec: number) => {
    setAutoRotateSec(sec);
    if (!activeSession) return;
    try {
      const res = await fetch("/api/console/checkin/qr", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: activeSession.id,
          action: "SET_AUTO_ROTATE",
          autoRotateSec: sec,
        }),
      });
      const json = await res.json();
      if (json.ok) {
        const next = mapApiSession(json.data.session);
        setSessions((prev) => prev.map((s) => (s.id === next.id ? next : s)));
        toast.success(
          sec === 0 ? "Auto-rotate turned off" : `Auto-rotate set to every ${sec}s`
        );
      }
    } catch {
      /* ignore */
    }
  };

  // Auto-rotating codes are derived locally from the session secret every window.
  // This replaces the old timer that PATCHed the API on every rotation.
  const rotatingSessionId = activeSession?.id;
  const rotatingSecret = activeSession?.rotatingSecret ?? null;
  const rotatingPeriod = activeSession?.autoRotateSec ?? 0;
  useEffect(() => {
    if (!rotatingSessionId || !rotatingSecret || rotatingPeriod <= 0) {
      setCountdown(0);
      return;
    }
    let cancelled = false;
    let lastWindow: number | null = null;
    const tick = () => {
      const nowMs = Date.now() + clockOffsetMs;
      setCountdown(secondsUntilNextRotation(rotatingPeriod, nowMs));
      const w = rotationWindow(rotatingPeriod, nowMs);
      if (w === lastWindow) return;
      lastWindow = w;
      rotatingCodeAt(rotatingSecret, rotatingPeriod, nowMs)
        .then((code) => {
          if (!cancelled) setLiveCode({ sessionId: rotatingSessionId, code });
        })
        .catch(() => {
          // crypto.subtle needs HTTPS (or localhost); without it the code cannot be derived.
          if (!cancelled) setLiveCode(null);
        });
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [rotatingSessionId, rotatingSecret, rotatingPeriod, clockOffsetMs]);

  const fetchRoster = async (targetDate: string) => {
    setLoadingRoster(true);
    try {
      const res = await fetch(`/api/console/checkin/records?date=${encodeURIComponent(targetDate)}`);
      const json = await res.json();
      if (json.ok) {
        setRows(json.data.rows);
      }
    } catch {
      toast.error("Could not load check-in roster");
    } finally {
      setLoadingRoster(false);
    }
  };

  const fetchMonthly = useCallback(async (targetMonth: string) => {
    setLoadingMonthly(true);
    try {
      const res = await fetch(`/api/console/checkin/records?month=${encodeURIComponent(targetMonth)}`);
      const json = await res.json();
      if (json.ok) {
        setMonthlyStudents(json.data.students ?? []);
        setMonthlyRecords(json.data.records ?? []);
        setMonthlyLeaves(json.data.leaves ?? []);
      }
    } catch {
      toast.error("Could not load monthly check-in records");
    } finally {
      setLoadingMonthly(false);
    }
  }, [toast]);

  const handleMonthlyMonthChange = (nextMonth: string) => {
    setMonthlyMonth(nextMonth);
    void fetchMonthly(nextMonth);
  };

  const handleRosterDateChange = (nextDate: string) => {
    setRosterDate(nextDate);
    void fetchRoster(nextDate);
  };

  const handleGrantOrRevokeOverride = async (
    row: AdminCheckInRosterRow,
    allowCheckout: boolean,
    note = "",
    manualIn = "",
    targetDate = rosterDate
  ) => {
    setUnlockSaving(true);
    try {
      const res = await fetch("/api/console/checkin/records", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: row.student.id,
          date: targetDate,
          allowCheckout,
          note,
          manualCheckInTime: manualIn,
        }),
      });
      const json = await res.json();
      if (!json.ok) {
        toast.error("Update failed", json.error);
        return;
      }
      toast.success(
        allowCheckout ? "Check-Out Unlocked" : "Unlock Revoked",
        allowCheckout
          ? `${row.student.name} can now scan Check-Out QR for ${formatDay(targetDate, "medium")}.`
          : `${row.student.name} requires Check-In before Check-Out again.`
      );
      setUnlockTarget(null);
      setUnlockNote("");
      setManualCheckInTime("");
      if (tab === "monthly") {
        await fetchMonthly(monthlyMonth);
      } else {
        await fetchRoster(targetDate);
      }
    } catch {
      toast.error("Network problem");
    } finally {
      setUnlockSaving(false);
    }
  };

  const handleToggleMarkPresent = async (
    row: AdminCheckInRosterRow,
    nextMarked: boolean,
    targetDate = rosterDate
  ) => {
    const key = `${row.student.id}::${targetDate}`;
    setMarkingUserId(key);
    try {
      const res = await fetch("/api/console/checkin/records", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: row.student.id,
          date: targetDate,
          marked: nextMarked,
        }),
      });
      const json = await res.json();
      if (!json.ok) {
        toast.error("Action blocked", json.error || "Unable to update check-in/out status");
        return;
      }
      if (targetDate === rosterDate) {
        setRows((prev) =>
          prev.map((r) =>
            r.student.id === row.student.id ? { ...r, record: json.data.record } : r
          )
        );
      }
      if (tab === "monthly") {
        await fetchMonthly(monthlyMonth);
      }
      toast.success(
        nextMarked ? "Marked Check-In & Out (0m)" : "Check-In & Out mark removed",
        `${row.student.name} · ${targetDate}`
      );
    } catch {
      toast.error("Network error");
    } finally {
      setMarkingUserId(null);
    }
  };

  // KPIs
  const checkedInCount = rows.filter((r) => Boolean(r.record?.checkInAt || r.record?.status === "CHECKED_OUT")).length;
  const checkedOutCount = rows.filter((r) => Boolean(r.record?.checkOutAt || r.record?.status === "CHECKED_OUT")).length;
  const blockedOrUnlockedCount = rows.filter(
    (r) => !r.record?.checkInAt && r.record?.status !== "CHECKED_OUT" && (r.record?.blockedCheckoutAt || r.record?.checkoutOverride)
  ).length;
  const durationRows = rows
    .map((r) => r.record?.totalMinutes)
    .filter((m): m is number => typeof m === "number" && m >= 0);
  const avgMinutes =
    durationRows.length > 0
      ? Math.round(durationRows.reduce((a, b) => a + b, 0) / durationRows.length)
      : null;

  const filteredRows = useMemo(
    () => filterCheckInRows(rows, { search, domainFilter, yearFilter, statusSegment }),
    [rows, search, domainFilter, yearFilter, statusSegment]
  );

  const filtersActive = Boolean(
    search.trim() ||
      domainFilter !== "ALL" ||
      yearFilter !== "ALL" ||
      statusSegment !== "ALL"
  );

  const resetRosterFilters = () => {
    setSearch("");
    setDomainFilter("ALL");
    setYearFilter("ALL");
    setStatusSegment("ALL");
  };

  return (
    <div className="space-y-5">
      <StatGrid>
        <StatTile
          label="Checked In"
          value={checkedInCount}
          unit={`/ ${rows.length}`}
          icon="check-circle"
          tone="blue"
          caption={`On ${formatDay(rosterDate, "short")}`}
        />
        <StatTile
          label="Checked Out"
          value={checkedOutCount}
          icon="check"
          tone="green"
          caption="Completed Check-In → Out"
        />
        <StatTile
          label="Avg Session Hours"
          value={formatDurationMinutes(avgMinutes)}
          icon="clock"
          tone="amber"
          caption={`${durationRows.length} completed sessions`}
        />
        <StatTile
          label="Blocked / Unlocked"
          value={blockedOrUnlockedCount}
          icon="alert"
          tone={blockedOrUnlockedCount > 0 ? "red" : "slate"}
          caption="Missing check-in attention"
        />
      </StatGrid>

      {/* Google-style segmented navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="inline-flex items-center gap-1 rounded-full border p-1"
          style={{ borderColor: "var(--line-default)", background: "var(--surface-raised)" }}
        >
          <button
            type="button"
            onClick={() => setTab("qr")}
            className={cn(
              "inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-[13px] font-semibold transition-colors cursor-pointer",
              tab === "qr"
                ? "bg-[#1a73e8] text-white shadow-xs"
                : "text-[var(--text-muted)] hover:text-[var(--text-strong)]"
            )}
          >
            <Icon name="qr" className="h-4 w-4" />
            Live Dynamic QR
          </button>
          <button
            type="button"
            onClick={() => setTab("roster")}
            className={cn(
              "inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-[13px] font-semibold transition-colors cursor-pointer",
              tab === "roster"
                ? "bg-[#1a73e8] text-white shadow-xs"
                : "text-[var(--text-muted)] hover:text-[var(--text-strong)]"
            )}
          >
            <Icon name="users" className="h-4 w-4" />
            Daily Roster &amp; Checkout Unlock
            {blockedOrUnlockedCount > 0 ? (
              <span className="rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] font-bold text-white leading-none">
                {blockedOrUnlockedCount}
              </span>
            ) : null}
          </button>
          <button
            type="button"
            onClick={() => {
              setTab("monthly");
              if (monthlyStudents.length === 0 && !loadingMonthly) {
                void fetchMonthly(monthlyMonth);
              }
            }}
            className={cn(
              "inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-[13px] font-semibold transition-colors cursor-pointer",
              tab === "monthly"
                ? "bg-[#1a73e8] text-white shadow-xs"
                : "text-[var(--text-muted)] hover:text-[var(--text-strong)]"
            )}
          >
            <Icon name="calendar" className="h-4 w-4" />
            Monthly View
          </button>
        </div>
      </div>

      {/* ------------------------------------------------------------------ */}
      {/* TAB 1: DYNAMIC QR STUDIO (6-DIGIT NUMERIC + 10s AUTO-ROTATE)       */}
      {/* ------------------------------------------------------------------ */}
      {tab === "qr" ? (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
          {/* Controls Card */}
          <Card className="p-5 sm:p-6 rounded-[20px] space-y-5">
            <CardHeader
              icon="qr"
              title="Dynamic QR Controls"
              subtitle={`Today's session (${formatDay(today, "long")}). 6-digit numeric dynamic code updates automatically when rotated.`}
            />

            <div>
              <p className="mb-2 text-[11.5px] font-bold uppercase tracking-wider text-[var(--text-faint)]">
                1. Choose QR Mode
              </p>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setQrMode("CHECK_IN")}
                  className={cn(
                    "flex flex-col items-start gap-1 rounded-2xl border p-3.5 text-left transition-all cursor-pointer",
                    qrMode === "CHECK_IN"
                      ? "border-[#1a73e8] bg-[#1a73e8]/10 shadow-xs"
                      : "border-[var(--line-soft)] bg-[var(--surface-sunken)] hover:border-[var(--line-default)]"
                  )}
                >
                  <div className="flex w-full items-center justify-between gap-1">
                    <span className="text-[13.5px] font-bold text-[var(--text-strong)]">
                      Check-In QR
                    </span>
                    <Badge tone={sessions.some((s) => s.type === "CHECK_IN" && s.isActive) ? "blue" : "slate"}>
                      {sessions.some((s) => s.type === "CHECK_IN" && s.isActive) ? "Live" : "Idle"}
                    </Badge>
                  </div>
                  <p className="text-[11.5px] text-[var(--text-muted)]">
                    Students scan on arrival to log Check-In time.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setQrMode("CHECK_OUT")}
                  className={cn(
                    "flex flex-col items-start gap-1 rounded-2xl border p-3.5 text-left transition-all cursor-pointer",
                    qrMode === "CHECK_OUT"
                      ? "border-emerald-500 bg-emerald-500/10 shadow-xs"
                      : "border-[var(--line-soft)] bg-[var(--surface-sunken)] hover:border-[var(--line-default)]"
                  )}
                >
                  <div className="flex w-full items-center justify-between gap-1">
                    <span className="text-[13.5px] font-bold text-[var(--text-strong)]">
                      Check-Out QR
                    </span>
                    <Badge tone={sessions.some((s) => s.type === "CHECK_OUT" && s.isActive) ? "green" : "slate"}>
                      {sessions.some((s) => s.type === "CHECK_OUT" && s.isActive) ? "Live" : "Idle"}
                    </Badge>
                  </div>
                  <p className="text-[11.5px] text-[var(--text-muted)]">
                    Requires prior Check-In unless unlocked by admin.
                  </p>
                </button>
              </div>
            </div>

            <Field
              label="2. Dynamic Auto-Rotate Interval"
              htmlFor="qr-rotate"
              help="Choose how often the 6-digit numeric QR rotates to prevent screenshot sharing."
            >
              <Select
                id="qr-rotate"
                value={String(activeSession?.autoRotateSec ?? autoRotateSec)}
                onChange={(e) => void handleChangeAutoRotate(Number(e.target.value))}
              >
                <option value="0">Manual refresh only</option>
                <option value="10">Every 10 seconds</option>
                <option value="30">Every 30 seconds</option>
                <option value="60">Every 60 seconds</option>
                <option value="120">Every 2 minutes</option>
              </Select>
            </Field>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <Button
                variant="primary"
                icon="qr"
                loading={qrBusy}
                onClick={() => void handleGenerateQr(qrMode)}
              >
                {activeSession
                  ? `Generate New ${qrMode === "CHECK_IN" ? "Check-In" : "Check-Out"} QR`
                  : `Create ${qrMode === "CHECK_IN" ? "Check-In" : "Check-Out"} QR`}
              </Button>

              {activeSession ? (
                <>
                  <Button
                    variant="secondary"
                    icon="refresh"
                    disabled={qrBusy}
                    onClick={() => void handleRotateQr(activeSession)}
                  >
                    Regenerate Code
                  </Button>
                  <Button
                    variant="danger"
                    disabled={qrBusy}
                    onClick={async () => {
                      await handleToggleActive({ ...activeSession, isActive: true });
                      setCreatedInTab((prev) => ({ ...prev, [activeSession.type]: false }));
                    }}
                  >
                    Cancel QR
                  </Button>
                </>
              ) : null}
            </div>
          </Card>

          {/* Live QR Display Card */}
          <Card className="p-5 sm:p-6 rounded-[20px] flex flex-col items-center justify-center text-center">
            {activeSession && qrSvgUrl ? (
              <div className="w-full max-w-sm space-y-4">
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <Badge tone={activeSession.type === "CHECK_IN" ? "blue" : "green"} dot>
                    {activeSession.type === "CHECK_IN" ? "CHECK-IN QR" : "CHECK-OUT QR"}
                  </Badge>
                  <Badge tone={activeSession.isActive ? "green" : "red"}>
                    {activeSession.isActive ? "Active" : "Paused"}
                  </Badge>
                  {countdown > 0 ? (
                    <Badge tone="amber" icon="clock">
                      Next code in {countdown}s
                    </Badge>
                  ) : null}
                </div>

                <div className="mx-auto inline-block rounded-3xl border-2 border-[var(--line-default)] bg-white p-4 shadow-sm">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={qrSvgUrl}
                    alt={`${activeSession.type} Dynamic QR`}
                    className={cn(
                      "h-56 w-56 sm:h-64 sm:w-64 transition-opacity",
                      !activeSession.isActive && "opacity-35 grayscale"
                    )}
                  />
                </div>

                {/* Large 6-digit numeric code display */}
                <div className="rounded-2xl border border-[var(--line-soft)] bg-[var(--surface-sunken)] px-4 py-3 space-y-1">
                  <p className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--text-faint)]">
                    6-Digit Live Code
                  </p>
                  <p
                    data-qr-code
                    className="text-[28px] font-extrabold tracking-[0.2em] text-[var(--text-strong)] tabular-nums"
                  >
                    {formatSixDigitCode(displayCode)}
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      navigator.clipboard?.writeText(displayCode);
                      toast.success("Copied 6-digit code", formatSixDigitCode(displayCode));
                    }}
                  >
                    Copy Code
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => setKioskOpen(true)}>
                    Fullscreen Display
                  </Button>
                </div>
              </div>
            ) : (
              <div className="py-12 space-y-3 max-w-xs">
                <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-[var(--surface-sunken)] text-[var(--text-faint)]">
                  <Icon name="qr" className="h-7 w-7" />
                </div>
                <p className="text-[14px] font-bold text-[var(--text-strong)]">
                  No {qrMode === "CHECK_IN" ? "Check-In" : "Check-Out"} QR generated for today
                </p>
                <p className="text-[12px] text-[var(--text-muted)]">
                  Click &ldquo;Create {qrMode === "CHECK_IN" ? "Check-In" : "Check-Out"} QR&rdquo; on the left so students can scan or enter the 6-digit code.
                </p>
              </div>
            )}
          </Card>
        </div>
      ) : tab === "monthly" ? (
        /* ------------------------------------------------------------------ */
        /* TAB 3: MONTHLY MATRIX OVERVIEW (WORKLOG-STYLE GRID)                */
        /* ------------------------------------------------------------------ */
        <CheckInMonthlyGrid
          students={monthlyStudents}
          records={monthlyRecords}
          leaves={monthlyLeaves}
          month={monthlyMonth}
          loading={loadingMonthly}
          onMonthChange={handleMonthlyMonthChange}
          onRefresh={() => void fetchMonthly(monthlyMonth)}
          options={options}
        />
      ) : (
        /* ------------------------------------------------------------------ */
        /* TAB 2: DAILY ROSTER                                                */
        /* ------------------------------------------------------------------ */
        <div className="space-y-4">
          {/* Toolbar Card matching PeopleClient.tsx */}
          <section className="surface relative z-20 rounded-[20px] border border-[var(--line-default)] p-5 sm:p-6 shadow-card">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between pb-3 mb-3 border-b border-[var(--line-soft)]">
              <div className="flex items-center gap-2.5">
                <h2 className="text-sm font-bold tracking-tight text-[var(--text-strong)]">
                  Daily Check-In Roster ({filteredRows.length})
                </h2>
                <span className="text-[12px] text-[var(--text-faint)]">
                  {formatDay(rosterDate, "medium")}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  icon="refresh"
                  loading={loadingRoster}
                  onClick={() => void fetchRoster(rosterDate)}
                >
                  Refresh
                </Button>
              </div>
            </div>

            {/* Desktop Filter Grid */}
            <div className="hidden sm:grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              <Input
                icon="search"
                placeholder="Search name, roll no, domain…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Search students"
              />
              <Input
                type="date"
                value={rosterDate}
                max={today}
                onChange={(e) => handleRosterDateChange(e.target.value)}
                aria-label="Filter by date"
              />
              <Select
                value={domainFilter}
                onChange={(e) => setDomainFilter(e.target.value)}
                aria-label="Filter by domain"
              >
                <option value="ALL">All domains</option>
                {options.domains.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </Select>
              <Select
                value={yearFilter}
                onChange={(e) => setYearFilter(e.target.value)}
                aria-label="Filter by year"
              >
                <option value="ALL">All years</option>
                {options.years.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </Select>
            </div>

            {/* Mobile Search + Compact Filter Chips */}
            <div className="sm:hidden flex flex-col gap-2 min-w-0 w-full">
              <Input
                icon="search"
                placeholder="Search name, roll no…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Search students"
              />
              <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none py-1 min-w-0 w-full">
                <input
                  type="date"
                  value={rosterDate}
                  max={today}
                  onChange={(e) => handleRosterDateChange(e.target.value)}
                  className="shrink-0 rounded-full border border-[var(--line-default)] bg-[var(--surface-sunken)] px-3 py-1.5 text-xs font-semibold text-[var(--text-default)]"
                />
                <select
                  value={domainFilter}
                  onChange={(e) => setDomainFilter(e.target.value)}
                  className="shrink-0 rounded-full border border-[var(--line-default)] bg-[var(--surface-sunken)] px-3 py-1.5 text-xs font-semibold text-[var(--text-default)]"
                >
                  <option value="ALL">Domain: All</option>
                  {options.domains.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
                <select
                  value={yearFilter}
                  onChange={(e) => setYearFilter(e.target.value)}
                  className="shrink-0 rounded-full border border-[var(--line-default)] bg-[var(--surface-sunken)] px-3 py-1.5 text-xs font-semibold text-[var(--text-default)]"
                >
                  <option value="ALL">Year: All</option>
                  {options.years.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Status Segment Bar (PeopleClient pattern) */}
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
              <div
                className="flex flex-wrap items-center gap-1 rounded-[10px] border p-0.5"
                style={{ borderColor: "var(--line-default)" }}
              >
                {(
                  [
                    { key: "ALL", label: "Everyone" },
                    { key: "CHECKED_IN", label: "Checked In" },
                    { key: "CHECKED_OUT", label: "Checked Out" },
                    { key: "NEEDS_UNLOCK", label: `Needs Unlock (${blockedOrUnlockedCount})` },
                    { key: "NOT_CHECKED_IN", label: "Not Checked In" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setStatusSegment(opt.key)}
                    className="h-8 rounded-[8px] px-3 text-[12px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
                    style={{
                      background: statusSegment === opt.key ? "var(--accent-soft)" : "transparent",
                      color: statusSegment === opt.key ? "var(--accent)" : "var(--text-muted)",
                    }}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {filtersActive ? (
                <button
                  type="button"
                  onClick={resetRosterFilters}
                  className="text-[12px] font-semibold hover:underline cursor-pointer"
                  style={{ color: "var(--accent)" }}
                >
                  Reset filters
                </button>
              ) : null}

              <span className="ml-auto text-[12px] font-medium" style={{ color: "var(--text-faint)" }}>
                Showing {filteredRows.length} of {rows.length}
              </span>
            </div>
          </section>

          {/* Roster Content */}
          {loadingRoster ? (
            <Card className="py-12 text-center text-[13px] text-[var(--text-faint)]">
              Loading check-in roster…
            </Card>
          ) : filteredRows.length === 0 ? (
            <Card>
              <EmptyState
                icon="users"
                title="No students match these filters"
                description="Try clearing the search query, picking another date, or changing the status tab."
              />
            </Card>
          ) : (
            <>
              {/* Desktop Table (lg+) matching PeopleClient.tsx */}
              <div className="hidden lg:block">
                <TableWrap>
                  <Table>
                    <THead>
                      <TR>
                        <TH className="px-3">Student</TH>
                        <TH className="px-2.5 text-center">Mark In/Out</TH>
                        <TH className="px-2.5">First In</TH>
                        <TH className="px-2.5">Last Out</TH>
                        <TH className="px-2.5 text-center">Sessions</TH>
                        <TH className="px-2.5">Total</TH>
                        <TH className="px-2.5">Status</TH>
                        <TH className="px-2.5">Penalty</TH>
                        <TH className="px-3 text-right">Action</TH>
                      </TR>
                    </THead>
                    <TBody>
                      {filteredRows.map((row) => {
                        const rec = row.record;
                        const rowDate = rosterDate;
                        const isCheckedOut = Boolean(rec?.checkOutAt || rec?.status === "CHECKED_OUT");
                        const isCheckedIn = Boolean(rec?.checkInAt && !isCheckedOut);
                        const isUnlocked = Boolean(!rec?.checkInAt && rec?.checkoutOverride && !isCheckedOut);
                        const isBlocked = Boolean(!rec?.checkInAt && rec?.blockedCheckoutAt && !rec?.checkoutOverride);
                        const hasScannedTimes = Boolean(rec?.checkInAt || rec?.checkOutAt);
                        const rowKey = `${row.student.id}::${rowDate}`;

                        return (
                          <TR key={rowKey} interactive>
                            <TD className="px-3">
                              <PersonCell
                                name={row.student.name}
                                seed={row.student.id}
                                meta={`${row.student.rollNo} · ${shortYear(row.student.year)}`}
                              />
                              {row.student.domain ? (
                                <div className="mt-0.5 pl-[42px] text-[10.5px] text-[var(--text-faint)] truncate max-w-[230px]">
                                  {row.student.domain}
                                </div>
                              ) : null}
                            </TD>
                            <TD className="px-2.5 text-center">
                              <input
                                type="checkbox"
                                checked={isCheckedOut}
                                disabled={markingUserId === rowKey || (isCheckedOut && hasScannedTimes)}
                                onChange={(e) => void handleToggleMarkPresent(row, e.target.checked, rowDate)}
                                aria-label={`Mark check-in and check-out for ${row.student.name}`}
                                title={
                                  isCheckedOut && hasScannedTimes
                                    ? "Already checked out via QR"
                                    : "Mark Check-In & Check-Out (0h, no timestamp)"
                                }
                                className="h-4 w-4 rounded border-[var(--line-default)] accent-[#1a73e8] cursor-pointer disabled:opacity-50"
                              />
                            </TD>
                            <TD className="px-2.5 text-[12px] font-semibold whitespace-nowrap tabular-nums">
                              {formatIstTime(rec?.checkInAt)}
                            </TD>
                            <TD className="px-2.5 text-[12px] font-semibold whitespace-nowrap tabular-nums">
                              {formatIstTime(rec?.checkOutAt)}
                            </TD>
                            <TD className="px-2.5 text-center whitespace-nowrap">
                              {rec?.isMultiSession ? (
                                <span className="inline-flex items-center gap-1 text-[12px] font-semibold tabular-nums">
                                  <span>{rec.completedSessionCount ?? 0}</span>
                                  {rec.hasOpenSession ? (
                                    <Badge tone="amber">1 open</Badge>
                                  ) : null}
                                </span>
                              ) : (
                                <span className="text-[11.5px] text-[var(--text-faint)]">
                                  {rec?.checkInAt ? "1" : "0"}
                                </span>
                              )}
                            </TD>
                            <TD className="px-2.5 whitespace-nowrap">
                              {rec?.totalMinutes !== null && rec?.totalMinutes !== undefined ? (
                                <span className="inline-flex items-center rounded-full bg-[#1a73e8]/10 px-2 py-0.5 text-[11.5px] font-bold text-[#1a73e8] tabular-nums">
                                  {formatDurationMinutes(rec.totalMinutes)}
                                </span>
                              ) : (
                                <span className="text-[12px] text-[var(--text-faint)]">—</span>
                              )}
                            </TD>
                            <TD className="px-2.5 whitespace-nowrap">
                              {isCheckedOut ? (
                                <StatusBadge status="DONE" label="Checked Out" />
                              ) : isCheckedIn ? (
                                <StatusBadge status="IN_PROGRESS" label="Checked In" />
                              ) : isUnlocked ? (
                                <StatusBadge status="SUBMITTED" label="Unlocked" />
                              ) : isBlocked ? (
                                <StatusBadge status="OVERDUE" label="Blocked" />
                              ) : (
                                <Badge tone="slate">Not Checked In</Badge>
                              )}
                            </TD>
                            <TD className="px-2.5 text-[12px] text-[var(--text-faint)] whitespace-nowrap">
                              {rec?.rewardPenalty != null && rec.rewardPenalty > 0
                                ? `-${formatRewardPercent(rec.rewardPenalty)}`
                                : "—"}
                            </TD>
                            <TD className="px-3 whitespace-nowrap">
                              <div className="flex justify-end gap-1">
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  onClick={() => {
                                    setSessionModalTarget(row);
                                    setEditingSessionId(null);
                                    setEditReason("");
                                    setNewInTime("");
                                    setNewOutTime("");
                                    setNewReason("");
                                  }}
                                >
                                  Sessions
                                </Button>
                                {isCheckedOut ? (
                                  <span className="text-[11.5px] font-medium text-[var(--text-faint)] self-center">
                                    Done
                                  </span>
                                ) : isUnlocked ? (
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    disabled={unlockSaving}
                                    onClick={() => void handleGrantOrRevokeOverride(row, false, "", "", rowDate)}
                                  >
                                    Lock Back
                                  </Button>
                                ) : !rec?.checkInAt ? (
                                  <Button
                                    size="sm"
                                    variant={isBlocked ? "danger" : "secondary"}
                                    onClick={() => {
                                      setUnlockTarget(row);
                                      setUnlockTargetDate(rowDate);
                                      setUnlockNote("");
                                      setManualCheckInTime("");
                                    }}
                                  >
                                    Allow Out
                                  </Button>
                                ) : null}
                              </div>
                            </TD>
                          </TR>
                        );
                      })}
                    </TBody>
                  </Table>
                </TableWrap>
              </div>

              {/* Mobile & Tablet Cards (< lg) matching PeopleClient.tsx */}
              <ul className="grid min-w-0 gap-2.5 sm:grid-cols-2 lg:hidden">
                {filteredRows.map((row) => {
                  const rec = row.record;
                  const rowDate = rosterDate;
                  const isCheckedOut = Boolean(rec?.checkOutAt || rec?.status === "CHECKED_OUT");
                  const isCheckedIn = Boolean(rec?.checkInAt && !isCheckedOut);
                  const isUnlocked = Boolean(!rec?.checkInAt && rec?.checkoutOverride && !isCheckedOut);
                  const isBlocked = Boolean(!rec?.checkInAt && rec?.blockedCheckoutAt && !rec?.checkoutOverride);
                  const hasScannedTimes = Boolean(rec?.checkInAt || rec?.checkOutAt);
                  const rowKey = `${row.student.id}::${rowDate}`;

                  return (
                    <li key={rowKey} className="surface-flat min-w-0 overflow-hidden p-3.5 space-y-3">
                      <div className="flex min-w-0 items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <PersonCell
                            name={row.student.name}
                            seed={row.student.id}
                            meta={`${row.student.rollNo} · ${shortYear(row.student.year)}`}
                          />
                        </div>
                        {isCheckedOut ? (
                          <Badge tone="green">Checked Out</Badge>
                        ) : isCheckedIn ? (
                          <Badge tone="blue">Checked In</Badge>
                        ) : isUnlocked ? (
                          <Badge tone="amber">Unlocked</Badge>
                        ) : isBlocked ? (
                          <Badge tone="red">Blocked</Badge>
                        ) : (
                          <Badge tone="slate">Not In</Badge>
                        )}
                      </div>

                      <div className="grid grid-cols-3 gap-2 rounded-xl border border-[var(--line-soft)] bg-[var(--surface-sunken)]/60 p-2 text-center">
                        <div>
                          <p className="text-[9.5px] font-bold uppercase tracking-wider text-[var(--text-faint)]">
                            Check-In
                          </p>
                          <p className="mt-0.5 text-[12px] font-semibold text-[var(--text-strong)] tabular-nums">
                            {formatIstTime(rec?.checkInAt)}
                          </p>
                        </div>
                        <div className="border-x border-[var(--line-soft)]">
                          <p className="text-[9.5px] font-bold uppercase tracking-wider text-[var(--text-faint)]">
                            Check-Out
                          </p>
                          <p className="mt-0.5 text-[12px] font-semibold text-[var(--text-strong)] tabular-nums">
                            {formatIstTime(rec?.checkOutAt)}
                          </p>
                        </div>
                        <div>
                          <p className="text-[9.5px] font-bold uppercase tracking-wider text-[var(--text-faint)]">
                            Hours
                          </p>
                          <p className="mt-0.5 text-[12px] font-bold text-[#1a73e8] tabular-nums">
                            {formatDurationMinutes(rec?.totalMinutes)}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <label className="inline-flex items-center gap-2 text-[11.5px] font-medium text-[var(--text-default)] cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={isCheckedOut}
                            disabled={markingUserId === rowKey || (isCheckedOut && hasScannedTimes)}
                            onChange={(e) => void handleToggleMarkPresent(row, e.target.checked, rowDate)}
                            className="h-4 w-4 rounded border-[var(--line-default)] accent-[#1a73e8] disabled:opacity-50"
                          />
                          <span>Mark In/Out (0m)</span>
                        </label>
                        {isCheckedOut ? (
                          <span className="text-[11px] font-semibold text-emerald-600">Done</span>
                        ) : isUnlocked ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={unlockSaving}
                            onClick={() => void handleGrantOrRevokeOverride(row, false, "", "", rowDate)}
                          >
                            Lock Back
                          </Button>
                        ) : !rec?.checkInAt ? (
                          <Button
                            size="sm"
                            variant={isBlocked ? "danger" : "secondary"}
                            onClick={() => {
                              setUnlockTarget(row);
                              setUnlockTargetDate(rowDate);
                              setUnlockNote("");
                              setManualCheckInTime("");
                            }}
                          >
                            Allow Check-Out
                          </Button>
                        ) : (
                          <span className="text-[11px] text-[var(--text-muted)]">Awaiting exit</span>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </div>
      )}

      {/* Student Session Timeline & Correction Modal */}
      <Modal
        open={Boolean(sessionModalTarget)}
        onClose={() => setSessionModalTarget(null)}
        title={`Attendance Sessions — ${sessionModalTarget?.student.name ?? ""}`}
        description={`${sessionModalTarget?.student.rollNo ?? ""} · ${formatDay(rosterDate, "long")}`}
        size="lg"
      >
        {sessionModalTarget ? (() => {
          const rec = sessionModalTarget.record;
          const sessList = rec?.sessions ?? [];
          const toIstHHMM = (iso: string | null) => {
            if (!iso) return "";
            const d = new Date(iso);
            const parts = new Intl.DateTimeFormat("en-GB", {
              timeZone: "Asia/Kolkata",
              hour: "2-digit",
              minute: "2-digit",
              hour12: false,
            }).formatToParts(d);
            const hh = parts.find((p) => p.type === "hour")?.value ?? "09";
            const mm = parts.find((p) => p.type === "minute")?.value ?? "00";
            return `${hh}:${mm}`;
          };

          const saveSessionEdit = async (sessionId: string) => {
            if (editReason.trim().length < 4) {
              toast.warning("Reason required", "Enter at least 4 characters explaining this correction.");
              return;
            }
            setSessionSaving(true);
            try {
              const res = await fetch("/api/console/checkin/records", {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  action: "CORRECT_SESSION",
                  sessionId,
                  checkInTime: editInTime,
                  checkOutTime: editOutTime,
                  reason: editReason.trim(),
                }),
              });
              const json = await res.json();
              if (!json.ok) {
                toast.error("Correction failed", json.error);
                return;
              }
              const updatedRec = json.data.record;
              setRows((prev) =>
                prev.map((r) =>
                  r.student.id === sessionModalTarget.student.id ? { ...r, record: updatedRec } : r
                )
              );
              setSessionModalTarget((prev) => (prev ? { ...prev, record: updatedRec } : null));
              setEditingSessionId(null);
              toast.success("Session updated", "Daily summary and reward status recalculated.");
            } catch {
              toast.error("Network error");
            } finally {
              setSessionSaving(false);
            }
          };

          const addAdminSession = async () => {
            if (!newInTime) {
              toast.warning("Check-In time required", "Select a Check-In time.");
              return;
            }
            if (newReason.trim().length < 4) {
              toast.warning("Reason required", "Enter at least 4 characters explaining why this session is added.");
              return;
            }
            setSessionSaving(true);
            try {
              const res = await fetch("/api/console/checkin/records", {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  action: "CREATE_SESSION",
                  userId: sessionModalTarget.student.id,
                  date: rosterDate,
                  checkInTime: newInTime,
                  checkOutTime: newOutTime,
                  reason: newReason.trim(),
                }),
              });
              const json = await res.json();
              if (!json.ok) {
                toast.error("Could not add session", json.error);
                return;
              }
              const updatedRec = json.data.record;
              setRows((prev) =>
                prev.map((r) =>
                  r.student.id === sessionModalTarget.student.id ? { ...r, record: updatedRec } : r
                )
              );
              setSessionModalTarget((prev) => (prev ? { ...prev, record: updatedRec } : null));
              setNewInTime("");
              setNewOutTime("");
              setNewReason("");
              toast.success("Session added", "Daily summary and audit log updated.");
            } catch {
              toast.error("Network error");
            } finally {
              setSessionSaving(false);
            }
          };

          return (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--line-soft)] bg-[var(--surface-sunken)] p-3 text-[12.5px]">
                <span>
                  Completed: <strong>{rec?.completedSessionCount ?? 0}</strong> · Total Duration:{" "}
                  <strong>{formatDurationMinutes(rec?.totalMinutes)}</strong>
                </span>
                {rec?.hasOpenSession ? (
                  <Badge tone="amber">Open Session</Badge>
                ) : (rec?.completedSessionCount ?? 0) > 0 ? (
                  <Badge tone="green">All Completed</Badge>
                ) : (
                  <Badge tone="slate">No Sessions</Badge>
                )}
              </div>

              {sessList.length === 0 ? (
                <p className="text-[12.5px] text-[var(--text-muted)]">
                  No multi-session records for this date yet. You can add a session below.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {sessList.map((s) => {
                    const isEditing = editingSessionId === s.id;
                    return (
                      <div key={s.id} className="rounded-xl border border-[var(--line-soft)] p-3 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
                            <span className="font-bold">#{s.sessionNumber}</span>
                            <span className="tabular-nums font-semibold">
                              {formatIstTime(s.checkInAt)} →{" "}
                              {s.checkOutAt ? formatIstTime(s.checkOutAt) : "Incomplete"}
                            </span>
                            <Badge tone={s.status === "COMPLETED" ? "green" : "amber"}>
                              {s.status === "COMPLETED"
                                ? formatDurationMinutes(s.durationMinutes)
                                : "Incomplete"}
                            </Badge>
                            {s.source === "ADMIN" ? <Badge tone="blue">Admin</Badge> : null}
                          </div>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              if (isEditing) {
                                setEditingSessionId(null);
                              } else {
                                setEditingSessionId(s.id);
                                setEditInTime(toIstHHMM(s.checkInAt));
                                setEditOutTime(toIstHHMM(s.checkOutAt));
                                setEditReason(s.correctionReason || "");
                              }
                            }}
                          >
                            {isEditing ? "Cancel" : "Correct"}
                          </Button>
                        </div>

                        {s.correctionReason ? (
                          <p className="text-[11px] text-[var(--text-muted)]">
                            Audit: {s.correctionReason}
                            {s.correctedByName ? ` · by ${s.correctedByName}` : ""}
                            {s.correctedAt ? ` (${formatIstTime(s.correctedAt)})` : ""}
                          </p>
                        ) : null}

                        {isEditing ? (
                          <div className="grid gap-2 sm:grid-cols-3 pt-2 border-t border-[var(--line-soft)]">
                            <Field label="Check-In (IST)" htmlFor={`ed-in-${s.id}`}>
                              <Input
                                id={`ed-in-${s.id}`}
                                type="time"
                                value={editInTime}
                                onChange={(e) => setEditInTime(e.target.value)}
                              />
                            </Field>
                            <Field label="Check-Out (IST)" htmlFor={`ed-out-${s.id}`}>
                              <Input
                                id={`ed-out-${s.id}`}
                                type="time"
                                value={editOutTime}
                                onChange={(e) => setEditOutTime(e.target.value)}
                              />
                            </Field>
                            <Field label="Correction Reason *" htmlFor={`ed-rsn-${s.id}`}>
                              <Input
                                id={`ed-rsn-${s.id}`}
                                value={editReason}
                                onChange={(e) => setEditReason(e.target.value)}
                                placeholder="Why are you correcting?"
                              />
                            </Field>
                            <div className="sm:col-span-3 flex justify-end">
                              <Button
                                size="sm"
                                variant="primary"
                                loading={sessionSaving}
                                onClick={() => void saveSessionEdit(s.id)}
                              >
                                Save Correction
                              </Button>
                            </div>
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Add Session Form */}
              <div className="rounded-xl border border-[var(--line-soft)] bg-[var(--surface-sunken)] p-3.5 space-y-2.5">
                <p className="text-[12px] font-bold text-[var(--text-strong)]">Add Manual Session</p>
                <div className="grid gap-2 sm:grid-cols-3">
                  <Field label="Check-In (IST) *" htmlFor="new-sess-in">
                    <Input
                      id="new-sess-in"
                      type="time"
                      value={newInTime}
                      onChange={(e) => setNewInTime(e.target.value)}
                    />
                  </Field>
                  <Field label="Check-Out (IST)" htmlFor="new-sess-out">
                    <Input
                      id="new-sess-out"
                      type="time"
                      value={newOutTime}
                      onChange={(e) => setNewOutTime(e.target.value)}
                    />
                  </Field>
                  <Field label="Reason *" htmlFor="new-sess-rsn">
                    <Input
                      id="new-sess-rsn"
                      value={newReason}
                      onChange={(e) => setNewReason(e.target.value)}
                      placeholder="e.g. Verified manual entry"
                    />
                  </Field>
                </div>
                <div className="flex justify-end">
                  <Button size="sm" variant="primary" loading={sessionSaving} onClick={() => void addAdminSession()}>
                    Add Session
                  </Button>
                </div>
              </div>
            </div>
          );
        })() : null}
      </Modal>

      {/* Unlock Check-Out Modal */}
      <Modal
        open={Boolean(unlockTarget)}
        onClose={() => setUnlockTarget(null)}
        title={`Allow Check-Out — ${unlockTarget?.student.name ?? ""}`}
        description={`Allow ${unlockTarget?.student.rollNo ?? ""} to scan Check-Out QR on ${formatDay(unlockTargetDate, "medium")} without prior Check-In.`}
        size="md"
      >
        {unlockTarget ? (
          <div className="space-y-4">
            <Field
              label="Optional Check-In Time (24h IST, e.g. 09:15)"
              htmlFor="unlock-time"
              help="Leave blank to allow Check-Out without a Check-In timestamp, or enter arrival time to calculate hours."
            >
              <Input
                id="unlock-time"
                type="time"
                value={manualCheckInTime}
                onChange={(e) => setManualCheckInTime(e.target.value)}
              />
            </Field>
            <Field label="Reason / Note (Optional)" htmlFor="unlock-note">
              <Input
                id="unlock-note"
                value={unlockNote}
                onChange={(e) => setUnlockNote(e.target.value)}
                placeholder="e.g. Missed morning QR scan"
              />
            </Field>
            <div className="flex justify-end gap-2 pt-2 border-t" style={{ borderColor: "var(--line-soft)" }}>
              <Button variant="secondary" onClick={() => setUnlockTarget(null)} disabled={unlockSaving}>
                Cancel
              </Button>
              <Button
                variant="primary"
                loading={unlockSaving}
                onClick={() =>
                  void handleGrantOrRevokeOverride(
                    unlockTarget,
                    true,
                    unlockNote.trim(),
                    manualCheckInTime,
                    unlockTargetDate
                  )
                }
              >
                Unlock Check-Out
              </Button>
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Fullscreen Kiosk QR Modal */}
      <Modal
        open={kioskOpen && Boolean(activeSession && qrSvgUrl)}
        onClose={() => setKioskOpen(false)}
        title={activeSession?.type === "CHECK_IN" ? "Check-In QR" : "Check-Out QR"}
        description={formatDay(today, "long")}
        size="lg"
      >
        {activeSession && qrSvgUrl ? (
          <div className="flex flex-col items-center justify-center py-4 space-y-4 text-center">
            <div className="flex items-center gap-2">
              <Badge tone={activeSession.type === "CHECK_IN" ? "blue" : "green"} dot>
                {activeSession.type === "CHECK_IN" ? "SCAN TO CHECK IN" : "SCAN TO CHECK OUT"}
              </Badge>
              {countdown > 0 ? <Badge tone="amber">Next code in {countdown}s</Badge> : null}
            </div>
            <div className="rounded-3xl border-2 border-[var(--line-default)] bg-white p-6 shadow-md">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={qrSvgUrl} alt="Fullscreen QR" className="h-80 w-80 sm:h-96 sm:w-96" />
            </div>
            <p className="text-[32px] font-extrabold tracking-[0.22em] text-[var(--text-strong)] tabular-nums">
              {formatSixDigitCode(displayCode)}
            </p>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
