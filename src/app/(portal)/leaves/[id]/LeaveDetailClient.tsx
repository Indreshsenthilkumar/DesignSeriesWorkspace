"use client";

import { useState } from "react";
import Link from "next/link";
import { Icon } from "@/components/ui/Icon";
import { useToast } from "@/components/ui/Toast";
import { formatLeaveDateTime, isLeaveTypeOnDuty } from "@/lib/leaves";
import type { LeaveRecord } from "@/components/leaves/LeaveDetailsModal";
import { AcademicLeaveBreakdownCard } from "@/components/leaves/AcademicLeaveBreakdownCard";
import type { HolidayWithDate } from "@/lib/leave-allowance";

export function LeaveDetailClient({
  initialLeave,
  scheduledHolidays = [],
  nonWorkingWeekdays = [0],
  currentUser,
  isStaff,
  canApprove = false,
}: {
  initialLeave: LeaveRecord;
  scheduledHolidays?: HolidayWithDate[];
  nonWorkingWeekdays?: number[];
  currentUser: {
    id: string;
    role: string;
    name: string;
  };
  isStaff: boolean;
  canApprove?: boolean;
}) {
  const toast = useToast();
  const [leave, setLeave] = useState<LeaveRecord>(initialLeave);
  const [remark, setRemark] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isOwner = currentUser.id === leave.userId;
  const canReview = canApprove && leave.status === "PENDING";
  const displayReason = leave.reason || leave.remarks || "—";
  const studentName = leave.user?.name || leave.name || "Student";
  const studentRollNo = leave.user?.rollNo || leave.rollNo || "—";
  const studentDept = leave.user?.department || leave.department || "General Engineering";
  const mentorDisplayName = leave.user?.mentorName || "Assigned Mentor";

  function handleShare() {
    if (typeof window !== "undefined") {
      const shareUrl = `${window.location.origin}/leaves/${leave.id}`;
      navigator.clipboard.writeText(shareUrl).then(() => {
        toast.success("Link copied to clipboard!", "You can send this direct link to your mentor or admin.");
      }).catch(() => {
        toast.info("Direct Link", shareUrl);
      });
    }
  }

  async function handleDecision(status: "APPROVED" | "REJECTED" | "CANCELLED") {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/leaves", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: leave.id,
          status,
          reviewerRemark: remark,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to update leave request");
      }
      setLeave((prev) => ({
        ...prev,
        status,
        reviewerRemark: remark,
        reviewedAt: new Date().toISOString(),
        reviewer: { id: currentUser.id, name: currentUser.name },
      }));
      toast.success(
        status === "APPROVED" ? "Leave Request Approved!" : status === "REJECTED" ? "Leave Request Rejected" : "Leave Request Cancelled"
      );
    } catch (err: any) {
      setError(err.message || "An error occurred");
      toast.error("Action Failed", err.message);
    } finally {
      setLoading(false);
    }
  }

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "APPROVED":
        return (
          <span className="inline-flex items-center rounded-md bg-[#107c41] px-2.5 py-0.5 text-xs font-semibold text-white shadow-sm">
            Approved
          </span>
        );
      case "REJECTED":
        return (
          <span className="inline-flex items-center rounded-md bg-rose-600 px-2.5 py-0.5 text-xs font-semibold text-white shadow-sm">
            Rejected
          </span>
        );
      case "CANCELLED":
        return (
          <span className="inline-flex items-center rounded-md bg-slate-500 px-2.5 py-0.5 text-xs font-semibold text-white shadow-sm">
            Cancelled
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center rounded-md bg-amber-500 px-2.5 py-0.5 text-xs font-semibold text-white shadow-sm">
            Pending
          </span>
        );
    }
  };

  const getTypeBadge = (type: string) => {
    const isOD = isLeaveTypeOnDuty(type);
    return (
      <span
        className={`inline-flex items-center rounded-md px-2.5 py-0.5 text-xs font-medium text-white shadow-sm ${
          isOD ? "bg-[#2563eb]" : "bg-[#6366f1]"
        }`}
      >
        {type}
      </span>
    );
  };

  return (
    <div className="mx-auto max-w-2xl space-y-4 sm:space-y-6">
      {/* Top Breadcrumb / Back Bar */}
      <div className="flex items-center justify-between gap-3">
        <Link
          href={isStaff ? "/console/leaves" : "/leaves"}
          prefetch={false}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-muted)] hover:text-[var(--text-strong)] transition-colors"
        >
          <Icon name="chevron-left" className="h-4 w-4" />
          <span className="truncate">Back to {isStaff ? "Leave Requests" : "My Leaves"}</span>
        </Link>

        {/* Share Button */}
        <button
          onClick={handleShare}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-[var(--line-default)] bg-[var(--surface-raised)] px-3 py-1.5 sm:px-3.5 sm:py-2 text-xs font-semibold text-[var(--text-strong)] hover:border-[var(--color-brand-blue)] hover:text-[var(--color-brand-blue)] transition-all shadow-sm"
        >
          <Icon name="link" className="h-3.5 w-3.5" />
          Share Link
        </button>
      </div>

      {/* Main Leave Details Slip Card */}
      <div className="overflow-hidden rounded-lg border border-[var(--line-default)] bg-[var(--surface-raised)] shadow-sm text-[var(--text-strong)]">
        {/* Slip Header */}
        <div className="flex items-center justify-between border-b border-[var(--line-soft)] px-4 py-3.5 sm:px-6 sm:py-5 bg-[var(--surface-sunken)]">
          <div className="min-w-0 pr-2">
            <h2 className="text-base sm:text-xl font-bold tracking-tight text-[var(--text-strong)] truncate">
              Leave Details - {leave.leaveType}
            </h2>
            <p className="text-[11px] sm:text-xs text-[var(--text-muted)] mt-0.5">
              Direct Verification Slip
            </p>
          </div>
          <div className="shrink-0">{getStatusBadge(leave.status)}</div>
        </div>

        <div className="p-4 sm:p-7 space-y-4 sm:space-y-6">
          {/* Section 1: HIGHLIGHTED Student Details, Department & Mentor Name at the TOP */}
          <div className="rounded-lg border border-[var(--color-brand-blue)]/30 bg-[var(--color-brand-blue)]/5 p-3.5 sm:p-5 shadow-sm">
            <div className="flex items-center gap-2 mb-2.5 sm:mb-3">
              <div className="grid h-6 w-6 shrink-0 place-items-center rounded-md bg-[var(--color-brand-blue)]/15 text-[var(--color-brand-blue)]">
                <Icon name="user" className="h-3.5 w-3.5" />
              </div>
              <span className="text-xs sm:text-sm font-bold text-[#1967d2] dark:text-[#8ab4f8]">
                Student & Mentor Details
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-4">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#3c4043] dark:text-[#dadce0]">
                  Student Name & Roll No
                </p>
                <p className="mt-0.5 text-xs sm:text-sm font-bold text-[#202124] dark:text-white break-words">
                  {studentName} <span className="font-semibold text-[#5f6368] dark:text-[#9aa0a6]">({studentRollNo})</span>
                </p>
              </div>

              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#3c4043] dark:text-[#dadce0]">
                  Department
                </p>
                <p className="mt-0.5 text-xs sm:text-sm font-bold text-[#202124] dark:text-white leading-snug break-words">
                  {studentDept}
                </p>
              </div>

              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#3c4043] dark:text-[#dadce0]">
                  Mentor Name
                </p>
                <p className="mt-0.5 text-xs sm:text-sm font-bold text-[#202124] dark:text-white leading-snug break-words">
                  {mentorDisplayName}
                </p>
              </div>
            </div>
          </div>

          {/* Section 2: Leave Information (Mobile-responsive 2 col grid) */}
          <div>
            <h3 className="text-sm sm:text-base font-bold text-[#202124] dark:text-white mb-2.5">
              Leave Information
            </h3>

            <div className="grid grid-cols-2 gap-3.5 sm:gap-4 text-xs sm:text-sm">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#3c4043] dark:text-[#dadce0]">Leave Type</p>
                <div className="mt-1">{getTypeBadge(leave.leaveType)}</div>
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#3c4043] dark:text-[#dadce0]">Status</p>
                <div className="mt-1">{getStatusBadge(leave.status)}</div>
              </div>

              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#3c4043] dark:text-[#dadce0]">From Date</p>
                <p className="mt-0.5 text-xs sm:text-sm font-bold text-[#202124] dark:text-white break-words leading-tight">
                  {formatLeaveDateTime(leave.fromDate)}
                </p>
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#3c4043] dark:text-[#dadce0]">To Date</p>
                <p className="mt-0.5 text-xs sm:text-sm font-bold text-[#202124] dark:text-white break-words leading-tight">
                  {formatLeaveDateTime(leave.toDate)}
                </p>
              </div>

              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#3c4043] dark:text-[#dadce0]">Duration</p>
                <p className="mt-0.5 text-xs sm:text-sm font-bold text-[#202124] dark:text-white">{leave.duration || "1 day"}</p>
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#3c4043] dark:text-[#dadce0]">Applied On</p>
                <p className="mt-0.5 text-xs sm:text-sm font-bold text-[#202124] dark:text-white break-words leading-tight">
                  {leave.createdAt ? formatLeaveDateTime(leave.createdAt) : "—"}
                </p>
              </div>

              <div className="col-span-2">
                <AcademicLeaveBreakdownCard
                  leaveType={leave.leaveType}
                  fromDate={leave.fromDate}
                  toDate={leave.toDate}
                  user={{
                    id: leave.userId,
                    year: leave.user?.year || leave.year,
                    domain: leave.user?.domain,
                  }}
                  scheduledHolidays={scheduledHolidays}
                  nonWorkingWeekdays={nonWorkingWeekdays}
                />
              </div>

              <div className="col-span-2 pt-2.5 border-t border-[var(--line-soft)] min-w-0">
                <p className="text-xs font-semibold text-[#3c4043] dark:text-[#dadce0]">Remarks / Reason</p>
                <p className="mt-1 text-xs sm:text-sm font-medium text-[#202124] dark:text-[#f1f3f4] whitespace-pre-wrap break-words leading-relaxed">
                  {displayReason}
                </p>
              </div>

              {leave.venueDetails ? (
                <div className="col-span-2 pt-2.5 border-t border-[var(--line-soft)] min-w-0">
                  <p className="text-xs font-semibold text-[#3c4043] dark:text-[#dadce0]">Venue Details</p>
                  <p className="mt-1 text-xs sm:text-sm font-medium text-[#202124] dark:text-[#f1f3f4] break-words leading-relaxed">{leave.venueDetails}</p>
                </div>
              ) : null}

              {leave.companyDetails ? (
                <div className="col-span-2 pt-2.5 border-t border-[var(--line-soft)] min-w-0">
                  <p className="text-xs font-semibold text-[#3c4043] dark:text-[#dadce0]">Company Details</p>
                  <p className="mt-1 text-xs sm:text-sm font-medium text-[#202124] dark:text-[#f1f3f4] break-words leading-relaxed">{leave.companyDetails}</p>
                </div>
              ) : null}
            </div>
          </div>

          {/* Section 3: Approval Status */}
          <div>
            <h3 className="text-sm sm:text-base font-bold text-[#202124] dark:text-white mb-2.5">
              Approval Status
            </h3>

            <div className="rounded-lg border border-[var(--line-default)] bg-[var(--surface-sunken)] p-3.5 sm:p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs sm:text-sm font-bold text-[var(--text-strong)]">Review Decision</span>
                {getStatusBadge(leave.status)}
              </div>

              {leave.reviewedAt ? (
                <p className="mt-2 text-[11px] sm:text-xs text-[var(--text-muted)] leading-relaxed break-words">
                  Approved by: <span className="font-semibold text-[var(--text-strong)]">{leave.reviewer?.name || "Administrator"}</span> on {formatLeaveDateTime(leave.reviewedAt)}
                </p>
              ) : (
                <p className="mt-2 text-[11px] sm:text-xs text-[var(--text-muted)]">
                  Pending review by administrator or student+ admin.
                </p>
              )}

              {leave.reviewerRemark ? (
                <div className="mt-3 rounded-md bg-[var(--surface-raised)] p-3 border border-[var(--line-soft)] text-xs break-words">
                  <span className="font-semibold text-[var(--text-strong)]">Reviewer Remark: </span>
                  <span className="text-[var(--text-muted)]">{leave.reviewerRemark}</span>
                </div>
              ) : null}

              {error && (
                <div className="mt-3 rounded-md bg-rose-500/10 border border-rose-500/20 p-2.5 text-xs text-rose-500">
                  {error}
                </div>
              )}

              {/* Review Actions for Admin / Student+ Admin only */}
              {canReview && (
                <div className="mt-4 pt-4 border-t border-[var(--line-soft)] space-y-3">
                  <input
                    type="text"
                    disabled={leave.status !== "PENDING" || loading}
                    placeholder="Optional review remark (e.g., Approved for competition)..."
                    value={leave.status !== "PENDING" ? (leave.reviewerRemark || "") : remark}
                    onChange={(e) => setRemark(e.target.value)}
                    className="w-full rounded-md border border-[var(--line-default)] bg-[var(--surface-raised)] px-3 py-2 text-xs text-[var(--text-strong)] placeholder:text-[var(--text-faint)] focus:outline-none focus:ring-1 focus:ring-[var(--color-brand-blue)] disabled:opacity-50 disabled:cursor-not-allowed disabled:bg-[var(--surface-sunken)]"
                  />
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 sm:gap-3">
                    <button
                      disabled={leave.status !== "PENDING" || loading}
                      onClick={() => handleDecision("APPROVED")}
                      className={`flex-1 rounded-md px-4 py-2.5 text-xs font-semibold shadow-sm transition-colors ${
                        leave.status === "APPROVED"
                          ? "bg-[#107c41] text-white opacity-60 cursor-not-allowed"
                          : leave.status !== "PENDING"
                          ? "bg-[#107c41]/30 text-white/50 cursor-not-allowed"
                          : "bg-[#107c41] text-white hover:bg-[#0e6b37] disabled:opacity-50"
                      }`}
                    >
                      {loading ? "Processing..." : leave.status === "APPROVED" ? "Approved" : "Approve Request"}
                    </button>
                    <button
                      disabled={leave.status !== "PENDING" || loading}
                      onClick={() => handleDecision("REJECTED")}
                      className={`flex-1 rounded-md px-4 py-2.5 text-xs font-semibold shadow-sm transition-colors ${
                        leave.status === "REJECTED"
                          ? "bg-rose-600 text-white opacity-60 cursor-not-allowed"
                          : leave.status !== "PENDING"
                          ? "bg-rose-600/30 text-white/50 cursor-not-allowed"
                          : "bg-rose-600 text-white hover:bg-rose-700 disabled:opacity-50"
                      }`}
                    >
                      {loading ? "Processing..." : leave.status === "REJECTED" ? "Rejected" : "Reject Request"}
                    </button>
                  </div>
                </div>
              )}

              {/* Notice for mentors and other non-admins */}
              {!canReview && !isOwner && leave.status === "PENDING" && (
                <div className="mt-4 pt-4 border-t border-[var(--line-soft)] text-xs text-[var(--text-muted)] flex items-center gap-1.5">
                  <Icon name="info" className="h-4 w-4 shrink-0 text-amber-500" />
                  <span>Only administrators and student+ admins can approve or reject leave requests.</span>
                </div>
              )}

              {/* Cancel Action for Student */}
              {isOwner && leave.status === "PENDING" && !canReview && (
                <div className="mt-4 pt-4 border-t border-[var(--line-soft)]">
                  <button
                    disabled={loading}
                    onClick={() => handleDecision("CANCELLED")}
                    className="w-full rounded-md border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs font-semibold text-rose-500 hover:bg-rose-500/20 disabled:opacity-50 transition-colors"
                  >
                    {loading ? "Cancelling..." : "Cancel Leave Request"}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="shrink-0 border-t border-[var(--line-soft)] bg-[var(--surface-sunken)] px-4 py-3 sm:px-6 sm:py-4 flex items-center justify-between">
          <span className="text-[10.5px] sm:text-[11px] text-[var(--text-faint)] truncate max-w-[180px] sm:max-w-none">
            DesignSeries • ID: {leave.id}
          </span>
          <button
            onClick={handleShare}
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--line-default)] bg-[var(--surface-raised)] px-3 py-1.5 sm:px-3.5 sm:py-1.5 text-xs font-semibold text-[var(--text-strong)] hover:border-[var(--color-brand-blue)] hover:text-[var(--color-brand-blue)] transition-colors shadow-sm"
          >
            <Icon name="link" className="h-3.5 w-3.5" />
            Share
          </button>
        </div>
      </div>
    </div>
  );
}
