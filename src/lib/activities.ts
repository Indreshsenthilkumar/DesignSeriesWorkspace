import crypto from "crypto";

export const ACTIVITY_TYPES = [
  "EXTRA_CLASS",
  "SPECIAL_CLASS",
  "WORKSHOP",
  "TRAINING",
  "OTHER",
] as const;

export type ActivityType = (typeof ACTIVITY_TYPES)[number];

export const ACTIVITY_TYPE_LABELS: Record<ActivityType, string> = {
  EXTRA_CLASS: "Extra Class",
  SPECIAL_CLASS: "Special Class",
  WORKSHOP: "Workshop",
  TRAINING: "Training Session",
  OTHER: "Other Activity",
};

export const ACTIVITY_STATUSES = [
  "DRAFT",
  "SCHEDULED",
  "ACTIVE",
  "COMPLETED",
  "CANCELLED",
] as const;

export type ActivityStatus = (typeof ACTIVITY_STATUSES)[number];

export const ACTIVITY_MODES = ["OFFLINE", "ONLINE", "HYBRID"] as const;
export type ActivityMode = (typeof ACTIVITY_MODES)[number];

export const ACTIVITY_TARGET_TYPES = [
  "ALL",
  "YEAR",
  "DEPARTMENT",
  "CUSTOM",
] as const;
export type ActivityTargetType = (typeof ACTIVITY_TARGET_TYPES)[number];

export const ACTIVITY_LEAVE_STATUSES = [
  "PENDING",
  "APPROVED",
  "REJECTED",
  "CANCELLED",
] as const;
export type ActivityLeaveStatus = (typeof ACTIVITY_LEAVE_STATUSES)[number];

export type ActivityParticipationStatus =
  | "COMPLETED"
  | "IN_PROGRESS"
  | "NOT_STARTED"
  | "APPROVED_LEAVE"
  | "PENDING_LEAVE"
  | "MISSED"
  | "CANCELLED";

export const OTP_MAX_ATTEMPTS = 5;
export const OTP_LOCK_MINUTES = 10;
export const EARLY_START_BUFFER_MINUTES = 15;

export function parseStringArrayJson(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => (typeof item === "string" ? item.trim() : ""))
      .filter(Boolean);
  } catch {
    return [];
  }
}

export function getTodayIST(now: Date = new Date()): string {
  const istMs = now.getTime() + 5.5 * 60 * 60 * 1000;
  const ist = new Date(istMs);
  const y = ist.getUTCFullYear();
  const m = String(ist.getUTCMonth() + 1).padStart(2, "0");
  const d = String(ist.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function parseActivityDateTimeIST(
  dateStr: string,
  timeStr: string
): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  if (!/^\d{2}:\d{2}$/.test(timeStr)) return null;
  const iso = `${dateStr}T${timeStr}:00+05:30`;
  const parsed = new Date(iso);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function calculateActivityDurationMinutes(
  startAt: Date,
  endAt: Date
): number {
  const diffMs = endAt.getTime() - startAt.getTime();
  if (diffMs <= 0) return 0;
  return Math.round(diffMs / 60000);
}

export function formatActivityDuration(minutes: number): string {
  if (!minutes || minutes <= 0) return "0m";
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hrs === 0) return `${mins}m`;
  if (mins === 0) return `${hrs}h`;
  return `${hrs}h ${mins}m`;
}

export function generateActivityOtpCode(): string {
  return String(crypto.randomInt(100000, 1000000));
}

export function hashActivityOtp(code: string): string {
  return crypto.createHash("sha256").update(code.trim()).digest("hex");
}

export function verifyActivityOtpHash(code: string, expectedHash: string): boolean {
  const actualHash = hashActivityOtp(code);
  const a = Buffer.from(actualHash, "hex");
  const b = Buffer.from(expectedHash, "hex");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function buildActivityQrPayload(
  activityId: string,
  kind: "START" | "END",
  code: string
): string {
  return `ACTIVITY:${activityId}:${kind}:${code.trim()}`;
}

export function extractActivityOtpFromInput(
  rawInput: string,
  expectedActivityId: string,
  expectedKind: "START" | "END"
): { code: string | null; error?: string } {
  const trimmed = rawInput.trim();
  if (/^\d{6}$/.test(trimmed)) {
    return { code: trimmed };
  }
  if (trimmed.startsWith("ACTIVITY:")) {
    const parts = trimmed.split(":");
    if (parts.length === 4) {
      const [, qrActivityId, qrKind, qrCode] = parts;
      if (qrActivityId !== expectedActivityId) {
        return { code: null, error: "This QR code belongs to a different activity." };
      }
      if (qrKind !== expectedKind) {
        return {
          code: null,
          error: `This is an Activity ${qrKind} QR code, not ${expectedKind}.`,
        };
      }
      if (/^\d{6}$/.test(qrCode)) {
        return { code: qrCode };
      }
    }
    return { code: null, error: "Invalid Activity QR code." };
  }
  return { code: null, error: "Enter a valid 6-digit OTP or scan the Activity QR code." };
}

export interface ActivityTimingConfig {
  date: string;
  startTime: string;
  endTime: string;
  status: string;
  startOtpGraceMinutes: number;
  endOtpGraceMinutes: number;
  requireBothOtps: boolean;
  allowLateStart: boolean;
}

export interface ActivityAttendanceSnapshot {
  startAt: Date | null;
  endAt: Date | null;
  lockedUntil?: Date | null;
}

export interface ActivityLeaveSnapshot {
  status: string;
}

export function canStartActivity({
  activity,
  attendance,
  leave,
  now = new Date(),
}: {
  activity: ActivityTimingConfig;
  attendance?: ActivityAttendanceSnapshot | null;
  leave?: ActivityLeaveSnapshot | null;
  now?: Date;
}): { allowed: boolean; reason?: string; isLateStart?: boolean } {
  if (activity.status === "CANCELLED") {
    return { allowed: false, reason: "This activity has been cancelled." };
  }
  if (activity.status === "DRAFT") {
    return { allowed: false, reason: "This activity is not published yet." };
  }
  if (activity.status === "COMPLETED") {
    return { allowed: false, reason: "This activity is already marked completed." };
  }
  if (leave?.status === "APPROVED") {
    return {
      allowed: false,
      reason: "You have an approved leave for this activity.",
    };
  }
  if (attendance?.startAt) {
    return { allowed: false, reason: "You have already started this activity." };
  }
  if (attendance?.lockedUntil && attendance.lockedUntil.getTime() > now.getTime()) {
    const minsLeft = Math.max(
      1,
      Math.ceil((attendance.lockedUntil.getTime() - now.getTime()) / 60000)
    );
    return {
      allowed: false,
      reason: `Too many invalid OTP attempts. Try again in ${minsLeft} minute(s).`,
    };
  }

  const scheduledStart = parseActivityDateTimeIST(activity.date, activity.startTime);
  const scheduledEnd = parseActivityDateTimeIST(activity.date, activity.endTime);
  if (!scheduledStart || !scheduledEnd) {
    return { allowed: false, reason: "Invalid activity schedule configuration." };
  }

  const earlyOpen = new Date(
    scheduledStart.getTime() - EARLY_START_BUFFER_MINUTES * 60000
  );
  if (now.getTime() < earlyOpen.getTime()) {
    return {
      allowed: false,
      reason: `Start OTP opens ${EARLY_START_BUFFER_MINUTES} minutes before ${activity.startTime} IST.`,
    };
  }

  const graceClose = new Date(
    scheduledStart.getTime() + Math.max(0, activity.startOtpGraceMinutes) * 60000
  );
  if (now.getTime() <= graceClose.getTime()) {
    return { allowed: true, isLateStart: false };
  }

  if (!activity.allowLateStart) {
    return {
      allowed: false,
      reason: `Start window closed (${activity.startOtpGraceMinutes} min grace expired).`,
    };
  }

  if (now.getTime() > scheduledEnd.getTime()) {
    return {
      allowed: false,
      reason: "Activity has already ended.",
    };
  }

  return { allowed: true, isLateStart: true };
}

export function canEndActivity({
  activity,
  attendance,
  leave,
  now = new Date(),
}: {
  activity: ActivityTimingConfig;
  attendance?: ActivityAttendanceSnapshot | null;
  leave?: ActivityLeaveSnapshot | null;
  now?: Date;
}): { allowed: boolean; reason?: string } {
  if (activity.status === "CANCELLED") {
    return { allowed: false, reason: "This activity has been cancelled." };
  }
  if (activity.status === "DRAFT") {
    return { allowed: false, reason: "This activity is not published yet." };
  }
  if (leave?.status === "APPROVED") {
    return {
      allowed: false,
      reason: "You have an approved leave for this activity.",
    };
  }
  if (activity.requireBothOtps && !attendance?.startAt) {
    return {
      allowed: false,
      reason: "You must verify Start OTP before ending this activity.",
    };
  }
  if (attendance?.endAt) {
    return { allowed: false, reason: "You have already ended this activity." };
  }
  if (attendance?.lockedUntil && attendance.lockedUntil.getTime() > now.getTime()) {
    const minsLeft = Math.max(
      1,
      Math.ceil((attendance.lockedUntil.getTime() - now.getTime()) / 60000)
    );
    return {
      allowed: false,
      reason: `Too many invalid OTP attempts. Try again in ${minsLeft} minute(s).`,
    };
  }

  const scheduledEnd = parseActivityDateTimeIST(activity.date, activity.endTime);
  if (!scheduledEnd) {
    return { allowed: false, reason: "Invalid activity schedule configuration." };
  }

  const endClose = new Date(
    scheduledEnd.getTime() + Math.max(0, activity.endOtpGraceMinutes) * 60000
  );
  if (now.getTime() > endClose.getTime()) {
    return {
      allowed: false,
      reason: `End OTP window closed (${activity.endOtpGraceMinutes} min grace expired).`,
    };
  }

  if (attendance?.startAt && now.getTime() < attendance.startAt.getTime()) {
    return { allowed: false, reason: "End time cannot precede start time." };
  }

  return { allowed: true };
}

export function resolveActivityParticipationStatus({
  activity,
  attendance,
  leave,
  now = new Date(),
}: {
  activity: ActivityTimingConfig;
  attendance?: ActivityAttendanceSnapshot | null;
  leave?: ActivityLeaveSnapshot | null;
  now?: Date;
}): ActivityParticipationStatus {
  if (activity.status === "CANCELLED") {
    return "CANCELLED";
  }
  if (leave?.status === "APPROVED") {
    return "APPROVED_LEAVE";
  }
  if (attendance?.startAt && attendance?.endAt) {
    return "COMPLETED";
  }
  if (!activity.requireBothOtps && attendance?.endAt) {
    return "COMPLETED";
  }

  const scheduledEnd = parseActivityDateTimeIST(activity.date, activity.endTime);
  const endCloseMs = scheduledEnd
    ? scheduledEnd.getTime() + Math.max(0, activity.endOtpGraceMinutes) * 60000
    : Number.POSITIVE_INFINITY;
  const isPastEndWindow =
    activity.status === "COMPLETED" || now.getTime() > endCloseMs;

  if (attendance?.startAt && !attendance?.endAt) {
    return isPastEndWindow ? "MISSED" : "IN_PROGRESS";
  }
  if (leave?.status === "PENDING") {
    return isPastEndWindow ? "MISSED" : "PENDING_LEAVE";
  }
  if (isPastEndWindow) {
    return "MISSED";
  }
  return "NOT_STARTED";
}

export interface ActivityDeductionCandidate {
  userId: string;
  pointsDelta: number;
  reason: string;
}

export function evaluateActivityMissedDeductions({
  activity,
  assignedUserIds,
  attendanceByUserId,
  leaveByUserId,
  existingTxnUserIds,
  now = new Date(),
}: {
  activity: ActivityTimingConfig & { id: string; title: string; rewardDeductionEnabled: boolean; rewardDeductionPoints: number };
  assignedUserIds: string[];
  attendanceByUserId: Map<string, ActivityAttendanceSnapshot>;
  leaveByUserId: Map<string, ActivityLeaveSnapshot>;
  existingTxnUserIds: Set<string>;
  now?: Date;
}): ActivityDeductionCandidate[] {
  if (!activity.rewardDeductionEnabled || activity.rewardDeductionPoints <= 0) {
    return [];
  }
  if (activity.status === "CANCELLED" || activity.status === "DRAFT") {
    return [];
  }

  const scheduledEnd = parseActivityDateTimeIST(activity.date, activity.endTime);
  const endCloseMs = scheduledEnd
    ? scheduledEnd.getTime() + Math.max(0, activity.endOtpGraceMinutes) * 60000
    : Number.POSITIVE_INFINITY;
  if (activity.status !== "COMPLETED" && now.getTime() <= endCloseMs) {
    return [];
  }

  const pointsDelta = -Math.abs(activity.rewardDeductionPoints);
  const candidates: ActivityDeductionCandidate[] = [];

  for (const userId of assignedUserIds) {
    if (existingTxnUserIds.has(userId)) continue;
    const leave = leaveByUserId.get(userId) ?? null;
    if (leave?.status === "APPROVED") continue;
    const attendance = attendanceByUserId.get(userId) ?? null;
    const status = resolveActivityParticipationStatus({
      activity,
      attendance,
      leave,
      now,
    });
    if (status === "MISSED") {
      candidates.push({
        userId,
        pointsDelta,
        reason: `Missed activity "${activity.title}" (${activity.date})`,
      });
    }
  }

  return candidates;
}
