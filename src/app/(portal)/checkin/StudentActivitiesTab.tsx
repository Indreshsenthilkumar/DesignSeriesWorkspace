"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Field, Input, Select, Textarea } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { StatGrid, StatTile } from "@/components/ui/StatTile";
import { useToast } from "@/components/ui/Toast";
import { ACTIVITY_TYPE_LABELS, type ActivityType } from "@/lib/activities";

type StudentActivityItem = {
  id: string;
  title: string;
  description: string;
  activityType: string;
  date: string;
  startTime: string;
  endTime: string;
  mode: string;
  location: string;
  status: string;
  startOtpGraceMinutes: number;
  endOtpGraceMinutes: number;
  requireBothOtps: boolean;
  allowLateStart: boolean;
  rewardDeductionEnabled: boolean;
  rewardDeductionPoints: number;
  participationStatus: string;
  hasActiveStartOtp: boolean;
  hasActiveEndOtp: boolean;
  canStart: boolean;
  startBlockedReason: string | null;
  canEnd: boolean;
  endBlockedReason: string | null;
  attendance: {
    startAt: string | null;
    endAt: string | null;
    durationMinutes: number;
    durationLabel: string;
    isLateStart: boolean;
  } | null;
  leave: {
    id: string;
    leaveType: string;
    reason: string;
    status: string;
    reviewNote: string;
  } | null;
  rewardTransaction: {
    id: string;
    pointsDelta: number;
    status: string;
    reason: string;
  } | null;
};

function statusTone(status: string) {
  switch (status) {
    case "COMPLETED":
    case "APPROVED":
    case "APPROVED_LEAVE":
      return "green" as const;
    case "IN_PROGRESS":
      return "blue" as const;
    case "NOT_STARTED":
    case "PENDING_LEAVE":
    case "PENDING":
      return "amber" as const;
    case "MISSED":
    case "CANCELLED":
    case "REJECTED":
      return "red" as const;
    default:
      return "slate" as const;
  }
}

function formatStatus(status: string) {
  return status.replace(/_/g, " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}

export function StudentActivitiesTab() {
  const { push } = useToast();
  const [loading, setLoading] = useState(true);
  const [migrationPending, setMigrationPending] = useState(false);
  const [summary, setSummary] = useState({
    assigned: 0,
    completed: 0,
    inProgress: 0,
    pending: 0,
  });
  const [activities, setActivities] = useState<StudentActivityItem[]>([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  // OTP Modal
  const [otpModal, setOtpModal] = useState<{
    activity: StudentActivityItem;
    kind: "START" | "END";
  } | null>(null);
  const [otpInput, setOtpInput] = useState("");
  const [otpSubmitting, setOtpSubmitting] = useState(false);

  // Leave Modal
  const [leaveModal, setLeaveModal] = useState<StudentActivityItem | null>(null);
  const [leaveReason, setLeaveReason] = useState("");
  const [leaveSubmitting, setLeaveSubmitting] = useState(false);

  // Details Modal
  const [detailModal, setDetailModal] = useState<StudentActivityItem | null>(null);

  const loadActivities = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/activities");
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed to load activities");
      const payload = json.data ?? json;
      setMigrationPending(Boolean(payload.migrationPending));
      setSummary(payload.summary ?? { assigned: 0, completed: 0, inProgress: 0, pending: 0 });
      setActivities(payload.activities ?? []);
    } catch (err) {
      push({
        kind: "error",
        title: "Failed to load activities",
        description: err instanceof Error ? err.message : "Unknown error",
      });
    } finally {
      setLoading(false);
    }
  }, [push]);

  useEffect(() => {
    loadActivities();
  }, [loadActivities]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activities.filter((a) => {
      if (statusFilter && a.participationStatus !== statusFilter) return false;
      if (q) {
        const hay = `${a.title} ${a.location} ${a.activityType}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [activities, search, statusFilter]);

  const handleOtpSubmit = async () => {
    if (!otpModal) return;
    setOtpSubmitting(true);
    try {
      const endpoint =
        otpModal.kind === "START"
          ? `/api/activities/${otpModal.activity.id}/start`
          : `/api/activities/${otpModal.activity.id}/end`;
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ otp: otpInput.trim() }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "OTP verification failed");
      const payload = json.data ?? json;

      push({
        kind: "success",
        title:
          otpModal.kind === "START"
            ? "Activity started"
            : `Activity completed (${payload.durationLabel})`,
      });
      setOtpModal(null);
      setOtpInput("");
      await loadActivities();
    } catch (err) {
      push({
        kind: "error",
        title: "Verification failed",
        description: err instanceof Error ? err.message : "Unknown error",
      });
    } finally {
      setOtpSubmitting(false);
    }
  };

  const handleApplyLeave = async () => {
    if (!leaveModal) return;
    setLeaveSubmitting(true);
    try {
      const res = await fetch(`/api/activities/${leaveModal.id}/leave`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: leaveReason.trim() }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed to apply leave");
      push({ kind: "success", title: "Evening Class Leave submitted" });
      setLeaveModal(null);
      setLeaveReason("");
      await loadActivities();
    } catch (err) {
      push({
        kind: "error",
        title: "Leave request failed",
        description: err instanceof Error ? err.message : "Unknown error",
      });
    } finally {
      setLeaveSubmitting(false);
    }
  };

  const handleCancelLeave = async (activityId: string) => {
    try {
      const res = await fetch(`/api/activities/${activityId}/leave`, {
        method: "DELETE",
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed to cancel leave");
      push({ kind: "success", title: "Leave request cancelled" });
      await loadActivities();
    } catch (err) {
      push({
        kind: "error",
        title: "Cancel failed",
        description: err instanceof Error ? err.message : "Unknown error",
      });
    }
  };

  if (migrationPending) {
    return (
      <Card>
        <EmptyState
          title="Activities Coming Soon"
          description="The Activity Attendance module is awaiting database setup by your administrator."
        />
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      <StatGrid>
        <StatTile label="Assigned Activities" value={summary.assigned} tone="blue" />
        <StatTile label="Completed" value={summary.completed} tone="green" />
        <StatTile label="In Progress" value={summary.inProgress} tone="blue" />
        <StatTile label="Pending" value={summary.pending} tone="amber" />
      </StatGrid>

      <Card>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input
            placeholder="Search assigned activities..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="">All Statuses</option>
            <option value="NOT_STARTED">Not Started</option>
            <option value="IN_PROGRESS">In Progress</option>
            <option value="COMPLETED">Completed</option>
            <option value="PENDING_LEAVE">Pending Leave</option>
            <option value="APPROVED_LEAVE">Approved Leave</option>
            <option value="MISSED">Missed</option>
          </Select>
        </div>
      </Card>

      {loading ? (
        <Card>
          <div className="py-10 text-center text-sm text-[#5f6368]">
            Loading your assigned activities...
          </div>
        </Card>
      ) : filtered.length === 0 ? (
        <Card>
          <EmptyState
            title="No assigned activities"
            description="When an admin schedules an evening class, workshop, or training session for you, it will appear here."
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {filtered.map((act) => (
            <Card key={act.id} className="flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-medium text-[#1a73e8]">
                      {ACTIVITY_TYPE_LABELS[act.activityType as ActivityType] ??
                        act.activityType}{" "}
                      · {act.mode}
                    </div>
                    <h3 className="mt-0.5 text-base font-semibold text-[#202124]">
                      {act.title}
                    </h3>
                  </div>
                  <Badge tone={statusTone(act.participationStatus)} dot>
                    {formatStatus(act.participationStatus)}
                  </Badge>
                </div>

                <div className="text-sm text-[#5f6368]">
                  {act.date} · {act.startTime} – {act.endTime} IST
                  {act.location ? ` · ${act.location}` : ""}
                </div>

                {act.attendance && (act.attendance.startAt || act.attendance.endAt) && (
                  <div className="rounded-lg border border-[#dadce0] bg-[#f8f9fa] px-3 py-2 text-xs text-[#3c4043] flex flex-wrap gap-x-4 gap-y-1">
                    {act.attendance.startAt && (
                      <span>
                        Started:{" "}
                        <strong>
                          {new Date(act.attendance.startAt).toLocaleTimeString("en-IN", {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </strong>
                      </span>
                    )}
                    {act.attendance.endAt && (
                      <span>
                        Ended:{" "}
                        <strong>
                          {new Date(act.attendance.endAt).toLocaleTimeString("en-IN", {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </strong>
                      </span>
                    )}
                    {act.attendance.durationMinutes > 0 && (
                      <span>
                        Duration: <strong>{act.attendance.durationLabel}</strong>
                      </span>
                    )}
                  </div>
                )}

                {act.leave && (
                  <div className="rounded-lg border border-[#dadce0] bg-[#fef7e0] px-3 py-2 text-xs text-[#3c4043]">
                    <strong>Evening Class Leave ({act.leave.status}):</strong>{" "}
                    {act.leave.reason}
                    {act.leave.reviewNote ? ` · Note: ${act.leave.reviewNote}` : ""}
                  </div>
                )}

                {act.rewardTransaction && (
                  <div className="rounded-lg border border-[#fad2cf] bg-[#fce8e6] px-3 py-2 text-xs text-[#c5221f]">
                    Reward Points: {act.rewardTransaction.pointsDelta} pts (
                    {act.rewardTransaction.status})
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                {act.canStart && (
                  <Button
                    variant="primary"
                    size="sm"
                    className="w-full sm:w-auto"
                    onClick={() => {
                      setOtpInput("");
                      setOtpModal({ activity: act, kind: "START" });
                    }}
                  >
                    Start Activity (OTP)
                  </Button>
                )}

                {act.canEnd && (
                  <Button
                    variant="primary"
                    size="sm"
                    className="w-full sm:w-auto"
                    onClick={() => {
                      setOtpInput("");
                      setOtpModal({ activity: act, kind: "END" });
                    }}
                  >
                    End Activity (OTP)
                  </Button>
                )}

                {!act.attendance?.startAt &&
                  !act.attendance?.endAt &&
                  act.status !== "CANCELLED" &&
                  act.status !== "COMPLETED" &&
                  act.leave?.status !== "APPROVED" &&
                  (act.leave?.status === "PENDING" ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      className="w-full sm:w-auto"
                      onClick={() => handleCancelLeave(act.id)}
                    >
                      Cancel Pending Leave
                    </Button>
                  ) : (
                    <Button
                      variant="secondary"
                      size="sm"
                      className="w-full sm:w-auto"
                      onClick={() => {
                        setLeaveReason("");
                        setLeaveModal(act);
                      }}
                    >
                      Apply Leave
                    </Button>
                  ))}

                <Button
                  variant="ghost"
                  size="sm"
                  className="w-full sm:w-auto"
                  onClick={() => setDetailModal(act)}
                >
                  View Details
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* OTP Entry Modal */}
      <Modal
        open={Boolean(otpModal)}
        onClose={() => setOtpModal(null)}
        title={
          otpModal
            ? `${otpModal.kind === "START" ? "Start" : "End"} Activity OTP`
            : "OTP"
        }
      >
        {otpModal && (
          <div className="space-y-4">
            <div className="text-sm text-[#5f6368]">
              Enter the 6-digit{" "}
              <strong className="text-[#202124]">
                {otpModal.kind === "START" ? "Activity Start OTP" : "Activity End OTP"}
              </strong>{" "}
              shared by your faculty/admin for{" "}
              <strong className="text-[#202124]">{otpModal.activity.title}</strong>.
            </div>
            <Field label="6-Digit OTP" required>
              <Input
                inputMode="numeric"
                maxLength={6}
                placeholder="000000"
                className="text-center font-mono text-2xl tracking-[0.4em]"
                value={otpInput}
                onChange={(e) =>
                  setOtpInput(e.target.value.replace(/\D/g, "").slice(0, 6))
                }
              />
            </Field>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setOtpModal(null)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                disabled={otpInput.length !== 6}
                loading={otpSubmitting}
                onClick={handleOtpSubmit}
              >
                Verify {otpModal.kind === "START" ? "Start" : "End"}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Apply Leave Modal */}
      <Modal
        open={Boolean(leaveModal)}
        onClose={() => setLeaveModal(null)}
        title="Apply Evening Class Leave"
      >
        {leaveModal && (
          <div className="space-y-4 text-sm">
            <div>
              <div className="font-medium text-[#202124]">
                {leaveModal.title}
              </div>
              <div className="text-xs text-[#5f6368]">
                {leaveModal.date} · {leaveModal.startTime} – {leaveModal.endTime} IST
              </div>
            </div>
            <Field label="Reason for Leave" required>
              <Textarea
                rows={3}
                value={leaveReason}
                onChange={(e) => setLeaveReason(e.target.value)}
                placeholder="Explain why you cannot attend this activity..."
              />
            </Field>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setLeaveModal(null)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                disabled={leaveReason.trim().length < 5}
                loading={leaveSubmitting}
                onClick={handleApplyLeave}
              >
                Submit Leave Request
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* View Details Modal */}
      <Modal
        open={Boolean(detailModal)}
        onClose={() => setDetailModal(null)}
        title={detailModal?.title ?? "Activity Details"}
      >
        {detailModal && (
          <div className="space-y-3 text-sm text-[#3c4043]">
            <div>
              <strong>Type:</strong>{" "}
              {ACTIVITY_TYPE_LABELS[detailModal.activityType as ActivityType] ??
                detailModal.activityType}
            </div>
            <div>
              <strong>Schedule:</strong> {detailModal.date} · {detailModal.startTime} –{" "}
              {detailModal.endTime} IST ({detailModal.mode})
            </div>
            {detailModal.location && (
              <div>
                <strong>Location:</strong> {detailModal.location}
              </div>
            )}
            {detailModal.description && (
              <div className="rounded-lg bg-[#f8f9fa] p-3">
                {detailModal.description}
              </div>
            )}
            <div className="text-xs text-[#5f6368] space-y-1 pt-2 border-t border-[#dadce0]">
              <div>
                Start grace: {detailModal.startOtpGraceMinutes} min · End grace:{" "}
                {detailModal.endOtpGraceMinutes} min
              </div>
              <div>
                {detailModal.requireBothOtps
                  ? "Requires both Start OTP and End OTP."
                  : "End OTP can be submitted independently."}
              </div>
              {detailModal.rewardDeductionEnabled && (
                <div>
                  Missed attendance deduction: -{detailModal.rewardDeductionPoints}{" "}
                  Reward Points (exempt with approved leave).
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
