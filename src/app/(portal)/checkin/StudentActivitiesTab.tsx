"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import jsQR from "jsqr";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Field, Input, Select } from "@/components/ui/Field";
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
  participationStatus: string;
  canStart: boolean;
  canEnd: boolean;
  attendance: {
    startAt: string | null;
    endAt: string | null;
    durationMinutes: number;
    durationLabel: string;
  } | null;
  leave: {
    id: string;
    status: string;
    reason: string;
    reviewNote: string;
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

  // OTP / QR Modal
  const [otpModal, setOtpModal] = useState<{
    activity: StudentActivityItem;
    kind: "START" | "END";
  } | null>(null);
  const [otpInput, setOtpInput] = useState("");
  const [otpSubmitting, setOtpSubmitting] = useState(false);
  const [scanningQr, setScanningQr] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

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

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setScanningQr(false);
  }, []);

  useEffect(() => {
    if (!otpModal) {
      stopCamera();
    }
  }, [otpModal, stopCamera]);

  const submitOtpOrQr = useCallback(
    async (value: string) => {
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
          body: JSON.stringify({ otp: value.trim() }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error ?? "Verification failed");
        const payload = json.data ?? json;

        push({
          kind: "success",
          title:
            otpModal.kind === "START"
              ? "Activity started"
              : `Activity completed (${payload.durationLabel})`,
        });
        stopCamera();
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
    },
    [otpModal, loadActivities, push, stopCamera]
  );

  useEffect(() => {
    if (!scanningQr || !otpModal) return;
    let cancelled = false;
    let rafId = 0;

    async function startScanner() {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment" },
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d");

        const tick = () => {
          if (cancelled || !videoRef.current || !ctx) return;
          const v = videoRef.current;
          if (v.readyState === v.HAVE_ENOUGH_DATA && v.videoWidth > 0) {
            canvas.width = v.videoWidth;
            canvas.height = v.videoHeight;
            ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
            const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const code = jsQR(img.data, img.width, img.height);
            if (code?.data) {
              stopCamera();
              void submitOtpOrQr(code.data);
              return;
            }
          }
          rafId = requestAnimationFrame(tick);
        };
        rafId = requestAnimationFrame(tick);
      } catch {
        stopCamera();
        push({
          kind: "error",
          title: "Camera unavailable",
          description: "Enter the 6-digit OTP manually instead.",
        });
      }
    }

    void startScanner();

    return () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
      stopCamera();
    };
  }, [scanningQr, otpModal, stopCamera, submitOtpOrQr, push]);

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

  if (migrationPending) {
    return (
      <Card>
        <EmptyState
          title="Activities Coming Soon"
          description="The Activity Attendance module is awaiting database setup."
        />
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      <StatGrid>
        <StatTile label="Assigned" value={summary.assigned} tone="blue" />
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
            description="When an admin assigns an evening class, workshop, or training session to you, it will appear here."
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
                    <strong>Activity Leave ({act.leave.status}):</strong> {act.leave.reason}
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
                    Start Activity (OTP / QR)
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
                    End Activity (OTP / QR)
                  </Button>
                )}

                {!act.attendance?.startAt &&
                  !act.attendance?.endAt &&
                  act.status !== "CANCELLED" &&
                  act.status !== "COMPLETED" &&
                  act.leave?.status !== "APPROVED" && (
                    <Link
                      href="/leaves"
                      className="inline-flex items-center justify-center rounded-lg border border-[#dadce0] bg-white px-3 py-1.5 text-sm font-medium text-[#202124] hover:bg-[#f8f9fa]"
                    >
                      Apply Leave in My Leaves
                    </Link>
                  )}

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

      {/* OTP / QR Entry Modal */}
      <Modal
        open={Boolean(otpModal)}
        onClose={() => {
          stopCamera();
          setOtpModal(null);
        }}
        title={
          otpModal
            ? `${otpModal.kind === "START" ? "Start" : "End"} Activity Verification`
            : "Verify Activity"
        }
      >
        {otpModal && (
          <div className="space-y-4">
            <div className="text-sm text-[#5f6368]">
              Enter the 6-digit{" "}
              <strong className="text-[#202124]">
                {otpModal.kind === "START" ? "Start OTP" : "End OTP"}
              </strong>{" "}
              or scan the Activity QR code for{" "}
              <strong className="text-[#202124]">{otpModal.activity.title}</strong>.
            </div>

            {scanningQr ? (
              <div className="space-y-3">
                <video
                  ref={videoRef}
                  className="w-full rounded-xl border border-[#dadce0] bg-black"
                  playsInline
                  muted
                />
                <Button variant="secondary" block onClick={stopCamera}>
                  Switch to 6-Digit OTP
                </Button>
              </div>
            ) : (
              <>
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
                <div className="flex flex-wrap justify-between gap-2">
                  <Button
                    variant="secondary"
                    onClick={() => setScanningQr(true)}
                  >
                    Scan Activity QR
                  </Button>
                  <div className="flex gap-2">
                    <Button variant="secondary" onClick={() => setOtpModal(null)}>
                      Cancel
                    </Button>
                    <Button
                      variant="primary"
                      disabled={otpInput.length !== 6}
                      loading={otpSubmitting}
                      onClick={() => submitOtpOrQr(otpInput)}
                    >
                      Verify {otpModal.kind === "START" ? "Start" : "End"}
                    </Button>
                  </div>
                </div>
              </>
            )}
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
          </div>
        )}
      </Modal>
    </div>
  );
}
