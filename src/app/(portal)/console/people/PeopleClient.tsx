"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { PersonCell } from "@/components/ui/Avatar";
import { Badge, StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Checkbox, Field, Input, Select } from "@/components/ui/Field";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon } from "@/components/ui/Icon";
import { ConfirmDialog, Modal } from "@/components/ui/Modal";
import { MobileFAB } from "@/components/ui/MobileFAB";
import { TBody, TD, TH, THead, TR, Table, TableWrap } from "@/components/ui/Table";
import { useToast } from "@/components/ui/Toast";
import {
  formatRewardPercent,
  PERMISSIONS,
  PERMISSION_HINT,
  PERMISSION_LABEL,
  PORTAL_MODULES,
  ROLES,
  ROLE_LABEL,
  type Permission,
  type PortalModuleKey,
  type Role,
} from "@/lib/constants";
import { BULK_IMPORT_HEADERS, buildBulkExportRowForUser } from "@/lib/bulk-import-schema";
import { shortYear, toCsv } from "@/lib/utils";
import { ManageRosterOptionsModal } from "@/components/features/ManageRosterOptionsModal";
import { BulkImportUsersModal } from "@/components/features/BulkImportUsersModal";

export type PersonRow = {
  id: string;
  name: string;
  rollNo: string;
  email: string;
  department: string;
  year: string;
  mobile: string;
  domain: string;
  mentorName: string;
  gender?: string;
  scholarMode?: string;
  legend?: string;
  designation?: string;
  linkedin: string;
  github: string;
  role: string;
  systemStatus: string;
  rewardPoints: number;
  rewardPointsEnabled?: boolean;
  lastLoginAt: string | null;
  portalNavDisabled?: string;
  permissions: Record<Permission, boolean>;
};

export function PeopleClient({
  people,
  options,
  actorRole,
  canManage,
}: {
  people: PersonRow[];
  options: { departments: string[]; years: string[]; domains: string[]; mentors: string[] };
  actorRole: string;
  canManage: boolean;
}) {
  const router = useRouter();
  const toast = useToast();

  const [query, setQuery] = useState("");
  const [role, setRole] = useState("ALL");
  const [department, setDepartment] = useState("ALL");
  const [year, setYear] = useState("ALL");
  const [domain, setDomain] = useState("ALL");
  const [mentor, setMentor] = useState("ALL");
  const [gender, setGender] = useState("ALL");
  const [scholarMode, setScholarMode] = useState("ALL");
  const [status, setStatus] = useState("ALL");

  const [pointsSort, setPointsSort] = useState<"DEFAULT" | "HIGH_TO_LOW" | "LOW_TO_HIGH">("DEFAULT");
  const [pointsFilterMode, setPointsFilterMode] = useState<"ALL" | "EXACT" | "BETWEEN">("ALL");
  const [pointsExact, setPointsExact] = useState("");
  const [pointsMin, setPointsMin] = useState("");
  const [pointsMax, setPointsMax] = useState("");
  const [pointsMenuOpen, setPointsMenuOpen] = useState(false);

  const [editing, setEditing] = useState<PersonRow | null>(null);
  const [suspending, setSuspending] = useState<PersonRow | null>(null);
  const [deleting, setDeleting] = useState<PersonRow | null>(null);
  const [deleteBusyMode, setDeleteBusyMode] = useState<null | "download" | "skip">(null);
  const [creating, setCreating] = useState(false);
  const [managingOptions, setManagingOptions] = useState(false);
  const [importingBulk, setImportingBulk] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!pointsMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest("[data-points-menu]")) {
        setPointsMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPointsMenuOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [pointsMenuOpen]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = people.filter((person) => {
      if (role !== "ALL") {
        if (role === "STUDENT_ALL") {
          if (person.role !== "STUDENT" && person.role !== "STUDENT_ADMIN") return false;
        } else if (person.role !== role) {
          return false;
        }
      }
      if (department !== "ALL" && person.department !== department) return false;
      if (year !== "ALL" && !person.year.includes(year)) return false;
      if (domain !== "ALL" && person.domain !== domain) return false;
      if (status !== "ALL" && person.systemStatus !== status) return false;

      if (mentor !== "ALL") {
        if (!person.mentorName.toLowerCase().includes(mentor.toLowerCase())) return false;
      }

      if (gender !== "ALL") {
        const resolvedGender = person.gender?.trim() ||
          (/\bfemale\b/i.test(person.year) ? "Female" : /\bmale\b/i.test(person.year) ? "Male" : "");
        if (resolvedGender.toLowerCase() !== gender.toLowerCase()) return false;
      }

      if (scholarMode !== "ALL") {
        const modeVal = (person.scholarMode || "").trim().toUpperCase();
        if (scholarMode === "EMPTY") {
          if (modeVal !== "") return false;
        } else if (modeVal !== scholarMode) {
          return false;
        }
      }

      if (pointsFilterMode === "EXACT" && pointsExact.trim() !== "") {
        const exactVal = Number(pointsExact);
        if (!Number.isNaN(exactVal) && person.rewardPoints !== exactVal) return false;
      } else if (pointsFilterMode === "BETWEEN") {
        if (pointsMin.trim() !== "") {
          const minVal = Number(pointsMin);
          if (!Number.isNaN(minVal) && person.rewardPoints < minVal) return false;
        }
        if (pointsMax.trim() !== "") {
          const maxVal = Number(pointsMax);
          if (!Number.isNaN(maxVal) && person.rewardPoints > maxVal) return false;
        }
      }

      if (!q) return true;
      return `${person.name} ${person.rollNo} ${person.email} ${person.department} ${person.domain} ${person.mentorName}`
        .toLowerCase()
        .includes(q);
    });

    if (pointsSort === "HIGH_TO_LOW") {
      return [...list].sort((a, b) => b.rewardPoints - a.rewardPoints || a.name.localeCompare(b.name));
    }
    if (pointsSort === "LOW_TO_HIGH") {
      return [...list].sort((a, b) => a.rewardPoints - b.rewardPoints || a.name.localeCompare(b.name));
    }
    return list;
  }, [
    people,
    query,
    role,
    department,
    year,
    domain,
    mentor,
    gender,
    scholarMode,
    status,
    pointsSort,
    pointsFilterMode,
    pointsExact,
    pointsMin,
    pointsMax,
  ]);

  const suspend = async () => {
    if (!suspending) return;
    setBusy(true);
    try {
      const response = await fetch("/api/admin/users", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: suspending.id }),
      });
      const payload = await response.json();
      if (!payload.ok) {
        toast.error("Could not suspend the account", payload.error);
        return;
      }
      toast.success("Account suspended", "Their records are kept; they simply cannot sign in.");
      setSuspending(null);
      router.refresh();
    } catch {
      toast.error("Network problem");
    } finally {
      setBusy(false);
    }
  };

  const deleteUser = async (downloadFirst: boolean) => {
    if (!deleting) return;
    setDeleteBusyMode(downloadFirst ? "download" : "skip");
    try {
      if (downloadFirst) {
        const exportRes = await fetch(
          `/api/admin/users?exportUserId=${encodeURIComponent(deleting.id)}`
        );
        if (!exportRes.ok) {
          const errPayload = await exportRes.json().catch(() => null);
          toast.error("Could not download user data", errPayload?.error || "Deletion cancelled to protect user data.");
          return;
        }
        const blob = await exportRes.blob();
        const cd = exportRes.headers.get("content-disposition") || "";
        const match = cd.match(/filename="([^"]+)"/i);
        const filename = match?.[1] || `designseries-user-backup-${deleting.rollNo || deleting.id}.zip`;
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
      }

      const response = await fetch("/api/admin/users", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: deleting.id, permanent: true }),
      });
      const payload = await response.json();
      if (!payload.ok) {
        toast.error("Could not delete account", payload.error);
        return;
      }

      toast.success(
        "User permanently deleted",
        downloadFirst
          ? `Backup downloaded and ${deleting.name}'s account was removed.`
          : `${deleting.name}'s account was removed without backup download.`
      );
      setDeleting(null);
      router.refresh();
    } catch {
      toast.error("Network problem", "Could not complete deletion.");
    } finally {
      setDeleteBusyMode(null);
    }
  };

  const resetFilters = () => {
    setQuery("");
    setRole("ALL");
    setDepartment("ALL");
    setYear("ALL");
    setDomain("ALL");
    setMentor("ALL");
    setGender("ALL");
    setStatus("ALL");
    setPointsSort("DEFAULT");
    setPointsFilterMode("ALL");
    setPointsExact("");
    setPointsMin("");
    setPointsMax("");
  };

  const pointsActive =
    pointsSort !== "DEFAULT" ||
    (pointsFilterMode === "EXACT" && pointsExact.trim() !== "") ||
    (pointsFilterMode === "BETWEEN" && (pointsMin.trim() !== "" || pointsMax.trim() !== ""));

  const pointsLabel = (() => {
    const parts: string[] = [];
    if (pointsSort === "HIGH_TO_LOW") parts.push("High → Low");
    else if (pointsSort === "LOW_TO_HIGH") parts.push("Low → High");
    if (pointsFilterMode === "EXACT" && pointsExact.trim() !== "") {
      parts.push(`= ${pointsExact.trim()}`);
    } else if (pointsFilterMode === "BETWEEN" && (pointsMin.trim() !== "" || pointsMax.trim() !== "")) {
      parts.push(`${pointsMin.trim() || "0"}–${pointsMax.trim() || "∞"}`);
    }
    return parts.length > 0 ? `Points: ${parts.join(" · ")}` : "Points: Sort & Filter";
  })();

  const filtersActive =
    query ||
    role !== "ALL" ||
    department !== "ALL" ||
    year !== "ALL" ||
    domain !== "ALL" ||
    mentor !== "ALL" ||
    gender !== "ALL" ||
    scholarMode !== "ALL" ||
    status !== "ALL" ||
    pointsActive;

  return (
    <>
      {/* Filters & Action Bar -------------------------------------------- */}
      <section className="surface relative z-20 mb-4 rounded-[20px] border border-[var(--line-default)] p-5 sm:p-6 shadow-card">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between pb-3 mb-3 border-b border-[var(--line-soft)]">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-bold tracking-tight text-[var(--text-strong)]">
              Roster Directory ({people.length})
            </h2>
          </div>

          {canManage && (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                icon="download"
                size="sm"
                onClick={() => setExporting(true)}
              >
                Export CSV
              </Button>
              <Button
                variant="secondary"
                icon="layers"
                size="sm"
                className="hidden sm:inline-flex"
                onClick={() => setManagingOptions(true)}
              >
                Manage Categories
              </Button>
              <Button
                variant="secondary"
                icon="upload"
                size="sm"
                className="hidden sm:inline-flex"
                onClick={() => setImportingBulk(true)}
              >
                Import Sheet / CSV
              </Button>
              <Button
                variant="primary"
                icon="plus"
                size="sm"
                onClick={() => setCreating(true)}
              >
                Add Person
              </Button>
            </div>
          )}
        </div>

        {/* Desktop Filter Grid (sm:grid) */}
        <div className="hidden sm:grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
          <div className="lg:col-span-2 xl:col-span-2">
            <Input
              icon="search"
              placeholder="Search name, roll, email…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Search people"
            />
          </div>
          <Select value={role} onChange={(e) => setRole(e.target.value)} aria-label="Filter by role">
            <option value="ALL">All roles</option>
            <option value="STUDENT">Student</option>
            <option value="STUDENT_ALL">All Students (incl. Admin)</option>
            {ROLES.filter((r) => r !== "STUDENT").map((r) => (
              <option key={r} value={r}>
                {ROLE_LABEL[r]}
              </option>
            ))}
          </Select>
          <Select value={year} onChange={(e) => setYear(e.target.value)} aria-label="Filter by year">
            <option value="ALL">All years</option>
            {options.years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </Select>
          <Select value={mentor} onChange={(e) => setMentor(e.target.value)} aria-label="Filter by mentor">
            <option value="ALL">All mentors</option>
            {options.mentors.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </Select>
          <Select value={gender} onChange={(e) => setGender(e.target.value)} aria-label="Filter by gender">
            <option value="ALL">All genders</option>
            <option value="Male">Male</option>
            <option value="Female">Female</option>
          </Select>
          <Select value={scholarMode} onChange={(e) => setScholarMode(e.target.value)} aria-label="Filter by scholar mode">
            <option value="ALL">All scholar modes</option>
            <option value="DAY SCHOLAR">Day Scholar</option>
            <option value="HOSTELLER">Hosteller</option>
            <option value="EMPTY">Not Set</option>
          </Select>
          <Select value={domain} onChange={(e) => setDomain(e.target.value)} aria-label="Filter by domain">
            <option value="ALL">All domains</option>
            {options.domains.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </Select>
        </div>

        {/* Mobile Compact Search & Horizontal Filter Chips (sm:hidden) */}
        <div className="sm:hidden flex flex-col gap-2 min-w-0 w-full">
          <Input
            icon="search"
            placeholder="Search name, roll, email…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search people"
          />
          <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none py-1 min-w-0 w-full">
            <select
              value={role}
              onChange={(e) => setRole(e.target.value)}
              className="shrink-0 rounded-full border border-[var(--line-default)] bg-[var(--surface-sunken)] px-3 py-1.5 text-xs font-semibold text-[var(--text-default)]"
            >
              <option value="ALL">Role: All</option>
              <option value="STUDENT">Student</option>
              <option value="STUDENT_ALL">All Students</option>
              {ROLES.filter((r) => r !== "STUDENT").map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABEL[r]}
                </option>
              ))}
            </select>
            <select
              value={year}
              onChange={(e) => setYear(e.target.value)}
              className="shrink-0 rounded-full border border-[var(--line-default)] bg-[var(--surface-sunken)] px-3 py-1.5 text-xs font-semibold text-[var(--text-default)]"
            >
              <option value="ALL">Year: All</option>
              {options.years.map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
            <select
              value={mentor}
              onChange={(e) => setMentor(e.target.value)}
              className="shrink-0 rounded-full border border-[var(--line-default)] bg-[var(--surface-sunken)] px-3 py-1.5 text-xs font-semibold text-[var(--text-default)]"
            >
              <option value="ALL">Mentor: All</option>
              {options.mentors.map((m) => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>
            <select
              value={gender}
              onChange={(e) => setGender(e.target.value)}
              className="shrink-0 rounded-full border border-[var(--line-default)] bg-[var(--surface-sunken)] px-3 py-1.5 text-xs font-semibold text-[var(--text-default)]"
            >
              <option value="ALL">Gender: All</option>
              <option value="Male">Male</option>
              <option value="Female">Female</option>
            </select>
            <select
              value={scholarMode}
              onChange={(e) => setScholarMode(e.target.value)}
              className="shrink-0 rounded-full border border-[var(--line-default)] bg-[var(--surface-sunken)] px-3 py-1.5 text-xs font-semibold text-[var(--text-default)]"
            >
              <option value="ALL">Scholar: All</option>
              <option value="DAY SCHOLAR">Day Scholar</option>
              <option value="HOSTELLER">Hosteller</option>
              <option value="EMPTY">Not Set</option>
            </select>
            <select
              value={domain}
              onChange={(e) => setDomain(e.target.value)}
              className="shrink-0 rounded-full border border-[var(--line-default)] bg-[var(--surface-sunken)] px-3 py-1.5 text-xs font-semibold text-[var(--text-default)]"
            >
              <option value="ALL">Domain: All</option>
              {options.domains.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
            <select
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              className="shrink-0 rounded-full border border-[var(--line-default)] bg-[var(--surface-sunken)] px-3 py-1.5 text-xs font-semibold text-[var(--text-default)]"
            >
              <option value="ALL">Dept: All</option>
              {options.departments.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          <Segment
            value={status}
            onChange={setStatus}
            options={[
              { key: "ALL", label: "Everyone" },
              { key: "ACTIVE", label: "Active" },
              { key: "SUSPENDED", label: "Suspended" },
            ]}
          />

          {/* Points Sorting & Filter Popover */}
          <div className="relative" data-points-menu>
            <button
              type="button"
              onClick={() => setPointsMenuOpen((o) => !o)}
              aria-expanded={pointsMenuOpen}
              className="inline-flex h-8 items-center gap-1.5 rounded-[10px] border px-2.5 text-[12px] font-semibold transition-colors cursor-pointer"
              style={{
                borderColor: pointsActive || pointsMenuOpen ? "var(--accent)" : "var(--line-default)",
                background: pointsActive ? "var(--accent-soft)" : "var(--surface-raised)",
                color: pointsActive ? "var(--accent)" : "var(--text-default)",
              }}
            >
              <Icon name="trophy" className="h-3.5 w-3.5" />
              <span>{pointsLabel}</span>
              <Icon name="chevron-down" className="h-3.5 w-3.5 opacity-75" />
            </button>

            {pointsMenuOpen ? (
              <div
                className="absolute left-0 top-9 z-40 w-[290px] sm:w-[320px] rounded-2xl border p-3.5 shadow-lg space-y-3"
                style={{
                  borderColor: "var(--line-default)",
                  background: "var(--surface-raised)",
                  boxShadow: "var(--shadow-pop)",
                }}
              >
                <div>
                  <p className="mb-1.5 text-[10.5px] font-bold uppercase tracking-wider text-[var(--text-faint)]">
                    Sort Points
                  </p>
                  <div className="grid grid-cols-3 gap-1.5">
                    {[
                      { key: "DEFAULT", label: "Default" },
                      { key: "HIGH_TO_LOW", label: "High → Low" },
                      { key: "LOW_TO_HIGH", label: "Low → High" },
                    ].map((opt) => (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => setPointsSort(opt.key as "DEFAULT" | "HIGH_TO_LOW" | "LOW_TO_HIGH")}
                        className="rounded-lg border px-2 py-1.5 text-[11.5px] font-semibold transition-colors cursor-pointer"
                        style={{
                          borderColor: pointsSort === opt.key ? "var(--accent)" : "var(--line-default)",
                          background: pointsSort === opt.key ? "var(--accent-soft)" : "transparent",
                          color: pointsSort === opt.key ? "var(--accent)" : "var(--text-muted)",
                        }}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="border-t pt-3" style={{ borderColor: "var(--line-soft)" }}>
                  <p className="mb-1.5 text-[10.5px] font-bold uppercase tracking-wider text-[var(--text-faint)]">
                    Filter by Points
                  </p>
                  <div className="grid grid-cols-3 gap-1.5 mb-2.5">
                    {[
                      { key: "ALL", label: "All" },
                      { key: "EXACT", label: "Enter value" },
                      { key: "BETWEEN", label: "Between" },
                    ].map((opt) => (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => setPointsFilterMode(opt.key as "ALL" | "EXACT" | "BETWEEN")}
                        className="rounded-lg border px-2 py-1.5 text-[11.5px] font-semibold transition-colors cursor-pointer"
                        style={{
                          borderColor: pointsFilterMode === opt.key ? "var(--accent)" : "var(--line-default)",
                          background: pointsFilterMode === opt.key ? "var(--accent-soft)" : "transparent",
                          color: pointsFilterMode === opt.key ? "var(--accent)" : "var(--text-muted)",
                        }}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  {pointsFilterMode === "EXACT" ? (
                    <Input
                      type="number"
                      placeholder="Enter exact points (e.g. 120)"
                      value={pointsExact}
                      onChange={(e) => setPointsExact(e.target.value)}
                      aria-label="Enter exact points value"
                    />
                  ) : null}

                  {pointsFilterMode === "BETWEEN" ? (
                    <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1.5">
                      <Input
                        type="number"
                        placeholder="Min"
                        value={pointsMin}
                        onChange={(e) => setPointsMin(e.target.value)}
                        aria-label="Minimum points"
                      />
                      <span className="text-[11.5px] font-semibold text-[var(--text-faint)]">to</span>
                      <Input
                        type="number"
                        placeholder="Max"
                        value={pointsMax}
                        onChange={(e) => setPointsMax(e.target.value)}
                        aria-label="Maximum points"
                      />
                    </div>
                  ) : null}
                </div>

                <div className="flex items-center justify-between border-t pt-2.5" style={{ borderColor: "var(--line-soft)" }}>
                  <button
                    type="button"
                    onClick={() => {
                      setPointsSort("DEFAULT");
                      setPointsFilterMode("ALL");
                      setPointsExact("");
                      setPointsMin("");
                      setPointsMax("");
                    }}
                    className="text-[11.5px] font-semibold text-[var(--text-muted)] hover:underline cursor-pointer"
                  >
                    Reset points
                  </button>
                  <Button size="sm" variant="primary" onClick={() => setPointsMenuOpen(false)}>
                    Done
                  </Button>
                </div>
              </div>
            ) : null}
          </div>

          <p className="text-[12px]" style={{ color: "var(--text-muted)" }}>
            Showing <strong style={{ color: "var(--text-strong)" }}>{filtered.length}</strong> of {people.length}
          </p>
          {filtersActive ? (
            <Button size="sm" variant="ghost" icon="close" onClick={resetFilters} className="ml-auto">
              Clear filters
            </Button>
          ) : null}
        </div>
      </section>

      {/* Table ---------------------------------------------------------- */}
      {filtered.length === 0 ? (
        <EmptyState
          icon="search"
          title="Nobody matches those filters"
          description="Try widening the search, or clear the filters to see the whole roster."
          action={
            <Button variant="secondary" onClick={resetFilters}>
              Clear filters
            </Button>
          }
        />
      ) : (
        <>
          <TableWrap className="hidden lg:block">
            <Table>
              <THead>
                <TR>
                  <TH>Person</TH>
                  <TH>Year</TH>
                  <TH>Domain</TH>
                  <TH>Mentor</TH>
                  <TH>Role</TH>
                  <TH>Status</TH>
                  <TH numeric>
                    <button
                      type="button"
                      onClick={() =>
                        setPointsSort((s) =>
                          s === "DEFAULT" ? "HIGH_TO_LOW" : s === "HIGH_TO_LOW" ? "LOW_TO_HIGH" : "DEFAULT"
                        )
                      }
                      className="inline-flex items-center gap-1 font-bold uppercase tracking-[0.08em] hover:text-[var(--accent)] cursor-pointer"
                      title="Click to cycle Points sort (High → Low, Low → High, Default)"
                    >
                      <span>Points</span>
                      {pointsSort === "HIGH_TO_LOW" ? (
                        <Icon name="arrow-down" className="h-3.5 w-3.5 text-[var(--accent)]" />
                      ) : pointsSort === "LOW_TO_HIGH" ? (
                        <Icon name="arrow-up" className="h-3.5 w-3.5 text-[var(--accent)]" />
                      ) : null}
                    </button>
                  </TH>
                  <TH />
                </TR>
              </THead>
              <TBody>
                {filtered.map((person) => (
                  <TR key={person.id} interactive>
                    <TD>
                      <Link href={`/console/people/${encodeURIComponent(person.rollNo?.trim() || person.id)}`} prefetch={false}>
                        <PersonCell name={person.name} seed={person.id} meta={person.rollNo} />
                      </Link>
                    </TD>
                    <TD>
                      <span className="text-[12px]" style={{ color: "var(--text-muted)" }}>
                        {shortYear(person.year)}
                      </span>
                    </TD>
                    <TD>
                      <span className="text-[12px]" style={{ color: "var(--text-muted)" }}>
                        {person.domain}
                      </span>
                    </TD>
                    <TD>
                      <span className="text-[12px]" style={{ color: "var(--text-muted)" }}>
                        {person.mentorName.split(" - ")[0] || "—"}
                      </span>
                    </TD>
                    <TD>
                      <StatusBadge status={person.role} label={ROLE_LABEL[person.role as Role]} />
                    </TD>
                    <TD>
                      <StatusBadge status={person.systemStatus} />
                    </TD>
                    <TD numeric>{person.rewardPoints}</TD>
                    <TD>
                      <span className="flex justify-end gap-1">
                        {canManage ? (
                          <>
                            <Button size="sm" variant="ghost" icon="settings" onClick={() => setEditing(person)}>
                              Manage
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              icon="trash"
                              onClick={() => setDeleting(person)}
                              aria-label={`Delete ${person.name}`}
                              title={`Delete ${person.name}`}
                              className="text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/30"
                            />
                          </>
                        ) : null}
                      </span>
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </TableWrap>

          {/* Cards below lg */}
          <ul className="grid min-w-0 gap-2.5 sm:grid-cols-2 lg:hidden">
            {filtered.map((person) => (
              <li key={person.id} className="surface-flat min-w-0 overflow-hidden p-3.5">
                <div className="flex min-w-0 items-start justify-between gap-2">
                  <Link href={`/console/people/${encodeURIComponent(person.rollNo?.trim() || person.id)}`} prefetch={false} className="min-w-0 flex-1">
                    <PersonCell name={person.name} seed={person.id} meta={`${person.rollNo} · ${person.domain}`} />
                  </Link>
                  <StatusBadge status={person.role} label={ROLE_LABEL[person.role as Role]} className="shrink-0" />
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  <Badge tone="slate">{shortYear(person.year)}</Badge>
                  <Badge tone="amber" icon="trophy">
                    {person.rewardPoints}
                  </Badge>
                  <StatusBadge status={person.systemStatus} />
                  {canManage ? (
                    <div className="ml-auto flex items-center gap-1">
                      <Button size="sm" variant="ghost" icon="settings" onClick={() => setEditing(person)}>
                        Manage
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        icon="trash"
                        onClick={() => setDeleting(person)}
                        aria-label={`Delete ${person.name}`}
                        className="text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/30"
                      />
                    </div>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      {editing ? (
        <ManageDialog
          person={editing}
          options={options}
          actorRole={actorRole}
          onClose={() => setEditing(null)}
          onSuspend={() => {
            setSuspending(editing);
            setEditing(null);
          }}
          onDelete={() => {
            setDeleting(editing);
            setEditing(null);
          }}
        />
      ) : null}

      {creating ? (
        <CreatePersonDialog
          options={options}
          actorRole={actorRole}
          onClose={() => setCreating(false)}
        />
      ) : null}

      <ManageRosterOptionsModal
        open={managingOptions}
        onClose={() => setManagingOptions(false)}
        onChanged={() => router.refresh()}
      />

      <BulkImportUsersModal
        open={importingBulk}
        onClose={() => setImportingBulk(false)}
        onSuccess={() => router.refresh()}
      />

      <ExportPeopleModal
        open={exporting}
        onClose={() => setExporting(false)}
        people={people}
        options={options}
        initialFilters={{
          role,
          department,
          year,
          domain,
          mentor,
          gender,
          scholarMode,
          status,
        }}
      />

      <ConfirmDialog
        open={Boolean(suspending)}
        onClose={() => setSuspending(null)}
        onConfirm={suspend}
        loading={busy}
        destructive
        title={`Suspend ${suspending?.name ?? "this account"}?`}
        message="They will be signed out and unable to log in. Attendance, worklogs and passes are kept — this is a deactivation, not a deletion, so the programme record stays intact."
        confirmLabel="Suspend account"
      />

      {deleting ? (
        <Modal
          open
          onClose={() => {
            if (!deleteBusyMode) setDeleting(null);
          }}
          size="md"
          title={`Delete ${deleting.name}?`}
          description="This action permanently deletes the account and its associated records."
          footer={
            <div className="flex flex-wrap items-center justify-end gap-2 w-full">
              <Button
                variant="secondary"
                onClick={() => setDeleting(null)}
                disabled={Boolean(deleteBusyMode)}
              >
                Cancel
              </Button>
              <Button
                variant="secondary"
                icon="trash"
                loading={deleteBusyMode === "skip"}
                disabled={deleteBusyMode === "download"}
                onClick={() => deleteUser(false)}
                className="border-rose-300 text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:text-rose-300 dark:hover:bg-rose-950/40"
              >
                Skip &amp; Delete
              </Button>
              <Button
                variant="primary"
                icon="download"
                loading={deleteBusyMode === "download"}
                disabled={deleteBusyMode === "skip"}
                onClick={() => deleteUser(true)}
                style={{ background: "var(--color-brand-red)", borderColor: "var(--color-brand-red)" }}
              >
                Download User Data &amp; Delete
              </Button>
            </div>
          }
        >
          <div className="space-y-3.5 text-[13px]">
            <div className="rounded-[12px] border border-rose-200 bg-rose-50 p-3.5 text-rose-950 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-100">
              <div className="flex items-start gap-2.5">
                <Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
                <div className="space-y-1">
                  <p className="font-bold">Permanent Account Deletion</p>
                  <p className="text-[12px] leading-relaxed text-rose-800 dark:text-rose-200">
                    All personal data, worklogs, attendance records, leave requests, activity passes, notes, reward points, and LinkedIn posts owned by this user will be permanently deleted and cannot be undone.
                  </p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-[12px] border border-[var(--line-soft)] bg-[var(--surface-sunken)] p-3.5 text-[12px]">
              <div>
                <span className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--text-faint)]">Name</span>
                <p className="mt-0.5 font-semibold text-[var(--text-strong)] truncate">{deleting.name}</p>
              </div>
              <div>
                <span className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--text-faint)]">Roll / Faculty ID</span>
                <p className="mt-0.5 font-mono font-semibold text-[var(--text-strong)]">{deleting.rollNo}</p>
              </div>
              <div className="col-span-2">
                <span className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--text-faint)]">Email · Role</span>
                <p className="mt-0.5 text-[var(--text-muted)] truncate">
                  {deleting.email} · {ROLE_LABEL[deleting.role as Role] ?? deleting.role}
                </p>
              </div>
            </div>

            <p className="text-[12px] text-[var(--text-muted)]">
              Do you want to download a complete ZIP backup of {deleting.name}&apos;s portal data before deleting, or skip the download and delete immediately?
            </p>
          </div>
        </Modal>
      ) : null}

      {canManage && <MobileFAB onClick={() => setCreating(true)} label="Add Person" />}
    </>
  );
}

// ---------------------------------------------------------------------------

export function ExportPeopleModal({
  open,
  onClose,
  people,
  options,
  initialFilters,
}: {
  open: boolean;
  onClose: () => void;
  people: PersonRow[];
  options: { departments: string[]; years: string[]; domains: string[]; mentors: string[] };
  initialFilters?: {
    role?: string;
    department?: string;
    year?: string;
    domain?: string;
    mentor?: string;
    gender?: string;
    scholarMode?: string;
    status?: string;
  };
}) {
  const toast = useToast();
  const [exportFormat, setExportFormat] = useState<"standard" | "bulk_template">("standard");
  const [role, setRole] = useState(initialFilters?.role || "ALL");
  const [year, setYear] = useState(initialFilters?.year || "ALL");
  const [gender, setGender] = useState(initialFilters?.gender || "ALL");
  const [scholarMode, setScholarMode] = useState(initialFilters?.scholarMode || "ALL");
  const [mentor, setMentor] = useState(initialFilters?.mentor || "ALL");
  const [domain, setDomain] = useState(initialFilters?.domain || "ALL");
  const [department, setDepartment] = useState(initialFilters?.department || "ALL");
  const [status, setStatus] = useState(initialFilters?.status || "ALL");

  const resetFilters = () => {
    setRole("ALL");
    setYear("ALL");
    setGender("ALL");
    setScholarMode("ALL");
    setMentor("ALL");
    setDomain("ALL");
    setDepartment("ALL");
    setStatus("ALL");
  };

  const matching = useMemo(() => {
    return people.filter((p) => {
      if (role !== "ALL") {
        if (role === "STUDENT_ALL") {
          if (p.role !== "STUDENT" && p.role !== "STUDENT_ADMIN") return false;
        } else if (p.role !== role) {
          return false;
        }
      }
      if (year !== "ALL" && !p.year.includes(year)) return false;
      if (domain !== "ALL" && p.domain !== domain) return false;
      if (department !== "ALL" && p.department !== department) return false;
      if (status !== "ALL" && p.systemStatus !== status) return false;

      if (mentor !== "ALL") {
        if (!p.mentorName.toLowerCase().includes(mentor.toLowerCase())) return false;
      }

      if (gender !== "ALL") {
        const resolvedGender = p.gender?.trim() ||
          (/\bfemale\b/i.test(p.year) ? "Female" : /\bmale\b/i.test(p.year) ? "Male" : "");
        if (resolvedGender.toLowerCase() !== gender.toLowerCase()) return false;
      }

      if (scholarMode !== "ALL") {
        const modeVal = (p.scholarMode || "").trim().toUpperCase();
        if (scholarMode === "EMPTY") {
          if (modeVal !== "") return false;
        } else if (modeVal !== scholarMode) {
          return false;
        }
      }

      return true;
    });
  }, [people, role, year, gender, scholarMode, mentor, domain, department, status]);

  const handleDownload = () => {
    if (matching.length === 0) {
      toast.warning("No matching people", "Change your filter selection to include at least one person.");
      return;
    }

    const isBulkTemplate = exportFormat === "bulk_template";

    const headers = isBulkTemplate
      ? BULK_IMPORT_HEADERS
      : [
          "Name",
          "Roll No",
          "College Email",
          "Contact Number",
          "Department",
          "Batch / Year",
          "Gender",
          "Scholar Mode",
          "Domain",
          "Mentor Name",
          "Designation",
          "Role",
          "System Status",
          "Reward Score",
          "LinkedIn Profile",
          "GitHub Profile",
          "Last Login",
        ];

    const rows = isBulkTemplate
      ? matching.map((p) => buildBulkExportRowForUser(p))
      : matching.map((p) => {
          const resolvedGender =
            p.gender?.trim() ||
            (/\bfemale\b/i.test(p.year) ? "Female" : /\bmale\b/i.test(p.year) ? "Male" : "");
          return [
            p.name,
            p.rollNo,
            p.email,
            p.mobile || "",
            p.department,
            p.year,
            resolvedGender,
            p.scholarMode || "",
            p.domain,
            p.mentorName,
            p.designation || "",
            p.role,
            p.systemStatus,
            formatRewardPercent(p.rewardPoints),
            p.linkedin || "",
            p.github || "",
            p.lastLoginAt ? new Date(p.lastLoginAt).toLocaleString() : "Never",
          ];
        });

    const csvContent = toCsv(headers, rows);
    const blob = new Blob([`\uFEFF${csvContent}`], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    const parts = [isBulkTemplate ? "designseries-people-full-template" : "designseries-people"];
    if (role !== "ALL") parts.push(role.toLowerCase());
    if (year !== "ALL") parts.push(year.replace(/[^a-zA-Z0-9]/g, "-").slice(0, 10));
    if (gender !== "ALL") parts.push(gender.toLowerCase());
    if (mentor !== "ALL") parts.push(mentor.replace(/[^a-zA-Z0-9]/g, "-").slice(0, 12));
    parts.push(new Date().toISOString().slice(0, 10));

    link.setAttribute("href", url);
    link.setAttribute("download", `${parts.join("-")}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    toast.success(
      "CSV Downloaded",
      `Exported ${matching.length} people (${isBulkTemplate ? "Full Bulk-Import Sheet Format" : "Standard Directory"}).`
    );
    onClose();
  };

  const isFiltered =
    role !== "ALL" ||
    year !== "ALL" ||
    gender !== "ALL" ||
    scholarMode !== "ALL" ||
    mentor !== "ALL" ||
    domain !== "ALL" ||
    department !== "ALL" ||
    status !== "ALL";

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title="Export People"
      description="Filter by any combination of attributes (Year + Mentor + Gender, etc.) and download a formatted CSV spreadsheet."
      footer={
        <>
          {isFiltered && (
            <Button variant="ghost" onClick={resetFilters} className="mr-auto text-[var(--text-muted)] font-sans">
              Reset Filters
            </Button>
          )}
          <Button variant="secondary" onClick={onClose} className="font-sans">
            Cancel
          </Button>
          <Button
            variant="primary"
            icon="download"
            onClick={handleDownload}
            disabled={matching.length === 0}
            className="font-sans"
          >
            Download CSV ({matching.length})
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 font-sans">
        {/* Export Format Option */}
        <div className="space-y-1.5">
          <p className="text-[12px] font-semibold text-[var(--text-default)]">
            Export Format Option
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setExportFormat("standard")}
              className={`rounded-xl border p-3 text-left transition-all cursor-pointer ${
                exportFormat === "standard"
                  ? "border-[#1a73e8] bg-[#1a73e8]/10 ring-1 ring-[#1a73e8]/30"
                  : "border-[var(--line-default)] bg-[var(--surface-sunken)]/50 hover:bg-[var(--surface-sunken)]"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12.5px] font-bold text-[var(--text-strong)]">
                  Standard Directory CSV
                </span>
                {exportFormat === "standard" ? (
                  <Icon name="check-circle" className="h-4 w-4 text-[#1a73e8] shrink-0" />
                ) : null}
              </div>
              <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                Compact roster details, contact, domain, mentor &amp; reward score (%).
              </p>
            </button>

            <button
              type="button"
              onClick={() => setExportFormat("bulk_template")}
              className={`rounded-xl border p-3 text-left transition-all cursor-pointer ${
                exportFormat === "bulk_template"
                  ? "border-[#1a73e8] bg-[#1a73e8]/10 ring-1 ring-[#1a73e8]/30"
                  : "border-[var(--line-default)] bg-[var(--surface-sunken)]/50 hover:bg-[var(--surface-sunken)]"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12.5px] font-bold text-[var(--text-strong)]">
                  Full User &amp; Permissions Sheet
                </span>
                {exportFormat === "bulk_template" ? (
                  <Icon name="check-circle" className="h-4 w-4 text-[#1a73e8] shrink-0" />
                ) : null}
              </div>
              <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                42-column Bulk Import format with all profile fields, Console &amp; Portal toggles.
              </p>
            </button>
          </div>
        </div>

        {/* Match Count Badge Banner */}
        <div className="rounded-xl border border-[var(--line-soft)] bg-[var(--surface-sunken)]/60 p-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-[var(--color-brand-blue-050)] text-[var(--color-brand-blue)]">
              <Icon name="users" className="h-4 w-4" />
            </span>
            <div>
              <p className="text-[13px] font-semibold text-[var(--text-strong)] leading-snug">
                {matching.length} {matching.length === 1 ? "person" : "people"} matching
              </p>
              <p className="text-[11.5px] text-[var(--text-muted)]">
                {isFiltered ? "Filtered dataset ready for export" : "Full programme directory will be exported"}
              </p>
            </div>
          </div>
          <Badge tone={matching.length > 0 ? "blue" : "red"}>
            {matching.length} / {people.length}
          </Badge>
        </div>

        {/* Filter Controls Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          {/* 1. Batch / Year */}
          <Field label="Batch / Year" htmlFor="exp-year">
            <Select id="exp-year" value={year} onChange={(e) => setYear(e.target.value)}>
              <option value="ALL">All years</option>
              {options.years.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </Select>
          </Field>

          {/* 2. Faculty Mentor */}
          <Field label="Faculty Mentor" htmlFor="exp-mentor">
            <Select id="exp-mentor" value={mentor} onChange={(e) => setMentor(e.target.value)}>
              <option value="ALL">All mentors</option>
              {options.mentors.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </Select>
          </Field>

          {/* 3. Gender */}
          <Field label="Gender" htmlFor="exp-gender">
            <Select id="exp-gender" value={gender} onChange={(e) => setGender(e.target.value)}>
              <option value="ALL">All genders</option>
              <option value="Male">Male</option>
              <option value="Female">Female</option>
            </Select>
          </Field>

          {/* Scholar Mode */}
          <Field label="Scholar Mode" htmlFor="exp-scholar-mode">
            <Select id="exp-scholar-mode" value={scholarMode} onChange={(e) => setScholarMode(e.target.value)}>
              <option value="ALL">All scholar modes</option>
              <option value="DAY SCHOLAR">Day Scholar</option>
              <option value="HOSTELLER">Hosteller</option>
              <option value="EMPTY">Not Set</option>
            </Select>
          </Field>

          {/* 4. Domain */}
          <Field label="Domain" htmlFor="exp-domain">
            <Select id="exp-domain" value={domain} onChange={(e) => setDomain(e.target.value)}>
              <option value="ALL">All domains</option>
              {options.domains.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </Select>
          </Field>

          {/* 5. Role */}
          <Field label="Role" htmlFor="exp-role">
            <Select id="exp-role" value={role} onChange={(e) => setRole(e.target.value)}>
              <option value="ALL">All roles</option>
              <option value="STUDENT">Student</option>
              <option value="STUDENT_ALL">All Students (incl. Admin)</option>
              {ROLES.filter((r) => r !== "STUDENT").map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABEL[r]}
                </option>
              ))}
            </Select>
          </Field>

          {/* 6. Department */}
          <Field label="Department" htmlFor="exp-dept">
            <Select id="exp-dept" value={department} onChange={(e) => setDepartment(e.target.value)}>
              <option value="ALL">All departments</option>
              {options.departments.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </Select>
          </Field>

          {/* 7. Status */}
          <div className="sm:col-span-2">
            <Field label="Account Status" htmlFor="exp-status">
              <Select id="exp-status" value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="ALL">All statuses (Active & Suspended)</option>
                <option value="ACTIVE">Active accounts only</option>
                <option value="SUSPENDED">Suspended accounts only</option>
              </Select>
            </Field>
          </div>
        </div>

        {/* Active Filters Badges */}
        {isFiltered ? (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="text-[11px] font-semibold text-[var(--text-faint)]">Active filters:</span>
            {year !== "ALL" && <Badge tone="slate">Year: {year}</Badge>}
            {mentor !== "ALL" && <Badge tone="blue">Mentor: {mentor}</Badge>}
            {gender !== "ALL" && <Badge tone="amber">Gender: {gender}</Badge>}
            {scholarMode !== "ALL" && <Badge tone="blue">Scholar: {scholarMode}</Badge>}
            {domain !== "ALL" && <Badge tone="green">Domain: {domain}</Badge>}
            {role !== "ALL" && <Badge tone="slate">Role: {role}</Badge>}
            {department !== "ALL" && <Badge tone="slate">Dept: {department}</Badge>}
            {status !== "ALL" && <Badge tone={status === "ACTIVE" ? "green" : "red"}>{status}</Badge>}
          </div>
        ) : null}
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------

export function ManageDialog({
  person,
  options,
  actorRole,
  onClose,
  onSuspend,
  onDelete,
}: {
  person: PersonRow;
  options: { departments: string[]; years: string[]; domains: string[]; mentors: string[] };
  actorRole: string;
  onClose: () => void;
  onSuspend: () => void;
  onDelete?: () => void;
}) {
  const router = useRouter();
  const toast = useToast();

  const [form, setForm] = useState({
    name: person.name,
    rollNo: person.rollNo,
    email: person.email,
    department: person.department || "",
    year: person.year,
    domain: person.domain,
    mentorName: person.mentorName,
    gender: person.gender || "",
    scholarMode: person.scholarMode || "",
    legend: person.legend || "Dr",
    designation: person.designation || "",
    mobile: person.mobile,
    linkedin: person.linkedin || "",
    github: person.github || "",
    role: person.role,
    systemStatus: person.systemStatus,
  });
  const [permissions, setPermissions] = useState(person.permissions);
  const disabledKeys = (person.portalNavDisabled || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  const [portalEnabled, setPortalEnabled] = useState<Record<PortalModuleKey, boolean>>(() =>
    Object.fromEntries(
      PORTAL_MODULES.map((m) => {
        const isOff = disabledKeys.includes(m.key) || disabledKeys.includes(m.href.toLowerCase());
        return [m.key, !isOff];
      })
    ) as Record<PortalModuleKey, boolean>
  );
  const [resetPassword, setResetPassword] = useState("");
  const [saving, setSaving] = useState(false);

  // A super admin holds everything implicitly, so the checkboxes are inert.
  const permissionsLocked = form.role === "SUPER_ADMIN";
  const assignableRoles = ROLES;

  const save = async () => {
    const trimmedRollNo = form.rollNo.trim().toUpperCase();
    if (trimmedRollNo.length < 2) {
      toast.warning("Invalid Reg Number", "Enter a valid registration / faculty ID (min 2 characters).");
      return;
    }

    const trimmedEmail = form.email.trim().toLowerCase();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      toast.warning("Invalid email address", "Enter a valid email address before saving.");
      return;
    }

    if (resetPassword && resetPassword.length < 10) {
      toast.warning("Password too short", "Use at least 10 characters.");
      return;
    }

    const disabledList = PORTAL_MODULES
      .filter((m) => !portalEnabled[m.key])
      .map((m) => m.href);
    const portalNavDisabled = disabledList.join(",");

    setSaving(true);
    try {
      const response = await fetch("/api/admin/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: person.id,
          ...form,
          rollNo: trimmedRollNo,
          email: trimmedEmail,
          ...(form.role !== "STUDENT" ? permissions : {}),
          portalNavDisabled,
          ...(resetPassword ? { resetPassword } : {}),
        }),
      });
      const payload = await response.json();
      if (!payload.ok) {
        toast.error("Could not save", payload.error);
        return;
      }
      toast.success(
        "Account updated",
        resetPassword ? "They will be asked to set a new password on next sign-in." : undefined
      );
      onClose();
      router.refresh();
    } catch {
      toast.error("Network problem");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={`Manage ${person.name}`}
      description={`${person.rollNo} · ${person.email}`}
      footer={
        <>
          <div className="mr-auto flex flex-wrap items-center gap-1">
            {person.systemStatus === "ACTIVE" ? (
              <Button variant="ghost" icon="lock" onClick={onSuspend} style={{ color: "var(--color-brand-amber-600)" }}>
                Suspend
              </Button>
            ) : null}
            {onDelete ? (
              <Button variant="ghost" icon="trash" onClick={onDelete} style={{ color: "var(--color-brand-red)" }}>
                Delete
              </Button>
            ) : null}
          </div>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={save} loading={saving}>
            Save changes
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <section>
          <h3 className="mb-3 text-[11px] font-bold uppercase tracking-[0.11em]" style={{ color: "var(--text-faint)" }}>
            Record
          </h3>
          <div className="grid gap-3 sm:grid-cols-2">
            {form.role === "MENTOR" ? (
              <>
                <Field label="Legend (Ms, Mrs, Mr, Dr)" htmlFor="m-legend">
                  <Select id="m-legend" value={form.legend} onChange={(e) => setForm({ ...form, legend: e.target.value })}>
                    <option value="Dr">Dr</option>
                    <option value="Mr">Mr</option>
                    <option value="Mrs">Mrs</option>
                    <option value="Ms">Ms</option>
                  </Select>
                </Field>
                <Field label="Faculty Designation" htmlFor="m-designation">
                  <Input
                    id="m-designation"
                    placeholder="e.g. Assistant Professor / Associate Professor"
                    value={form.designation}
                    onChange={(e) => setForm({ ...form, designation: e.target.value })}
                  />
                </Field>
              </>
            ) : null}
            <Field label={form.role === "MENTOR" ? "Faculty Name" : "Full name"} htmlFor="m-name">
              <Input id="m-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </Field>
            <Field label={form.role === "MENTOR" ? "Faculty ID" : "Reg Number"} htmlFor="m-roll" required>
              <Input
                id="m-roll"
                value={form.rollNo}
                onChange={(e) => setForm({ ...form, rollNo: e.target.value })}
                placeholder="e.g. 7376242AD114"
              />
            </Field>
            <Field label="Email address" htmlFor="m-email">
              <Input
                id="m-email"
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="name@bitsathy.ac.in"
              />
            </Field>
            <Field label="Mobile" htmlFor="m-mobile">
              <Input id="m-mobile" value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })} />
            </Field>
            <Field label="Department" htmlFor="m-dept">
              <Select id="m-dept" value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })}>
                <option value="">Not set</option>
                {options.departments.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Year / batch" htmlFor="m-year">
              <Select id="m-year" value={form.year} onChange={(e) => setForm({ ...form, year: e.target.value })}>
                <option value="">Not set</option>
                {options.years.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Domain" htmlFor="m-domain">
              <Select id="m-domain" value={form.domain} onChange={(e) => setForm({ ...form, domain: e.target.value })}>
                {options.domains.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Mentor" htmlFor="m-mentor">
              <Select id="m-mentor" value={form.mentorName} onChange={(e) => setForm({ ...form, mentorName: e.target.value })}>
                <option value="">Not assigned</option>
                {options.mentors.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Gender" htmlFor="m-gender">
              <Select id="m-gender" value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value })}>
                <option value="">Select Gender</option>
                <option value="Male">Male</option>
                <option value="Female">Female</option>
                <option value="Other">Other</option>
              </Select>
            </Field>
            {(form.role === "STUDENT" || form.role === "STUDENT_ADMIN") && (
              <Field label="Scholar Mode" htmlFor="m-scholar-mode">
                <Select
                  id="m-scholar-mode"
                  value={form.scholarMode}
                  onChange={(e) => setForm({ ...form, scholarMode: e.target.value })}
                >
                  <option value="">Not Set</option>
                  <option value="DAY SCHOLAR">DAY SCHOLAR</option>
                  <option value="HOSTELLER">HOSTELLER</option>
                </Select>
              </Field>
            )}
            <Field label="LinkedIn Profile" htmlFor="m-linkedin">
              <Input
                id="m-linkedin"
                value={form.linkedin}
                onChange={(e) => setForm({ ...form, linkedin: e.target.value })}
                placeholder="https://linkedin.com/in/username"
              />
            </Field>
            <Field label="GitHub Profile" htmlFor="m-github">
              <Input
                id="m-github"
                value={form.github}
                onChange={(e) => setForm({ ...form, github: e.target.value })}
                placeholder="https://github.com/username"
              />
            </Field>
          </div>
        </section>

        <section>
          <h3 className="mb-3 text-[11px] font-bold uppercase tracking-[0.11em]" style={{ color: "var(--text-faint)" }}>
            Role & status
          </h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Role"
              htmlFor="m-role"
            >
              <Select id="m-role" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
                {assignableRoles.map((role) => (
                  <option key={role} value={role}>
                    {ROLE_LABEL[role]}
                  </option>
                ))}
                {!assignableRoles.includes(form.role as Role) ? (
                  <option value={form.role}>{ROLE_LABEL[form.role as Role] ?? form.role}</option>
                ) : null}
              </Select>
            </Field>
            <Field label="Account status" htmlFor="m-status">
              <Select id="m-status" value={form.systemStatus} onChange={(e) => setForm({ ...form, systemStatus: e.target.value })}>
                <option value="ACTIVE">Active</option>
                <option value="SUSPENDED">Suspended</option>
              </Select>
            </Field>
          </div>
        </section>

        {/* 1. Admin Console Navigation Section (hidden for regular students) */}
        {form.role !== "STUDENT" ? (
          <section className="rounded-xl border p-4 space-y-3" style={{ borderColor: "var(--line-soft)", background: "var(--surface-raised)" }}>
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b" style={{ borderColor: "var(--line-soft)" }}>
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-strong)] flex items-center gap-2">
                  <Icon name="shield" className="h-4 w-4 text-[var(--accent)]" />
                  Admin Console Navigation ({PERMISSIONS.filter((p) => permissions[p]).length}/{PERMISSIONS.length})
                </h3>
                <p className="text-[11.5px] text-[var(--text-muted)] mt-0.5">
                  {permissionsLocked
                    ? "Super admins hold every console module implicitly."
                    : "Enable or disable individual sections in the Admin Console sidebar."}
                </p>
              </div>
              {!permissionsLocked && (
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      const allTrue = Object.fromEntries(PERMISSIONS.map((p) => [p, true]));
                      setPermissions(allTrue as Record<Permission, boolean>);
                    }}
                    className="font-semibold text-[var(--accent)] hover:underline"
                  >
                    Select all
                  </button>
                  <span className="text-[var(--text-faint)]">•</span>
                  <button
                    type="button"
                    onClick={() => {
                      const allFalse = Object.fromEntries(PERMISSIONS.map((p) => [p, false]));
                      setPermissions(allFalse as Record<Permission, boolean>);
                    }}
                    className="font-semibold text-[var(--text-muted)] hover:underline"
                  >
                    Clear
                  </button>
                </div>
              )}
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {PERMISSIONS.map((permission) => (
                <Checkbox
                  key={permission}
                  label={PERMISSION_LABEL[permission]}
                  description={PERMISSION_HINT[permission]}
                  checked={permissionsLocked ? true : permissions[permission]}
                  disabled={permissionsLocked}
                  onChange={(e) => setPermissions({ ...permissions, [permission]: e.target.checked })}
                />
              ))}
            </div>
          </section>
        ) : null}

        {/* 2. My Portal Navigation Section */}
        <section className="rounded-xl border p-4 space-y-3" style={{ borderColor: "var(--line-soft)", background: "var(--surface-raised)" }}>
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b" style={{ borderColor: "var(--line-soft)" }}>
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-strong)] flex items-center gap-2">
                <Icon name="grid" className="h-4 w-4 text-[var(--accent)]" />
                My Portal Navigation ({PORTAL_MODULES.filter((m) => portalEnabled[m.key]).length}/{PORTAL_MODULES.length})
              </h3>
              <p className="text-[11.5px] text-[var(--text-muted)] mt-0.5">
                Enable or disable individual sections in &quot;My Portal&quot; navigation bar for this account.
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => {
                  const allTrue = Object.fromEntries(PORTAL_MODULES.map((m) => [m.key, true]));
                  setPortalEnabled(allTrue as Record<PortalModuleKey, boolean>);
                }}
                className="font-semibold text-[var(--accent)] hover:underline"
              >
                Select all
              </button>
              <span className="text-[var(--text-faint)]">•</span>
              <button
                type="button"
                onClick={() => {
                  const allFalse = Object.fromEntries(PORTAL_MODULES.map((m) => [m.key, false]));
                  setPortalEnabled(allFalse as Record<PortalModuleKey, boolean>);
                }}
                className="font-semibold text-[var(--text-muted)] hover:underline"
              >
                Clear
              </button>
            </div>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {PORTAL_MODULES.map((m) => (
              <Checkbox
                key={m.key}
                label={m.label}
                description={m.hint}
                checked={portalEnabled[m.key]}
                onChange={(e) => setPortalEnabled({ ...portalEnabled, [m.key]: e.target.checked })}
              />
            ))}
          </div>
        </section>

        <section>
          <h3 className="mb-3 text-[11px] font-bold uppercase tracking-[0.11em]" style={{ color: "var(--text-faint)" }}>
            Reset password
          </h3>
          <Field
            label="Issue a new password"
            htmlFor="m-password"
            help="Leave blank to keep the current password. The person will be asked to change whatever you set here."
          >
            <Input
              id="m-password"
              type="text"
              icon="lock"
              value={resetPassword}
              onChange={(e) => setResetPassword(e.target.value)}
              placeholder="At least 10 characters"
              autoComplete="off"
            />
          </Field>
          {resetPassword ? (
            <p
              data-accent="amber"
              className="mt-2 flex items-start gap-2 rounded-[9px] p-2.5 text-[11.5px]"
              style={{ background: "var(--tone-soft)", color: "var(--tone)" }}
            >
              <Icon name="alert" className="mt-px h-3.5 w-3.5 shrink-0" />
              Share this password over a private channel, never in a group chat.
            </p>
          ) : null}
        </section>
      </div>
    </Modal>
  );
}

function Segment({
  value,
  onChange,
  options,
}: {
  value: string;
  onChange: (next: string) => void;
  options: Array<{ key: string; label: string }>;
}) {
  return (
    <div className="flex items-center gap-1 rounded-[10px] border p-0.5" style={{ borderColor: "var(--line-default)" }}>
      {options.map((option) => (
        <button
          key={option.key}
          onClick={() => onChange(option.key)}
          className="h-7 rounded-[8px] px-2.5 text-[12px] font-semibold transition-colors"
          style={{
            background: value === option.key ? "var(--accent-soft)" : "transparent",
            color: value === option.key ? "var(--accent)" : "var(--text-muted)",
          }}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Create Person Dialog (Feeds new users directly into the database)
// ---------------------------------------------------------------------------

function CreatePersonDialog({
  options,
  actorRole,
  onClose,
}: {
  options: { departments: string[]; years: string[]; domains: string[]; mentors: string[] };
  actorRole: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const toast = useToast();

  const [form, setForm] = useState({
    role: "STUDENT",
    name: "",
    rollNo: "",
    email: "",
    department: "",
    year: options.years[0] || "1st Year",
    mobile: "",
    domain: options.domains[0] || "Data not Feeded",
    mentorName: "",
    gender: "",
    scholarMode: "",
    legend: "Dr",
    designation: "",
    linkedin: "",
    github: "",
    password: "",
  });

  const [permissions, setPermissions] = useState<Record<Permission, boolean>>(
    Object.fromEntries(PERMISSIONS.map((p) => [p, false])) as Record<Permission, boolean>
  );
  const [portalEnabled, setPortalEnabled] = useState<Record<PortalModuleKey, boolean>>(
    Object.fromEntries(PORTAL_MODULES.map((m) => [m.key, true])) as Record<PortalModuleKey, boolean>
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const assignableRoles = ROLES;
  const permissionsLocked = form.role === "SUPER_ADMIN";

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (form.role === "MENTOR") {
      if (!form.name.trim()) {
        setError("Please enter the Faculty Name.");
        return;
      }
      if (!form.rollNo.trim()) {
        setError("Please enter the Faculty ID.");
        return;
      }
      if (!form.designation.trim()) {
        setError("Please enter the Faculty Designation.");
        return;
      }
      if (!form.department.trim()) {
        setError("Please select the Faculty Department.");
        return;
      }
      if (!form.gender.trim()) {
        setError("Please select the Gender.");
        return;
      }
      if (!form.legend.trim()) {
        setError("Please select the Legend (Ms, Mrs, Mr, Dr).");
        return;
      }
      if (!form.email.trim()) {
        setError("Please enter the Faculty Official Email ID.");
        return;
      }
      if (!form.mobile.trim()) {
        setError("Please enter the Faculty Phone Number.");
        return;
      }
    } else {
      if (!form.name.trim()) {
        setError("Please enter the Name.");
        return;
      }
      if (!form.rollNo.trim()) {
        setError("Please enter the Roll Number.");
        return;
      }
      if (!form.department.trim()) {
        setError("Please select the Department.");
        return;
      }
      if (!form.email.trim()) {
        setError("Please enter the Email.");
        return;
      }
      if (!form.gender.trim()) {
        setError("Please select the Gender.");
        return;
      }
    }

    const disabledList = PORTAL_MODULES
      .filter((m) => !portalEnabled[m.key])
      .map((m) => m.href);
    const portalNavDisabled = disabledList.join(",");

    setSaving(true);
    try {
      const response = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          name: form.name.trim(),
          rollNo: form.rollNo.trim().toUpperCase(),
          email: form.email.trim().toLowerCase(),
          department: form.department.trim(),
          designation: form.role === "MENTOR" ? form.designation.trim() : "",
          gender: form.gender.trim(),
          scholarMode:
            form.role === "STUDENT" || form.role === "STUDENT_ADMIN"
              ? form.scholarMode.trim()
              : "",
          legend: form.role === "MENTOR" ? form.legend.trim() : "",
          mobile: form.mobile.trim(),
          year: form.role === "MENTOR" ? "Staff" : form.year.trim(),
          domain: form.role === "MENTOR" ? (form.designation.trim() || "Staff") : form.domain.trim(),
          mentorName: form.role === "MENTOR" ? "" : form.mentorName.trim(),
          linkedin: form.linkedin.trim(),
          github: form.github.trim(),
          ...permissions,
          portalNavDisabled,
        }),
      });

      const payload = await response.json();
      if (!response.ok || !payload.ok) {
        throw new Error(payload.error || "Failed to create user record.");
      }

      toast.success(
        "User added to database!",
        `${form.name} (${form.rollNo.toUpperCase()}) is now active. They can log in with their email and ${form.role === "MENTOR" ? "faculty ID" : "roll number"}.`
      );
      onClose();
      router.refresh();
    } catch (err: any) {
      setError(err.message || "Failed to create user.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Add New Person to Portal"
      description="Create a real user account in the database. Students can sign in with their email and roll number."
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={handleCreate} loading={saving}>
            Add to Database
          </Button>
        </>
      }
    >
      <form onSubmit={handleCreate} className="flex flex-col gap-5">
        {error && (
          <div className="rounded-lg border border-rose-500/20 bg-rose-500/10 p-3 text-xs text-rose-500">
            {error}
          </div>
        )}

        {/* PRIMARY OPTION: ROLE CHOOSING */}
        <section className="rounded-xl border border-[var(--color-brand-blue)]/30 bg-[var(--color-brand-blue)]/5 p-4 space-y-2.5">
          <div className="flex items-center gap-2">
            <div className="grid h-6 w-6 shrink-0 place-items-center rounded-md bg-[var(--color-brand-blue)]/15 text-[var(--color-brand-blue)]">
              <Icon name="user" className="h-3.5 w-3.5" />
            </div>
            <label htmlFor="create-role" className="text-xs font-bold uppercase tracking-wider text-[var(--color-brand-blue)]">
              Account Role (Primary Option) *
            </label>
          </div>
          <Select
            id="create-role"
            value={form.role}
            onChange={(e) => {
              const newRole = e.target.value;
              setForm((prev) => ({
                ...prev,
                role: newRole,
                year: newRole === "MENTOR" ? "Staff" : prev.year === "Staff" ? (options.years[0] || "1st Year") : prev.year,
              }));
              if (newRole === "MENTOR") {
                setPermissions((prev) => ({
                  ...prev,
                  permLeaveRequests: true,
                  permMentorTasks: true,
                  permWorklogs: true,
                  permAttendanceLogs: true,
                  permOverview: true,
                }));
              }
            }}
            className="font-semibold text-sm"
          >
            {assignableRoles.map((role) => (
              <option key={role} value={role}>
                {ROLE_LABEL[role]}
              </option>
            ))}
          </Select>
          <p className="text-[11.5px] text-[var(--text-muted)]">
            {form.role === "MENTOR"
              ? "Faculty Mentor role selected. Please enter faculty credentials below."
              : "Account role selected. Please enter candidate details below."}
          </p>
        </section>

        {form.role === "MENTOR" ? (
          /* MENTOR INPUT FIELDS:
             Faculty name, Faculty Id, Faculty Designation, Faculty Department, Gender, Legend (Ms, Mrs, Mr, Dr), Faculty official Email Id, Faculty Phone number */
          <section>
            <h3 className="mb-3 text-[11px] font-bold uppercase tracking-[0.11em]" style={{ color: "var(--text-faint)" }}>
              Faculty Mentor Details
            </h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Legend (Ms, Mrs, Mr, Dr)" htmlFor="create-legend" required>
                <Select
                  id="create-legend"
                  value={form.legend}
                  onChange={(e) => setForm({ ...form, legend: e.target.value })}
                  required
                >
                  <option value="Dr">Dr</option>
                  <option value="Mr">Mr</option>
                  <option value="Mrs">Mrs</option>
                  <option value="Ms">Ms</option>
                </Select>
              </Field>

              <Field label="Faculty Name" htmlFor="create-name" required>
                <Input
                  id="create-name"
                  placeholder="e.g. Raghunath M"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  required
                />
              </Field>

              <Field label="Faculty ID" htmlFor="create-roll" required help="Used as faculty login ID and default password">
                <Input
                  id="create-roll"
                  placeholder="e.g. MC10412"
                  value={form.rollNo}
                  onChange={(e) => setForm({ ...form, rollNo: e.target.value })}
                  required
                />
              </Field>

              <Field label="Faculty Designation" htmlFor="create-designation" required>
                <Input
                  id="create-designation"
                  placeholder="e.g. Assistant Professor / Associate Professor"
                  value={form.designation}
                  onChange={(e) => setForm({ ...form, designation: e.target.value })}
                  required
                />
              </Field>

              <Field label="Faculty Department" htmlFor="create-dept" required>
                <Select
                  id="create-dept"
                  value={form.department}
                  onChange={(e) => setForm({ ...form, department: e.target.value })}
                  required
                >
                  <option value="">Select Faculty Department</option>
                  {options.departments.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </Select>
              </Field>

              <Field label="Gender" htmlFor="create-gender" required>
                <Select
                  id="create-gender"
                  value={form.gender}
                  onChange={(e) => setForm({ ...form, gender: e.target.value })}
                  required
                >
                  <option value="">Select Gender</option>
                  <option value="Male">Male</option>
                  <option value="Female">Female</option>
                  <option value="Other">Other</option>
                </Select>
              </Field>

              <Field label="Faculty Official Email ID" htmlFor="create-email" required className="sm:col-span-2">
                <Input
                  id="create-email"
                  type="email"
                  placeholder="e.g. faculty@bitsathy.ac.in"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  required
                />
              </Field>

              <Field label="Faculty Phone Number" htmlFor="create-mobile" required className="sm:col-span-2">
                <Input
                  id="create-mobile"
                  type="tel"
                  placeholder="e.g. 9876543210"
                  value={form.mobile}
                  onChange={(e) => setForm({ ...form, mobile: e.target.value })}
                  required
                />
              </Field>
            </div>
          </section>
        ) : (
          /* OTHER ROLES INPUT FIELDS:
             NAME, ROLL NUMBER, DEPARTMENT, EMAIL, YEAR, MENTOR (SELECT), GENDER, DOMAIN (SELECT) */
          <section>
            <h3 className="mb-3 text-[11px] font-bold uppercase tracking-[0.11em]" style={{ color: "var(--text-faint)" }}>
              Student / User Details
            </h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="NAME" htmlFor="create-name" required>
                <Input
                  id="create-name"
                  placeholder="e.g. John Doe"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  required
                />
              </Field>

              <Field label="ROLL NUMBER" htmlFor="create-roll" required help="Used as default login password">
                <Input
                  id="create-roll"
                  placeholder="e.g. 21AD001"
                  value={form.rollNo}
                  onChange={(e) => setForm({ ...form, rollNo: e.target.value })}
                  required
                />
              </Field>

              <Field label="DEPARTMENT" htmlFor="create-dept" required>
                <Select
                  id="create-dept"
                  value={form.department}
                  onChange={(e) => setForm({ ...form, department: e.target.value })}
                  required
                >
                  <option value="">Select Department</option>
                  {options.departments.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </Select>
              </Field>

              <Field label="EMAIL" htmlFor="create-email" required>
                <Input
                  id="create-email"
                  type="email"
                  placeholder="e.g. user21ad@bitsathy.ac.in"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  required
                />
              </Field>

              <Field label="YEAR" htmlFor="create-year" required>
                <Select
                  id="create-year"
                  value={form.year}
                  onChange={(e) => setForm({ ...form, year: e.target.value })}
                  required
                >
                  {options.years.length > 0 ? (
                    options.years.map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))
                  ) : (
                    <>
                      <option value="1st Year">1st Year</option>
                      <option value="2nd Year">2nd Year</option>
                      <option value="3rd Year">3rd Year</option>
                      <option value="4th Year">4th Year</option>
                    </>
                  )}
                </Select>
              </Field>

              <Field label="MENTOR (SELECT)" htmlFor="create-mentor">
                <Select
                  id="create-mentor"
                  value={form.mentorName}
                  onChange={(e) => setForm({ ...form, mentorName: e.target.value })}
                >
                  <option value="">Select Mentor</option>
                  {options.mentors.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </Select>
              </Field>

              <Field label="GENDER" htmlFor="create-gender" required>
                <Select
                  id="create-gender"
                  value={form.gender}
                  onChange={(e) => setForm({ ...form, gender: e.target.value })}
                  required
                >
                  <option value="">Select Gender</option>
                  <option value="Male">Male</option>
                  <option value="Female">Female</option>
                  <option value="Other">Other</option>
                </Select>
              </Field>

              {(form.role === "STUDENT" || form.role === "STUDENT_ADMIN") && (
                <Field label="SCHOLAR MODE" htmlFor="create-scholar-mode">
                  <Select
                    id="create-scholar-mode"
                    value={form.scholarMode}
                    onChange={(e) => setForm({ ...form, scholarMode: e.target.value })}
                  >
                    <option value="">Not Set</option>
                    <option value="DAY SCHOLAR">DAY SCHOLAR</option>
                    <option value="HOSTELLER">HOSTELLER</option>
                  </Select>
                </Field>
              )}

              <Field label="DOMAIN (SELECT)" htmlFor="create-domain" required>
                <Select
                  id="create-domain"
                  value={form.domain}
                  onChange={(e) => setForm({ ...form, domain: e.target.value })}
                  required
                >
                  {options.domains.length > 0 ? (
                    options.domains.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))
                  ) : (
                    <>
                      <option value="UI/UX Design">UI/UX Design</option>
                      <option value="Full Stack Development">Full Stack Development</option>
                      <option value="AI & Machine Learning">AI & Machine Learning</option>
                      <option value="Mobile App Development">Mobile App Development</option>
                      <option value="Cloud & DevOps">Cloud & DevOps</option>
                      <option value="Data not Feeded">Data not Feeded</option>
                    </>
                  )}
                </Select>
              </Field>

              <Field label="Phone / Mobile Number (Optional)" htmlFor="create-mobile" className="sm:col-span-2">
                <Input
                  id="create-mobile"
                  type="tel"
                  placeholder="e.g. 9876543210"
                  value={form.mobile}
                  onChange={(e) => setForm({ ...form, mobile: e.target.value })}
                />
              </Field>
            </div>
          </section>
        )}

        <section>
          <h3 className="mb-3 text-[11px] font-bold uppercase tracking-[0.11em]" style={{ color: "var(--text-faint)" }}>
            Security & Login
          </h3>
          <Field
            label="Custom Password (Optional)"
            htmlFor="create-pass"
            help={
              form.role === "MENTOR"
                ? "Leave empty to use Faculty ID as the default password"
                : "Leave empty to use Roll Number as the default password"
            }
          >
            <Input
              id="create-pass"
              type="text"
              placeholder={form.role === "MENTOR" ? "Defaults to Faculty ID" : "Defaults to Roll Number"}
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
            />
          </Field>
        </section>

        {/* 1. Admin Console Navigation Section (hidden for regular students) */}
        {form.role !== "STUDENT" ? (
          <section className="rounded-xl border p-4 space-y-3" style={{ borderColor: "var(--line-soft)", background: "var(--surface-raised)" }}>
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b" style={{ borderColor: "var(--line-soft)" }}>
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-strong)] flex items-center gap-2">
                  <Icon name="shield" className="h-4 w-4 text-[var(--accent)]" />
                  Admin Console Navigation ({PERMISSIONS.filter((p) => permissions[p]).length}/{PERMISSIONS.length})
                </h3>
                <p className="text-[11.5px] text-[var(--text-muted)] mt-0.5">
                  {permissionsLocked
                    ? "Super admins hold every console module implicitly."
                    : "Select the specific console modules this staff member can access."}
                </p>
              </div>
              {!permissionsLocked && (
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      const allTrue = Object.fromEntries(PERMISSIONS.map((p) => [p, true]));
                      setPermissions(allTrue as Record<Permission, boolean>);
                    }}
                    className="font-semibold text-[var(--accent)] hover:underline"
                  >
                    Select all
                  </button>
                  <span className="text-[var(--text-faint)]">•</span>
                  <button
                    type="button"
                    onClick={() => {
                      const allFalse = Object.fromEntries(PERMISSIONS.map((p) => [p, false]));
                      setPermissions(allFalse as Record<Permission, boolean>);
                    }}
                    className="font-semibold text-[var(--text-muted)] hover:underline"
                  >
                    Clear
                  </button>
                </div>
              )}
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {PERMISSIONS.map((permission) => (
                <Checkbox
                  key={permission}
                  label={PERMISSION_LABEL[permission]}
                  description={PERMISSION_HINT[permission]}
                  checked={permissionsLocked ? true : permissions[permission]}
                  disabled={permissionsLocked}
                  onChange={(e) => setPermissions({ ...permissions, [permission]: e.target.checked })}
                />
              ))}
            </div>
          </section>
        ) : null}

        {/* 2. My Portal Navigation Section */}
        <section className="rounded-xl border p-4 space-y-3" style={{ borderColor: "var(--line-soft)", background: "var(--surface-raised)" }}>
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b" style={{ borderColor: "var(--line-soft)" }}>
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-strong)] flex items-center gap-2">
                <Icon name="grid" className="h-4 w-4 text-[var(--accent)]" />
                My Portal Navigation ({PORTAL_MODULES.filter((m) => portalEnabled[m.key]).length}/{PORTAL_MODULES.length})
              </h3>
              <p className="text-[11.5px] text-[var(--text-muted)] mt-0.5">
                All 10 My Portal sections are enabled by default for students. Uncheck any item to hide it from this account.
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => {
                  const allTrue = Object.fromEntries(PORTAL_MODULES.map((m) => [m.key, true]));
                  setPortalEnabled(allTrue as Record<PortalModuleKey, boolean>);
                }}
                className="font-semibold text-[var(--accent)] hover:underline"
              >
                Select all
              </button>
              <span className="text-[var(--text-faint)]">•</span>
              <button
                type="button"
                onClick={() => {
                  const allFalse = Object.fromEntries(PORTAL_MODULES.map((m) => [m.key, false]));
                  setPortalEnabled(allFalse as Record<PortalModuleKey, boolean>);
                }}
                className="font-semibold text-[var(--text-muted)] hover:underline"
              >
                Clear
              </button>
            </div>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {PORTAL_MODULES.map((m) => (
              <Checkbox
                key={m.key}
                label={m.label}
                description={m.hint}
                checked={portalEnabled[m.key]}
                onChange={(e) => setPortalEnabled({ ...portalEnabled, [m.key]: e.target.checked })}
              />
            ))}
          </div>
        </section>
      </form>
    </Modal>
  );
}
