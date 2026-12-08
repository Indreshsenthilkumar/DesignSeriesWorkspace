import { randomBytes } from "node:crypto";

const IST_TIME_FMT = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  hour: "2-digit",
  minute: "2-digit",
  hour12: true,
});

export function generateDynamicQrToken(type: "CHECK_IN" | "CHECK_OUT"): string {
  const prefix = type === "CHECK_IN" ? "CI" : "CO";
  return `${prefix}-${randomBytes(12).toString("base64url")}`;
}

export function extractQrTokenFromScan(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  try {
    if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
      const url = new URL(trimmed);
      const q = url.searchParams.get("qr");
      if (q) return q.trim();
    }
  } catch {
    /* ignore URL parse error */
  }
  if (trimmed.toLowerCase().startsWith("checkin://")) {
    return trimmed.slice("checkin://".length).trim();
  }
  return trimmed;
}

export function formatIstTime(isoOrDate: Date | string | null | undefined): string {
  if (!isoOrDate) return "—";
  const d = typeof isoOrDate === "string" ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(d.getTime())) return "—";
  return IST_TIME_FMT.format(d).toUpperCase();
}

export function formatDurationMinutes(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || minutes < 0) return "—";
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hrs === 0) return `${mins}m`;
  if (mins === 0) return `${hrs}h`;
  return `${hrs}h ${mins}m`;
}

export function computeDurationMinutes(
  checkInAt: Date | null | undefined,
  checkOutAt: Date | null | undefined
): number | null {
  if (!checkInAt || !checkOutAt) return null;
  const diffMs = checkOutAt.getTime() - checkInAt.getTime();
  if (diffMs < 0) return 0;
  return Math.round(diffMs / 60000);
}
