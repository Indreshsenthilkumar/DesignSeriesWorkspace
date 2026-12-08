"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import QRCode from "qrcode";

import { PersonCell } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Field, Input, Select } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { StatGrid, StatTile } from "@/components/ui/StatTile";
import { TBody, TD, TH, THead, TR, Table, TableWrap } from "@/components/ui/Table";
import { useToast } from "@/components/ui/Toast";
import { formatDurationMinutes, formatIstTime } from "@/lib/checkin";
import { formatDay } from "@/lib/dates";
import { cn, shortYear } from "@/lib/utils";

export type AdminQrSession = {
  id: string;
  date: string;
  type: "CHECK_IN" | "CHECK_OUT";
  token: string;
  label: string;
  isActive: boolean;
  autoRotateSec: number;
  createdByName: string;
  updatedAt: string;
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
    checkoutOverride: boolean;
    checkoutOverrideNote: string;
    checkoutOverrideAt: string | null;
    unlockerName: string | null;
    blockedCheckoutAt: string | null;
    rewardPenalty: number | null;
    status: string;
  } | null;
};

export function AdminCheckInConsole({
  today,
  initialSessions,
  initialRows,
  options,
}: {
  today: string;
  initialSessions: AdminQrSession[];
  initialRows: AdminCheckInRosterRow[];
  options: { domains: string[]; years: string[] };
}) {
  const toast = useToast();

  const [tab, setTab] = useState<"qr" | "roster">("qr");
  const [qrMode, setQrMode] = useState<"CHECK_IN" | "CHECK_OUT">("CHECK_IN");
  const [sessions, setSessions] = useState<AdminQrSession[]>(initialSessions);
  const [qrLabel, setQrLabel] = useState("");
  const [autoRotateSec, setAutoRotateSec] = useState<number>(0);
  const [qrSvgUrl, setQrSvgUrl] = useState<string>("");
  const [kioskOpen, setKioskOpen] = useState(false);
  const [qrBusy, setQrBusy] = useState(false);
  const [countdown, setCountdown] = useState<number>(0);

  // Roster state
  const [rosterDate, setRosterDate] = useState(today);
  const [rows, setRows] = useState<AdminCheckInRosterRow[]>(initialRows);
  const [loadingRoster, setLoadingRoster] = useState(false);
  const [search, setSearch] = useState("");
  const [domainFilter, setDomainFilter] = useState("ALL");
  const [yearFilter, setYearFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");

  // Unlock Check-Out Modal state
  const [unlockTarget, setUnlockTarget] = useState<AdminCheckInRosterRow | null>(null);
  const [unlockNote, setUnlockNote] = useState("");
  const [manualCheckInTime, setManualCheckInTime] = useState("");
  const [unlockSaving, setUnlockSaving] = useState(false);

  const activeSession = useMemo(() => {
    const active = sessions.find((s) => s.type === qrMode && s.isActive);
    if (active) return active;
    return sessions.find((s) => s.type === qrMode) ?? null;
  }, [sessions, qrMode]);

  const qrPayloadUrl = useMemo(() => {
    if (!activeSession) return "";
    if (typeof window === "undefined") return activeSession.token;
    return `${window.location.origin}/checkin?qr=${encodeURIComponent(activeSession.token)}`;
  }, [activeSession]);

  // Render crisp QR code image whenever active session token changes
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
          label: qrLabel.trim(),
          autoRotateSec,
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
      setQrMode(type);
      toast.success(
        type === "CHECK_IN" ? "Dynamic Check-In QR Ready" : "Dynamic Check-Out QR Ready"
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
        if (!silent) toast.success("QR token refreshed");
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
      }
    } catch {
      /* ignore */
    }
  };

  // Auto-rotate timer while viewing an active QR with autoRotateSec > 0
  useEffect(() => {
    if (!activeSession?.isActive || !activeSession.autoRotateSec) {
      setCountdown(0);
      return;
    }
    let remaining = activeSession.autoRotateSec;
    setCountdown(remaining);
    const id = window.setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        remaining = activeSession.autoRotateSec;
        void handleRotateQr(activeSession, true);
      }
      setCountdown(remaining);
    }, 1000);
    return () => window.clearInterval(id);
  }, [activeSession?.id, activeSession?.isActive, activeSession?.autoRotateSec, handleRotateQr]);

  // Fetch roster for selected date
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

  const handleRosterDateChange = (nextDate: string) => {
    setRosterDate(nextDate);
    void fetchRoster(nextDate);
  };

  const handleGrantOrRevokeOverride = async (
    row: AdminCheckInRosterRow,
    allowCheckout: boolean,
    note = "",
    manualIn = ""
  ) => {
    setUnlockSaving(true);
    try {
      const res = await fetch("/api/console/checkin/records", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: row.student.id,
          date: rosterDate,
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
          ? `${row.student.name} can now scan Check-Out QR for ${formatDay(rosterDate, "medium")}.`
          : `${row.student.name} requires Check-In before Check-Out again.`
      );
      setUnlockTarget(null);
      setUnlockNote("");
      setManualCheckInTime("");
      await fetchRoster(rosterDate);
    } catch {
      toast.error("Network problem");
    } finally {
      setUnlockSaving(false);
    }
  };

  // KPIs for selected rosterDate
  const checkedInCount = rows.filter((r) => Boolean(r.record?.checkInAt)).length;
  const checkedOutCount = rows.filter((r) => Boolean(r.record?.checkOutAt)).length;
  const blockedOrUnlockedCount = rows.filter(
    (r) => !r.record?.checkInAt && (r.record?.blockedCheckoutAt || r.record?.checkoutOverride)
  ).length;
  const durationRows = rows
    .map((r) => r.record?.totalMinutes)
    .filter((m): m is number => typeof m === "number" && m >= 0);
  const avgMinutes =
    durationRows.length > 0
      ? Math.round(durationRows.reduce((a, b) => a + b, 0) / durationRows.length)
      : null;

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (domainFilter !== "ALL" && r.student.domain !== domainFilter) return false;
      if (yearFilter !== "ALL" && r.student.year !== yearFilter) return false;
      if (statusFilter !== "ALL") {
        const rec = r.record;
        if (statusFilter === "CHECKED_OUT" && !rec?.checkOutAt) return false;
        if (statusFilter === "CHECKED_IN" && (!rec?.checkInAt || Boolean(rec.checkOutAt))) return false;
        if (statusFilter === "BLOCKED_OR_UNLOCKED") {
          const isAlert = Boolean(!rec?.checkInAt && (rec?.blockedCheckoutAt || rec?.checkoutOverride));
          if (!isAlert) return false;
        }
        if (statusFilter === "NOT_CHECKED_IN" && Boolean(rec?.checkInAt)) return false;
      }
      if (!q) return true;
      return `${r.student.name} ${r.student.rollNo} ${r.student.domain}`.toLowerCase().includes(q);
    });
  }, [rows, search, domainFilter, yearFilter, statusFilter]);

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
          caption="Completed full Check-In → Out"
        />
        <StatTile
          label="Avg Session Hours"
          value={formatDurationMinutes(avgMinutes)}
          icon="clock"
          tone="amber"
          caption={`${durationRows.length} calculated sessions`}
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
        </div>
      </div>

      {/* ------------------------------------------------------------------ */}
      {/* TAB 1: DYNAMIC QR STUDIO                                           */}
      {/* ------------------------------------------------------------------ */}
      {tab === "qr" ? (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
          {/* Controls Card */}
          <Card className="p-5 space-y-4">
            <CardHeader
              icon="qr"
              title="Dynamic QR Controls"
              subtitle={`Today's studio session (${formatDay(today, "long")}). Switch between Check-In and Check-Out modes anytime.`}
            />

            <div>
              <p className="mb-2 text-[12px] font-bold uppercase tracking-wider text-[var(--text-faint)]">
                Select QR Mode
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
                  <div className="flex w-full items-center justify-between">
                    <span className="text-[13.5px] font-bold text-[var(--text-strong)]">
                      Check-In QR
                    </span>
                    <Badge tone={sessions.some((s) => s.type === "CHECK_IN" && s.isActive) ? "blue" : "slate"}>
                      {sessions.some((s) => s.type === "CHECK_IN" && s.isActive) ? "Live" : "Idle"}
                    </Badge>
                  </div>
                  <p className="text-[11.5px] text-[var(--text-muted)]">
                    Students scan on arrival to record Check-In time.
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
                  <div className="flex w-full items-center justify-between">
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

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Session Label (Optional)" htmlFor="qr-label">
                <Input
                  id="qr-label"
                  value={qrLabel}
                  onChange={(e) => setQrLabel(e.target.value)}
                  placeholder={qrMode === "CHECK_IN" ? "e.g. Morning Studio Door" : "e.g. Evening Checkout"}
                />
              </Field>

              <Field label="Dynamic Auto-Rotate" htmlFor="qr-rotate">
                <Select
                  id="qr-rotate"
                  value={String(activeSession?.autoRotateSec ?? autoRotateSec)}
                  onChange={(e) => void handleChangeAutoRotate(Number(e.target.value))}
                >
                  <option value="0">Manual refresh only</option>
                  <option value="30">Every 30 seconds</option>
                  <option value="60">Every 60 seconds</option>
                  <option value="120">Every 2 minutes</option>
                </Select>
              </Field>
            </div>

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
                    Regenerate Token
                  </Button>
                  <Button
                    variant={activeSession.isActive ? "danger" : "success"}
                    disabled={qrBusy}
                    onClick={() => void handleToggleActive(activeSession)}
                  >
                    {activeSession.isActive ? "Pause QR" : "Activate QR"}
                  </Button>
                </>
              ) : null}
            </div>
          </Card>

          {/* Live QR Display Card */}
          <Card className="p-5 flex flex-col items-center justify-center text-center">
            {activeSession && qrSvgUrl ? (
              <div className="w-full max-w-sm space-y-4">
                <div className="flex items-center justify-center gap-2">
                  <Badge tone={activeSession.type === "CHECK_IN" ? "blue" : "green"} dot>
                    {activeSession.type === "CHECK_IN" ? "CHECK-IN QR" : "CHECK-OUT QR"}
                  </Badge>
                  <Badge tone={activeSession.isActive ? "green" : "red"}>
                    {activeSession.isActive ? "Active" : "Paused"}
                  </Badge>
                  {countdown > 0 ? (
                    <Badge tone="amber" icon="clock">
                      Rotates in {countdown}s
                    </Badge>
                  ) : null}
                </div>

                <div className="mx-auto inline-block rounded-3xl border-2 border-[var(--line-default)] bg-white p-4 shadow-sm">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={qrSvgUrl}
                    alt={`${activeSession.type} Dynamic QR`}
                    className={cn(
                      "h-60 w-60 sm:h-64 sm:w-64 transition-opacity",
                      !activeSession.isActive && "opacity-35 grayscale"
                    )}
                  />
                </div>

                <div className="space-y-1.5">
                  <p className="text-[12px] font-semibold text-[var(--text-muted)]">
                    Code: <span className="font-mono font-bold text-[var(--text-strong)]">{activeSession.token}</span>
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        navigator.clipboard?.writeText(activeSession.token);
                        toast.success("Copied dynamic code");
                      }}
                    >
                      Copy Code
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => setKioskOpen(true)}
                    >
                      Fullscreen Display
                    </Button>
                  </div>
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
                  Click &ldquo;Create {qrMode === "CHECK_IN" ? "Check-In" : "Check-Out"} QR&rdquo; on the left so students can scan right away.
                </p>
              </div>
            )}
          </Card>
        </div>
      ) : (
        /* ------------------------------------------------------------------ */
        /* TAB 2: DAILY ROSTER & CHECKOUT UNLOCK                              */
        /* ------------------------------------------------------------------ */
        <Card className="p-4 sm:p-5 space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Field label="Date" htmlFor="roster-date">
              <Input
                id="roster-date"
                type="date"
                value={rosterDate}
                max={today}
                onChange={(e) => handleRosterDateChange(e.target.value)}
              />
            </Field>
            <Field label="Search Student" htmlFor="roster-search">
              <Input
                id="roster-search"
                placeholder="Name or Roll No..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </Field>
            <Field label="Domain" htmlFor="roster-domain">
              <Select id="roster-domain" value={domainFilter} onChange={(e) => setDomainFilter(e.target.value)}>
                <option value="ALL">All Domains</option>
                {options.domains.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Year" htmlFor="roster-year">
              <Select id="roster-year" value={yearFilter} onChange={(e) => setYearFilter(e.target.value)}>
                <option value="ALL">All Years</option>
                {options.years.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Status" htmlFor="roster-status">
              <Select id="roster-status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                <option value="ALL">All Students ({rows.length})</option>
                <option value="CHECKED_OUT">Checked Out ({checkedOutCount})</option>
                <option value="CHECKED_IN">Currently Checked In</option>
                <option value="BLOCKED_OR_UNLOCKED">Blocked / Admin Unlocked ({blockedOrUnlockedCount})</option>
                <option value="NOT_CHECKED_IN">Not Checked In</option>
              </Select>
            </Field>
          </div>

          <TableWrap>
            <Table>
              <THead>
                <TR>
                  <TH>Student</TH>
                  <TH>Check-In Time</TH>
                  <TH>Check-Out Time</TH>
                  <TH>Hours</TH>
                  <TH>Status</TH>
                  <TH>Reward Penalty</TH>
                  <TH className="text-right">Action</TH>
                </TR>
              </THead>
              <TBody>
                {loadingRoster ? (
                  <TR>
                    <TD colSpan={7} className="py-10 text-center text-[var(--text-faint)]">
                      Loading roster…
                    </TD>
                  </TR>
                ) : filteredRows.length === 0 ? (
                  <TR>
                    <TD colSpan={7} className="py-10 text-center text-[var(--text-faint)]">
                      No matching students found.
                    </TD>
                  </TR>
                ) : (
                  filteredRows.map((row) => {
                    const rec = row.record;
                    const isCheckedOut = Boolean(rec?.checkOutAt);
                    const isCheckedIn = Boolean(rec?.checkInAt && !rec?.checkOutAt);
                    const isUnlocked = Boolean(!rec?.checkInAt && rec?.checkoutOverride && !isCheckedOut);
                    const isBlocked = Boolean(!rec?.checkInAt && rec?.blockedCheckoutAt && !rec?.checkoutOverride);

                    return (
                      <TR key={row.student.id}>
                        <TD>
                          <PersonCell
                            name={row.student.name}
                            seed={row.student.id}
                            meta={`${row.student.rollNo} · ${row.student.domain || shortYear(row.student.year)}`}
                            size={30}
                          />
                        </TD>
                        <TD className="font-mono text-[12.5px] font-semibold whitespace-nowrap">
                          {formatIstTime(rec?.checkInAt)}
                        </TD>
                        <TD className="font-mono text-[12.5px] font-semibold whitespace-nowrap">
                          {formatIstTime(rec?.checkOutAt)}
                        </TD>
                        <TD className="font-mono text-[12.5px] font-bold text-[#1a73e8] whitespace-nowrap">
                          {formatDurationMinutes(rec?.totalMinutes)}
                        </TD>
                        <TD>
                          {isCheckedOut ? (
                            <Badge tone="green">Checked Out</Badge>
                          ) : isCheckedIn ? (
                            <Badge tone="blue">Checked In</Badge>
                          ) : isUnlocked ? (
                            <Badge tone="amber">Checkout Unlocked</Badge>
                          ) : isBlocked ? (
                            <Badge tone="red">Checkout Blocked</Badge>
                          ) : (
                            <Badge tone="slate">Not Checked In</Badge>
                          )}
                        </TD>
                        <TD className="text-[12px] text-[var(--text-faint)]">
                          {rec?.rewardPenalty != null ? `-${rec.rewardPenalty} pts` : "—"}
                        </TD>
                        <TD className="text-right">
                          {isCheckedOut ? (
                            <span className="text-[11.5px] font-medium text-[var(--text-faint)]">
                              Done
                            </span>
                          ) : isUnlocked ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={unlockSaving}
                              onClick={() => void handleGrantOrRevokeOverride(row, false)}
                            >
                              Lock Back
                            </Button>
                          ) : !rec?.checkInAt ? (
                            <Button
                              size="sm"
                              variant={isBlocked ? "danger" : "secondary"}
                              onClick={() => {
                                setUnlockTarget(row);
                                setUnlockNote("");
                                setManualCheckInTime("");
                              }}
                            >
                              Allow Check-Out
                            </Button>
                          ) : (
                            <span className="text-[11.5px] text-[var(--text-muted)]">
                              Ready to scan out
                            </span>
                          )}
                        </TD>
                      </TR>
                    );
                  })
                )}
              </TBody>
            </Table>
          </TableWrap>
        </Card>
      )}

      {/* Unlock Check-Out Modal (Admin revokes missing-checkin block) */}
      <Modal
        open={Boolean(unlockTarget)}
        onClose={() => setUnlockTarget(null)}
        title={`Unlock Check-Out — ${unlockTarget?.student.name ?? ""}`}
        description={`Allow ${unlockTarget?.student.rollNo ?? ""} to scan Check-Out QR on ${formatDay(rosterDate, "medium")} without a prior Check-In.`}
        size="md"
      >
        {unlockTarget ? (
          <div className="space-y-4">
            <Field
              label="Optional Check-In Time (24h IST, e.g. 09:15)"
              htmlFor="unlock-time"
              help="Leave empty to allow Check-Out without setting a Check-In time, or enter arrival time to calculate studio hours."
            >
              <Input
                id="unlock-time"
                type="time"
                value={manualCheckInTime}
                onChange={(e) => setManualCheckInTime(e.target.value)}
              />
            </Field>
            <Field label="Admin Reason / Note (Optional)" htmlFor="unlock-note">
              <Input
                id="unlock-note"
                value={unlockNote}
                onChange={(e) => setUnlockNote(e.target.value)}
                placeholder="e.g. Door QR missed in morning / approved late entry"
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
                    manualCheckInTime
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
        title={activeSession?.type === "CHECK_IN" ? "Studio Check-In QR" : "Studio Check-Out QR"}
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
            <p className="font-mono text-[14px] font-bold text-[var(--text-strong)]">
              {activeSession.token}
            </p>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
