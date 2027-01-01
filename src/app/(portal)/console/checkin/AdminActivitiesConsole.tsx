"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import QRCode from "qrcode";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Field, Input, Select, Textarea } from "@/components/ui/Field";
import { ConfirmDialog, Modal } from "@/components/ui/Modal";
import { StatGrid, StatTile } from "@/components/ui/StatTile";
import { Table, TBody, TD, TH, THead, TR, TableWrap } from "@/components/ui/Table";
import { useToast } from "@/components/ui/Toast";
import {
  ACTIVITY_MODES,
  ACTIVITY_TYPE_LABELS,
  ACTIVITY_TYPES,
  buildActivityQrPayload,
  type ActivityType,
} from "@/lib/activities";
import { AdminActivityCalendar, type CalendarActivityRow } from "./AdminActivityCalendar";
import { AdminBookingsPanel } from "./AdminBookingsPanel";

type Overview = {
  totalActivities: number;
  scheduledActivities: number;
  activeActivities: number;
  completedActivities: number;
  cancelledActivities: number;
};

type ActivitySummaryRow = {
  id: string;
  title: string;
  description: string;
  activityType: string;
  date: string;
  startTime: string;
  endTime: string;
  mode: string;
  location: string;
  targetType: string;
  status: string;
  startOtpGraceMinutes: number;
  endOtpGraceMinutes: number;
  requireBothOtps: boolean;
  allowLateStart: boolean;
  rewardDeductionEnabled?: boolean;
  rewardDeductionPoints?: number;
  assignedCount: number;
  completedCount: number;
  inProgressCount: number;
  approvedLeaveCount: number;
  missedCount: number;
  hasStartOtp?: boolean;
  activeOtps?: Array<{
    id: string;
    kind: string;
    codeDisplay: string;
    expiresAt: string;
  }>;
};

type StudentOption = {
  id: string;
  name: string;
  rollNo: string;
  year: string;
  department: string;
  domain: string;
  gender?: string;
  scholarMode?: string;
};

type ParticipantRow = {
  userId: string;
  name: string;
  rollNo: string;
  year: string;
  department: string;
  domain?: string;
  gender?: string;
  scholarMode?: string;
  participationStatus: string;
  startAt: string | null;
  endAt: string | null;
  durationMinutes: number;
  durationLabel: string;
  leave: {
    id: string;
    status: string;
    reason: string;
  } | null;
};

type ActivityDetail = {
  activity: ActivitySummaryRow & {
    otps: Array<{
      id: string;
      kind: string;
      codeDisplay: string;
      isActive: boolean;
      expiresAt: string;
    }>;
  };
  summary: {
    assigned: number;
    completed: number;
    inProgress: number;
    notStarted: number;
    approvedLeave: number;
    pendingLeave: number;
    missed: number;
  };
  participants: ParticipantRow[];
};

function statusTone(status: string) {
  switch (status) {
    case "ACTIVE":
    case "IN_PROGRESS":
      return "blue" as const;
    case "COMPLETED":
    case "APPROVED":
    case "APPROVED_LEAVE":
      return "green" as const;
    case "SCHEDULED":
    case "PENDING":
    case "PENDING_LEAVE":
      return "amber" as const;
    case "CANCELLED":
    case "REJECTED":
    case "MISSED":
      return "red" as const;
    default:
      return "slate" as const;
  }
}

function formatStatusLabel(status: string) {
  return status.replace(/_/g, " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}

function getTodayDateString() {
  const now = new Date();
  const ist = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
  return ist.toISOString().slice(0, 10);
}

function isWithinActivityWindow(act: ActivitySummaryRow): boolean {
  if (act.status === "CANCELLED" || act.status === "COMPLETED") return false;
  const start = new Date(`${act.date}T${act.startTime}:00+05:30`);
  const end = new Date(`${act.date}T${act.endTime}:00+05:30`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return true;
  const nowMs = Date.now();
  const openMs = start.getTime() - 30 * 60000;
  const closeMs = end.getTime();
  return nowMs >= openMs && nowMs <= closeMs;
}

function toIstTimeInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const ist = new Date(d.getTime() + 5.5 * 60 * 60 * 1000);
  return ist.toISOString().slice(11, 16);
}

export function AdminActivitiesConsole() {
  const { push } = useToast();
  const [view, setView] = useState<"history" | "create" | "detail">("history");
  const [historyMode, setHistoryMode] = useState<"list" | "calendar" | "bookings">("list");
  const [loading, setLoading] = useState(true);
  const [migrationPending, setMigrationPending] = useState(false);

  const [overview, setOverview] = useState<Overview>({
    totalActivities: 0,
    scheduledActivities: 0,
    activeActivities: 0,
    completedActivities: 0,
    cancelledActivities: 0,
  });
  const [activities, setActivities] = useState<ActivitySummaryRow[]>([]);
  const [students, setStudents] = useState<StudentOption[]>([]);
  const [years, setYears] = useState<string[]>([]);
  const [departments, setDepartments] = useState<string[]>([]);

  // Filters
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  // Detail
  const [selectedActivityId, setSelectedActivityId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ActivityDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [participantSearch, setParticipantSearch] = useState("");
  const [participantStatusFilter, setParticipantStatusFilter] = useState("ALL");
  const [participantYearFilter, setParticipantYearFilter] = useState("ALL");
  const [participantDeptFilter, setParticipantDeptFilter] = useState("ALL");
  const [participantGenderFilter, setParticipantGenderFilter] = useState("ALL");
  const [participantScholarFilter, setParticipantScholarFilter] = useState("ALL");

  // QR Modal
  const [qrModal, setQrModal] = useState<{
    activityId: string;
    kind: "START" | "END";
    code: string;
    dataUrl: string;
    expiresAt: string;
  } | null>(null);
  const [otpNowMs, setOtpNowMs] = useState<number>(() => Date.now());

  // Manual Edit Modal
  const [editRow, setEditRow] = useState<ParticipantRow | null>(null);
  const [editStartTime, setEditStartTime] = useState("");
  const [editEndTime, setEditEndTime] = useState("");
  const [editNote, setEditNote] = useState("");
  const [editSaving, setEditSaving] = useState(false);

  // Manage Participants Modal (Add / Edit Participants on created activity)
  const [manageOpen, setManageOpen] = useState(false);
  const [manageActivityId, setManageActivityId] = useState<string | null>(null);
  const [manageActivityTitle, setManageActivityTitle] = useState("");
  const [manageInitialIds, setManageInitialIds] = useState<string[]>([]);
  const [manageDraftIds, setManageDraftIds] = useState<string[]>([]);
  const [manageLockedIds, setManageLockedIds] = useState<string[]>([]);
  const [manageSearch, setManageSearch] = useState("");
  const [manageYear, setManageYear] = useState("ALL");
  const [manageDept, setManageDept] = useState("ALL");
  const [manageScholar, setManageScholar] = useState("ALL");
  const [manageGender, setManageGender] = useState("ALL");
  const [manageLoading, setManageLoading] = useState(false);
  const [manageSaving, setManageSaving] = useState(false);

  // Create/Edit Activity Form
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [activityType, setActivityType] = useState<ActivityType>("EXTRA_CLASS");
  const [date, setDate] = useState(getTodayDateString());
  const [scheduleMode, setScheduleMode] = useState<"SINGLE" | "DAILY">("SINGLE");
  const [repeatUntilDate, setRepeatUntilDate] = useState(getTodayDateString());
  const [excludeSundays, setExcludeSundays] = useState(true);
  const [startTime, setStartTime] = useState("17:00");
  const [endTime, setEndTime] = useState("19:00");
  const [mode, setMode] = useState<"OFFLINE" | "ONLINE" | "HYBRID">("OFFLINE");
  const [location, setLocation] = useState("");
  const [targetType, setTargetType] = useState<"ALL" | "YEAR" | "DEPARTMENT" | "CUSTOM">("YEAR");
  const [selectedYears, setSelectedYears] = useState<string[]>([]);
  const [selectedDepts, setSelectedDepts] = useState<string[]>([]);
  const [selectedDomains, setSelectedDomains] = useState<string[]>([]);
  const [selectedScholarModes, setSelectedScholarModes] = useState<string[]>([]);
  const [selectedGenders, setSelectedGenders] = useState<string[]>([]);
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [studentSearch, setStudentSearch] = useState("");
  const [startOtpGraceMinutes, setStartOtpGraceMinutes] = useState(15);
  const [endOtpGraceMinutes, setEndOtpGraceMinutes] = useState(15);
  const [allowLateStart, setAllowLateStart] = useState(true);
  const [rewardDeductionEnabled, setRewardDeductionEnabled] = useState(false);
  const [rewardDeductionPoints, setRewardDeductionPoints] = useState(1);
  const [submitting, setSubmitting] = useState(false);

  // Live 1s countdown tick while viewing Detail OTPs or QR Modal
  const hasLiveOtpOpen = Boolean(qrModal) || (view === "detail" && Boolean(detail?.activity.otps.some((o) => o.isActive)));
  useEffect(() => {
    if (!hasLiveOtpOpen) return;
    setOtpNowMs(Date.now());
    const timer = window.setInterval(() => setOtpNowMs(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [hasLiveOtpOpen]);

  const [deleteTarget, setDeleteTarget] = useState<{ id: string; title: string } | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const activitiesLoadedRef = useRef(false);
  const loadedDetailIdRef = useRef<string | null>(null);

  const loadActivities = useCallback(async () => {
    const isInitial = !activitiesLoadedRef.current;
    if (isInitial) setLoading(true);
    try {
      const res = await fetch("/api/console/activities?page=1&pageSize=100");
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed to load activities");
      const payload = json.data ?? json;
      setMigrationPending(Boolean(payload.migrationPending));
      if (payload.overview) setOverview(payload.overview);
      setActivities(payload.activities ?? []);
      setStudents(payload.students ?? []);
      setYears(payload.years ?? []);
      setDepartments(payload.departments ?? []);
      activitiesLoadedRef.current = true;
    } catch (err) {
      push({
        kind: "error",
        title: "Error loading activities",
        description: err instanceof Error ? err.message : "Unknown error",
      });
    } finally {
      if (isInitial) setLoading(false);
    }
  }, [push]);

  const loadDetail = useCallback(
    async (activityId: string) => {
      const isSwitching = loadedDetailIdRef.current !== activityId;
      if (isSwitching) setDetailLoading(true);
      try {
        const res = await fetch(`/api/console/activities/${activityId}`);
        const json = await res.json();
        if (!res.ok) throw new Error(json.error ?? "Failed to load activity detail");
        setDetail(json.data ?? json);
        loadedDetailIdRef.current = activityId;
      } catch (err) {
        push({
          kind: "error",
          title: "Failed to load activity",
          description: err instanceof Error ? err.message : "Unknown error",
        });
      } finally {
        if (isSwitching) setDetailLoading(false);
      }
    },
    [push]
  );

  useEffect(() => {
    loadActivities();
  }, [loadActivities]);

  const domains = useMemo(
    () => Array.from(new Set(students.map((s) => s.domain).filter(Boolean))).sort(),
    [students]
  );

  const matchesAudienceSubFilters = useCallback(
    (s: StudentOption) => {
      if (selectedYears.length > 0 && targetType !== "YEAR" && !selectedYears.includes(s.year)) {
        return false;
      }
      if (selectedDepts.length > 0 && targetType !== "DEPARTMENT" && !selectedDepts.includes(s.department)) {
        return false;
      }
      if (selectedDomains.length > 0 && !selectedDomains.includes(s.domain)) {
        return false;
      }
      if (selectedScholarModes.length > 0) {
        const modeVal = (s.scholarMode || "").trim().toUpperCase();
        if (selectedScholarModes.includes("NOT_SET")) {
          if (modeVal !== "" && !selectedScholarModes.includes(modeVal)) return false;
        } else if (!selectedScholarModes.includes(modeVal)) {
          return false;
        }
      }
      if (selectedGenders.length > 0) {
        const gVal = (s.gender || "").trim().toLowerCase();
        if (!selectedGenders.some((g) => g.toLowerCase() === gVal)) return false;
      }
      return true;
    },
    [targetType, selectedYears, selectedDepts, selectedDomains, selectedScholarModes, selectedGenders]
  );

  const resolvedPreviewCount = useMemo(() => {
    const set = new Set<string>();
    const hasSub =
      selectedDomains.length > 0 ||
      selectedScholarModes.length > 0 ||
      selectedGenders.length > 0;
    if (targetType === "ALL") {
      students.forEach((s) => {
        if (matchesAudienceSubFilters(s)) set.add(s.id);
      });
    } else if (targetType === "YEAR") {
      const ySet = new Set(selectedYears);
      students.forEach((s) => {
        if (ySet.has(s.year) && matchesAudienceSubFilters(s)) set.add(s.id);
      });
    } else if (targetType === "DEPARTMENT") {
      const dSet = new Set(selectedDepts);
      students.forEach((s) => {
        if (dSet.has(s.department) && matchesAudienceSubFilters(s)) set.add(s.id);
      });
    } else if (hasSub || selectedYears.length > 0 || selectedDepts.length > 0) {
      students.forEach((s) => {
        if (matchesAudienceSubFilters(s)) set.add(s.id);
      });
    }
    selectedUserIds.forEach((id) => set.add(id));
    return set.size;
  }, [
    targetType,
    selectedYears,
    selectedDepts,
    selectedDomains,
    selectedScholarModes,
    selectedGenders,
    selectedUserIds,
    students,
    matchesAudienceSubFilters,
  ]);

  const filteredStudentPicker = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    return students
      .filter((s) => {
        if (!matchesAudienceSubFilters(s)) return false;
        if (!q) return true;
        return (
          s.name.toLowerCase().includes(q) ||
          s.rollNo.toLowerCase().includes(q) ||
          s.department.toLowerCase().includes(q)
        );
      })
      .slice(0, 80);
  }, [students, studentSearch, matchesAudienceSubFilters]);

  const resetForm = () => {
    setEditingId(null);
    setTitle("");
    setDescription("");
    setActivityType("EXTRA_CLASS");
    setDate(getTodayDateString());
    setScheduleMode("SINGLE");
    setRepeatUntilDate(getTodayDateString());
    setExcludeSundays(true);
    setStartTime("17:00");
    setEndTime("19:00");
    setMode("OFFLINE");
    setLocation("");
    setTargetType("YEAR");
    setSelectedYears([]);
    setSelectedDepts([]);
    setSelectedDomains([]);
    setSelectedScholarModes([]);
    setSelectedGenders([]);
    setSelectedUserIds([]);
    setStartOtpGraceMinutes(15);
    setEndOtpGraceMinutes(15);
    setAllowLateStart(true);
    setRewardDeductionEnabled(false);
    setRewardDeductionPoints(1);
  };

  const openManageParticipants = useCallback(
    async (
      activityId: string,
      activityTitle: string,
      existingParticipants?: ParticipantRow[]
    ) => {
      setManageActivityId(activityId);
      setManageActivityTitle(activityTitle);
      setManageSearch("");
      setManageYear("ALL");
      setManageDept("ALL");
      setManageScholar("ALL");
      setManageGender("ALL");
      setManageOpen(true);

      const applyParticipants = (rows: ParticipantRow[]) => {
        const assigned = rows.map((p) => p.userId);
        const locked = rows
          .filter((p) => Boolean(p.startAt || p.endAt))
          .map((p) => p.userId);
        setManageInitialIds(assigned);
        setManageDraftIds(assigned);
        setManageLockedIds(locked);
      };

      if (existingParticipants) {
        applyParticipants(existingParticipants);
        return;
      }

      setManageLoading(true);
      try {
        const res = await fetch(`/api/console/activities/${activityId}`);
        const json = await res.json();
        if (!res.ok) throw new Error(json.error ?? "Failed to load participants");
        const data = (json.data ?? json) as ActivityDetail;
        applyParticipants(data.participants ?? []);
      } catch (err) {
        push({
          kind: "error",
          title: "Could not load participants",
          description: err instanceof Error ? err.message : "Try again.",
        });
        setManageOpen(false);
      } finally {
        setManageLoading(false);
      }
    },
    [push]
  );

  const manageFilteredStudents = useMemo(() => {
    const q = manageSearch.trim().toLowerCase();
    return students.filter((s) => {
      if (manageYear !== "ALL" && s.year !== manageYear) return false;
      if (manageDept !== "ALL" && s.department !== manageDept) return false;
      if (manageScholar !== "ALL" && (s.scholarMode ?? "") !== manageScholar) return false;
      if (manageGender !== "ALL" && (s.gender ?? "") !== manageGender) return false;
      if (
        q &&
        !s.name.toLowerCase().includes(q) &&
        !s.rollNo.toLowerCase().includes(q) &&
        !s.department.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [students, manageSearch, manageYear, manageDept, manageScholar, manageGender]);

  const handleSaveParticipants = async () => {
    if (!manageActivityId) return;
    const initialSet = new Set(manageInitialIds);
    const draftSet = new Set(manageDraftIds);
    const addUserIds = manageDraftIds.filter((id) => !initialSet.has(id));
    const removeUserIds = manageInitialIds.filter(
      (id) => !draftSet.has(id) && !manageLockedIds.includes(id)
    );

    if (addUserIds.length === 0 && removeUserIds.length === 0) {
      setManageOpen(false);
      return;
    }

    setManageSaving(true);
    try {
      const res = await fetch(`/api/console/activities/${manageActivityId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ addUserIds, removeUserIds }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed to update participants");

      push({
        kind: "success",
        title: "Participants updated",
        description: `${addUserIds.length} added · ${removeUserIds.length} removed`,
      });
      setManageOpen(false);
      await loadActivities();
      if (selectedActivityId === manageActivityId) {
        await loadDetail(manageActivityId);
      }
    } catch (err) {
      push({
        kind: "error",
        title: "Could not update participants",
        description: err instanceof Error ? err.message : "Unknown error",
      });
    } finally {
      setManageSaving(false);
    }
  };

  const openEditForm = (act: ActivitySummaryRow) => {
    setEditingId(act.id);
    setTitle(act.title);
    setDescription(act.description);
    setActivityType(act.activityType as ActivityType);
    setDate(act.date);
    setStartTime(act.startTime);
    setEndTime(act.endTime);
    setMode(act.mode as "OFFLINE" | "ONLINE" | "HYBRID");
    setLocation(act.location);
    setStartOtpGraceMinutes(act.startOtpGraceMinutes);
    setEndOtpGraceMinutes(act.endOtpGraceMinutes);
    setAllowLateStart(act.allowLateStart);
    setRewardDeductionEnabled(Boolean(act.rewardDeductionEnabled));
    setRewardDeductionPoints(
      typeof act.rewardDeductionPoints === "number" && act.rewardDeductionPoints > 0
        ? act.rewardDeductionPoints
        : 1
    );
    setView("create");
  };

  const handleSaveActivity = async () => {
    setSubmitting(true);
    try {
      if (editingId) {
        const res = await fetch(`/api/console/activities/${editingId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title,
            description,
            activityType,
            date,
            ...(scheduleMode === "DAILY"
              ? { repeatUntilDate, excludeSundays }
              : {}),
            startTime,
            endTime,
            mode,
            location,
            startOtpGraceMinutes,
            endOtpGraceMinutes,
            allowLateStart,
            rewardDeductionEnabled,
            rewardDeductionPoints: rewardDeductionEnabled ? rewardDeductionPoints : 0,
          }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error ?? "Failed to update activity");
        push({ kind: "success", title: "Activity updated" });
        resetForm();
        await loadActivities();
        setView("history");
      } else {
        const res = await fetch("/api/console/activities", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title,
            description,
            activityType,
            date,
            ...(scheduleMode === "DAILY"
              ? { repeatUntilDate, excludeSundays }
              : {}),
            startTime,
            endTime,
            mode,
            location,
            targetType,
            targetYears: selectedYears,
            targetDepartments: selectedDepts,
            targetDomains: selectedDomains,
            targetScholarModes: selectedScholarModes,
            targetGenders: selectedGenders,
            userIds: selectedUserIds,
            status: "SCHEDULED",
            startOtpGraceMinutes,
            endOtpGraceMinutes,
            requireBothOtps: true,
            allowLateStart,
            rewardDeductionEnabled,
            rewardDeductionPoints: rewardDeductionEnabled ? rewardDeductionPoints : 0,
          }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error ?? "Failed to create activity");
        const payload = json.data ?? json;
        push({
          kind: "success",
          title:
            (payload.createdCount ?? 1) > 1
              ? `Scheduled ${payload.createdCount} daily activities`
              : "Activity created",
          description: `Assigned to ${payload.assignedCount} student(s).`,
        });
        resetForm();
        await loadActivities();
        setSelectedActivityId(payload.activity.id);
        await loadDetail(payload.activity.id);
        setView("detail");
      }
    } catch (err) {
      push({
        kind: "error",
        title: "Save failed",
        description: err instanceof Error ? err.message : "Unknown error",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleOtpAction = async (
    activityId: string,
    kind: "START" | "END",
    action: "GENERATE" | "EXPIRE"
  ) => {
    try {
      const res = await fetch(`/api/console/activities/${activityId}/otp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, action }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "OTP action failed");
      const payload = json.data ?? json;
      push({
        kind: "success",
        title:
          action === "GENERATE"
            ? `${kind} OTP ready: ${payload.otp.codeDisplay}`
            : `${kind} OTP expired`,
      });
      await loadDetail(activityId);
      await loadActivities();
    } catch (err) {
      push({
        kind: "error",
        title: "OTP error",
        description: err instanceof Error ? err.message : "Unknown error",
      });
    }
  };

  const openQrForOtp = async (
    activityId: string,
    kind: "START" | "END",
    code: string,
    expiresAt: string
  ) => {
    const payload = buildActivityQrPayload(activityId, kind, code);
    const dataUrl = await QRCode.toDataURL(payload, {
      width: 280,
      margin: 2,
      color: { dark: "#202124", light: "#ffffff" },
    });
    setOtpNowMs(Date.now());
    setQrModal({ activityId, kind, code, dataUrl, expiresAt });
  };

  const expireActivityOtpSilently = useCallback((activityId: string, kind: "START" | "END") => {
    try {
      void fetch(`/api/console/activities/${activityId}/otp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, action: "EXPIRE" }),
        keepalive: true,
      });
    } catch {
      // ignore
    }
  }, []);

  const closeQrModal = () => {
    if (qrModal) {
      expireActivityOtpSilently(qrModal.activityId, qrModal.kind);
      if (selectedActivityId === qrModal.activityId) {
        void loadDetail(qrModal.activityId);
      }
      void loadActivities();
    }
    setQrModal(null);
  };

  useEffect(() => {
    const onPageHide = () => {
      if (qrModal) {
        expireActivityOtpSilently(qrModal.activityId, qrModal.kind);
      }
      if (view === "detail" && detail) {
        for (const o of detail.activity.otps) {
          if (o.isActive) {
            expireActivityOtpSilently(detail.activity.id, o.kind as "START" | "END");
          }
        }
      }
    };
    window.addEventListener("pagehide", onPageHide);
    return () => window.removeEventListener("pagehide", onPageHide);
  }, [qrModal, view, detail, expireActivityOtpSilently]);

  const handleQuickOtpFromHistory = async (
    act: ActivitySummaryRow,
    kind: "START" | "END"
  ) => {
    try {
      const res = await fetch(`/api/console/activities/${act.id}/otp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, action: "GENERATE" }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed to generate OTP");
      const payload = json.data ?? json;
      await loadActivities();
      await openQrForOtp(
        act.id,
        kind,
        payload.otp.codeDisplay,
        payload.otp.expiresAt
      );
    } catch (err) {
      push({
        kind: "error",
        title: `${kind} OTP error`,
        description: err instanceof Error ? err.message : "Unknown error",
      });
    }
  };

  const handleManualSave = async () => {
    if (!detail || !editRow) return;
    setEditSaving(true);
    try {
      const res = await fetch(`/api/console/activities/${detail.activity.id}/attendance`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: editRow.userId,
          startTime: editStartTime.trim() || null,
          endTime: editEndTime.trim() || null,
          note: editNote.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed to update attendance");
      push({ kind: "success", title: "Participant attendance updated" });
      setEditRow(null);
      await loadDetail(detail.activity.id);
    } catch (err) {
      push({
        kind: "error",
        title: "Update failed",
        description: err instanceof Error ? err.message : "Unknown error",
      });
    } finally {
      setEditSaving(false);
    }
  };

  const handleMarkCompleted = async (activityId: string) => {
    try {
      const res = await fetch(`/api/console/activities/${activityId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "COMPLETED" }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed to complete activity");
      push({ kind: "success", title: "Activity marked as completed" });
      await loadDetail(activityId);
      await loadActivities();
    } catch (err) {
      push({
        kind: "error",
        title: "Update failed",
        description: err instanceof Error ? err.message : "Unknown error",
      });
    }
  };

  const executeDeleteActivity = async () => {
    if (!deleteTarget) return;
    const activityId = deleteTarget.id;
    setDeleteBusy(true);
    try {
      const res = await fetch(`/api/console/activities/${activityId}?permanent=true`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ permanent: true }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed to delete activity");
      push({ kind: "success", title: "Activity deleted permanently" });
      setDeleteTarget(null);
      if (selectedActivityId === activityId) {
        loadedDetailIdRef.current = null;
        setSelectedActivityId(null);
        setDetail(null);
        setView("history");
      }
      await loadActivities();
    } catch (err) {
      push({
        kind: "error",
        title: "Delete failed",
        description: err instanceof Error ? err.message : "Unknown error",
      });
    } finally {
      setDeleteBusy(false);
    }
  };

  const filteredActivities = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activities.filter((act) => {
      if (statusFilter && act.status !== statusFilter) return false;
      if (q) {
        const hay = `${act.title} ${act.location} ${act.activityType}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [activities, search, statusFilter]);

  const filteredParticipants = useMemo(() => {
    if (!detail) return [];
    const q = participantSearch.trim().toLowerCase();
    return detail.participants.filter((p) => {
      if (participantStatusFilter !== "ALL" && p.participationStatus !== participantStatusFilter) {
        return false;
      }
      if (participantYearFilter !== "ALL" && p.year !== participantYearFilter) {
        return false;
      }
      if (participantDeptFilter !== "ALL" && p.department !== participantDeptFilter) {
        return false;
      }
      if (
        participantGenderFilter !== "ALL" &&
        (p.gender || "").toLowerCase() !== participantGenderFilter.toLowerCase()
      ) {
        return false;
      }
      if (participantScholarFilter !== "ALL") {
        const modeVal = (p.scholarMode || "").trim().toUpperCase();
        if (participantScholarFilter === "NOT_SET") {
          if (modeVal !== "") return false;
        } else if (modeVal !== participantScholarFilter) {
          return false;
        }
      }
      if (q) {
        return `${p.name} ${p.rollNo} ${p.department} ${p.year}`.toLowerCase().includes(q);
      }
      return true;
    });
  }, [
    detail,
    participantSearch,
    participantStatusFilter,
    participantYearFilter,
    participantDeptFilter,
    participantGenderFilter,
    participantScholarFilter,
  ]);

  if (migrationPending) {
    return (
      <Card>
        <EmptyState
          title="Activity Attendance Migration Pending"
          description="The Activity Attendance tables have not been migrated yet."
        />
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      {/* Clean Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          {view !== "history" && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                if (view === "detail" && detail) {
                  for (const o of detail.activity.otps) {
                    if (o.isActive) {
                      expireActivityOtpSilently(detail.activity.id, o.kind as "START" | "END");
                    }
                  }
                }
                resetForm();
                setView("history");
                void loadActivities();
              }}
            >
              ← Back to Activity History
            </Button>
          )}
        </div>
        {view === "history" && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-[#dadce0] bg-white p-0.5">
              <button
                type="button"
                onClick={() => setHistoryMode("list")}
                className={`rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer ${
                  historyMode === "list"
                    ? "bg-[#e8f0fe] text-[#1a73e8]"
                    : "text-[#5f6368] hover:text-[#202124]"
                }`}
              >
                Activity History
              </button>
              <button
                type="button"
                onClick={() => setHistoryMode("calendar")}
                className={`rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer ${
                  historyMode === "calendar"
                    ? "bg-[#e8f0fe] text-[#1a73e8]"
                    : "text-[#5f6368] hover:text-[#202124]"
                }`}
              >
                Calendar View
              </button>
              <button
                type="button"
                onClick={() => setHistoryMode("bookings")}
                className={`rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer ${
                  historyMode === "bookings"
                    ? "bg-[#e8f0fe] text-[#1a73e8]"
                    : "text-[#5f6368] hover:text-[#202124]"
                }`}
              >
                Student Bookings
              </button>
            </div>
            <Button
              variant="primary"
              onClick={() => {
                resetForm();
                setView("create");
              }}
            >
              + Create Activity
            </Button>
          </div>
        )}
      </div>

      {/* VIEW 1: ACTIVITY HISTORY */}
      {view === "history" && (
        <div className="space-y-5">
          <StatGrid>
            <StatTile label="Total Activities" value={overview.totalActivities} tone="blue" />
            <StatTile label="Active" value={overview.activeActivities} tone="blue" />
            <StatTile label="Scheduled" value={overview.scheduledActivities} tone="amber" />
            <StatTile label="Completed" value={overview.completedActivities} tone="green" />
          </StatGrid>

          {historyMode === "bookings" ? (
            <AdminBookingsPanel />
          ) : historyMode === "calendar" ? (
            <AdminActivityCalendar
              activities={filteredActivities}
              todayKey={getTodayDateString()}
              isWithinWindow={(act) => isWithinActivityWindow(act as ActivitySummaryRow)}
              onCreateForDate={(dateKey) => {
                resetForm();
                setDate(dateKey);
                setRepeatUntilDate(dateKey);
                setView("create");
              }}
              onOpenDetail={(id) => {
                setSelectedActivityId(id);
                loadDetail(id);
                setView("detail");
              }}
              onEdit={(act) => openEditForm(act as ActivitySummaryRow)}
              onQuickOtp={(act, kind) =>
                handleQuickOtpFromHistory(act as ActivitySummaryRow, kind)
              }
              onDeleteActivity={(act) =>
                setDeleteTarget({ id: act.id, title: act.title })
              }
            />
          ) : (
          <div className="surface rounded-[14px] p-4 sm:p-5 space-y-4 shadow-xs">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-[15px] font-semibold text-[var(--text-strong)]">
                  Activity History
                </h3>
                <p className="text-[12px] text-[var(--text-muted)]">
                  Manage daily schedules and generate Start/End OTP &amp; QR.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  className="w-full sm:w-56"
                  placeholder="Search title or location…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                <Select
                  className="w-full sm:w-40"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                >
                  <option value="">All Statuses</option>
                  <option value="SCHEDULED">Scheduled</option>
                  <option value="ACTIVE">Active</option>
                  <option value="COMPLETED">Completed</option>
                  <option value="CANCELLED">Cancelled</option>
                </Select>
              </div>
            </div>

            {loading ? (
              <div className="py-10 text-center text-sm text-[var(--text-muted)]">
                Loading activities…
              </div>
            ) : activities.length === 0 ? (
              <div className="py-6">
                <EmptyState
                  title="No activities yet"
                  description="Create a single or daily scheduled evening class, workshop, or training session."
                />
              </div>
            ) : (
              <div className="divide-y divide-[var(--line-soft)] rounded-[12px] border border-[var(--line-soft)] bg-[var(--surface-raised)]">
                {filteredActivities.map((act) => {
                  const pct =
                    act.assignedCount > 0
                      ? Math.round((act.completedCount / act.assignedCount) * 100)
                      : 0;
                  const liveWindow = isWithinActivityWindow(act);
                  return (
                    <div
                      key={act.id}
                      className="flex flex-col gap-3 p-3.5 sm:p-4 lg:flex-row lg:items-center lg:justify-between hover:bg-[var(--surface-sunken)]/40 transition-colors"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedActivityId(act.id);
                              loadDetail(act.id);
                              setView("detail");
                            }}
                            className="text-left text-[14px] font-semibold text-[var(--text-strong)] hover:text-[#1a73e8] hover:underline cursor-pointer"
                          >
                            {act.title}
                          </button>
                          <Badge tone={statusTone(act.status)} dot>
                            {formatStatusLabel(act.status)}
                          </Badge>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-[var(--text-muted)]">
                          <span>
                            {ACTIVITY_TYPE_LABELS[act.activityType as ActivityType] ??
                              act.activityType}{" "}
                            · {act.mode}
                            {act.location ? ` · ${act.location}` : ""}
                          </span>
                          <span className="font-medium text-[var(--text-default)]">
                            {act.date} · {act.startTime}–{act.endTime} IST
                          </span>
                          <span>
                            {act.completedCount}/{act.assignedCount} done ({pct}%)
                            {act.inProgressCount > 0 ? ` · ${act.inProgressCount} live` : ""}
                            {act.approvedLeaveCount > 0
                              ? ` · ${act.approvedLeaveCount} leave`
                              : ""}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {liveWindow && (
                          <>
                            <Button
                              size="sm"
                              variant="primary"
                              onClick={() => handleQuickOtpFromHistory(act, "START")}
                            >
                              Start OTP
                            </Button>
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={!act.hasStartOtp}
                              title={
                                !act.hasStartOtp
                                  ? "Generate Start OTP first"
                                  : "Show or generate End OTP & QR"
                              }
                              onClick={() => handleQuickOtpFromHistory(act, "END")}
                            >
                              End OTP
                            </Button>
                          </>
                        )}
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            setSelectedActivityId(act.id);
                            loadDetail(act.id);
                            setView("detail");
                          }}
                        >
                          Manage
                        </Button>
                        {act.status !== "CANCELLED" && act.status !== "COMPLETED" && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => openEditForm(act)}
                          >
                            Edit
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-rose-600 hover:bg-rose-50"
                          onClick={() => setDeleteTarget({ id: act.id, title: act.title })}
                        >
                          Delete
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          )}
        </div>
      )}

      {/* VIEW 2: CREATE / EDIT ACTIVITY */}
      {view === "create" && (
        <Card>
          <CardHeader
            title={editingId ? "Edit Activity" : "Create Activity"}
            subtitle="Students and Student+Admin accounts can be assigned. Leave requests for this activity are managed in Leave Requests."
          />

          <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
            <Field label="Activity Title" required>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Evening C Programming Extra Class"
              />
            </Field>
            <Field label="Activity Type" required>
              <Select
                value={activityType}
                onChange={(e) => setActivityType(e.target.value as ActivityType)}
              >
                {ACTIVITY_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {ACTIVITY_TYPE_LABELS[t]}
                  </option>
                ))}
              </Select>
            </Field>
            {editingId ? (
              <div className="md:col-span-2 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#dadce0] bg-[#f8f9fa] p-4">
                <div>
                  <h4 className="text-sm font-medium text-[#202124]">
                    Assigned Participants
                  </h4>
                  <p className="text-xs text-[#5f6368]">
                    Add or remove students assigned to this activity. Students with recorded attendance stay locked.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  icon="users"
                  onClick={() => openManageParticipants(editingId, title)}
                >
                  Add / Edit Participants
                </Button>
              </div>
            ) : (
              <div className="md:col-span-2 rounded-xl border border-[#dadce0] bg-[#f8f9fa] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-medium text-[#202124]">
                      Schedule Mode
                    </div>
                    <div className="text-xs text-[#5f6368]">
                      Schedule for a single day or repeat daily up to an end date (you can cancel any single day later in History).
                    </div>
                  </div>
                  <div className="inline-flex rounded-lg border border-[#dadce0] bg-white p-0.5">
                    <button
                      type="button"
                      onClick={() => setScheduleMode("SINGLE")}
                      className={`rounded-md px-3 py-1 text-xs font-medium cursor-pointer ${
                        scheduleMode === "SINGLE"
                          ? "bg-[#e8f0fe] text-[#1a73e8]"
                          : "text-[#5f6368]"
                      }`}
                    >
                      Single Day
                    </button>
                    <button
                      type="button"
                      onClick={() => setScheduleMode("DAILY")}
                      className={`rounded-md px-3 py-1 text-xs font-medium cursor-pointer ${
                        scheduleMode === "DAILY"
                          ? "bg-[#e8f0fe] text-[#1a73e8]"
                          : "text-[#5f6368]"
                      }`}
                    >
                      Repeat Daily
                    </button>
                  </div>
                </div>
                {scheduleMode === "DAILY" && (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 items-center">
                    <Field label="Repeat Until Date (max 60 days)" required>
                      <Input
                        type="date"
                        min={date}
                        value={repeatUntilDate}
                        onChange={(e) => setRepeatUntilDate(e.target.value)}
                      />
                    </Field>
                    <label className="flex items-center gap-2 text-sm pt-4">
                      <input
                        type="checkbox"
                        checked={excludeSundays}
                        onChange={(e) => setExcludeSundays(e.target.checked)}
                      />
                      Skip Sundays
                    </label>
                  </div>
                )}
              </div>
            )}
            <Field label={scheduleMode === "DAILY" && !editingId ? "From Date (IST)" : "Date (IST)"} required>
              <Input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="From Time" required>
                <Input
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                />
              </Field>
              <Field label="To Time" required>
                <Input
                  type="time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                />
              </Field>
            </div>
            <Field label="Mode">
              <Select
                value={mode}
                onChange={(e) =>
                  setMode(e.target.value as "OFFLINE" | "ONLINE" | "HYBRID")
                }
              >
                {ACTIVITY_MODES.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Location / Room / Link">
              <Input
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="e.g. Design Studio Lab 2"
              />
            </Field>
            <div className="md:col-span-2">
              <Field label="Description">
                <Textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Optional instructions..."
                />
              </Field>
            </div>

            <Field label="Start Grace (minutes)">
              <Input
                type="number"
                min={0}
                max={180}
                value={startOtpGraceMinutes}
                onChange={(e) =>
                  setStartOtpGraceMinutes(Number(e.target.value) || 0)
                }
              />
            </Field>
            <Field label="End Grace (minutes)">
              <Input
                type="number"
                min={0}
                max={180}
                value={endOtpGraceMinutes}
                onChange={(e) =>
                  setEndOtpGraceMinutes(Number(e.target.value) || 0)
                }
              />
            </Field>

            <div className="md:col-span-2 space-y-3 rounded-xl border border-[#dadce0] bg-[#f8f9fa] p-3 text-sm">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowLateStart}
                  onChange={(e) => setAllowLateStart(e.target.checked)}
                />
                Allow late start after grace window
              </label>

              <div className="border-t border-[#dadce0] pt-3 flex flex-wrap items-center justify-between gap-3">
                <label className="flex items-center gap-2 font-medium text-[#202124] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rewardDeductionEnabled}
                    onChange={(e) => setRewardDeductionEnabled(e.target.checked)}
                  />
                  Missed Assigned Activity (deduct reward points if missed to start/end)
                </label>
                {rewardDeductionEnabled && (
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-medium text-[#5f6368]">Points (%):</span>
                    <Input
                      type="number"
                      min={0.25}
                      max={100}
                      step={0.25}
                      value={rewardDeductionPoints}
                      onChange={(e) => setRewardDeductionPoints(Number(e.target.value) || 0)}
                      className="w-24"
                    />
                  </div>
                )}
              </div>
            </div>

            {editingId ? (
              <div className="md:col-span-2 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#dadce0] bg-[#f8f9fa] p-4">
                <div>
                  <h4 className="text-sm font-medium text-[#202124]">
                    Assigned Participants
                  </h4>
                  <p className="text-xs text-[#5f6368]">
                    Add or remove students assigned to this activity. Students with recorded attendance stay locked.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  icon="users"
                  onClick={() => openManageParticipants(editingId, title)}
                >
                  Add / Edit Participants
                </Button>
              </div>
            ) : (
              <div className="md:col-span-2 space-y-4 rounded-xl border border-[#dadce0] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-medium text-[#202124]">
                      Assign Students (Students & Student+Admin)
                    </h4>
                    <p className="text-xs text-[#5f6368]">
                      {resolvedPreviewCount} account(s) selected
                    </p>
                  </div>
                  <Select
                    className="w-56"
                    value={targetType}
                    onChange={(e) =>
                      setTargetType(
                        e.target.value as "ALL" | "YEAR" | "DEPARTMENT" | "CUSTOM"
                      )
                    }
                  >
                    <option value="ALL">All Students & Student+Admins</option>
                    <option value="YEAR">Specific Years / Batches</option>
                    <option value="DEPARTMENT">Specific Departments</option>
                    <option value="CUSTOM">Specific Individuals</option>
                  </Select>
                </div>

                {targetType === "YEAR" && (
                  <div className="flex flex-wrap gap-2">
                    {years.map((y) => {
                      const active = selectedYears.includes(y);
                      return (
                        <button
                          key={y}
                          type="button"
                          onClick={() =>
                            setSelectedYears((prev) =>
                              active ? prev.filter((x) => x !== y) : [...prev, y]
                            )
                          }
                          className={`rounded-full px-3 py-1 text-xs font-medium border ${
                            active
                              ? "border-[#1a73e8] bg-[#e8f0fe] text-[#1a73e8]"
                              : "border-[#dadce0] bg-white text-[#5f6368]"
                          }`}
                        >
                          {y}
                        </button>
                      );
                    })}
                  </div>
                )}

                {targetType === "DEPARTMENT" && (
                  <div className="flex flex-wrap gap-2">
                    {departments.map((d) => {
                      const active = selectedDepts.includes(d);
                      return (
                        <button
                          key={d}
                          type="button"
                          onClick={() =>
                            setSelectedDepts((prev) =>
                              active ? prev.filter((x) => x !== d) : [...prev, d]
                            )
                          }
                          className={`rounded-full px-3 py-1 text-xs font-medium border ${
                            active
                              ? "border-[#1a73e8] bg-[#e8f0fe] text-[#1a73e8]"
                              : "border-[#dadce0] bg-white text-[#5f6368]"
                          }`}
                        >
                          {d}
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Advanced Audience Filters: Year, Scholar Mode, Gender, Domain */}
                <div className="rounded-lg border border-[#e8eaed] bg-[#f8f9fa] p-3 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#3c4043]">
                      Audience Filters (Year · Scholar Mode · Gender · Domain)
                    </span>
                    {(selectedYears.length > 0 ||
                      selectedDepts.length > 0 ||
                      selectedDomains.length > 0 ||
                      selectedScholarModes.length > 0 ||
                      selectedGenders.length > 0) && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedYears([]);
                          setSelectedDepts([]);
                          setSelectedDomains([]);
                          setSelectedScholarModes([]);
                          setSelectedGenders([]);
                        }}
                        className="text-[11px] font-medium text-[#1a73e8] hover:underline cursor-pointer"
                      >
                        Clear filters
                      </button>
                    )}
                  </div>

                  {/* Year / Batch chips (when not already in targetType=YEAR) */}
                  {targetType !== "YEAR" && years.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[11px] font-medium text-[#5f6368]">Year / Batch (optional)</div>
                      <div className="flex flex-wrap gap-1.5">
                        {years.map((y) => {
                          const active = selectedYears.includes(y);
                          return (
                            <button
                              key={y}
                              type="button"
                              onClick={() =>
                                setSelectedYears((prev) =>
                                  active ? prev.filter((x) => x !== y) : [...prev, y]
                                )
                              }
                              className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium border cursor-pointer ${
                                active
                                  ? "border-[#1a73e8] bg-[#e8f0fe] text-[#1a73e8]"
                                  : "border-[#dadce0] bg-white text-[#5f6368]"
                              }`}
                            >
                              {y}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Scholar Mode chips */}
                  <div className="space-y-1">
                    <div className="text-[11px] font-medium text-[#5f6368]">Scholar Mode</div>
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        { value: "DAY SCHOLAR", label: "Day Scholar" },
                        { value: "HOSTELLER", label: "Hosteller" },
                        { value: "NOT_SET", label: "Not Set" },
                      ].map((opt) => {
                        const active = selectedScholarModes.includes(opt.value);
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() =>
                              setSelectedScholarModes((prev) =>
                                active
                                  ? prev.filter((x) => x !== opt.value)
                                  : [...prev, opt.value]
                              )
                            }
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium border cursor-pointer ${
                              active
                                ? "border-[#1a73e8] bg-[#e8f0fe] text-[#1a73e8]"
                                : "border-[#dadce0] bg-white text-[#5f6368]"
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Gender chips */}
                  <div className="space-y-1">
                    <div className="text-[11px] font-medium text-[#5f6368]">Gender</div>
                    <div className="flex flex-wrap gap-1.5">
                      {["Male", "Female", "Other"].map((g) => {
                        const active = selectedGenders.includes(g);
                        return (
                          <button
                            key={g}
                            type="button"
                            onClick={() =>
                              setSelectedGenders((prev) =>
                                active ? prev.filter((x) => x !== g) : [...prev, g]
                              )
                            }
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium border cursor-pointer ${
                              active
                                ? "border-[#1a73e8] bg-[#e8f0fe] text-[#1a73e8]"
                                : "border-[#dadce0] bg-white text-[#5f6368]"
                            }`}
                          >
                            {g}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Domain chips */}
                  {domains.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[11px] font-medium text-[#5f6368]">Domain (optional)</div>
                      <div className="flex flex-wrap gap-1.5">
                        {domains.map((dom) => {
                          const active = selectedDomains.includes(dom);
                          return (
                            <button
                              key={dom}
                              type="button"
                              onClick={() =>
                                setSelectedDomains((prev) =>
                                  active ? prev.filter((x) => x !== dom) : [...prev, dom]
                                )
                              }
                              className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium border cursor-pointer ${
                                active
                                  ? "border-[#1a73e8] bg-[#e8f0fe] text-[#1a73e8]"
                                  : "border-[#dadce0] bg-white text-[#5f6368]"
                              }`}
                            >
                              {dom}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {targetType === "CUSTOM" && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Input
                        className="flex-1 min-w-[200px]"
                        placeholder="Search by name, roll no, or department..."
                        value={studentSearch}
                        onChange={(e) => setStudentSearch(e.target.value)}
                      />
                      <Button
                        size="sm"
                        variant="secondary"
                        type="button"
                        onClick={() =>
                          setSelectedUserIds((prev) =>
                            Array.from(new Set([...prev, ...filteredStudentPicker.map((s) => s.id)]))
                          )
                        }
                      >
                        Select Shown ({filteredStudentPicker.length})
                      </Button>
                      {selectedUserIds.length > 0 && (
                        <Button
                          size="sm"
                          variant="ghost"
                          type="button"
                          onClick={() => setSelectedUserIds([])}
                        >
                          Clear Selected
                        </Button>
                      )}
                    </div>
                    <div className="max-h-56 overflow-y-auto rounded-lg border border-[#dadce0] divide-y divide-[#f1f3f4]">
                      {filteredStudentPicker.map((s) => {
                        const checked = selectedUserIds.includes(s.id);
                        return (
                          <label
                            key={s.id}
                            className="flex items-center justify-between px-3 py-2 text-xs hover:bg-[#f8f9fa] cursor-pointer"
                          >
                            <span className="flex items-center gap-2">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  setSelectedUserIds((prev) =>
                                    checked
                                      ? prev.filter((x) => x !== s.id)
                                      : [...prev, s.id]
                                  )
                                }
                              />
                              <span className="font-medium text-[#202124]">
                                {s.name}
                              </span>
                              <span className="text-[#5f6368]">{s.rollNo}</span>
                            </span>
                            <span className="text-[#5f6368]">
                              {s.year} · {s.department}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="mt-6 flex justify-end gap-2">
            <Button
              variant="secondary"
              onClick={() => {
                resetForm();
                setView("history");
              }}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={submitting}
              disabled={!title.trim() || (!editingId && resolvedPreviewCount === 0)}
              onClick={handleSaveActivity}
            >
              {editingId ? "Save Changes" : "Create Activity"}
            </Button>
          </div>
        </Card>
      )}

      {/* VIEW 3: ACTIVITY DETAIL */}
      {view === "detail" && selectedActivityId && (
        <div className="space-y-5">
          {detailLoading || !detail ? (
            <Card>
              <div className="py-10 text-center text-sm text-[#5f6368]">
                Loading activity details...
              </div>
            </Card>
          ) : (
            <>
              <Card>
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-lg font-semibold text-[#202124]">
                        {detail.activity.title}
                      </h3>
                      <Badge tone={statusTone(detail.activity.status)} dot>
                        {formatStatusLabel(detail.activity.status)}
                      </Badge>
                    </div>
                    <p className="mt-1 text-sm text-[#5f6368]">
                      {ACTIVITY_TYPE_LABELS[detail.activity.activityType as ActivityType] ??
                        detail.activity.activityType}{" "}
                      · {detail.activity.date} · {detail.activity.startTime}–
                      {detail.activity.endTime} IST · {detail.activity.mode}
                      {detail.activity.location ? ` · ${detail.activity.location}` : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {detail.activity.status !== "COMPLETED" &&
                      detail.activity.status !== "CANCELLED" && (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => handleMarkCompleted(detail.activity.id)}
                        >
                          Mark Completed
                        </Button>
                      )}
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() =>
                        setDeleteTarget({
                          id: detail.activity.id,
                          title: detail.activity.title,
                        })
                      }
                    >
                      Delete Activity
                    </Button>
                  </div>
                </div>
              </Card>

              <StatGrid>
                <StatTile label="Assigned" value={detail.summary.assigned} tone="slate" />
                <StatTile label="Completed" value={detail.summary.completed} tone="green" />
                <StatTile label="In Progress" value={detail.summary.inProgress} tone="blue" />
                <StatTile label="Approved Leave" value={detail.summary.approvedLeave} tone="amber" />
                <StatTile label="Missed" value={detail.summary.missed} tone="red" />
              </StatGrid>

              {/* Show OTP / QR controls when inside the activity's From-To window */}
              {isWithinActivityWindow(detail.activity) ? (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {(["START", "END"] as const).map((kind) => {
                    const activeOtp = detail.activity.otps.find(
                      (o) =>
                        o.kind === kind &&
                        o.isActive &&
                        new Date(o.expiresAt).getTime() > otpNowMs
                    );
                    const secsLeft = activeOtp
                      ? Math.max(
                          0,
                          Math.ceil(
                            (new Date(activeOtp.expiresAt).getTime() - otpNowMs) / 1000
                          )
                        )
                      : 0;
                    return (
                      <Card key={kind}>
                        <CardHeader
                          title={`${kind === "START" ? "Start" : "End"} Activity OTP & QR`}
                          subtitle="Valid for 20s only · Invalidated when card closes."
                        />
                        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#dadce0] bg-[#f8f9fa] p-4">
                          <div>
                            <div className="text-xs text-[#5f6368]">Active OTP (20s)</div>
                            <div className="mt-1 font-mono text-2xl font-bold tracking-widest text-[#1a73e8]">
                              {activeOtp && secsLeft > 0 ? activeOtp.codeDisplay : "------"}
                            </div>
                            <div className="mt-1 text-xs text-[#5f6368]">
                              {activeOtp && secsLeft > 0
                                ? `Expires in ${secsLeft}s`
                                : "Expired / Not generated"}
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <Button
                              size="sm"
                              variant="primary"
                              disabled={
                                kind === "END" &&
                                !detail.activity.otps.some((o) => o.kind === "START")
                              }
                              onClick={() =>
                                handleOtpAction(detail.activity.id, kind, "GENERATE")
                              }
                            >
                              {activeOtp && secsLeft > 0 ? "Regenerate (20s)" : "Create 20s OTP"}
                            </Button>
                            {activeOtp && (
                              <>
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  onClick={() =>
                                    openQrForOtp(
                                      detail.activity.id,
                                      kind,
                                      activeOtp.codeDisplay,
                                      activeOtp.expiresAt
                                    )
                                  }
                                >
                                  Show QR
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() =>
                                    handleOtpAction(detail.activity.id, kind, "EXPIRE")
                                  }
                                >
                                  Expire
                                </Button>
                              </>
                            )}
                          </div>
                        </div>
                      </Card>
                    );
                  })}
                </div>
              ) : (
                <Card>
                  <div className="text-sm text-[#5f6368]">
                    Outside the scheduled time window ({detail.activity.date}{" "}
                    {detail.activity.startTime}–{detail.activity.endTime} IST). Start/End
                    OTP & QR creation is available during the activity window; you can
                    review leaves, participation, and manually edit records below.
                  </div>
                </Card>
              )}

              {/* Participants Table */}
              <Card>
                <CardHeader
                  title="Participants & Leave Status"
                  subtitle="Who applied leave, started, ended, total duration, and manual edit."
                  action={
                    <Button
                      size="sm"
                      variant="secondary"
                      icon="users"
                      onClick={() =>
                        openManageParticipants(
                          detail.activity.id,
                          detail.activity.title,
                          detail.participants
                        )
                      }
                    >
                      Add / Edit Participants
                    </Button>
                  }
                />
                <div className="mt-4 space-y-3">
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-6">
                    <Input
                      className="lg:col-span-2"
                      placeholder="Search name, roll no, dept..."
                      value={participantSearch}
                      onChange={(e) => setParticipantSearch(e.target.value)}
                    />
                    <Select
                      value={participantStatusFilter}
                      onChange={(e) => setParticipantStatusFilter(e.target.value)}
                      aria-label="Filter participants by status"
                    >
                      <option value="ALL">All Statuses</option>
                      <option value="COMPLETED">Completed</option>
                      <option value="IN_PROGRESS">In Progress</option>
                      <option value="NOT_STARTED">Not Started</option>
                      <option value="APPROVED_LEAVE">Approved Leave</option>
                      <option value="PENDING_LEAVE">Pending Leave</option>
                      <option value="MISSED">Missed</option>
                    </Select>
                    <Select
                      value={participantYearFilter}
                      onChange={(e) => setParticipantYearFilter(e.target.value)}
                      aria-label="Filter participants by year"
                    >
                      <option value="ALL">All Years</option>
                      {Array.from(new Set(detail.participants.map((p) => p.year).filter(Boolean)))
                        .sort()
                        .map((y) => (
                          <option key={y} value={y}>
                            {y}
                          </option>
                        ))}
                    </Select>
                    <Select
                      value={participantGenderFilter}
                      onChange={(e) => setParticipantGenderFilter(e.target.value)}
                      aria-label="Filter participants by gender"
                    >
                      <option value="ALL">All Genders</option>
                      <option value="Male">Male</option>
                      <option value="Female">Female</option>
                      <option value="Other">Other</option>
                    </Select>
                    <Select
                      value={participantScholarFilter}
                      onChange={(e) => setParticipantScholarFilter(e.target.value)}
                      aria-label="Filter participants by scholar mode"
                    >
                      <option value="ALL">All Scholar Modes</option>
                      <option value="DAY SCHOLAR">Day Scholar</option>
                      <option value="HOSTELLER">Hosteller</option>
                      <option value="NOT_SET">Not Set</option>
                    </Select>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5f6368]">
                    <span>
                      Showing <strong className="text-[#202124]">{filteredParticipants.length}</strong> of{" "}
                      {detail.participants.length} participants
                    </span>
                    {(participantSearch ||
                      participantStatusFilter !== "ALL" ||
                      participantYearFilter !== "ALL" ||
                      participantDeptFilter !== "ALL" ||
                      participantGenderFilter !== "ALL" ||
                      participantScholarFilter !== "ALL") && (
                      <button
                        type="button"
                        onClick={() => {
                          setParticipantSearch("");
                          setParticipantStatusFilter("ALL");
                          setParticipantYearFilter("ALL");
                          setParticipantDeptFilter("ALL");
                          setParticipantGenderFilter("ALL");
                          setParticipantScholarFilter("ALL");
                        }}
                        className="font-medium text-[#1a73e8] hover:underline cursor-pointer"
                      >
                        Reset participant filters
                      </button>
                    )}
                  </div>
                </div>
                <div className="mt-4">
                  <TableWrap>
                    <Table>
                      <THead>
                        <TR>
                          <TH>Student</TH>
                          <TH>Status</TH>
                          <TH>Leave Applied</TH>
                          <TH>Start</TH>
                          <TH>End</TH>
                          <TH>Duration</TH>
                          <TH>Manual Edit</TH>
                        </TR>
                      </THead>
                      <TBody>
                        {filteredParticipants.map((p) => (
                          <TR key={p.userId}>
                            <TD>
                              <div className="font-medium text-[#202124]">
                                {p.name}
                              </div>
                              <div className="text-xs text-[#5f6368]">
                                {p.rollNo} · {p.year} · {p.department}
                              </div>
                            </TD>
                            <TD>
                              <Badge tone={statusTone(p.participationStatus)} dot>
                                {formatStatusLabel(p.participationStatus)}
                              </Badge>
                            </TD>
                            <TD className="text-xs">
                              {p.leave ? (
                                <Badge tone={statusTone(p.leave.status)}>
                                  {p.leave.status}
                                </Badge>
                              ) : (
                                <span className="text-[#5f6368]">—</span>
                              )}
                            </TD>
                            <TD className="text-xs text-[#5f6368]">
                              {p.startAt
                                ? new Date(p.startAt).toLocaleTimeString("en-IN", {
                                    hour: "2-digit",
                                    minute: "2-digit",
                                  })
                                : "—"}
                            </TD>
                            <TD className="text-xs text-[#5f6368]">
                              {p.endAt
                                ? new Date(p.endAt).toLocaleTimeString("en-IN", {
                                    hour: "2-digit",
                                    minute: "2-digit",
                                  })
                                : "—"}
                            </TD>
                            <TD className="font-medium text-[#202124]">
                              {p.durationMinutes > 0 ? p.durationLabel : "—"}
                            </TD>
                            <TD>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => {
                                  setEditRow(p);
                                  setEditStartTime(toIstTimeInput(p.startAt));
                                  setEditEndTime(toIstTimeInput(p.endAt));
                                  setEditNote("");
                                }}
                              >
                                Edit
                              </Button>
                            </TD>
                          </TR>
                        ))}
                      </TBody>
                    </Table>
                  </TableWrap>
                </div>
              </Card>
            </>
          )}
        </div>
      )}

      {/* QR Display Modal */}
      <Modal
        open={Boolean(qrModal)}
        onClose={closeQrModal}
        title={
          qrModal
            ? `Activity ${qrModal.kind === "START" ? "Start" : "End"} QR Code (20s)`
            : "Activity QR"
        }
      >
        {qrModal && (() => {
          const secsLeft = Math.max(
            0,
            Math.ceil((new Date(qrModal.expiresAt).getTime() - otpNowMs) / 1000)
          );
          const isExpired = secsLeft <= 0;
          return (
            <div className="flex flex-col items-center gap-4 py-2 text-center">
              <img
                src={qrModal.dataUrl}
                alt={`Activity ${qrModal.kind} QR`}
                className={`h-64 w-64 rounded-xl border border-[#dadce0] bg-white p-2 transition-opacity ${
                  isExpired ? "opacity-25 grayscale" : ""
                }`}
              />
              <div>
                <div className="text-xs text-[#5f6368]">6-Digit OTP</div>
                <div className="font-mono text-2xl font-bold tracking-widest text-[#1a73e8]">
                  {isExpired ? "EXPIRED" : qrModal.code}
                </div>
                <div className={`mt-1 text-xs font-medium ${isExpired ? "text-rose-600" : "text-amber-600"}`}>
                  {isExpired
                    ? "20-second window expired · Generate a new OTP"
                    : `Expires in ${secsLeft}s · Closing this card invalidates OTP`}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="primary"
                  onClick={async () => {
                    const res = await fetch(`/api/console/activities/${qrModal.activityId}/otp`, {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ kind: qrModal.kind, action: "GENERATE" }),
                    });
                    const json = await res.json();
                    if (res.ok) {
                      const payload = json.data ?? json;
                      await openQrForOtp(
                        qrModal.activityId,
                        qrModal.kind,
                        payload.otp.codeDisplay,
                        payload.otp.expiresAt
                      );
                    }
                  }}
                >
                  Generate New 20s OTP
                </Button>
                <Button size="sm" variant="secondary" onClick={closeQrModal}>
                  Close &amp; Invalidate
                </Button>
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* Manual Edit Modal */}
      <Modal
        open={Boolean(editRow)}
        onClose={() => setEditRow(null)}
        title="Manual Edit Activity Attendance"
      >
        {editRow && detail && (
          <div className="space-y-4 text-sm">
            <div>
              <div className="font-medium text-[#202124]">
                {editRow.name} ({editRow.rollNo})
              </div>
              <div className="text-xs text-[#5f6368]">
                {detail.activity.title} · {detail.activity.date}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Start Time (IST)">
                <Input
                  type="time"
                  value={editStartTime}
                  onChange={(e) => setEditStartTime(e.target.value)}
                />
              </Field>
              <Field label="End Time (IST)">
                <Input
                  type="time"
                  value={editEndTime}
                  onChange={(e) => setEditEndTime(e.target.value)}
                />
              </Field>
            </div>
            <Field label="Admin Note (optional)">
              <Input
                value={editNote}
                onChange={(e) => setEditNote(e.target.value)}
                placeholder="Reason for manual adjustment..."
              />
            </Field>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setEditRow(null)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                loading={editSaving}
                onClick={handleManualSave}
              >
                Save Attendance
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Manage Participants Modal */}
      <Modal
        open={manageOpen}
        onClose={() => !manageSaving && setManageOpen(false)}
        title="Add / Edit Activity Participants"
        size="lg"
      >
        <div className="space-y-4 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-medium text-[#202124]">{manageActivityTitle}</div>
              <div className="text-xs text-[#5f6368]">
                {manageDraftIds.length} selected
                {manageLockedIds.length > 0
                  ? ` · ${manageLockedIds.length} with attendance (locked)`
                  : ""}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="secondary"
                disabled={manageLoading || manageFilteredStudents.length === 0}
                onClick={() => {
                  const next = new Set(manageDraftIds);
                  for (const s of manageFilteredStudents) next.add(s.id);
                  setManageDraftIds(Array.from(next));
                }}
              >
                Select Filtered ({manageFilteredStudents.length})
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={manageLoading || manageFilteredStudents.length === 0}
                onClick={() => {
                  const filteredSet = new Set(manageFilteredStudents.map((s) => s.id));
                  const lockedSet = new Set(manageLockedIds);
                  setManageDraftIds((prev) =>
                    prev.filter((id) => !filteredSet.has(id) || lockedSet.has(id))
                  );
                }}
              >
                Deselect Filtered
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
            <Input
              className="lg:col-span-2"
              placeholder="Search name, roll no, dept..."
              value={manageSearch}
              onChange={(e) => setManageSearch(e.target.value)}
            />
            <Select
              value={manageYear}
              onChange={(e) => setManageYear(e.target.value)}
              aria-label="Filter students by year"
            >
              <option value="ALL">All Years</option>
              {years.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </Select>
            <Select
              value={manageDept}
              onChange={(e) => setManageDept(e.target.value)}
              aria-label="Filter students by department"
            >
              <option value="ALL">All Departments</option>
              {departments.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </Select>
            <Select
              value={manageScholar}
              onChange={(e) => setManageScholar(e.target.value)}
              aria-label="Filter students by scholar mode"
            >
              <option value="ALL">All Scholar Modes</option>
              <option value="DAY SCHOLAR">Day Scholar</option>
              <option value="HOSTELLER">Hosteller</option>
            </Select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-[#5f6368]">Gender:</span>
            {["ALL", "Male", "Female", "Other"].map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setManageGender(g)}
                className={`rounded-full border px-3 py-1 text-xs font-medium ${
                  manageGender === g
                    ? "border-[#1a73e8] bg-[#e8f0fe] text-[#1a73e8]"
                    : "border-[#dadce0] bg-white text-[#5f6368]"
                }`}
              >
                {g === "ALL" ? "All" : g}
              </button>
            ))}
          </div>

          {manageLoading ? (
            <div className="py-10 text-center text-xs text-[#5f6368]">
              Loading current participants...
            </div>
          ) : (
            <div className="max-h-72 overflow-y-auto divide-y divide-[#f1f3f4] rounded-xl border border-[#dadce0]">
              {manageFilteredStudents.length === 0 ? (
                <div className="p-6 text-center text-xs text-[#5f6368]">
                  No students match those filters.
                </div>
              ) : (
                manageFilteredStudents.map((s) => {
                  const checked = manageDraftIds.includes(s.id);
                  const isLocked = manageLockedIds.includes(s.id);
                  return (
                    <label
                      key={s.id}
                      className={`flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs ${
                        isLocked
                          ? "bg-[#f8f9fa] cursor-not-allowed opacity-85"
                          : "hover:bg-[#f8f9fa] cursor-pointer"
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={isLocked}
                          onChange={() => {
                            if (isLocked) return;
                            setManageDraftIds((prev) =>
                              prev.includes(s.id)
                                ? prev.filter((id) => id !== s.id)
                                : [...prev, s.id]
                            );
                          }}
                          className="h-4 w-4 rounded border-[#dadce0] text-[#1a73e8]"
                        />
                        <div className="min-w-0">
                          <div className="truncate font-medium text-[#202124]">
                            {s.name}{" "}
                            <span className="font-mono text-[#5f6368]">({s.rollNo})</span>
                          </div>
                          <div className="truncate text-[11px] text-[#5f6368]">
                            {s.department} · {s.year}
                            {s.scholarMode ? ` · ${s.scholarMode}` : ""}
                            {s.gender ? ` · ${s.gender}` : ""}
                          </div>
                        </div>
                      </div>
                      {isLocked ? (
                        <Badge tone="green">Attended</Badge>
                      ) : checked ? (
                        <Badge tone="blue">Assigned</Badge>
                      ) : null}
                    </label>
                  );
                })
              )}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="secondary"
              disabled={manageSaving}
              onClick={() => setManageOpen(false)}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={manageSaving}
              disabled={manageLoading}
              onClick={handleSaveParticipants}
            >
              Save Participants ({manageDraftIds.length})
            </Button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => !deleteBusy && setDeleteTarget(null)}
        onConfirm={executeDeleteActivity}
        loading={deleteBusy}
        destructive
        title="Delete Activity?"
        message={
          deleteTarget
            ? `Permanently delete "${deleteTarget.title}" along with its participant assignments, OTPs, and attendance records? This cannot be undone.`
            : ""
        }
        confirmLabel="Delete Activity"
      />
    </div>
  );
}
