import { minutesSinceMidnight, toDayKey } from "./dates";

export function parseTimeMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return 0;
  return h * 60 + m;
}

/**
 * True once the PS Slot's end time (`toTime` on `date`, IST) has been reached.
 */
export function hasSlotEnded(date: string, toTime: string, now?: Date): boolean {
  const ref = now ?? new Date();
  const istParts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(ref);
  const get = (t: string) => istParts.find((p) => p.type === t)?.value ?? "00";
  const todayKey = now ? `${get("year")}-${get("month")}-${get("day")}` : toDayKey();
  const nowMinutes = now ? (Number(get("hour")) % 24) * 60 + Number(get("minute")) : minutesSinceMidnight();

  if (date < todayKey) return true;
  if (date > todayKey) return false;
  return nowMinutes >= parseTimeMinutes(toTime);
}

export function formatCourseWithLevel(courseName: string, level: string): string {
  const c = courseName.trim();
  const l = level.trim();
  if (!l) return c;
  return `${c} — ${l}`;
}

export function splitCourseAndLevel(destination: string): { courseName: string; level: string } {
  const idx = destination.indexOf(" — ");
  if (idx === -1) return { courseName: destination, level: "" };
  return {
    courseName: destination.slice(0, idx),
    level: destination.slice(idx + 3),
  };
}

export type PsSlotDisplayState = "COMPLETED" | "NOT_COMPLETED" | "AWAITING_STATUS" | "SCHEDULED";

export function getPsSlotDisplayState(status: string, date: string, toTime: string, now?: Date): PsSlotDisplayState {
  if (status === "COMPLETED") return "COMPLETED";
  if (status === "NOT_COMPLETED" || status === "REJECTED") return "NOT_COMPLETED";
  return hasSlotEnded(date, toTime, now) ? "AWAITING_STATUS" : "SCHEDULED";
}

export const PS_LEVEL_SUGGESTIONS = [
  "Level 1",
  "Level 2",
  "Level 3",
  "Level 4",
  "Level 5",
  "Level 6",
] as const;
