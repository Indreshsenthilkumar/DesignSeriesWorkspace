"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Field, Input, Select, Textarea } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { StatGrid, StatTile } from "@/components/ui/StatTile";
import { Table, TBody, TD, TH, THead, TR, TableWrap } from "@/components/ui/Table";
import { useToast } from "@/components/ui/Toast";
import {
  ACTIVITY_MODES,
  ACTIVITY_TYPE_LABELS,
  ACTIVITY_TYPES,
  type ActivityType,
} from "@/lib/activities";

type Overview = {
  totalActivities: number;
  scheduledActivities: number;
  activeActivities: number;
  completedActivities: number;
  cancelledActivities: number;
  totalAssignedStudents: number;
  completedParticipation: number;
  inProgress: number;
  notStarted: number;
  approvedLeave: number;
  missedAttendance: number;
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
  rewardDeductionEnabled: boolean;
  rewardDeductionPoints: number;
  assignedCount: number;
  completedCount: number;
  inProgressCount: number;
  notStartedCount: number;
  approvedLeaveCount: number;
  pendingLeaveCount: number;
  missedCount: number;
  activeOtps: Array<{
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
};

type ParticipantRow = {
  userId: string;
  name: string;
  rollNo: string;
  email: string;
  year: string;
  department: string;
  domain: string;
  participationStatus: string;
  startAt: string | null;
  endAt: string | null;
  durationMinutes: number;
  durationLabel: string;
  isLateStart: boolean;
  leave: {
    id: string;
    status: string;
    reason: string;
    reviewNote: string;
  } | null;
  rewardTransaction: {
    id: string;
    pointsDelta: number;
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
      createdAt: string;
    }>;
    rewardTransactions: Array<{
      id: string;
      userId: string;
      pointsDelta: number;
      status: string;
      reason: string;
      user: { id: string; name: string; rollNo: string };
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
    cancelled: number;
  };
  participants: ParticipantRow[];
};

type LeaveRow = {
  id: string;
  activityId: string;
  reason: string;
  status: string;
  reviewNote: string;
  createdAt: string;
  activity: {
    id: string;
    title: string;
    activityType: string;
    date: string;
    startTime: string;
    endTime: string;
  };
  user: {
    id: string;
    name: string;
    rollNo: string;
    year: string;
    department: string;
  };
  reviewedBy: { id: string; name: string } | null;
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

export function AdminActivitiesConsole() {
  const { push } = useToast();
  const [subTab, setSubTab] = useState<
    "overview" | "create" | "detail" | "leaves" | "reports"
  >("overview");
  const [loading, setLoading] = useState(true);
  const [migrationPending, setMigrationPending] = useState(false);

  const [overview, setOverview] = useState<Overview>({
    totalActivities: 0,
    scheduledActivities: 0,
    activeActivities: 0,
    completedActivities: 0,
    cancelledActivities: 0,
    totalAssignedStudents: 0,
    completedParticipation: 0,
    inProgress: 0,
    notStarted: 0,
    approvedLeave: 0,
    missedAttendance: 0,
  });
  const [activities, setActivities] = useState<ActivitySummaryRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [students, setStudents] = useState<StudentOption[]>([]);
  const [years, setYears] = useState<string[]>([]);
  const [departments, setDepartments] = useState<string[]>([]);

  // Filters
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [dateFilter, setDateFilter] = useState("");

  // Detail state
  const [selectedActivityId, setSelectedActivityId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ActivityDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [participantSearch, setParticipantSearch] = useState("");
  const [participantStatusFilter, setParticipantStatusFilter] = useState("");

  // Leaves state
  const [leaves, setLeaves] = useState<LeaveRow[]>([]);
  const [leaveStatusFilter, setLeaveStatusFilter] = useState("PENDING");
  const [reviewTarget, setReviewTarget] = useState<LeaveRow | null>(null);
  const [reviewNote, setReviewNote] = useState("");
  const [reviewSubmitting, setReviewSubmitting] = useState(false);

  // Create/Edit form state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [activityType, setActivityType] = useState<ActivityType>("EXTRA_CLASS");
  const [date, setDate] = useState(getTodayDateString());
  const [startTime, setStartTime] = useState("17:00");
  const [endTime, setEndTime] = useState("19:00");
  const [mode, setMode] = useState<"OFFLINE" | "ONLINE" | "HYBRID">("OFFLINE");
  const [location, setLocation] = useState("");
  const [targetType, setTargetType] = useState<"ALL" | "YEAR" | "DEPARTMENT" | "CUSTOM">("YEAR");
  const [selectedYears, setSelectedYears] = useState<string[]>([]);
  const [selectedDepts, setSelectedDepts] = useState<string[]>([]);
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [studentSearch, setStudentSearch] = useState("");
  const [startOtpGraceMinutes, setStartOtpGraceMinutes] = useState(15);
  const [endOtpGraceMinutes, setEndOtpGraceMinutes] = useState(15);
  const [requireBothOtps, setRequireBothOtps] = useState(true);
  const [allowLateStart, setAllowLateStart] = useState(false);
  const [rewardDeductionEnabled, setRewardDeductionEnabled] = useState(false);
  const [rewardDeductionPoints, setRewardDeductionPoints] = useState(10);
  const [confirmCreateOpen, setConfirmCreateOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // OTP generation validity
  const [otpValidity, setOtpValidity] = useState(60);

  const loadActivities = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: "15",
      });
      if (search.trim()) params.set("search", search.trim());
      if (typeFilter) params.set("type", typeFilter);
      if (statusFilter) params.set("status", statusFilter);
      if (dateFilter) params.set("date", dateFilter);

      const res = await fetch(`/api/console/activities?${params.toString()}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed to load activities");
      const payload = json.data ?? json;
      setMigrationPending(Boolean(payload.migrationPending));
      if (payload.overview) setOverview(payload.overview);
      setActivities(payload.activities ?? []);
      setTotal(payload.total ?? 0);
      setStudents(payload.students ?? []);
      setYears(payload.years ?? []);
      setDepartments(payload.departments ?? []);
    } catch (err) {
      push({
        kind: "error",
        title: "Error loading activities",
        description: err instanceof Error ? err.message : "Unknown error",
      });
    } finally {
      setLoading(false);
    }
  }, [page, search, typeFilter, statusFilter, dateFilter, push]);

  const loadDetail = useCallback(
    async (activityId: string) => {
      setDetailLoading(true);
      try {
        const res = await fetch(`/api/console/activities/${activityId}`);
        const json = await res.json();
        if (!res.ok) throw new Error(json.error ?? "Failed to load activity detail");
        setDetail(json.data ?? json);
      } catch (err) {
        push({
          kind: "error",
          title: "Failed to load activity",
          description: err instanceof Error ? err.message : "Unknown error",
        });
      } finally {
        setDetailLoading(false);
      }
    },
    [push]
  );

  const loadLeaves = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (leaveStatusFilter) params.set("status", leaveStatusFilter);
      const res = await fetch(`/api/console/activities/leaves?${params.toString()}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed to load leaves");
      const payload = json.data ?? json;
      setLeaves(payload.leaves ?? []);
    } catch (err) {
      push({
        kind: "error",
        title: "Error loading leaves",
        description: err instanceof Error ? err.message : "Unknown error",
      });
    }
  }, [leaveStatusFilter, push]);

  useEffect(() => {
    loadActivities();
  }, [loadActivities]);

  useEffect(() => {
    if (subTab === "leaves") {
      loadLeaves();
    }
  }, [subTab, loadLeaves]);

  const resolvedPreviewStudents = useMemo(() => {
    const set = new Set<string>();
    if (targetType === "ALL") {
      students.forEach((s) => set.add(s.id));
    } else if (targetType === "YEAR") {
      const ySet = new Set(selectedYears);
      students.forEach((s) => {
        if (ySet.has(s.year)) set.add(s.id);
      });
    } else if (targetType === "DEPARTMENT") {
      const dSet = new Set(selectedDepts);
      students.forEach((s) => {
        if (dSet.has(s.department)) set.add(s.id);
      });
    }
    selectedUserIds.forEach((id) => set.add(id));
    return set.size;
  }, [targetType, selectedYears, selectedDepts, selectedUserIds, students]);

  const filteredStudentPicker = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    if (!q) return students.slice(0, 60);
    return students
      .filter(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          s.rollNo.toLowerCase().includes(q) ||
          s.department.toLowerCase().includes(q)
      )
      .slice(0, 60);
  }, [students, studentSearch]);

  const resetForm = () => {
    setEditingId(null);
    setTitle("");
    setDescription("");
    setActivityType("EXTRA_CLASS");
    setDate(getTodayDateString());
    setStartTime("17:00");
    setEndTime("19:00");
    setMode("OFFLINE");
    setLocation("");
    setTargetType("YEAR");
    setSelectedYears([]);
    setSelectedDepts([]);
    setSelectedUserIds([]);
    setStartOtpGraceMinutes(15);
    setEndOtpGraceMinutes(15);
    setRequireBothOtps(true);
    setAllowLateStart(false);
    setRewardDeductionEnabled(false);
    setRewardDeductionPoints(10);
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
    setRequireBothOtps(act.requireBothOtps);
    setAllowLateStart(act.allowLateStart);
    setRewardDeductionEnabled(act.rewardDeductionEnabled);
    setRewardDeductionPoints(act.rewardDeductionPoints);
    setSubTab("create");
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
            startTime,
            endTime,
            mode,
            location,
            startOtpGraceMinutes,
            endOtpGraceMinutes,
            requireBothOtps,
            allowLateStart,
            rewardDeductionEnabled,
            rewardDeductionPoints,
          }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error ?? "Failed to update activity");
        push({ kind: "success", title: "Activity updated" });
        setConfirmCreateOpen(false);
        resetForm();
        await loadActivities();
        setSubTab("overview");
      } else {
        const res = await fetch("/api/console/activities", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title,
            description,
            activityType,
            date,
            startTime,
            endTime,
            mode,
            location,
            targetType,
            targetYears: selectedYears,
            targetDepartments: selectedDepts,
            userIds: selectedUserIds,
            status: "SCHEDULED",
            startOtpGraceMinutes,
            endOtpGraceMinutes,
            requireBothOtps,
            allowLateStart,
            rewardDeductionEnabled,
            rewardDeductionPoints,
          }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error ?? "Failed to create activity");
        const payload = json.data ?? json;
        push({
          kind: "success",
          title: "Activity created",
          description: `Assigned to ${payload.assignedCount} student(s).`,
        });
        setConfirmCreateOpen(false);
        resetForm();
        await loadActivities();
        setSelectedActivityId(payload.activity.id);
        await loadDetail(payload.activity.id);
        setSubTab("detail");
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
        body: JSON.stringify({ kind, action, validityMinutes: otpValidity }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "OTP action failed");
      const payload = json.data ?? json;
      push({
        kind: "success",
        title:
          action === "GENERATE"
            ? `${kind} OTP generated: ${payload.otp.codeDisplay}`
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

  const handleCancelActivity = async (activityId: string) => {
    try {
      const res = await fetch(`/api/console/activities/${activityId}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: "Cancelled from Admin Console" }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed to cancel activity");
      push({ kind: "success", title: "Activity cancelled" });
      await loadActivities();
      if (selectedActivityId === activityId) {
        await loadDetail(activityId);
      }
    } catch (err) {
      push({
        kind: "error",
        title: "Cancel failed",
        description: err instanceof Error ? err.message : "Unknown error",
      });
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

  const handleRunDeductions = async (activityId: string) => {
    try {
      const res = await fetch(`/api/console/activities/${activityId}/rewards`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "RUN_DEDUCTIONS" }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed to run deductions");
      const payload = json.data ?? json;
      push({
        kind: "success",
        title: "Activity deductions evaluated",
        description: `${payload.appliedCount} student(s) deducted.`,
      });
      await loadDetail(activityId);
    } catch (err) {
      push({
        kind: "error",
        title: "Deduction failed",
        description: err instanceof Error ? err.message : "Unknown error",
      });
    }
  };

  const handleWaiveDeduction = async (activityId: string, transactionId: string) => {
    try {
      const res = await fetch(`/api/console/activities/${activityId}/rewards`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "WAIVE",
          transactionId,
          reason: "Waived by admin",
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed to waive deduction");
      push({ kind: "success", title: "Deduction waived" });
      await loadDetail(activityId);
    } catch (err) {
      push({
        kind: "error",
        title: "Waive failed",
        description: err instanceof Error ? err.message : "Unknown error",
      });
    }
  };

  const handleReviewLeave = async (status: "APPROVED" | "REJECTED") => {
    if (!reviewTarget) return;
    setReviewSubmitting(true);
    try {
      const res = await fetch("/api/console/activities/leaves", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          leaveId: reviewTarget.id,
          status,
          reviewNote,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed to review leave");
      push({ kind: "success", title: `Leave ${status.toLowerCase()}` });
      setReviewTarget(null);
      setReviewNote("");
      await loadLeaves();
      await loadActivities();
    } catch (err) {
      push({
        kind: "error",
        title: "Review failed",
        description: err instanceof Error ? err.message : "Unknown error",
      });
    } finally {
      setReviewSubmitting(false);
    }
  };

  const exportParticipantsCsv = (actDetail: ActivityDetail) => {
    const header = [
      "Roll Number",
      "Name",
      "Year",
      "Department",
      "Status",
      "Start Time",
      "End Time",
      "Duration",
      "Leave Status",
    ];
    const rows = actDetail.participants.map((p) => [
      p.rollNo,
      p.name,
      p.year,
      p.department,
      p.participationStatus,
      p.startAt ? new Date(p.startAt).toLocaleString("en-IN") : "",
      p.endAt ? new Date(p.endAt).toLocaleString("en-IN") : "",
      p.durationLabel,
      p.leave?.status ?? "",
    ]);
    const csv = [header, ...rows]
      .map((r) => r.map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `activity-${actDetail.activity.date}-${actDetail.activity.id}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const filteredParticipants = useMemo(() => {
    if (!detail) return [];
    const q = participantSearch.trim().toLowerCase();
    return detail.participants.filter((p) => {
      if (participantStatusFilter && p.participationStatus !== participantStatusFilter) {
        return false;
      }
      if (q) {
        const hay = `${p.name} ${p.rollNo} ${p.department}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [detail, participantSearch, participantStatusFilter]);

  if (migrationPending) {
    return (
      <Card>
        <EmptyState
          title="Activity Attendance Migration Pending"
          description="The Activity Attendance tables have not been migrated to this database yet. Approve and apply the Activity Attendance migration to enable this module."
        />
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#dadce0] pb-3">
        <div className="flex flex-wrap gap-2">
          {(
            [
              ["overview", "Overview & Activities"],
              ["create", editingId ? "Edit Activity" : "Create Activity"],
              ...(selectedActivityId ? [["detail", "Activity Detail"]] : []),
              ["leaves", "Activity Leaves"],
              ["reports", "Reports"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                if (key === "create" && !editingId) resetForm();
                setSubTab(key as typeof subTab);
              }}
              className={`rounded-full px-4 py-1.5 text-sm font-medium transition-colors ${
                subTab === key
                  ? "bg-[#e8f0fe] text-[#1a73e8]"
                  : "bg-white text-[#5f6368] border border-[#dadce0] hover:bg-[#f8f9fa]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <Button
          variant="primary"
          size="sm"
          onClick={() => {
            resetForm();
            setSubTab("create");
          }}
        >
          + New Activity
        </Button>
      </div>

      {subTab === "overview" && (
        <div className="space-y-5">
          <StatGrid>
            <StatTile label="Total Activities" value={overview.totalActivities} tone="blue" />
            <StatTile label="Active" value={overview.activeActivities} tone="blue" />
            <StatTile label="Scheduled" value={overview.scheduledActivities} tone="amber" />
            <StatTile label="Completed" value={overview.completedActivities} tone="green" />
            <StatTile label="Assigned Students" value={overview.totalAssignedStudents} tone="slate" />
            <StatTile label="Completed Participation" value={overview.completedParticipation} tone="green" />
            <StatTile label="Approved Leaves" value={overview.approvedLeave} tone="amber" />
            <StatTile label="Missed" value={overview.missedAttendance} tone="red" />
          </StatGrid>

          <Card>
            <CardHeader
              title="All Activities"
              subtitle="Independent schedule, OTP, participation, and leave records."
            />
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Input
                placeholder="Search title or location..."
                value={search}
                onChange={(e) => {
                  setPage(1);
                  setSearch(e.target.value);
                }}
              />
              <Select
                value={typeFilter}
                onChange={(e) => {
                  setPage(1);
                  setTypeFilter(e.target.value);
                }}
              >
                <option value="">All Activity Types</option>
                {ACTIVITY_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {ACTIVITY_TYPE_LABELS[t]}
                  </option>
                ))}
              </Select>
              <Select
                value={statusFilter}
                onChange={(e) => {
                  setPage(1);
                  setStatusFilter(e.target.value);
                }}
              >
                <option value="">All Statuses</option>
                <option value="SCHEDULED">Scheduled</option>
                <option value="ACTIVE">Active</option>
                <option value="COMPLETED">Completed</option>
                <option value="CANCELLED">Cancelled</option>
                <option value="DRAFT">Draft</option>
              </Select>
              <Input
                type="date"
                value={dateFilter}
                onChange={(e) => {
                  setPage(1);
                  setDateFilter(e.target.value);
                }}
              />
            </div>

            {loading ? (
              <div className="py-10 text-center text-sm text-[#5f6368]">
                Loading activities...
              </div>
            ) : activities.length === 0 ? (
              <div className="py-6">
                <EmptyState
                  title="No activities found"
                  description="Create an evening class, special class, workshop, or training session to start tracking independent activity attendance."
                />
              </div>
            ) : (
              <>
                <div className="mt-4 hidden md:block">
                  <TableWrap>
                    <Table>
                      <THead>
                        <TR>
                          <TH>Activity</TH>
                          <TH>Type</TH>
                          <TH>Schedule (IST)</TH>
                          <TH>Assigned</TH>
                          <TH>Completed / In Progress</TH>
                          <TH>Status</TH>
                          <TH>Actions</TH>
                        </TR>
                      </THead>
                      <TBody>
                        {activities.map((act) => (
                          <TR key={act.id}>
                            <TD>
                              <div className="font-medium text-[#202124]">
                                {act.title}
                              </div>
                              <div className="text-xs text-[#5f6368]">
                                {act.mode} {act.location ? `· ${act.location}` : ""}
                              </div>
                            </TD>
                            <TD className="text-xs text-[#5f6368]">
                              {ACTIVITY_TYPE_LABELS[act.activityType as ActivityType] ??
                                act.activityType}
                            </TD>
                            <TD className="text-xs text-[#202124]">
                              <div>{act.date}</div>
                              <div className="text-[#5f6368]">
                                {act.startTime} – {act.endTime}
                              </div>
                            </TD>
                            <TD>{act.assignedCount}</TD>
                            <TD className="text-xs">
                              <span className="font-medium text-[#137333]">
                                {act.completedCount} done
                              </span>
                              {" · "}
                              <span className="text-[#1a73e8]">
                                {act.inProgressCount} live
                              </span>
                            </TD>
                            <TD>
                              <Badge tone={statusTone(act.status)} dot>
                                {formatStatusLabel(act.status)}
                              </Badge>
                            </TD>
                            <TD>
                              <div className="flex items-center gap-2">
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  onClick={() => {
                                    setSelectedActivityId(act.id);
                                    loadDetail(act.id);
                                    setSubTab("detail");
                                  }}
                                >
                                  Manage
                                </Button>
                                {act.status !== "CANCELLED" && (
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => openEditForm(act)}
                                  >
                                    Edit
                                  </Button>
                                )}
                              </div>
                            </TD>
                          </TR>
                        ))}
                      </TBody>
                    </Table>
                  </TableWrap>
                </div>

                {/* Mobile Cards */}
                <div className="mt-4 space-y-3 md:hidden">
                  {activities.map((act) => (
                    <div
                      key={act.id}
                      className="rounded-xl border border-[#dadce0] bg-white p-4 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-medium text-[#202124]">
                            {act.title}
                          </div>
                          <div className="text-xs text-[#5f6368]">
                            {ACTIVITY_TYPE_LABELS[act.activityType as ActivityType] ??
                              act.activityType}{" "}
                            · {act.date} · {act.startTime}–{act.endTime}
                          </div>
                        </div>
                        <Badge tone={statusTone(act.status)} dot>
                          {formatStatusLabel(act.status)}
                        </Badge>
                      </div>
                      <div className="text-xs text-[#5f6368]">
                        Assigned: {act.assignedCount} · Done: {act.completedCount} · Live:{" "}
                        {act.inProgressCount}
                      </div>
                      <div className="flex gap-2 pt-1">
                        <Button
                          size="sm"
                          variant="secondary"
                          block
                          onClick={() => {
                            setSelectedActivityId(act.id);
                            loadDetail(act.id);
                            setSubTab("detail");
                          }}
                        >
                          Manage & OTPs
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>

                {total > 15 && (
                  <div className="mt-4 flex items-center justify-between text-xs text-[#5f6368]">
                    <span>
                      Showing page {page} of {Math.ceil(total / 15)} ({total} total)
                    </span>
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={page <= 1}
                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                      >
                        Previous
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={page >= Math.ceil(total / 15)}
                        onClick={() => setPage((p) => p + 1)}
                      >
                        Next
                      </Button>
                    </div>
                  </div>
                )}
              </>
            )}
          </Card>
        </div>
      )}

      {subTab === "create" && (
        <Card>
          <CardHeader
            title={editingId ? "Edit Activity" : "Create Independent Activity"}
            subtitle="Configure schedule, OTP rules, optional missed-attendance deductions, and student assignments."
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
            <Field label="Date (IST)" required>
              <Input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Start Time" required>
                <Input
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                />
              </Field>
              <Field label="End Time" required>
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
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Instructions, prerequisites, or agenda..."
                />
              </Field>
            </div>

            <Field label="Start OTP Grace (minutes)">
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
            <Field label="End OTP Grace (minutes)">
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

            <div className="md:col-span-2 flex flex-wrap gap-6 rounded-xl border border-[#dadce0] bg-[#f8f9fa] p-4 text-sm">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={requireBothOtps}
                  onChange={(e) => setRequireBothOtps(e.target.checked)}
                />
                Require both Start & End OTPs
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={allowLateStart}
                  onChange={(e) => setAllowLateStart(e.target.checked)}
                />
                Allow late start after grace window
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={rewardDeductionEnabled}
                  onChange={(e) => setRewardDeductionEnabled(e.target.checked)}
                />
                Deduct Reward Points if missed
              </label>
              {rewardDeductionEnabled && (
                <div className="flex items-center gap-2">
                  <span>Points:</span>
                  <Input
                    type="number"
                    min={1}
                    max={500}
                    className="w-24"
                    value={rewardDeductionPoints}
                    onChange={(e) =>
                      setRewardDeductionPoints(Number(e.target.value) || 0)
                    }
                  />
                </div>
              )}
            </div>

            {!editingId && (
              <div className="md:col-span-2 space-y-4 rounded-xl border border-[#dadce0] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-medium text-[#202124]">
                      Assign Students
                    </h4>
                    <p className="text-xs text-[#5f6368]">
                      Preview: {resolvedPreviewStudents} unique active student(s) selected
                    </p>
                  </div>
                  <Select
                    className="w-52"
                    value={targetType}
                    onChange={(e) =>
                      setTargetType(
                        e.target.value as "ALL" | "YEAR" | "DEPARTMENT" | "CUSTOM"
                      )
                    }
                  >
                    <option value="ALL">All Active Students</option>
                    <option value="YEAR">Specific Years / Batches</option>
                    <option value="DEPARTMENT">Specific Departments</option>
                    <option value="CUSTOM">Specific Individual Students</option>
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

                {targetType === "CUSTOM" && (
                  <div className="space-y-2">
                    <Input
                      placeholder="Search student by name, roll number, or department..."
                      value={studentSearch}
                      onChange={(e) => setStudentSearch(e.target.value)}
                    />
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

          <div className="mt-6 flex flex-wrap justify-end gap-2">
            <Button
              variant="secondary"
              onClick={() => {
                resetForm();
                setSubTab("overview");
              }}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={!title.trim() || (!editingId && resolvedPreviewStudents === 0)}
              onClick={() => setConfirmCreateOpen(true)}
            >
              {editingId ? "Save Changes" : "Review & Create Activity"}
            </Button>
          </div>
        </Card>
      )}

      {subTab === "detail" && selectedActivityId && (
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
                    {detail.activity.description && (
                      <p className="mt-2 text-sm text-[#3c4043]">
                        {detail.activity.description}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => exportParticipantsCsv(detail)}
                    >
                      Export CSV
                    </Button>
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
                    {detail.activity.status !== "CANCELLED" && (
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={() => handleCancelActivity(detail.activity.id)}
                      >
                        Cancel Activity
                      </Button>
                    )}
                  </div>
                </div>
              </Card>

              <StatGrid>
                <StatTile label="Assigned" value={detail.summary.assigned} tone="slate" />
                <StatTile label="Completed" value={detail.summary.completed} tone="green" />
                <StatTile label="In Progress" value={detail.summary.inProgress} tone="blue" />
                <StatTile label="Not Started" value={detail.summary.notStarted} tone="amber" />
                <StatTile label="Approved Leave" value={detail.summary.approvedLeave} tone="amber" />
                <StatTile label="Missed" value={detail.summary.missed} tone="red" />
              </StatGrid>

              {/* Independent OTP Management */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {(["START", "END"] as const).map((kind) => {
                  const activeOtp = detail.activity.otps.find(
                    (o) => o.kind === kind && o.isActive && new Date(o.expiresAt) > new Date()
                  );
                  return (
                    <Card key={kind}>
                      <CardHeader
                        title={`${kind === "START" ? "Start" : "End"} Activity OTP`}
                        subtitle={`Separate 6-digit OTP solely for ${kind.toLowerCase()}ing this activity.`}
                      />
                      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#dadce0] bg-[#f8f9fa] p-4">
                        <div>
                          <div className="text-xs text-[#5f6368]">Active Code</div>
                          <div className="mt-1 font-mono text-2xl font-bold tracking-widest text-[#1a73e8]">
                            {activeOtp ? activeOtp.codeDisplay : "------"}
                          </div>
                          <div className="mt-1 text-xs text-[#5f6368]">
                            {activeOtp
                              ? `Expires ${new Date(activeOtp.expiresAt).toLocaleTimeString("en-IN", {
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })}`
                              : "No active OTP"}
                          </div>
                        </div>
                        <div className="flex flex-col gap-2">
                          <div className="flex items-center gap-2">
                            <Select
                              className="w-28"
                              value={String(otpValidity)}
                              onChange={(e) => setOtpValidity(Number(e.target.value))}
                            >
                              <option value="15">15 min</option>
                              <option value="30">30 min</option>
                              <option value="60">60 min</option>
                              <option value="120">2 hrs</option>
                            </Select>
                            <Button
                              size="sm"
                              variant="primary"
                              disabled={detail.activity.status === "CANCELLED"}
                              onClick={() =>
                                handleOtpAction(detail.activity.id, kind, "GENERATE")
                              }
                            >
                              {activeOtp ? "Regenerate" : "Generate"}
                            </Button>
                          </div>
                          {activeOtp && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() =>
                                handleOtpAction(detail.activity.id, kind, "EXPIRE")
                              }
                            >
                              Expire Now
                            </Button>
                          )}
                        </div>
                      </div>
                    </Card>
                  );
                })}
              </div>

              {/* Activity Reward Deductions */}
              {detail.activity.rewardDeductionEnabled && (
                <Card>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="text-base font-medium text-[#202124]">
                        Activity Reward Points ({detail.activity.rewardDeductionPoints} pts deduction for missed)
                      </h4>
                      <p className="text-xs text-[#5f6368]">
                        Approved leaves are automatically exempted. Deductions are idempotent and tracked separately from Regular Attendance.
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => handleRunDeductions(detail.activity.id)}
                    >
                      Evaluate Missed Deductions
                    </Button>
                  </div>
                  {detail.activity.rewardTransactions.length > 0 && (
                    <div className="mt-4">
                      <TableWrap>
                        <Table>
                          <THead>
                            <TR>
                              <TH>Student</TH>
                              <TH>Points</TH>
                              <TH>Status</TH>
                              <TH>Action</TH>
                            </TR>
                          </THead>
                          <TBody>
                            {detail.activity.rewardTransactions.map((txn) => (
                              <TR key={txn.id}>
                                <TD>
                                  {txn.user.name} ({txn.user.rollNo})
                                </TD>
                                <TD className="font-medium text-[#c5221f]">
                                  {txn.pointsDelta}
                                </TD>
                                <TD>
                                  <Badge
                                    tone={txn.status === "WAIVED" ? "green" : "red"}
                                  >
                                    {txn.status}
                                  </Badge>
                                </TD>
                                <TD>
                                  {txn.status === "APPLIED" && (
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      onClick={() =>
                                        handleWaiveDeduction(detail.activity.id, txn.id)
                                      }
                                    >
                                      Waive
                                    </Button>
                                  )}
                                </TD>
                              </TR>
                            ))}
                          </TBody>
                        </Table>
                      </TableWrap>
                    </div>
                  )}
                </Card>
              )}

              {/* Participants Table */}
              <Card>
                <CardHeader
                  title="Participants"
                  subtitle="Real-time start/end timestamps and actual duration (End - Start)."
                />
                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Input
                    placeholder="Search student or roll number..."
                    value={participantSearch}
                    onChange={(e) => setParticipantSearch(e.target.value)}
                  />
                  <Select
                    value={participantStatusFilter}
                    onChange={(e) => setParticipantStatusFilter(e.target.value)}
                  >
                    <option value="">All Participation Statuses</option>
                    <option value="COMPLETED">Completed</option>
                    <option value="IN_PROGRESS">In Progress</option>
                    <option value="NOT_STARTED">Not Started</option>
                    <option value="APPROVED_LEAVE">Approved Leave</option>
                    <option value="PENDING_LEAVE">Pending Leave</option>
                    <option value="MISSED">Missed</option>
                  </Select>
                </div>
                <div className="mt-4">
                  <TableWrap>
                    <Table>
                      <THead>
                        <TR>
                          <TH>Student</TH>
                          <TH>Year / Dept</TH>
                          <TH>Status</TH>
                          <TH>Start</TH>
                          <TH>End</TH>
                          <TH>Duration</TH>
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
                                {p.rollNo}
                              </div>
                            </TD>
                            <TD className="text-xs text-[#5f6368]">
                              {p.year} · {p.department}
                            </TD>
                            <TD>
                              <Badge tone={statusTone(p.participationStatus)} dot>
                                {formatStatusLabel(p.participationStatus)}
                              </Badge>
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

      {subTab === "leaves" && (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <CardHeader
              title="Activity Leave Requests (Evening Class Leave)"
              subtitle="Separate from regular daily attendance leaves."
            />
            <Select
              className="w-44"
              value={leaveStatusFilter}
              onChange={(e) => setLeaveStatusFilter(e.target.value)}
            >
              <option value="">All Statuses</option>
              <option value="PENDING">Pending</option>
              <option value="APPROVED">Approved</option>
              <option value="REJECTED">Rejected</option>
            </Select>
          </div>
          <div className="mt-4">
            {leaves.length === 0 ? (
              <EmptyState
                title="No leave requests"
                description="No Evening Class Leave requests match the selected filter."
              />
            ) : (
              <TableWrap>
                <Table>
                  <THead>
                    <TR>
                      <TH>Student</TH>
                      <TH>Activity</TH>
                      <TH>Reason</TH>
                      <TH>Status</TH>
                      <TH>Action</TH>
                    </TR>
                  </THead>
                  <TBody>
                    {leaves.map((l) => (
                      <TR key={l.id}>
                        <TD>
                          <div className="font-medium text-[#202124]">
                            {l.user.name}
                          </div>
                          <div className="text-xs text-[#5f6368]">
                            {l.user.rollNo} · {l.user.year}
                          </div>
                        </TD>
                        <TD>
                          <div className="font-medium text-[#202124]">
                            {l.activity.title}
                          </div>
                          <div className="text-xs text-[#5f6368]">
                            {l.activity.date} · {l.activity.startTime}–
                            {l.activity.endTime}
                          </div>
                        </TD>
                        <TD className="max-w-xs text-xs text-[#3c4043]">
                          {l.reason}
                        </TD>
                        <TD>
                          <Badge tone={statusTone(l.status)} dot>
                            {formatStatusLabel(l.status)}
                          </Badge>
                        </TD>
                        <TD>
                          {l.status === "PENDING" ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => {
                                setReviewTarget(l);
                                setReviewNote("");
                              }}
                            >
                              Review
                            </Button>
                          ) : (
                            <span className="text-xs text-[#5f6368]">
                              {l.reviewNote || "Reviewed"}
                            </span>
                          )}
                        </TD>
                      </TR>
                    ))}
                  </TBody>
                </Table>
              </TableWrap>
            )}
          </div>
        </Card>
      )}

      {subTab === "reports" && (
        <Card>
          <CardHeader
            title="Activity Attendance Reports"
            subtitle="Summary of completion rates, leaves, and missed attendance across all independent activities."
          />
          <div className="mt-4">
            <TableWrap>
              <Table>
                <THead>
                  <TR>
                    <TH>Date</TH>
                    <TH>Activity</TH>
                    <TH>Assigned</TH>
                    <TH>Completed</TH>
                    <TH>Leave</TH>
                    <TH>Missed</TH>
                    <TH>Completion %</TH>
                  </TR>
                </THead>
                <TBody>
                  {activities.map((a) => {
                    const pct =
                      a.assignedCount > 0
                        ? Math.round((a.completedCount / a.assignedCount) * 100)
                        : 0;
                    return (
                      <TR key={a.id}>
                        <TD className="text-xs">{a.date}</TD>
                        <TD className="font-medium">{a.title}</TD>
                        <TD>{a.assignedCount}</TD>
                        <TD className="text-[#137333]">{a.completedCount}</TD>
                        <TD className="text-[#b06000]">{a.approvedLeaveCount}</TD>
                        <TD className="text-[#c5221f]">{a.missedCount}</TD>
                        <TD className="font-medium">{pct}%</TD>
                      </TR>
                    );
                  })}
                </TBody>
              </Table>
            </TableWrap>
          </div>
        </Card>
      )}

      {/* Confirmation modal for creating/updating */}
      <Modal
        open={confirmCreateOpen}
        onClose={() => setConfirmCreateOpen(false)}
        title={editingId ? "Confirm Activity Update" : "Confirm Activity Creation"}
      >
        <div className="space-y-3 text-sm text-[#3c4043]">
          <p>
            <strong>Title:</strong> {title}
          </p>
          <p>
            <strong>Schedule:</strong> {date} · {startTime} – {endTime} IST ({mode})
          </p>
          {!editingId && (
            <p>
              <strong>Assigned Students:</strong> {resolvedPreviewStudents} student(s)
            </p>
          )}
          <div className="flex justify-end gap-2 pt-3">
            <Button
              variant="secondary"
              onClick={() => setConfirmCreateOpen(false)}
            >
              Back
            </Button>
            <Button
              variant="primary"
              loading={submitting}
              onClick={handleSaveActivity}
            >
              {editingId ? "Save Changes" : "Create Activity"}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Leave review modal */}
      <Modal
        open={Boolean(reviewTarget)}
        onClose={() => setReviewTarget(null)}
        title="Review Evening Class Leave"
      >
        {reviewTarget && (
          <div className="space-y-4 text-sm">
            <div>
              <div className="font-medium text-[#202124]">
                {reviewTarget.user.name} ({reviewTarget.user.rollNo})
              </div>
              <div className="text-xs text-[#5f6368]">
                {reviewTarget.activity.title} · {reviewTarget.activity.date}
              </div>
            </div>
            <div className="rounded-lg bg-[#f8f9fa] p-3 text-[#3c4043]">
              {reviewTarget.reason}
            </div>
            <Field label="Review Note (optional)">
              <Textarea
                rows={2}
                value={reviewNote}
                onChange={(e) => setReviewNote(e.target.value)}
                placeholder="Add remarks..."
              />
            </Field>
            <div className="flex justify-end gap-2">
              <Button
                variant="danger"
                loading={reviewSubmitting}
                onClick={() => handleReviewLeave("REJECTED")}
              >
                Reject
              </Button>
              <Button
                variant="primary"
                loading={reviewSubmitting}
                onClick={() => handleReviewLeave("APPROVED")}
              >
                Approve Leave
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
