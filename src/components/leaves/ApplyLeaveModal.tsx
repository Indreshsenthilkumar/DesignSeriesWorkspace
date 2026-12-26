"use client";

import { useState, useEffect } from "react";
import { Icon } from "@/components/ui/Icon";
import { toDayKey } from "@/lib/dates";
import { getLeaveFieldGroup, LEAVE_TYPES, calculateDuration, requiresBipLoggerId } from "@/lib/leaves";
import {
  calculateAcademicLeaveBreakdown,
  isFreeAllowanceLeaveType,
  type HolidayWithDate,
} from "@/lib/leave-allowance";
import { AcademicLeaveBreakdownCard } from "./AcademicLeaveBreakdownCard";
import type { LeaveRecord } from "./LeaveDetailsModal";

export function ApplyLeaveModal({
  onClose,
  onSuccess,
  scheduledHolidays = [],
  nonWorkingWeekdays = [0],
  currentUser,
}: {
  onClose: () => void;
  onSuccess: (newLeave: LeaveRecord) => void;
  scheduledHolidays?: HolidayWithDate[];
  nonWorkingWeekdays?: number[];
  currentUser?: { id: string; year?: string | null; domain?: string | null };
}) {
  const [leaveType, setLeaveType] = useState<string>("Leave");
  const [activityId, setActivityId] = useState<string>("");
  const [assignedActivities, setAssignedActivities] = useState<
    Array<{
      id: string;
      title: string;
      date: string;
      startTime: string;
      endTime: string;
      status: string;
      attendance?: { startAt: string | null; endAt: string | null } | null;
      leave?: { status: string } | null;
    }>
  >([]);
  const [activitiesLoading, setActivitiesLoading] = useState(false);
  const [fromDate, setFromDate] = useState<string>("");
  const [toDate, setToDate] = useState<string>("");
  const [reason, setReason] = useState<string>("");
  const [remarks, setRemarks] = useState<string>("");
  const [venueDetails, setVenueDetails] = useState<string>("");
  const [companyDetails, setCompanyDetails] = useState<string>("");
  const [bipLoggerId, setBipLoggerId] = useState<string>("");

  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const todayIst = toDayKey();
  const minDateTimeLocal = `${todayIst}T00:00`;
  const fieldGroup = getLeaveFieldGroup(leaveType);
  const needsBipLoggerId = requiresBipLoggerId(leaveType);
  const isActivityLeave = leaveType === "Activity Leave";

  useEffect(() => {
    if (!isActivityLeave) return;
    let active = true;
    setActivitiesLoading(true);
    fetch("/api/activities")
      .then((res) => res.json())
      .then((json) => {
        if (!active) return;
        const payload = json.data ?? json;
        const eligible = (payload.activities ?? []).filter(
          (a: {
            status: string;
            attendance?: { startAt: string | null; endAt: string | null } | null;
            leave?: { status: string } | null;
          }) =>
            a.status !== "CANCELLED" &&
            a.status !== "COMPLETED" &&
            !a.attendance?.startAt &&
            !a.attendance?.endAt &&
            a.leave?.status !== "APPROVED"
        );
        setAssignedActivities(eligible);
        if (eligible.length > 0 && !activityId) {
          const first = eligible[0];
          setActivityId(first.id);
          setFromDate(`${first.date}T${first.startTime}`);
          setToDate(`${first.date}T${first.endTime}`);
        }
      })
      .catch(() => {
        if (active) setAssignedActivities([]);
      })
      .finally(() => {
        if (active) setActivitiesLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isActivityLeave]);
  const isAcademicType = isFreeAllowanceLeaveType(leaveType);
  const academicBreakdown =
    isAcademicType && fromDate && toDate
      ? calculateAcademicLeaveBreakdown({
          leaveType,
          fromDate,
          toDate,
          user: currentUser,
          scheduledHolidays,
          nonWorkingWeekdays,
        })
      : null;
  const estimatedDuration =
    fromDate && toDate
      ? academicBreakdown
        ? academicBreakdown.formattedDuration
        : calculateDuration(fromDate, toDate)
      : "";

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!fromDate || !toDate) {
      setError("Please provide both From Date and To Date.");
      return;
    }

    if (new Date(fromDate).getTime() > new Date(toDate).getTime()) {
      setError("To Date must be equal to or after From Date.");
      return;
    }

    if (fromDate.slice(0, 10) < todayIst || toDate.slice(0, 10) < todayIst) {
      setError("Past dates cannot be selected. Please choose today or a future date.");
      return;
    }

    if (needsBipLoggerId && !bipLoggerId.trim()) {
      setError("BIP Logger ID is required for this On-Duty leave type.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/leaves", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          leaveType,
          ...(isActivityLeave ? { activityId } : {}),
          fromDate,
          toDate,
          reason,
          remarks,
          venueDetails,
          companyDetails,
          ...(needsBipLoggerId ? { bipLoggerId: bipLoggerId.trim() } : {}),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to submit leave request.");
      }

      onSuccess(data.data);
      onClose();
    } catch (err: any) {
      setError(err.message || "Something went wrong.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-2.5 sm:p-4 backdrop-blur-sm animate-in fade-in duration-200 cursor-pointer"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative flex flex-col w-full max-w-lg max-h-[92dvh] sm:max-h-[88vh] overflow-hidden rounded-xl bg-[var(--surface-raised)] border border-[var(--line-default)] shadow-2xl text-[var(--text-strong)] cursor-default"
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-[var(--line-soft)] px-4 py-3.5 sm:px-6 sm:py-4">
          <div className="min-w-0 pr-2">
            <h2 className="text-base sm:text-lg font-bold tracking-tight text-[var(--text-strong)] truncate">
              Apply Leave
            </h2>
            <p className="text-[11px] sm:text-xs text-[var(--text-muted)] mt-0.5 truncate">
              Submit request for leave or on-duty approval
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="shrink-0 rounded-md p-1.5 text-[var(--text-muted)] hover:bg-[var(--surface-sunken)] hover:text-[var(--text-strong)] transition-colors"
          >
            <Icon name="close" className="h-5 w-5" />
          </button>
        </div>

        {/* Form Scrollable Body */}
        <form onSubmit={handleSubmit} className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 space-y-4 sm:space-y-5 overscroll-contain">
          {error && (
            <div className="rounded-md border border-rose-500/20 bg-rose-500/10 p-3 text-xs text-rose-500">
              {error}
            </div>
          )}

          {/* Leave Type */}
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
              Leave Type <span className="text-rose-500">*</span>
            </label>
            <select
              value={leaveType}
              onChange={(e) => setLeaveType(e.target.value)}
              className="w-full rounded-md border border-[var(--line-default)] bg-[var(--surface-sunken)] px-3.5 py-2.5 text-sm text-[var(--text-strong)] focus:border-[var(--color-brand-blue)] focus:outline-none transition-colors"
              required
            >
              {LEAVE_TYPES.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          </div>

          {isActivityLeave && (
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                Select Assigned Activity <span className="text-rose-500">*</span>
              </label>
              {activitiesLoading ? (
                <div className="rounded-md border border-[var(--line-default)] bg-[var(--surface-sunken)] px-3.5 py-2.5 text-xs text-[var(--text-muted)]">
                  Loading your assigned activities...
                </div>
              ) : assignedActivities.length === 0 ? (
                <div className="rounded-md border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800">
                  No eligible upcoming or active assigned activities found.
                </div>
              ) : (
                <select
                  value={activityId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setActivityId(nextId);
                    const found = assignedActivities.find((a) => a.id === nextId);
                    if (found) {
                      setFromDate(`${found.date}T${found.startTime}`);
                      setToDate(`${found.date}T${found.endTime}`);
                    }
                  }}
                  className="w-full rounded-md border border-[var(--line-default)] bg-[var(--surface-sunken)] px-3.5 py-2.5 text-sm text-[var(--text-strong)] focus:border-[var(--color-brand-blue)] focus:outline-none transition-colors"
                  required
                >
                  {assignedActivities.map((act) => (
                    <option key={act.id} value={act.id}>
                      {act.title} ({act.date} · {act.startTime}–{act.endTime})
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}

          {/* From & To Date Time */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                From Date & Time <span className="text-rose-500">*</span>
              </label>
              <input
                type="datetime-local"
                value={fromDate}
                min={minDateTimeLocal}
                onChange={(e) => setFromDate(e.target.value)}
                readOnly={isActivityLeave}
                className="w-full rounded-md border border-[var(--line-default)] bg-[var(--surface-sunken)] px-3 py-2 text-xs text-[var(--text-strong)] focus:border-[var(--color-brand-blue)] focus:outline-none transition-colors"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                To Date & Time <span className="text-rose-500">*</span>
              </label>
              <input
                type="datetime-local"
                value={toDate}
                min={fromDate && fromDate >= minDateTimeLocal ? fromDate : minDateTimeLocal}
                onChange={(e) => setToDate(e.target.value)}
                readOnly={isActivityLeave}
                className="w-full rounded-md border border-[var(--line-default)] bg-[var(--surface-sunken)] px-3 py-2 text-xs text-[var(--text-strong)] focus:border-[var(--color-brand-blue)] focus:outline-none transition-colors"
                required
              />
            </div>
          </div>

          {estimatedDuration && (
            <div className="space-y-2">
              <div className="rounded-md bg-[var(--surface-sunken)] px-3 py-2 text-xs text-[var(--text-muted)] flex items-center justify-between">
                <span>{isAcademicType ? "Calculated Academic Leave:" : "Estimated Duration:"}</span>
                <span className="font-semibold text-[var(--text-strong)]">{estimatedDuration}</span>
              </div>
              {isAcademicType && (
                <AcademicLeaveBreakdownCard
                  leaveType={leaveType}
                  fromDate={fromDate}
                  toDate={toDate}
                  user={currentUser}
                  scheduledHolidays={scheduledHolidays}
                  nonWorkingWeekdays={nonWorkingWeekdays}
                />
              )}
            </div>
          )}

          {/* Conditional Field: Group A (REASON ONLY) */}
          {fieldGroup === "REASON_ONLY" && (
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                Reason <span className="text-rose-500">*</span>
              </label>
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={3}
                placeholder="Explain the reason for your leave (e.g. Going to Home, Medical rest)..."
                className="w-full rounded-md border border-[var(--line-default)] bg-[var(--surface-sunken)] p-3 text-xs text-[var(--text-strong)] placeholder:text-[var(--text-faint)] focus:border-[var(--color-brand-blue)] focus:outline-none transition-colors"
                required
              />
            </div>
          )}

          {/* Conditional Field: Group B (REMARKS & VENUE) */}
          {fieldGroup === "REMARKS_VENUE" && (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                  Remarks <span className="text-rose-500">*</span>
                </label>
                <textarea
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  rows={2}
                  placeholder="Details of the event or examination..."
                  className="w-full rounded-md border border-[var(--line-default)] bg-[var(--surface-sunken)] p-3 text-xs text-[var(--text-strong)] placeholder:text-[var(--text-faint)] focus:border-[var(--color-brand-blue)] focus:outline-none transition-colors"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                  Venue Details <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={venueDetails}
                  onChange={(e) => setVenueDetails(e.target.value)}
                  placeholder="Venue location, college name or exam center..."
                  className="w-full rounded-md border border-[var(--line-default)] bg-[var(--surface-sunken)] px-3.5 py-2.5 text-xs text-[var(--text-strong)] placeholder:text-[var(--text-faint)] focus:border-[var(--color-brand-blue)] focus:outline-none transition-colors"
                  required
                />
              </div>
            </div>
          )}

          {/* Conditional Field: Group C (REMARKS & COMPANY DETAILS) */}
          {fieldGroup === "REMARKS_COMPANY" && (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                  Remarks <span className="text-rose-500">*</span>
                </label>
                <textarea
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  rows={2}
                  placeholder="Competition or presentation details..."
                  className="w-full rounded-md border border-[var(--line-default)] bg-[var(--surface-sunken)] p-3 text-xs text-[var(--text-strong)] placeholder:text-[var(--text-faint)] focus:border-[var(--color-brand-blue)] focus:outline-none transition-colors"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                  Company / Organization Details <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={companyDetails}
                  onChange={(e) => setCompanyDetails(e.target.value)}
                  placeholder="Company name, institution or organizing body..."
                  className="w-full rounded-md border border-[var(--line-default)] bg-[var(--surface-sunken)] px-3.5 py-2.5 text-xs text-[var(--text-strong)] placeholder:text-[var(--text-faint)] focus:border-[var(--color-brand-blue)] focus:outline-none transition-colors"
                  required
                />
              </div>
              {needsBipLoggerId && (
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                    BIP Logger ID <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={bipLoggerId}
                    onChange={(e) => setBipLoggerId(e.target.value)}
                    placeholder="Enter your BIP Logger ID..."
                    className="w-full rounded-md border border-[var(--line-default)] bg-[var(--surface-sunken)] px-3.5 py-2.5 text-xs text-[var(--text-strong)] placeholder:text-[var(--text-faint)] focus:border-[var(--color-brand-blue)] focus:outline-none transition-colors"
                    required
                  />
                </div>
              )}
            </div>
          )}

          {/* Conditional Field: Group D (REMARKS, VENUE & COMPANY) */}
          {fieldGroup === "REMARKS_VENUE_COMPANY" && (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                  Remarks <span className="text-rose-500">*</span>
                </label>
                <textarea
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  rows={2}
                  placeholder="Details of the placement drive or training course..."
                  className="w-full rounded-md border border-[var(--line-default)] bg-[var(--surface-sunken)] p-3 text-xs text-[var(--text-strong)] placeholder:text-[var(--text-faint)] focus:border-[var(--color-brand-blue)] focus:outline-none transition-colors"
                  required
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                    Venue Details <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={venueDetails}
                    onChange={(e) => setVenueDetails(e.target.value)}
                    placeholder="Venue location..."
                    className="w-full rounded-md border border-[var(--line-default)] bg-[var(--surface-sunken)] px-3.5 py-2 text-xs text-[var(--text-strong)] placeholder:text-[var(--text-faint)] focus:border-[var(--color-brand-blue)] focus:outline-none transition-colors"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
                    Company Details <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={companyDetails}
                    onChange={(e) => setCompanyDetails(e.target.value)}
                    placeholder="Company name..."
                    className="w-full rounded-md border border-[var(--line-default)] bg-[var(--surface-sunken)] px-3.5 py-2 text-xs text-[var(--text-strong)] placeholder:text-[var(--text-faint)] focus:border-[var(--color-brand-blue)] focus:outline-none transition-colors"
                    required
                  />
                </div>
              </div>
            </div>
          )}

          {/* Form Actions */}
          <div className="border-t border-[var(--line-soft)] pt-5 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-[var(--line-default)] bg-[var(--surface-sunken)] px-4 py-2.5 text-xs font-semibold text-[var(--text-strong)] hover:bg-[var(--surface-raised)] transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="rounded-md bg-[var(--color-brand-blue)] px-5 py-2.5 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-50 transition-all shadow-md"
            >
              {loading ? "Submitting..." : "Submit Leave Request"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
