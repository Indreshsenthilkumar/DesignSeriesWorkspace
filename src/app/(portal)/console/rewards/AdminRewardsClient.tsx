"use client";

import { useEffect, useMemo, useState } from "react";

import { PageHeader } from "@/components/shell/PageHeader";
import { ScheduleHolidaysModal } from "@/components/features/ScheduleHolidaysModal";
import { StudentRewardDetailCard } from "@/components/features/StudentRewardDetailCard";
import { PersonCell } from "@/components/ui/Avatar";
import { Badge, type Tone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Field, Input, Select } from "@/components/ui/Field";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { ProgressBar } from "@/components/ui/Progress";
import { StatGrid, StatTile } from "@/components/ui/StatTile";
import { Table, TableWrap, THead, TBody, TR, TH, TD } from "@/components/ui/Table";
import { useToast } from "@/components/ui/Toast";
import { formatRewardPercent, roundRewardScore } from "@/lib/constants";
import { formatDay, formatIstDateLabel, formatIstTimeLabel } from "@/lib/dates";
import { summarizeHolidayScope } from "@/lib/holidays";
import type { RewardCategory } from "@/lib/rewards-engine";
import { shortYear } from "@/lib/utils";

export type CoreRuleRow = {
  id: string;
  code: string;
  name: string;
  category: string;
  type: string;
  points: number;
  gracePeriodDays: number;
  isEnabled: boolean;
  description: string;
};

export type RewardYearConfigRow = {
  id: string;
  policyId: string;
  year: string;
  baseScore: number | null;
  startDate: string | null;
  endDate: string | null;
  rulesJson: string;
};

export type ScheduledHoliday = {
  id: string;
  date: string;
  title: string;
  category: string;
  description: string;
  targetType?: string;
  targetYears?: string;
  targetDomains?: string;
  targetUserIds?: string;
};

type Policy = {
  id: string;
  name: string;
  baseScore: number;
  maxScore: number;
  minScore: number;
  isActive: boolean;
  startDate?: string | null;
  endDate?: string | null;
  description: string;
  rules: CoreRuleRow[];
  yearConfigs?: RewardYearConfigRow[];
};

type UserRow = {
  id: string;
  name: string;
  rollNo: string;
  department: string;
  year: string;
  domain: string;
  role?: string;
  rewardPoints: number;
  rewardPointsEnabled: boolean;
  portalNavDisabled?: string;
};

type TxRow = {
  id: string;
  userId: string;
  ruleCode: string;
  category: string;
  type: string;
  points: number;
  previousScore: number;
  newScore: number;
  reason: string;
  isManual: boolean;
  createdAt: Date | string;
  user: { name: string; rollNo: string; department: string };
  rule?: { name: string; code: string } | null;
  actor?: { name: string; role: string } | null;
};

type AdminData = {
  policy: Policy;
  availableYears?: string[];
  scheduledHolidays: ScheduledHoliday[];
  syncStatus?: {
    pendingCount: number;
    syncedInRequest: number;
    isFullySynced: boolean;
  };
  summary: {
    totalStudents: number;
    averageScore: number;
    maxScore: number;
    minScore: number;
    goodStandingPercent: number;
    distribution: {
      outstanding: number;
      good: number;
      satisfactory: number;
      atRisk: number;
    };
  };
  users: UserRow[];
  recentTransactions: TxRow[];
};

const CATEGORY_META: Record<
  RewardCategory,
  { label: string; icon: IconName; tone: Tone }
> = {
  CHECKIN: { label: "Check-In / Out", icon: "qr", tone: "red" },
  LINKEDIN: { label: "LinkedIn Target", icon: "linkedin", tone: "blue" },
  WORKLOG: { label: "Daily Worklog", icon: "clipboard", tone: "amber" },
  EXTENSION: { label: "Extension Used", icon: "clock", tone: "red" },
  LEAVE: { label: "Excess Leave", icon: "calendar", tone: "red" },
  TASK: { label: "Task Overdue", icon: "target", tone: "red" },
  MANUAL: { label: "Manual Adjust", icon: "award", tone: "slate" },
};

export function AdminRewardsClient({
  user: _admin,
  initialData,
}: {
  user: { id: string; name: string; role: string };
  initialData: AdminData;
}) {
  void _admin;
  const toast = useToast();
  const [data, setData] = useState<AdminData>(initialData);
  useEffect(() => {
    setData(initialData);
  }, [initialData]);
  const [activeTab, setActiveTab] = useState<
    "students" | "rules" | "holidays" | "transactions"
  >("students");
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportYear, setExportYear] = useState("ALL");
  const [exportType, setExportType] = useState<"summary" | "ledger">("summary");
  const [exportFormat, setExportFormat] = useState<"xlsx" | "csv" | "pdf">("xlsx");
  const [exportColumns, setExportColumns] = useState<string[]>([
    "name",
    "rollNo",
    "email",
    "year",
    "department",
    "domain",
    "rewardPoints",
    "tier",
  ]);
  const [exporting, setExporting] = useState(false);
  const [syncingPending, setSyncingPending] = useState(false);

  const summaryColumnDefs = useMemo(
    () => [
      { key: "name", label: "Student Name" },
      { key: "rollNo", label: "Roll Number" },
      { key: "email", label: "Mail ID" },
      { key: "year", label: "Year" },
      { key: "department", label: "Department" },
      { key: "domain", label: "Domain" },
      { key: "rewardPoints", label: "Reward Points (%)" },
      { key: "tier", label: "Status Tier" },
      { key: "enabled", label: "Feature Enabled" },
      { key: "attendanceCount", label: "Attendance Records" },
      { key: "worklogCount", label: "Worklogs Submitted" },
      { key: "taskCount", label: "Tasks Assigned" },
      { key: "leaveCount", label: "Leaves Requested" },
    ],
    []
  );

  const ledgerColumnDefs = useMemo(
    () => [
      { key: "timestamp", label: "Timestamp" },
      { key: "name", label: "Student Name" },
      { key: "rollNo", label: "Roll Number" },
      { key: "email", label: "Mail ID" },
      { key: "year", label: "Year" },
      { key: "department", label: "Department" },
      { key: "category", label: "Category" },
      { key: "ruleCode", label: "Rule Code" },
      { key: "ruleName", label: "Rule Name" },
      { key: "points", label: "Points Delta" },
      { key: "previousScore", label: "Previous Score" },
      { key: "newScore", label: "New Score" },
      { key: "reason", label: "Reason" },
      { key: "isManual", label: "Is Manual" },
      { key: "actorName", label: "Adjusted By" },
    ],
    []
  );

  const activeExportColumnDefs = exportType === "summary" ? summaryColumnDefs : ledgerColumnDefs;

  const handleDownloadReport = async () => {
    const selectedDefs = activeExportColumnDefs.filter((c) => exportColumns.includes(c.key));
    if (selectedDefs.length === 0) {
      toast.warning("Select at least one column", "Choose the columns you want in the report.");
      return;
    }

    setExporting(true);
    try {
      const res = await fetch(
        `/api/admin/rewards/export?type=${exportType}&year=${encodeURIComponent(exportYear)}&format=json`,
        { cache: "no-store" }
      );
      const json = await res.json();
      if (!res.ok || !json.ok) {
        toast.error("Download failed", json.error || "Could not export report.");
        return;
      }

      const rawRows = (json.data?.rows ?? []) as Array<Record<string, unknown>>;
      const dateStamp = new Date().toISOString().slice(0, 10);
      const baseName = `reward-points-${exportType}-${exportYear === "ALL" ? "all" : exportYear}-${dateStamp}`;

      if (exportFormat === "csv") {
        const header = selectedDefs.map((c) => `"${c.label}"`).join(",");
        const csvRows = rawRows.map((row) =>
          selectedDefs
            .map((c) => {
              const val = row[c.key] ?? "";
              if (typeof val === "number") return String(val);
              return `"${String(val).replace(/"/g, '""')}"`;
            })
            .join(",")
        );
        const blob = new Blob([[header, ...csvRows].join("\n")], {
          type: "text/csv;charset=utf-8;",
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${baseName}.csv`;
        a.click();
        URL.revokeObjectURL(url);
      } else if (exportFormat === "xlsx") {
        const XLSX = await import("xlsx");
        const sheetRows = rawRows.map((row) => {
          const obj: Record<string, unknown> = {};
          for (const col of selectedDefs) {
            obj[col.label] = row[col.key] ?? "";
          }
          return obj;
        });
        const ws = XLSX.utils.json_to_sheet(sheetRows);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, exportType === "summary" ? "Reward Summary" : "Reward Ledger");
        XLSX.writeFile(wb, `${baseName}.xlsx`);
      } else {
        const [{ jsPDF }, { default: autoTable }] = await Promise.all([
          import("jspdf"),
          import("jspdf-autotable"),
        ]);
        const doc = new jsPDF({
          orientation: selectedDefs.length > 6 ? "landscape" : "portrait",
          unit: "pt",
          format: "a4",
        });
        doc.setFontSize(14);
        doc.text(
          `DesignSeries Reward Points ${exportType === "summary" ? "Summary" : "Ledger"} (${exportYear === "ALL" ? "All Years" : exportYear})`,
          40,
          36
        );
        doc.setFontSize(9);
        doc.setTextColor(100);
        doc.text(`Generated: ${dateStamp} · ${rawRows.length} record(s)`, 40, 52);

        autoTable(doc, {
          startY: 64,
          head: [selectedDefs.map((c) => c.label)],
          body: rawRows.map((row) => selectedDefs.map((c) => String(row[c.key] ?? ""))),
          styles: { fontSize: 7.5, cellPadding: 4 },
          headStyles: { fillColor: [26, 115, 232] },
        });
        doc.save(`${baseName}.pdf`);
      }

      toast.success("Report downloaded", `${baseName}.${exportFormat}`);
      setExportModalOpen(false);
    } catch (err) {
      toast.error("Download failed", err instanceof Error ? err.message : "Could not generate report.");
    } finally {
      setExporting(false);
    }
  };

  const handleSyncPendingBatch = async () => {
    if (syncingPending || recalculating) return;
    setSyncingPending(true);
    try {
      await refreshData();
      toast.success("Pending reward batch synchronized");
    } finally {
      setSyncingPending(false);
    }
  };
  const [detailUserId, setDetailUserId] = useState<string | null>(null);

  // Student roster filters
  const [studentSearch, setStudentSearch] = useState("");
  const [deptFilter, setDeptFilter] = useState("ALL");
  const [tierFilter, setTierFilter] = useState<
    "ALL" | "OUTSTANDING" | "GOOD" | "SATISFACTORY" | "AT_RISK"
  >("ALL");

  // Transactions filters
  const [txSearch, setTxSearch] = useState("");
  const [txCategory, setTxCategory] = useState<string>("ALL");
  const [txYearFilter, setTxYearFilter] = useState<string>("ALL");
  const [txDeptFilter, setTxDeptFilter] = useState<string>("ALL");
  const [txDomainFilter, setTxDomainFilter] = useState<string>("ALL");
  const [txTypeFilter, setTxTypeFilter] = useState<"ALL" | "AUTO" | "MANUAL">("ALL");
  const [txFromDate, setTxFromDate] = useState<string>("");
  const [txToDate, setTxToDate] = useState<string>("");
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [resetTargetYear, setResetTargetYear] = useState<string>("ALL");
  const [resetting, setResetting] = useState(false);

  // Policy scope ("GLOBAL" or exact batch year string)
  const [selectedYearScope, setSelectedYearScope] = useState<string>("GLOBAL");

  // Policy date window & base edits
  const [baseScoreInput, setBaseScoreInput] = useState<string>(
    String(initialData.policy.baseScore)
  );
  const [fromDateInput, setFromDateInput] = useState<string>(
    initialData.policy.startDate ?? ""
  );
  const [toDateInput, setToDateInput] = useState<string>(
    initialData.policy.endDate ?? ""
  );
  const [savingPolicy, setSavingPolicy] = useState(false);

  // Per-rule editable state map
  const [ruleDrafts, setRuleDrafts] = useState<
    Record<string, { points: string; gracePeriodDays: string; isEnabled: boolean }>
  >(() =>
    Object.fromEntries(
      initialData.policy.rules.map((r) => [
        r.id,
        {
          points: String(r.points),
          gracePeriodDays: String(r.gracePeriodDays ?? 0),
          isEnabled: r.isEnabled,
        },
      ])
    )
  );
  const [savingRuleId, setSavingRuleId] = useState<string | null>(null);

  // Manual Adjust Modal
  const [adjustTargetUser, setAdjustTargetUser] = useState<UserRow | null>(null);
  const [adjustPointsInput, setAdjustPointsInput] = useState<string>("-0.15");
  const [adjustReason, setAdjustReason] = useState("");
  const [isAdjusting, setIsAdjusting] = useState(false);
  const [revokingTxId, setRevokingTxId] = useState<string | null>(null);

  // Recalculate state
  const [recalculating, setRecalculating] = useState(false);

  // Scheduled holidays modal
  const [holidayModalOpen, setHolidayModalOpen] = useState(false);

  const applyScopeDrafts = (next: AdminData, scope: string) => {
    const yc =
      scope !== "GLOBAL"
        ? next.policy.yearConfigs?.find((c) => c.year === scope)
        : undefined;
    let parsedOverrides: Record<
      string,
      { points?: number; isEnabled?: boolean; gracePeriodDays?: number }
    > = {};
    if (yc?.rulesJson) {
      try {
        parsedOverrides = JSON.parse(yc.rulesJson) || {};
      } catch {
        parsedOverrides = {};
      }
    }

    setBaseScoreInput(
      String(yc?.baseScore !== null && yc?.baseScore !== undefined ? yc.baseScore : next.policy.baseScore)
    );
    setFromDateInput(
      yc?.startDate !== null && yc?.startDate !== undefined
        ? yc.startDate
        : next.policy.startDate ?? ""
    );
    setToDateInput(
      yc?.endDate !== null && yc?.endDate !== undefined
        ? yc.endDate
        : next.policy.endDate ?? ""
    );
    setRuleDrafts(
      Object.fromEntries(
        next.policy.rules.map((r) => {
          const ov = parsedOverrides[r.code];
          return [
            r.id,
            {
              points: String(
                ov?.points !== undefined ? ov.points : r.points
              ),
              gracePeriodDays: String(
                ov?.gracePeriodDays !== undefined
                  ? ov.gracePeriodDays
                  : r.gracePeriodDays ?? 0
              ),
              isEnabled:
                ov?.isEnabled !== undefined ? Boolean(ov.isEnabled) : r.isEnabled,
            },
          ];
        })
      )
    );
  };

  const syncDraftsFromData = (next: AdminData, scope = selectedYearScope) => {
    applyScopeDrafts(next, scope);
  };

  const handleSelectYearScope = (scope: string) => {
    setSelectedYearScope(scope);
    applyScopeDrafts(data, scope);
  };

  const refreshData = async (scopeOverride?: string) => {
    try {
      const res = await fetch("/api/admin/rewards", { cache: "no-store" });
      const json = await res.json();
      if (json.ok) {
        setData(json.data);
        syncDraftsFromData(json.data, scopeOverride ?? selectedYearScope);
      }
    } catch {
      // Quiet fallback
    }
  };

  const handleRecalculateAll = async () => {
    setRecalculating(true);
    try {
      const res = await fetch("/api/admin/rewards/recalculate", {
        method: "POST",
      });
      const json = await res.json();
      if (!json.ok) throw new Error(json.error);
      toast.success(
        "Scores Recalculated",
        `Updated ${json.data.totalRecalculated} students cleanly.`
      );
      await refreshData();
    } catch (err: unknown) {
      toast.error(
        "Recalculation failed",
        err instanceof Error ? err.message : "Error"
      );
    } finally {
      setRecalculating(false);
    }
  };

  const buildYearRulesPayload = (
    overrideRuleId?: string,
    overrideVal?: { points?: string; gracePeriodDays?: string; isEnabled?: boolean }
  ) => {
    const out: Record<
      string,
      { points: number; isEnabled: boolean; gracePeriodDays: number }
    > = {};
    for (const r of data.policy.rules) {
      const d =
        overrideRuleId === r.id
          ? { ...ruleDrafts[r.id], ...overrideVal }
          : ruleDrafts[r.id];
      out[r.code] = {
        points: roundRewardScore(Number(d?.points ?? r.points) || 0),
        isEnabled: d?.isEnabled ?? r.isEnabled,
        gracePeriodDays: Math.max(
          0,
          Math.round(Number(d?.gracePeriodDays ?? r.gracePeriodDays ?? 0) || 0)
        ),
      };
    }
    return out;
  };

  const handleSavePolicyWindow = async (e: React.FormEvent) => {
    e.preventDefault();
    const baseNum = Number(baseScoreInput);
    if (!Number.isFinite(baseNum) || baseNum < 1 || baseNum > 100) {
      toast.error("Base score must be between 1% and 100%");
      return;
    }
    if (fromDateInput && toDateInput && fromDateInput > toDateInput) {
      toast.error("From date must be before or equal to To date");
      return;
    }
    setSavingPolicy(true);
    try {
      if (selectedYearScope === "GLOBAL") {
        const res = await fetch("/api/admin/rewards/policy", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: data.policy.id,
            baseScore: roundRewardScore(baseNum),
            maxScore: roundRewardScore(baseNum),
            startDate: fromDateInput || null,
            endDate: toDateInput || null,
          }),
        });
        const json = await res.json();
        if (!json.ok) throw new Error(json.error);
        toast.success(
          "Global Policy Window Saved",
          `Recalculated ${json.data.totalRecalculated} students.`
        );
      } else {
        const res = await fetch("/api/admin/rewards/year-config", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            policyId: data.policy.id,
            year: selectedYearScope,
            baseScore: roundRewardScore(baseNum),
            startDate: fromDateInput || null,
            endDate: toDateInput || null,
            rules: buildYearRulesPayload(),
          }),
        });
        const json = await res.json();
        if (!json.ok) throw new Error(json.error);
        toast.success(
          `Saved Settings for ${selectedYearScope}`,
          `Recalculated ${json.data.totalRecalculated} students.`
        );
      }
      await refreshData();
    } catch (err: unknown) {
      toast.error(
        "Could not update calculation window",
        err instanceof Error ? err.message : "Error"
      );
    } finally {
      setSavingPolicy(false);
    }
  };

  const handleResetYearScope = async () => {
    if (selectedYearScope === "GLOBAL") return;
    setSavingPolicy(true);
    try {
      const res = await fetch("/api/admin/rewards/year-config", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          policyId: data.policy.id,
          year: selectedYearScope,
        }),
      });
      const json = await res.json();
      if (!json.ok) throw new Error(json.error);
      toast.success(
        `Reset ${selectedYearScope} to Global Default`,
        `Recalculated ${json.data.totalRecalculated} students.`
      );
      await refreshData(selectedYearScope);
    } catch (err: unknown) {
      toast.error(
        "Could not reset year settings",
        err instanceof Error ? err.message : "Error"
      );
    } finally {
      setSavingPolicy(false);
    }
  };

  const handleSaveRule = async (
    ruleId: string,
    override?: { points?: string; gracePeriodDays?: string; isEnabled?: boolean }
  ) => {
    const draft = { ...ruleDrafts[ruleId], ...override };
    const pts = Number(draft.points);
    if (!Number.isFinite(pts) || pts < 0 || pts > 100) {
      toast.error("Deduction % must be between 0 and 100");
      return;
    }
    const graceDays = Math.max(0, Math.round(Number(draft.gracePeriodDays ?? 0) || 0));
    setSavingRuleId(ruleId);
    try {
      if (selectedYearScope === "GLOBAL") {
        const ruleObj = data.policy.rules.find((r) => r.id === ruleId);
        const res = await fetch("/api/admin/rewards/rules", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: ruleId,
            points: roundRewardScore(pts),
            ...(ruleObj?.code === "EXCESS_LEAVE_DEDUCTION"
              ? { gracePeriodDays: graceDays }
              : {}),
            isEnabled: draft.isEnabled,
          }),
        });
        const json = await res.json();
        if (!json.ok) throw new Error(json.error);
        toast.success(
          "Global Rule Updated",
          `Applied and recalculated ${json.data.totalRecalculated} students.`
        );
      } else {
        const res = await fetch("/api/admin/rewards/year-config", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            policyId: data.policy.id,
            year: selectedYearScope,
            baseScore: roundRewardScore(Number(baseScoreInput) || data.policy.baseScore),
            startDate: fromDateInput || null,
            endDate: toDateInput || null,
            rules: buildYearRulesPayload(ruleId, override),
          }),
        });
        const json = await res.json();
        if (!json.ok) throw new Error(json.error);
        toast.success(
          `Rule Updated for ${selectedYearScope}`,
          `Recalculated ${json.data.totalRecalculated} students.`
        );
      }
      await refreshData();
    } catch (err: unknown) {
      toast.error(
        "Could not update rule",
        err instanceof Error ? err.message : "Error"
      );
    } finally {
      setSavingRuleId(null);
    }
  };

  const handleAdjustSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustTargetUser) return;
    const pts = Number(adjustPointsInput);
    if (!Number.isFinite(pts) || roundRewardScore(pts) === 0) {
      toast.error("Enter a non-zero adjustment value (e.g. -0.15 or +0.5)");
      return;
    }
    setIsAdjusting(true);
    try {
      const res = await fetch("/api/admin/rewards/adjust", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: adjustTargetUser.id,
          points: roundRewardScore(pts),
          reason: adjustReason.trim(),
        }),
      });
      const json = await res.json();
      if (!json.ok) throw new Error(json.error);
      toast.success(
        "Score Adjusted",
        `${adjustTargetUser.name} is now at ${formatRewardPercent(json.data.newScore)}.`
      );
      const createdTx = json.data.transaction as TxRow | undefined;
      const targetId = adjustTargetUser.id;
      const updatedScore = Number(json.data.newScore);
      setData((prev) => ({
        ...prev,
        users: prev.users.map((u) =>
          u.id === targetId ? { ...u, rewardPoints: updatedScore } : u
        ),
        recentTransactions: createdTx?.user
          ? [createdTx, ...prev.recentTransactions].slice(0, 400)
          : prev.recentTransactions,
      }));
      setAdjustTargetUser(null);
      setAdjustReason("");
      await refreshData();
    } catch (err: unknown) {
      toast.error(
        "Adjustment Failed",
        err instanceof Error ? err.message : "Error"
      );
    } finally {
      setIsAdjusting(false);
    }
  };

  const handleRevokeManualTx = async (tx: TxRow) => {
    setRevokingTxId(tx.id);
    try {
      const res = await fetch("/api/admin/rewards/adjust", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ transactionId: tx.id }),
      });
      const json = await res.json();
      if (!json.ok) throw new Error(json.error);
      toast.success(
        "Manual Adjustment Revoked",
        `${tx.user.name} restored to ${formatRewardPercent(json.data.newScore)}.`
      );
      const updatedScore = Number(json.data.newScore);
      setData((prev) => ({
        ...prev,
        users: prev.users.map((u) =>
          u.id === tx.userId ? { ...u, rewardPoints: updatedScore } : u
        ),
        recentTransactions: prev.recentTransactions.filter(
          (item) => item.id !== tx.id
        ),
      }));
      if (adjustTargetUser?.id === tx.userId) {
        setAdjustTargetUser((cur) =>
          cur ? { ...cur, rewardPoints: updatedScore } : cur
        );
      }
      await refreshData();
    } catch (err: unknown) {
      toast.error(
        "Revoke Failed",
        err instanceof Error ? err.message : "Error"
      );
    } finally {
      setRevokingTxId(null);
    }
  };

  const handleDeleteHoliday = async (id: string) => {
    try {
      const res = await fetch("/api/admin/rewards/holidays", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      const json = await res.json();
      if (!json.ok) throw new Error(json.error);
      toast.success("Holiday Removed", "Scores recalculated cleanly.");
      await refreshData();
    } catch (err: unknown) {
      toast.error(
        "Could not delete holiday",
        err instanceof Error ? err.message : "Error"
      );
    }
  };

  const departments = useMemo(
    () => Array.from(new Set(data.users.map((u) => u.department).filter(Boolean))).sort(),
    [data.users]
  );
  const years = useMemo(
    () => Array.from(new Set(data.users.map((u) => u.year).filter(Boolean))).sort(),
    [data.users]
  );
  const domains = useMemo(
    () => Array.from(new Set(data.users.map((u) => u.domain).filter(Boolean))).sort(),
    [data.users]
  );
  const existingHolidayDates = useMemo(
    () => new Set(data.scheduledHolidays.map((h) => h.date)),
    [data.scheduledHolidays]
  );
  const userLookup = useMemo(
    () => new Map(data.users.map((u) => [u.id, { name: u.name, rollNo: u.rollNo }])),
    [data.users]
  );

  const filteredUsers = useMemo(() => {
    return data.users.filter((u) => {
      if (deptFilter !== "ALL" && u.department !== deptFilter) return false;
      if (tierFilter === "OUTSTANDING" && u.rewardPoints < 95) return false;
      if (tierFilter === "GOOD" && (u.rewardPoints < 85 || u.rewardPoints >= 95))
        return false;
      if (
        tierFilter === "SATISFACTORY" &&
        (u.rewardPoints < 70 || u.rewardPoints >= 85)
      )
        return false;
      if (tierFilter === "AT_RISK" && u.rewardPoints >= 70) return false;

      if (studentSearch.trim()) {
        const q = studentSearch.toLowerCase();
        if (
          !u.name.toLowerCase().includes(q) &&
          !u.rollNo.toLowerCase().includes(q) &&
          !u.domain.toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [data.users, deptFilter, tierFilter, studentSearch]);

  const userById = useMemo(
    () => new Map(data.users.map((u) => [u.id, u])),
    [data.users]
  );

  const filteredTransactions = useMemo(() => {
    const q = txSearch.trim().toLowerCase();
    return data.recentTransactions.filter((t) => {
      if (txCategory !== "ALL" && t.category !== txCategory) return false;
      if (txTypeFilter === "AUTO" && t.isManual) return false;
      if (txTypeFilter === "MANUAL" && !t.isManual) return false;
      const u = userById.get(t.userId);
      if (txYearFilter !== "ALL" && (u?.year ?? "") !== txYearFilter) return false;
      if (txDeptFilter !== "ALL" && (u?.department ?? "") !== txDeptFilter) return false;
      if (txDomainFilter !== "ALL" && (u?.domain ?? "") !== txDomainFilter) return false;
      if (txFromDate || txToDate) {
        const day = new Date(t.createdAt).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
        if (txFromDate && day < txFromDate) return false;
        if (txToDate && day > txToDate) return false;
      }
      if (q) {
        const hitStudent =
          t.user.name.toLowerCase().includes(q) ||
          t.user.rollNo.toLowerCase().includes(q);
        const hitReason = t.reason.toLowerCase().includes(q);
        if (!hitStudent && !hitReason) return false;
      }
      return true;
    });
  }, [
    data.recentTransactions,
    userById,
    txCategory,
    txTypeFilter,
    txYearFilter,
    txDeptFilter,
    txDomainFilter,
    txFromDate,
    txToDate,
    txSearch,
  ]);

  const handleResetYearPoints = async () => {
    setResetting(true);
    try {
      const res = await fetch("/api/admin/rewards/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ year: resetTargetYear }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error || "Failed to reset points");
      }
      toast.success(
        "Reward Points Reset",
        `Reset ${json.data.resetUsersCount} students to ${json.data.baseline}% and revoked ${json.data.deletedTransactionsCount} transactions.`
      );
      setResetModalOpen(false);
      await refreshData();
    } catch (err: unknown) {
      toast.error("Reset failed", err instanceof Error ? err.message : "Error");
    } finally {
      setResetting(false);
    }
  };

  const txCountByUser = useMemo(() => {
    const map = new Map<
      string,
      { userId: string; name: string; rollNo: string; count: number; net: number; deducted: number }
    >();
    for (const t of data.recentTransactions) {
      const cur = map.get(t.userId) ?? {
        userId: t.userId,
        name: t.user.name,
        rollNo: t.user.rollNo,
        count: 0,
        net: 0,
        deducted: 0,
      };
      cur.count += 1;
      cur.net = roundRewardScore(cur.net + t.points);
      if (t.points < 0) cur.deducted = roundRewardScore(cur.deducted + Math.abs(t.points));
      map.set(t.userId, cur);
    }
    return map;
  }, [data.recentTransactions]);

  const filteredUserTxBreakdown = useMemo(() => {
    const map = new Map<
      string,
      { userId: string; name: string; rollNo: string; count: number; net: number; deducted: number }
    >();
    for (const t of filteredTransactions) {
      const cur = map.get(t.userId) ?? {
        userId: t.userId,
        name: t.user.name,
        rollNo: t.user.rollNo,
        count: 0,
        net: 0,
        deducted: 0,
      };
      cur.count += 1;
      cur.net = roundRewardScore(cur.net + t.points);
      if (t.points < 0) cur.deducted = roundRewardScore(cur.deducted + Math.abs(t.points));
      map.set(t.userId, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }, [filteredTransactions]);

  const windowSummaryText = `${
    data.policy.startDate
      ? formatDay(data.policy.startDate, "medium")
      : "Start of month"
  } → ${
    data.policy.endDate ? formatDay(data.policy.endDate, "medium") : "Today"
  }`;

  const scopeWindowSummaryText = `${
    fromDateInput ? formatDay(fromDateInput, "medium") : "Start of month"
  } → ${toDateInput ? formatDay(toDateInput, "medium") : "Today"}`;

  const previewAdjustedScore = adjustTargetUser
    ? roundRewardScore(
        Math.max(
          data.policy.minScore,
          Math.min(
            data.policy.maxScore,
            adjustTargetUser.rewardPoints + (Number(adjustPointsInput) || 0)
          )
        )
      )
    : 100;

  return (
    <div className="space-y-5 pb-12">
      <PageHeader
        title="Reward Points"
        description="100% baseline compliance policy — customize rule deductions, From–To date window, scheduled holidays, manual adjustments, and deduction transactions."
        actions={
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <Button
              variant="secondary"
              size="sm"
              icon="download"
              onClick={() => setExportModalOpen(true)}
              className="rounded-full"
            >
              Download Report
            </Button>
            <Button
              variant="danger"
              size="sm"
              icon="trash"
              onClick={() => {
                setResetTargetYear(years[0] ?? "ALL");
                setResetModalOpen(true);
              }}
              className="rounded-full"
            >
              Reset Year Points
            </Button>
            <Button
              variant="primary"
              size="sm"
              icon="refresh"
              loading={recalculating}
              onClick={handleRecalculateAll}
              className="rounded-full"
            >
              Recalculate All
            </Button>
          </div>
        }
      />

      {/* Pending Sync Warning Banner (shown only when >25 students were dirty concurrently) */}
      {data.syncStatus && !data.syncStatus.isFullySynced ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50/90 px-4 py-3 text-[13px] text-amber-950 dark:border-amber-800/70 dark:bg-amber-950/35 dark:text-amber-200"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Icon name="clock" className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>
              <strong>{data.syncStatus.pendingCount}</strong> student reward{" "}
              {data.syncStatus.pendingCount === 1 ? "ledger is" : "ledgers are"} still queued for synchronization.
              Displayed averages and totals include unsynced balances until synced.
            </span>
          </div>
          <Button
            size="sm"
            variant="secondary"
            icon="refresh"
            loading={syncingPending}
            onClick={() => void handleSyncPendingBatch()}
          >
            Sync Next Batch
          </Button>
        </div>
      ) : null}

      {/* Metric Strip */}
      <StatGrid>
        <StatTile
          label="Cohort Average"
          value={formatRewardPercent(data.summary.averageScore)}
          icon="trophy"
          tone="blue"
          caption={`Baseline ${formatRewardPercent(data.policy.baseScore)}`}
        />
        <StatTile
          label="Active Students"
          value={data.summary.totalStudents}
          icon="users"
          tone="green"
          caption={`${data.summary.goodStandingPercent}% in good standing`}
        />
        <StatTile
          label="Outstanding (95%+)"
          value={data.summary.distribution.outstanding}
          icon="check-circle"
          tone="green"
          caption={`Range ${formatRewardPercent(data.summary.minScore)}–${formatRewardPercent(data.summary.maxScore)}`}
        />
        <StatTile
          label="Calculation Window"
          value={`${data.scheduledHolidays.length} holidays`}
          icon="calendar"
          tone="amber"
          caption={windowSummaryText}
        />
      </StatGrid>

      {/* Google Pill Navigation Switcher */}
      <div className="inline-flex flex-wrap gap-1 rounded-2xl border border-[var(--line-default)] bg-[var(--surface-sunken)] p-1">
        {(
          [
            { key: "students", label: "Student Scores", icon: "users" },
            { key: "rules", label: "Rules & Date Window", icon: "settings" },
            {
              key: "holidays",
              label: `Scheduled Holidays (${data.scheduledHolidays.length})`,
              icon: "calendar",
            },
            {
              key: "transactions",
              label: `Deduction Transactions (${data.recentTransactions.length})`,
              icon: "clipboard",
            },
          ] as const
        ).map((tab) => {
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`flex items-center gap-2 rounded-xl px-3.5 py-2 text-[12.5px] font-semibold transition-all cursor-pointer ${
                active
                  ? "bg-[#1a73e8] text-white shadow-xs"
                  : "text-[var(--text-muted)] hover:bg-[var(--surface-raised)] hover:text-[var(--text-strong)]"
              }`}
            >
              <Icon name={tab.icon} className="h-3.5 w-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* ------------------------------------------------------------------ */}
      {/* TAB 1: STUDENT SCORES & MANUAL ADJUSTMENTS                         */}
      {/* ------------------------------------------------------------------ */}
      {activeTab === "students" ? (
        <div className="space-y-4">
          <section className="surface rounded-[20px] border border-[var(--line-default)] p-4 sm:p-5 space-y-3">
            <div className="grid gap-3 md:grid-cols-3">
              <div className="md:col-span-2 relative">
                <Icon
                  name="search"
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--text-faint)]"
                />
                <Input
                  value={studentSearch}
                  onChange={(e) => setStudentSearch(e.target.value)}
                  placeholder="Search by student name, roll number, or domain..."
                  className="pl-9"
                />
              </div>
              <Select
                value={deptFilter}
                onChange={(e) => setDeptFilter(e.target.value)}
              >
                <option value="ALL">All Departments</option>
                {departments.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </Select>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div
                className="flex flex-wrap items-center gap-1 rounded-[10px] border p-0.5"
                style={{ borderColor: "var(--line-default)" }}
              >
                {(
                  [
                    { key: "ALL", label: "All Students" },
                    { key: "OUTSTANDING", label: "95–100%" },
                    { key: "GOOD", label: "85–94.9%" },
                    { key: "SATISFACTORY", label: "70–84.9%" },
                    { key: "AT_RISK", label: "< 70%" },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setTierFilter(t.key)}
                    className="h-8 rounded-[8px] px-3 text-[12px] font-semibold transition-colors cursor-pointer"
                    style={{
                      background:
                        tierFilter === t.key ? "var(--accent-soft)" : "transparent",
                      color:
                        tierFilter === t.key ? "var(--accent)" : "var(--text-muted)",
                    }}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <span className="text-[12px] text-[var(--text-faint)]">
                Showing {filteredUsers.length} of {data.users.length}
              </span>
            </div>
          </section>

          {filteredUsers.length === 0 ? (
            <Card>
              <EmptyState
                icon="users"
                title="No students match these filters"
                description="Clear search or change tier selection."
              />
            </Card>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden lg:block">
                <TableWrap>
                  <Table>
                    <THead>
                      <TR>
                        <TH className="px-3">Student</TH>
                        <TH className="px-3">Department</TH>
                        <TH className="px-3">Standing</TH>
                        <TH className="px-3 text-right">Score</TH>
                        <TH className="px-3 text-right">Action</TH>
                      </TR>
                    </THead>
                    <TBody>
                      {filteredUsers.map((u) => {
                        const tone: Tone =
                          u.rewardPoints >= 95
                            ? "green"
                            : u.rewardPoints >= 85
                            ? "blue"
                            : u.rewardPoints >= 70
                            ? "amber"
                            : "red";
                        return (
                          <TR
                            key={u.id}
                            interactive
                            onClick={() => setDetailUserId(u.id)}
                          >
                            <TD className="px-3">
                              <span className="text-left font-medium hover:underline">
                                <PersonCell
                                  name={u.name}
                                  seed={u.id}
                                  meta={`${u.rollNo} · ${shortYear(u.year)}`}
                                />
                              </span>
                              {u.domain ? (
                                <div className="mt-0.5 pl-[42px] text-[10.5px] text-[var(--text-faint)] truncate max-w-[230px]">
                                  {u.domain}
                                </div>
                              ) : null}
                            </TD>
                            <TD className="px-3 text-[12px] text-[var(--text-muted)]">
                              {u.department}
                            </TD>
                            <TD className="px-3 w-44">
                              <ProgressBar
                                value={u.rewardPoints}
                                tone={tone}
                                height={7}
                              />
                            </TD>
                            <TD className="px-3 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                {(txCountByUser.get(u.id)?.count ?? 0) > 0 ? (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setTxSearch(u.rollNo || u.name);
                                      setTxCategory("ALL");
                                      setActiveTab("transactions");
                                    }}
                                    className="rounded-full border border-[var(--line-default)] bg-[var(--surface-sunken)] px-2 py-0.5 text-[11px] font-semibold text-[#1a73e8] hover:bg-[#1a73e8]/10 transition-colors cursor-pointer tabular-nums"
                                    title="View deduction transactions for this student"
                                  >
                                    {txCountByUser.get(u.id)?.count} tx
                                    {(txCountByUser.get(u.id)?.count ?? 0) === 1 ? "" : "s"}
                                  </button>
                                ) : null}
                                <Badge tone={tone}>
                                  {formatRewardPercent(u.rewardPoints)}
                                </Badge>
                              </div>
                            </TD>
                            <TD className="px-3 text-right whitespace-nowrap">
                              <Button
                                size="sm"
                                variant="secondary"
                                icon="edit"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setAdjustTargetUser(u);
                                  setAdjustPointsInput("-0.15");
                                  setAdjustReason("");
                                }}
                              >
                                Adjust Score
                              </Button>
                            </TD>
                          </TR>
                        );
                      })}
                    </TBody>
                  </Table>
                </TableWrap>
              </div>

              {/* Mobile Cards */}
              <ul className="lg:hidden space-y-2.5">
                {filteredUsers.map((u) => {
                  const tone: Tone =
                    u.rewardPoints >= 95
                      ? "green"
                      : u.rewardPoints >= 85
                      ? "blue"
                      : u.rewardPoints >= 70
                      ? "amber"
                      : "red";
                  return (
                    <li
                      key={u.id}
                      className="rounded-2xl border border-[var(--line-default)] bg-[var(--surface-raised)] p-3.5 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setDetailUserId(u.id)}
                          className="text-left hover:underline focus:outline-none"
                        >
                          <PersonCell
                            name={u.name}
                            seed={u.id}
                            meta={`${u.rollNo} · ${shortYear(u.year)}`}
                          />
                        </button>
                        <Badge tone={tone}>
                          {formatRewardPercent(u.rewardPoints)}
                        </Badge>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-faint)]">
                        <span className="truncate">{u.domain}</span>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            setAdjustTargetUser(u);
                            setAdjustPointsInput("-0.15");
                            setAdjustReason("");
                          }}
                        >
                          Adjust
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </div>
      ) : null}

      {/* ------------------------------------------------------------------ */}
      {/* TAB 2: EDITABLE RULES & FROM–TO CALCULATION WINDOW                 */}
      {/* ------------------------------------------------------------------ */}
      {activeTab === "rules" ? (
        <div className="space-y-5">
          {/* Batch Year Configuration Scope Selector */}
          <Card className="p-4 sm:p-5 rounded-[20px]">
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-[14.5px] font-bold text-[var(--text-strong)]">
                    Configure by Batch Year
                  </h2>
                  <p className="text-[12px] text-[var(--text-muted)]">
                    Choose <strong>Global Default</strong> for baseline settings across all students, or select any batch year to customize its baseline, calculation window, and deduction percentages per category.
                  </p>
                </div>
                {selectedYearScope !== "GLOBAL" &&
                data.policy.yearConfigs?.some((c) => c.year === selectedYearScope) ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    loading={savingPolicy}
                    onClick={() => void handleResetYearScope()}
                    className="rounded-full shrink-0"
                  >
                    Reset {selectedYearScope} to Global Default
                  </Button>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleSelectYearScope("GLOBAL")}
                  className={`rounded-full px-3.5 py-1.5 text-[12px] font-semibold border transition-colors cursor-pointer ${
                    selectedYearScope === "GLOBAL"
                      ? "bg-[#1a73e8] border-[#1a73e8] text-white"
                      : "border-[var(--line-default)] bg-[var(--surface-sunken)] text-[var(--text-default)] hover:bg-[var(--surface-raised)]"
                  }`}
                >
                  Global Default
                </button>
                {(data.availableYears ?? []).map((yr) => {
                  const hasOverride = Boolean(
                    data.policy.yearConfigs?.some((c) => c.year === yr)
                  );
                  const active = selectedYearScope === yr;
                  return (
                    <button
                      key={yr}
                      type="button"
                      onClick={() => handleSelectYearScope(yr)}
                      className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12px] font-semibold border transition-colors cursor-pointer ${
                        active
                          ? "bg-[#1a73e8] border-[#1a73e8] text-white"
                          : "border-[var(--line-default)] bg-[var(--surface-sunken)] text-[var(--text-default)] hover:bg-[var(--surface-raised)]"
                      }`}
                    >
                      <span>{yr}</span>
                      {hasOverride ? (
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            active ? "bg-white" : "bg-emerald-500"
                          }`}
                          title="Custom year override active"
                        />
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          </Card>

          {/* Calculation Window & Base Percentage */}
          <Card thread className="p-5 sm:p-6 rounded-[20px]">
            <form onSubmit={handleSavePolicyWindow} className="space-y-4">
              <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-[15.5px] font-bold text-[var(--text-strong)]">
                    {selectedYearScope === "GLOBAL"
                      ? "Calculation Date Range & Baseline (Global)"
                      : `${selectedYearScope} — Calculation Range & Baseline`}
                  </h2>
                  <p className="text-[12px] text-[var(--text-muted)]">
                    {selectedYearScope === "GLOBAL"
                      ? "Configure everyone's starting score (100%) and default From–To calculation window."
                      : `Customizing baseline & calculation dates specifically for ${selectedYearScope} students.`}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {selectedYearScope !== "GLOBAL" ? (
                    <Badge
                      tone={
                        data.policy.yearConfigs?.some(
                          (c) => c.year === selectedYearScope
                        )
                          ? "green"
                          : "slate"
                      }
                    >
                      {data.policy.yearConfigs?.some(
                        (c) => c.year === selectedYearScope
                      )
                        ? `Custom: ${selectedYearScope}`
                        : "Inherits Global"}
                    </Badge>
                  ) : null}
                  <Badge tone="blue" icon="calendar">
                    Active: {scopeWindowSummaryText}
                  </Badge>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <Field
                  label="Base Percentage (%)"
                  htmlFor="policy-base"
                  help="Starting score baseline for this scope (default 100%)."
                >
                  <Input
                    id="policy-base"
                    type="number"
                    step="any"
                    min={1}
                    max={100}
                    value={baseScoreInput}
                    onChange={(e) => setBaseScoreInput(e.target.value)}
                  />
                </Field>

                <Field
                  label="Calculate From Date"
                  htmlFor="policy-from"
                  help="Start date for checking deductions (YYYY-MM-DD)."
                >
                  <Input
                    id="policy-from"
                    type="date"
                    value={fromDateInput}
                    onChange={(e) => setFromDateInput(e.target.value)}
                  />
                </Field>

                <Field
                  label="Calculate To Date (Optional)"
                  htmlFor="policy-to"
                  help="Leave blank to calculate continuously up to today."
                >
                  <Input
                    id="policy-to"
                    type="date"
                    value={toDateInput}
                    onChange={(e) => setToDateInput(e.target.value)}
                  />
                </Field>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                {toDateInput ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setToDateInput("")}
                  >
                    Clear To Date
                  </Button>
                ) : null}
                <Button
                  type="submit"
                  variant="primary"
                  icon="check"
                  loading={savingPolicy}
                  className="rounded-full"
                >
                  {selectedYearScope === "GLOBAL"
                    ? "Save Window & Recalculate All"
                    : `Save ${selectedYearScope} Settings`}
                </Button>
              </div>
            </form>
          </Card>

          {/* Editable Deduction Criteria Cards */}
          <div className="grid gap-4 md:grid-cols-2">
            {data.policy.rules.map((rule) => {
              const meta =
                CATEGORY_META[rule.category as RewardCategory] ||
                CATEGORY_META.CHECKIN;
              const draft = ruleDrafts[rule.id] ?? {
                points: String(rule.points),
                gracePeriodDays: String(rule.gracePeriodDays ?? 0),
                isEnabled: rule.isEnabled,
              };
              const isSaving = savingRuleId === rule.id;
              const isExcessLeave = rule.code === "EXCESS_LEAVE_DEDUCTION";

              return (
                <Card
                  key={rule.id}
                  className="p-5 rounded-[20px] flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#1a73e8]/10 text-[#1a73e8]">
                          <Icon name={meta.icon} className="h-4.5 w-4.5" />
                        </div>
                        <div className="min-w-0">
                          <h3 className="text-[14px] font-bold text-[var(--text-strong)]">
                            {rule.name}
                          </h3>
                          <Badge tone={draft.isEnabled ? "red" : "slate"}>
                            {draft.isEnabled
                              ? isExcessLeave
                                ? `-${formatRewardPercent(Number(draft.points) || 0)}/day after ${Math.max(0, Number(draft.gracePeriodDays) || 0)} free/mo`
                                : `Deducts -${formatRewardPercent(Number(draft.points) || 0)}`
                              : "Paused"}
                          </Badge>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          const nextEnabled = !draft.isEnabled;
                          setRuleDrafts((prev) => ({
                            ...prev,
                            [rule.id]: { ...draft, isEnabled: nextEnabled },
                          }));
                          void handleSaveRule(rule.id, { isEnabled: nextEnabled });
                        }}
                        disabled={isSaving}
                        className={`rounded-full px-3 py-1 text-[11.5px] font-semibold border transition-colors cursor-pointer shrink-0 ${
                          draft.isEnabled
                            ? "border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                            : "border-[var(--line-default)] bg-[var(--surface-sunken)] text-[var(--text-muted)]"
                        }`}
                      >
                        {draft.isEnabled ? "Enabled" : "Disabled"}
                      </button>
                    </div>

                    <p className="text-[12px] leading-relaxed text-[var(--text-muted)]">
                      {rule.description}
                    </p>
                  </div>

                  <div
                    className="flex flex-wrap items-end gap-2.5 border-t pt-3.5"
                    style={{ borderColor: "var(--line-soft)" }}
                  >
                    <Field
                      label={
                        isExcessLeave
                          ? "Deduction / Excess Day (%)"
                          : "Deduction Percentage (%)"
                      }
                      htmlFor={`rule-pts-${rule.id}`}
                      className="flex-1 min-w-[130px]"
                    >
                      <Input
                        id={`rule-pts-${rule.id}`}
                        type="number"
                        step="any"
                        min={0}
                        max={100}
                        value={draft.points}
                        onChange={(e) =>
                          setRuleDrafts((prev) => ({
                            ...prev,
                            [rule.id]: { ...draft, points: e.target.value },
                          }))
                        }
                      />
                    </Field>
                    {isExcessLeave ? (
                      <Field
                        label="Free Days / Month"
                        htmlFor={`rule-grace-${rule.id}`}
                        className="w-32"
                      >
                        <Input
                          id={`rule-grace-${rule.id}`}
                          type="number"
                          step="1"
                          min={0}
                          max={31}
                          value={draft.gracePeriodDays}
                          onChange={(e) =>
                            setRuleDrafts((prev) => ({
                              ...prev,
                              [rule.id]: { ...draft, gracePeriodDays: e.target.value },
                            }))
                          }
                        />
                      </Field>
                    ) : null}
                    <Button
                      size="sm"
                      variant="primary"
                      loading={isSaving}
                      onClick={() => void handleSaveRule(rule.id)}
                      className="mb-0.5 rounded-full px-4"
                    >
                      {selectedYearScope === "GLOBAL" ? "Save Rule" : `Save (${selectedYearScope})`}
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>

          {/* Year-Wise Configuration Comparison Matrix */}
          {(data.availableYears?.length ?? 0) > 0 ? (
            <Card className="p-4 sm:p-5 rounded-[20px] space-y-3">
              <div>
                <h3 className="text-[14.5px] font-bold text-[var(--text-strong)]">
                  Year-Wise Configuration Summary
                </h3>
                <p className="text-[12px] text-[var(--text-muted)]">
                  Quick comparison of effective deduction rules applied to each batch year. Click a row to edit that year&apos;s rates.
                </p>
              </div>
              <TableWrap>
                <Table>
                  <THead>
                    <TR>
                      <TH className="px-2.5">Batch Year</TH>
                      <TH className="px-2.5">Baseline</TH>
                      {data.policy.rules.map((r) => (
                        <TH key={r.id} className="px-2.5 text-right whitespace-nowrap">
                          {r.code === "EXCESS_LEAVE_DEDUCTION"
                            ? "Excess Leave"
                            : r.code === "CHECKIN_CHECKOUT_MISSED"
                            ? "Check-In"
                            : r.code === "LINKEDIN_WEEKLY_TARGET_MISSED"
                            ? "LinkedIn"
                            : r.code === "WORKLOG_MISSED"
                            ? "Worklog"
                            : r.code === "WORKLOG_EXTENSION_USED"
                            ? "Worklog Ext."
                            : r.code === "WORKLOG_EXTENSION_EXPIRED"
                            ? "Unused Ext."
                            : r.code === "TASK_OVERDUE"
                            ? "Task Overdue"
                            : r.code === "ACTIVITY_MISSED"
                            ? "Activity Missed"
                            : "Checkout Ext."}
                        </TH>
                      ))}
                    </TR>
                  </THead>
                  <TBody>
                    {(data.availableYears ?? []).map((yr) => {
                      const yc = data.policy.yearConfigs?.find((c) => c.year === yr);
                      let parsed: Record<
                        string,
                        { points?: number; isEnabled?: boolean; gracePeriodDays?: number }
                      > = {};
                      if (yc?.rulesJson) {
                        try {
                          parsed = JSON.parse(yc.rulesJson) || {};
                        } catch {
                          parsed = {};
                        }
                      }
                      const base = yc?.baseScore ?? data.policy.baseScore;
                      return (
                        <TR
                          key={yr}
                          interactive
                          className="hover:bg-[var(--surface-sunken)]/70"
                        >
                          <TD className="px-2.5 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => handleSelectYearScope(yr)}
                              className="inline-flex items-center gap-1.5 text-left hover:underline cursor-pointer"
                            >
                              <span className="font-semibold text-[#1a73e8]">{yr}</span>
                              {yc ? (
                                <Badge tone="green">Custom</Badge>
                              ) : (
                                <Badge tone="slate">Global</Badge>
                              )}
                            </button>
                          </TD>
                          <TD className="px-2.5 text-[12px] tabular-nums whitespace-nowrap">
                            {formatRewardPercent(base)}
                          </TD>
                          {data.policy.rules.map((r) => {
                            const ov = parsed[r.code];
                            const pts = ov?.points ?? r.points;
                            const enabled = ov?.isEnabled ?? r.isEnabled;
                            const grace = ov?.gracePeriodDays ?? r.gracePeriodDays ?? 3;
                            return (
                              <TD
                                key={r.id}
                                className="px-2.5 text-right text-[12px] tabular-nums whitespace-nowrap"
                              >
                                {enabled
                                  ? r.code === "EXCESS_LEAVE_DEDUCTION"
                                    ? `-${formatRewardPercent(pts)} (>${grace})`
                                    : `-${formatRewardPercent(pts)}`
                                  : "Off"}
                              </TD>
                            );
                          })}
                        </TR>
                      );
                    })}
                  </TBody>
                </Table>
              </TableWrap>
            </Card>
          ) : null}
        </div>
      ) : null}

      {/* ------------------------------------------------------------------ */}
      {/* TAB 3: SCHEDULED HOLIDAYS                                          */}
      {/* ------------------------------------------------------------------ */}
      {activeTab === "holidays" ? (
        <div className="space-y-4">
          <Card className="p-4 sm:p-5 rounded-[20px] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h2 className="text-[15px] font-bold text-[var(--text-strong)]">
                Scheduled Holidays Exemption
              </h2>
              <p className="text-[12px] text-[var(--text-muted)]">
                No reward point deductions are ever applied on scheduled dates for matching cohort, domain, year, or individual students.
              </p>
            </div>
            <Button
              variant="primary"
              size="sm"
              icon="plus"
              onClick={() => setHolidayModalOpen(true)}
              className="rounded-full shrink-0"
            >
              Schedule Holidays
            </Button>
          </Card>

          {data.scheduledHolidays.length === 0 ? (
            <Card>
              <EmptyState
                icon="calendar"
                title="No scheduled holidays configured"
                description="Schedule holidays to automatically exempt students from deductions on those dates."
              />
            </Card>
          ) : (
            <TableWrap>
              <Table>
                <THead>
                  <TR>
                    <TH className="px-3">Date</TH>
                    <TH className="px-3">Holiday Title</TH>
                    <TH className="px-3">Applies To</TH>
                    <TH className="px-3 text-right">Action</TH>
                  </TR>
                </THead>
                <TBody>
                  {data.scheduledHolidays.map((h) => (
                    <TR key={h.id}>
                      <TD className="px-3 font-semibold whitespace-nowrap">
                        {formatDay(h.date, "medium")}
                      </TD>
                      <TD className="px-3">
                        <div className="font-semibold text-[var(--text-strong)]">
                          {h.title}
                        </div>
                        {h.description ? (
                          <div className="text-[11px] text-[var(--text-faint)]">
                            {h.description}
                          </div>
                        ) : null}
                      </TD>
                      <TD className="px-3 text-[12px] text-[var(--text-muted)]">
                        <div className="flex flex-wrap gap-1">
                          {summarizeHolidayScope(h, userLookup).map((chip, idx) => (
                            <Badge key={idx} tone={chip.tone}>
                              {chip.label}
                            </Badge>
                          ))}
                        </div>
                      </TD>
                      <TD className="px-3 text-right">
                        <Button
                          size="sm"
                          variant="ghost"
                          icon="trash"
                          onClick={() => void handleDeleteHoliday(h.id)}
                          aria-label="Remove holiday"
                        />
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </TableWrap>
          )}
        </div>
      ) : null}

      {/* ------------------------------------------------------------------ */}
      {/* TAB 4: DEDUCTION TRANSACTIONS LEDGER                               */}
      {/* ------------------------------------------------------------------ */}
      {activeTab === "transactions" ? (
        <div className="space-y-4">
          <section className="surface rounded-[20px] border border-[var(--line-default)] p-4 sm:p-5 space-y-3">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative flex-1">
                <Icon
                  name="search"
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--text-faint)]"
                />
                <Input
                  value={txSearch}
                  onChange={(e) => setTxSearch(e.target.value)}
                  placeholder="Search transactions by student, roll no, or deduction reason..."
                  className="pl-9"
                />
              </div>

              <div className="flex flex-wrap gap-1">
                {(
                  [
                    { key: "ALL", label: "All" },
                    { key: "CHECKIN", label: "Check-In" },
                    { key: "LINKEDIN", label: "LinkedIn" },
                    { key: "WORKLOG", label: "Worklog" },
                    { key: "EXTENSION", label: "Extension" },
                    { key: "LEAVE", label: "Leave" },
                    { key: "MANUAL", label: "Manual" },
                  ] as const
                ).map((c) => (
                  <button
                    key={c.key}
                    type="button"
                    onClick={() => setTxCategory(c.key)}
                    className={`rounded-full px-3 py-1.5 text-[11.5px] font-semibold border transition-colors cursor-pointer ${
                      txCategory === c.key
                        ? "bg-[#1a73e8] border-[#1a73e8] text-white"
                        : "border-[var(--line-default)] bg-[var(--surface-raised)] text-[var(--text-muted)] hover:text-[var(--text-strong)]"
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Multi-Faceted Google-Themed Filters: Year, Department, Domain, Type, Date Range */}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
              <Select
                value={txYearFilter}
                onChange={(e) => setTxYearFilter(e.target.value)}
                aria-label="Filter transactions by year"
              >
                <option value="ALL">All Years</option>
                {years.map((yr) => (
                  <option key={yr} value={yr}>
                    {shortYear(yr)}
                  </option>
                ))}
              </Select>

              <Select
                value={txDeptFilter}
                onChange={(e) => setTxDeptFilter(e.target.value)}
                aria-label="Filter transactions by department"
              >
                <option value="ALL">All Departments</option>
                {departments.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </Select>

              <Select
                value={txDomainFilter}
                onChange={(e) => setTxDomainFilter(e.target.value)}
                aria-label="Filter transactions by domain"
              >
                <option value="ALL">All Domains</option>
                {domains.map((dom) => (
                  <option key={dom} value={dom}>
                    {dom}
                  </option>
                ))}
              </Select>

              <Select
                value={txTypeFilter}
                onChange={(e) => setTxTypeFilter(e.target.value as "ALL" | "AUTO" | "MANUAL")}
                aria-label="Filter transactions by entry type"
              >
                <option value="ALL">All Types</option>
                <option value="AUTO">Auto Deductions</option>
                <option value="MANUAL">Manual Entries</option>
              </Select>

              <Input
                type="date"
                value={txFromDate}
                onChange={(e) => setTxFromDate(e.target.value)}
                aria-label="From date"
                title="From date"
              />

              <Input
                type="date"
                value={txToDate}
                onChange={(e) => setTxToDate(e.target.value)}
                aria-label="To date"
                title="To date"
              />
            </div>

            {(txYearFilter !== "ALL" ||
              txDeptFilter !== "ALL" ||
              txDomainFilter !== "ALL" ||
              txTypeFilter !== "ALL" ||
              txFromDate ||
              txToDate ||
              txCategory !== "ALL" ||
              txSearch.trim()) && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setTxSearch("");
                    setTxCategory("ALL");
                    setTxYearFilter("ALL");
                    setTxDeptFilter("ALL");
                    setTxDomainFilter("ALL");
                    setTxTypeFilter("ALL");
                    setTxFromDate("");
                    setTxToDate("");
                  }}
                  className="text-[11.5px] font-semibold text-[#1a73e8] hover:underline cursor-pointer"
                >
                  Clear all filters
                </button>
              </div>
            )}

            {/* Per-User Transaction Count Breakdown */}
            <div className="flex flex-col gap-2 border-t pt-3" style={{ borderColor: "var(--line-soft)" }}>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                <span className="font-semibold text-[var(--text-strong)] tabular-nums">
                  {filteredTransactions.length} transaction{filteredTransactions.length === 1 ? "" : "s"} across{" "}
                  {filteredUserTxBreakdown.length} student{filteredUserTxBreakdown.length === 1 ? "" : "s"}
                </span>
                {txSearch.trim() ? (
                  <button
                    type="button"
                    onClick={() => setTxSearch("")}
                    className="text-[11.5px] font-semibold text-[#1a73e8] hover:underline cursor-pointer"
                  >
                    Clear search
                  </button>
                ) : null}
              </div>

              {filteredUserTxBreakdown.length > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  {filteredUserTxBreakdown.slice(0, 12).map((item) => {
                    const isActive =
                      txSearch.trim().toLowerCase() === item.rollNo.toLowerCase() ||
                      txSearch.trim().toLowerCase() === item.name.toLowerCase();
                    return (
                      <button
                        key={item.userId}
                        type="button"
                        onClick={() =>
                          setTxSearch(isActive ? "" : item.rollNo || item.name)
                        }
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                          isActive
                            ? "border-[#1a73e8] bg-[#1a73e8]/10 text-[#1a73e8]"
                            : "border-[var(--line-default)] bg-[var(--surface-sunken)] text-[var(--text-default)] hover:bg-[var(--surface-raised)]"
                        }`}
                      >
                        <span className="truncate max-w-[140px]">{item.name}</span>
                        <span className="rounded-full bg-[var(--surface-raised)] px-1.5 py-0.2 text-[10px] font-bold text-[#1a73e8] tabular-nums">
                          {item.count}
                        </span>
                        <span
                          className={`text-[10.5px] tabular-nums ${
                            item.net < 0
                              ? "text-rose-600 dark:text-rose-400"
                              : item.net > 0
                              ? "text-emerald-600 dark:text-emerald-400"
                              : "text-[var(--text-faint)]"
                          }`}
                        >
                          {item.net > 0
                            ? `+${formatRewardPercent(item.net)}`
                            : formatRewardPercent(item.net)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
          </section>

          {filteredTransactions.length === 0 ? (
            <Card>
              <EmptyState
                icon="check-circle"
                title="No transactions recorded"
                description="Deductions and manual adjustments will appear here chronologically."
              />
            </Card>
          ) : (
            <>
              <div className="hidden lg:block">
                <TableWrap>
                  <Table>
                    <THead>
                      <TR>
                        <TH className="px-2.5">User</TH>
                        <TH className="px-2.5">Date</TH>
                        <TH className="px-2.5">Time</TH>
                        <TH className="px-2.5">Category</TH>
                        <TH className="px-2.5">Reason</TH>
                        <TH className="px-2.5 text-right">Deducted</TH>
                        <TH className="px-2.5 text-right">Action</TH>
                      </TR>
                    </THead>
                    <TBody>
                      {filteredTransactions.map((t) => {
                        const meta =
                          CATEGORY_META[t.category as RewardCategory] ||
                          CATEGORY_META.MANUAL;
                        const isNeg = t.points < 0;

                        return (
                          <TR key={t.id}>
                            <TD className="px-2.5 whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => setDetailUserId(t.userId)}
                                className="text-left hover:underline focus:outline-none"
                              >
                                <div className="font-semibold text-[var(--text-strong)]">
                                  {t.user.name}
                                </div>
                                <div className="text-[11px] text-[var(--text-faint)]">
                                  {t.user.rollNo}
                                </div>
                              </button>
                            </TD>
                            <TD
                              className="px-2.5 text-[12px] text-[var(--text-strong)] whitespace-nowrap tabular-nums"
                              suppressHydrationWarning
                            >
                              {formatIstDateLabel(t.createdAt)}
                            </TD>
                            <TD
                              className="px-2.5 text-[12px] text-[var(--text-muted)] whitespace-nowrap tabular-nums"
                              suppressHydrationWarning
                            >
                              {formatIstTimeLabel(t.createdAt)}
                            </TD>
                            <TD className="px-2.5 whitespace-nowrap">
                              <Badge tone={meta.tone}>{meta.label}</Badge>
                            </TD>
                            <TD className="px-2.5 text-[12px] text-[var(--text-default)] max-w-[270px]">
                              <p className="leading-snug">{t.reason}</p>
                              {t.actor?.name ? (
                                <p className="mt-0.5 text-[10.5px] text-[var(--text-faint)]">
                                  By {t.actor.name}
                                </p>
                              ) : null}
                            </TD>
                            <TD className="px-2.5 text-right whitespace-nowrap tabular-nums">
                              <div
                                className={`text-[13px] font-bold ${
                                  isNeg
                                    ? "text-rose-600 dark:text-rose-400"
                                    : "text-emerald-600 dark:text-emerald-400"
                                }`}
                              >
                                {isNeg
                                  ? formatRewardPercent(t.points)
                                  : `+${formatRewardPercent(t.points)}`}
                              </div>
                              <div className="text-[10.5px] text-[var(--text-faint)]">
                                {formatRewardPercent(t.previousScore)} →{" "}
                                {formatRewardPercent(t.newScore)}
                              </div>
                            </TD>
                            <TD className="px-2.5 text-right whitespace-nowrap">
                              {t.isManual ? (
                                <Button
                                  size="sm"
                                  variant="danger"
                                  loading={revokingTxId === t.id}
                                  onClick={() => void handleRevokeManualTx(t)}
                                >
                                  Revoke
                                </Button>
                              ) : (
                                <span className="text-[11px] text-[var(--text-faint)]">
                                  Auto
                                </span>
                              )}
                            </TD>
                          </TR>
                        );
                      })}
                    </TBody>
                  </Table>
                </TableWrap>
              </div>

              {/* Mobile Transaction Cards */}
              <ul className="lg:hidden space-y-2.5">
                {filteredTransactions.map((t) => {
                  const meta =
                    CATEGORY_META[t.category as RewardCategory] ||
                    CATEGORY_META.MANUAL;
                  const isNeg = t.points < 0;
                  return (
                    <li
                      key={t.id}
                      className="rounded-2xl border border-[var(--line-default)] bg-[var(--surface-raised)] p-3.5 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setDetailUserId(t.userId)}
                          className="min-w-0 text-left hover:underline focus:outline-none"
                        >
                          <p className="truncate text-[13px] font-bold text-[var(--text-strong)]">
                            {t.user.name}
                          </p>
                          <p className="text-[11px] text-[var(--text-faint)]" suppressHydrationWarning>
                            {t.user.rollNo} · {formatIstDateLabel(t.createdAt)} · {formatIstTimeLabel(t.createdAt)}
                          </p>
                        </button>
                        <span
                          className={`text-[13px] font-bold tabular-nums shrink-0 ${
                            isNeg ? "text-rose-600" : "text-emerald-600"
                          }`}
                        >
                          {isNeg
                            ? formatRewardPercent(t.points)
                            : `+${formatRewardPercent(t.points)}`}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge tone={meta.tone}>{meta.label}</Badge>
                        {t.actor?.name ? (
                          <span className="text-[11px] text-[var(--text-faint)]">
                            By {t.actor.name}
                          </span>
                        ) : null}
                      </div>

                      <p className="text-[12px] text-[var(--text-default)]">
                        {t.reason}
                      </p>

                      <div className="flex items-center justify-between gap-2 pt-1 text-[11px] text-[var(--text-faint)] tabular-nums">
                        <span>
                          {formatRewardPercent(t.previousScore)} →{" "}
                          <strong className="text-[var(--text-strong)]">
                            {formatRewardPercent(t.newScore)}
                          </strong>
                        </span>
                        {t.isManual ? (
                          <Button
                            size="sm"
                            variant="danger"
                            loading={revokingTxId === t.id}
                            onClick={() => void handleRevokeManualTx(t)}
                          >
                            Revoke
                          </Button>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </div>
      ) : null}

      {/* Manual Adjust Modal (Optional Reason!) */}
      <Modal
        open={Boolean(adjustTargetUser)}
        onClose={() => setAdjustTargetUser(null)}
        title={`Adjust Score — ${adjustTargetUser?.name ?? ""}`}
        description={
          adjustTargetUser
            ? `${adjustTargetUser.rollNo} · Current standing: ${formatRewardPercent(adjustTargetUser.rewardPoints)}`
            : ""
        }
        size="md"
      >
        {adjustTargetUser ? (
          <form onSubmit={handleAdjustSubmit} className="space-y-4">
            <div className="flex flex-wrap items-center gap-1.5">
              {["-0.15", "-0.5", "+0.15", "+0.5"].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setAdjustPointsInput(preset)}
                  className="rounded-full border border-[var(--line-default)] bg-[var(--surface-sunken)] px-3 py-1 text-[12px] font-semibold text-[var(--text-strong)] hover:bg-[var(--surface-inset)] cursor-pointer tabular-nums"
                >
                  {preset}%
                </button>
              ))}
            </div>

            <Field
              label="Adjustment Percentage (+/-)"
              htmlFor="manual-adjust-pts"
              help={`Preview after adjustment: ${formatRewardPercent(previewAdjustedScore)}`}
            >
              <Input
                id="manual-adjust-pts"
                type="number"
                step="any"
                min={-100}
                max={100}
                value={adjustPointsInput}
                onChange={(e) => setAdjustPointsInput(e.target.value)}
                required
              />
            </Field>

            <Field
              label="Reason (Optional)"
              htmlFor="manual-adjust-reason"
              help="Leave blank to record with a default staff adjustment note."
            >
              <Input
                id="manual-adjust-reason"
                value={adjustReason}
                onChange={(e) => setAdjustReason(e.target.value)}
                placeholder="Optional note (e.g. Verified studio exception)"
              />
            </Field>

            <div
              className="flex justify-end gap-2 border-t pt-3"
              style={{ borderColor: "var(--line-soft)" }}
            >
              <Button
                type="button"
                variant="secondary"
                onClick={() => setAdjustTargetUser(null)}
                disabled={isAdjusting}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                loading={isAdjusting}
                className="rounded-full"
              >
                Apply Adjustment
              </Button>
            </div>

            {data.recentTransactions.some(
              (t) => t.userId === adjustTargetUser.id && t.isManual
            ) ? (
              <div
                className="space-y-2 border-t pt-3"
                style={{ borderColor: "var(--line-soft)" }}
              >
                <p className="text-[11.5px] font-bold uppercase tracking-wider text-[var(--text-faint)]">
                  Manual Adjustments for {adjustTargetUser.name}
                </p>
                <div className="space-y-2 max-h-48 overflow-y-auto pr-0.5">
                  {data.recentTransactions
                    .filter((t) => t.userId === adjustTargetUser.id && t.isManual)
                    .map((t) => (
                      <div
                        key={t.id}
                        className="flex items-center justify-between gap-2.5 rounded-xl border border-[var(--line-soft)] bg-[var(--surface-sunken)]/60 p-2.5"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span
                              className={`text-[12.5px] font-bold tabular-nums ${
                                t.points < 0 ? "text-rose-600" : "text-emerald-600"
                              }`}
                            >
                              {t.points < 0
                                ? formatRewardPercent(t.points)
                                : `+${formatRewardPercent(t.points)}`}
                            </span>
                            <span className="text-[11px] text-[var(--text-faint)]" suppressHydrationWarning>
                              {formatIstDateLabel(t.createdAt)} · {formatIstTimeLabel(t.createdAt)}
                            </span>
                          </div>
                          <p className="truncate text-[11.5px] text-[var(--text-default)]">
                            {t.reason}
                          </p>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="danger"
                          loading={revokingTxId === t.id}
                          onClick={() => void handleRevokeManualTx(t)}
                          className="shrink-0"
                        >
                          Revoke
                        </Button>
                      </div>
                    ))}
                </div>
              </div>
            ) : null}
          </form>
        ) : null}
      </Modal>

      {/* Schedule Holidays Modal */}
      <ScheduleHolidaysModal
        open={holidayModalOpen}
        onClose={() => setHolidayModalOpen(false)}
        existingHolidayDates={existingHolidayDates}
        years={years}
        domains={domains}
        students={data.users.map((u) => ({
          id: u.id,
          name: u.name,
          rollNo: u.rollNo,
          year: u.year,
          domain: u.domain,
        }))}
        onSaved={() => void refreshData()}
      />

      {/* Detailed Download Options Modal (Excel / CSV / PDF + Column Picker) */}
      <Modal
        open={exportModalOpen}
        onClose={() => !exporting && setExportModalOpen(false)}
        title="Download Reward Report"
        description="Choose cohort year, report type, columns, and export format (Excel, CSV, or PDF)."
        size="lg"
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="Cohort Year">
              <Select value={exportYear} onChange={(e) => setExportYear(e.target.value)}>
                <option value="ALL">All Years</option>
                {years.map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Report Type">
              <Select
                value={exportType}
                onChange={(e) => {
                  const next = e.target.value as "summary" | "ledger";
                  setExportType(next);
                  setExportColumns(
                    next === "summary"
                      ? ["name", "rollNo", "email", "year", "department", "domain", "rewardPoints", "tier"]
                      : ["timestamp", "name", "rollNo", "email", "year", "category", "ruleName", "points", "newScore", "reason"]
                  );
                }}
              >
                <option value="summary">Student Scores &amp; Summary</option>
                <option value="ledger">Transactions &amp; Deductions</option>
              </Select>
            </Field>
            <Field label="File Format">
              <Select
                value={exportFormat}
                onChange={(e) => setExportFormat(e.target.value as "xlsx" | "csv" | "pdf")}
              >
                <option value="xlsx">Excel (.xlsx)</option>
                <option value="csv">CSV (.csv)</option>
                <option value="pdf">PDF (.pdf)</option>
              </Select>
            </Field>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--text-strong)]">
                Columns to Include ({exportColumns.filter((k) => activeExportColumnDefs.some((d) => d.key === k)).length}/{activeExportColumnDefs.length})
              </span>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setExportColumns(activeExportColumnDefs.map((d) => d.key))}
                >
                  Select All
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    setExportColumns(
                      exportType === "summary"
                        ? ["name", "rollNo", "email", "year", "rewardPoints"]
                        : ["timestamp", "name", "rollNo", "email", "year", "points", "reason"]
                    )
                  }
                >
                  Essential Only
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 rounded-xl border border-[var(--line-default)] bg-[var(--surface-sunken)]/40 p-3">
              {activeExportColumnDefs.map((col) => {
                const checked = exportColumns.includes(col.key);
                return (
                  <label
                    key={col.key}
                    className="flex items-center gap-2 rounded-lg bg-[var(--surface-raised)] border border-[var(--line-soft)] px-2.5 py-2 text-xs font-medium text-[var(--text-strong)] cursor-pointer hover:border-[var(--color-brand-blue)]"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setExportColumns((prev) =>
                          prev.includes(col.key)
                            ? prev.filter((k) => k !== col.key)
                            : [...prev, col.key]
                        )
                      }
                      className="h-3.5 w-3.5 rounded border-[var(--line-default)] text-[var(--color-brand-blue)]"
                    />
                    <span className="truncate">{col.label}</span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" disabled={exporting} onClick={() => setExportModalOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              icon="download"
              loading={exporting}
              onClick={handleDownloadReport}
            >
              Download {exportFormat.toUpperCase()}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Student Compliance & Reward Detail Modal */}
      <Modal
        open={Boolean(detailUserId)}
        onClose={() => setDetailUserId(null)}
        title="Student Compliance & Reward Breakdown"
        description="LinkedIn progress, monthly free leave allowance, extensions, missing check-ins/worklogs, and manual adjustments."
        size="lg"
      >
        {detailUserId ? (
          <StudentRewardDetailCard
            userId={detailUserId}
            onAdjusted={() => void refreshData()}
          />
        ) : null}
      </Modal>

      {/* Reset Year Points Confirmation Modal */}
      <Modal
        open={resetModalOpen}
        onClose={() => !resetting && setResetModalOpen(false)}
        title="Reset Reward Points by Year"
        description="Revoke all deductions and manual adjustments for a specific year and restore everyone in that year back to the baseline score (100%)."
        size="sm"
        footer={
          <>
            <Button
              variant="secondary"
              disabled={resetting}
              onClick={() => setResetModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              icon="trash"
              loading={resetting}
              onClick={handleResetYearPoints}
            >
              Confirm &amp; Reset
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Select Target Year">
            <Select
              value={resetTargetYear}
              onChange={(e) => setResetTargetYear(e.target.value)}
            >
              {years.map((yr) => (
                <option key={yr} value={yr}>
                  {shortYear(yr)} ({data.users.filter((u) => u.year === yr).length} students)
                </option>
              ))}
              <option value="ALL">All Years ({data.users.length} students)</option>
            </Select>
          </Field>
          <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3 text-[12px] text-rose-900">
            All existing deducted and manual reward transactions for{" "}
            <strong>{resetTargetYear === "ALL" ? "All Years" : shortYear(resetTargetYear)}</strong>{" "}
            will be permanently revoked, and their calculation start date will reset to today so past deductions do not return.
          </div>
        </div>
      </Modal>
    </div>
  );
}
