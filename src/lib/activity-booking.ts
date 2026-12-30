export const BOOKING_CATEGORIES = [
  { value: "ACADEMICS", label: "Academics", tone: "blue" },
  { value: "PERSONALIZED_SKILLS", label: "Personalized Skills", tone: "indigo" },
  { value: "CLUB_ACTIVITY", label: "Club Activity", tone: "teal" },
  { value: "EVENTS", label: "Events", tone: "amber" },
  { value: "OTHERS", label: "Others", tone: "slate" },
] as const;

export type BookingCategory = (typeof BOOKING_CATEGORIES)[number]["value"];

export const COLLEGE_START_TIME = "08:45";
export const COLLEGE_END_TIME = "16:30";
export const COLLEGE_START_MINUTES = 8 * 60 + 45; // 525 (8:45 AM)
export const COLLEGE_END_MINUTES = 16 * 60 + 30; // 990 (4:30 PM)
export const FULL_DAY_BOOKING_EXEMPT_MINUTES = 360; // 6 hours of booked schedule exempts daily check-in deduction

export function getBookingCategoryMeta(category: string) {
  return (
    BOOKING_CATEGORIES.find((c) => c.value === category) ?? {
      value: "OTHERS" as const,
      label: category || "Others",
      tone: "slate" as const,
    }
  );
}

export function parseHHmmToMinutes(hhmm: string): number | null {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec((hhmm || "").trim());
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

export function format12hTime(hhmm: string): string {
  const mins = parseHHmmToMinutes(hhmm);
  if (mins === null) return hhmm;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  const period = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${period}`;
}

export function validateActivityBookingWindow(params: {
  date: string;
  fromTime: string;
  toTime: string;
  today: string;
  allowAnyTime?: boolean;
}): { ok: true; fromMinutes: number; toMinutes: number } | { ok: false; error: string } {
  const date = (params.date || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return { ok: false, error: "Invalid date format (YYYY-MM-DD)." };
  }
  if (date < params.today) {
    return { ok: false, error: "Cannot book activity slots for past dates." };
  }

  const fromMin = parseHHmmToMinutes(params.fromTime);
  const toMin = parseHHmmToMinutes(params.toTime);
  if (fromMin === null || toMin === null) {
    return { ok: false, error: "Invalid start or end time (HH:mm)." };
  }
  if (!params.allowAnyTime && (fromMin < COLLEGE_START_MINUTES || toMin > COLLEGE_END_MINUTES)) {
    return {
      ok: false,
      error: "Bookings must be within college hours (8:45 AM to 4:30 PM).",
    };
  }
  if (toMin <= fromMin) {
    return { ok: false, error: "End time must be after start time." };
  }
  return { ok: true, fromMinutes: fromMin, toMinutes: toMin };
}

/**
 * Merges overlapping booking intervals on a single day and returns total unique active minutes.
 */
export function computeMergedBookedMinutes(
  bookings: Array<{ fromTime: string; toTime: string; status?: string }>
): number {
  const intervals: Array<[number, number]> = [];
  for (const b of bookings) {
    if (b.status && b.status !== "ACTIVE") continue;
    const s = parseHHmmToMinutes(b.fromTime);
    const e = parseHHmmToMinutes(b.toTime);
    if (s === null || e === null || e <= s) continue;
    intervals.push([s, e]);
  }
  if (intervals.length === 0) return 0;

  intervals.sort((a, b) => a[0] - b[0]);
  let total = 0;
  let [curS, curE] = intervals[0];
  for (let i = 1; i < intervals.length; i++) {
    const [nextS, nextE] = intervals[i];
    if (nextS <= curE) {
      curE = Math.max(curE, nextE);
    } else {
      total += curE - curS;
      curS = nextS;
      curE = nextE;
    }
  }
  total += curE - curS;
  return total;
}

/**
 * Active studio windows between 8:45 AM and 4:30 PM excluding:
 * - Morning break: 10:25 AM – 10:40 AM (625 – 640)
 * - Lunch window:  12:15 PM – 1:45 PM  (735 – 825)
 * - Afternoon break: 3:10 PM – 3:25 PM (910 – 925)
 */
export const STUDIO_ACTIVE_WINDOWS: ReadonlyArray<readonly [number, number]> = [
  [525, 625], // 08:45 – 10:25
  [640, 735], // 10:40 – 12:15
  [825, 910], // 13:45 – 15:10
  [925, 990], // 15:25 – 16:30
];

export const MAX_UNBOOKED_STUDIO_GAP_MINUTES = 15;

/**
 * Computes uncovered active studio minutes (excluding breaks & lunch) after subtracting
 * all ACTIVE self-booked intervals on that day.
 */
export function getUnbookedStudioMinutes(
  bookings: Array<{ fromTime: string; toTime: string; status?: string }>
): { totalUncoveredMinutes: number; maxGapMinutes: number } {
  const booked: Array<[number, number]> = [];
  for (const b of bookings) {
    if (b.status && b.status !== "ACTIVE") continue;
    const s = parseHHmmToMinutes(b.fromTime);
    const e = parseHHmmToMinutes(b.toTime);
    if (s !== null && e !== null && e > s) booked.push([s, e]);
  }

  let remaining: Array<[number, number]> = STUDIO_ACTIVE_WINDOWS.map(([s, e]) => [s, e]);
  for (const [bs, be] of booked) {
    const next: Array<[number, number]> = [];
    for (const [rs, re] of remaining) {
      if (be <= rs || bs >= re) {
        next.push([rs, re]);
      } else {
        if (bs > rs) next.push([rs, bs]);
        if (be < re) next.push([be, re]);
      }
    }
    remaining = next;
  }

  let totalUncoveredMinutes = 0;
  let maxGapMinutes = 0;
  for (const [rs, re] of remaining) {
    const len = re - rs;
    totalUncoveredMinutes += len;
    if (len > maxGapMinutes) maxGapMinutes = len;
  }
  return { totalUncoveredMinutes, maxGapMinutes };
}

/**
 * True when active self-bookings cover the day's active studio windows
 * (excluding breaks & lunch) with <= 15 unbooked minutes remaining.
 */
export function isFullDayCoveredByBookings(
  bookings: Array<{ fromTime: string; toTime: string; status?: string }>
): boolean {
  const { totalUncoveredMinutes, maxGapMinutes } = getUnbookedStudioMinutes(bookings);
  return (
    totalUncoveredMinutes <= MAX_UNBOOKED_STUDIO_GAP_MINUTES &&
    maxGapMinutes <= MAX_UNBOOKED_STUDIO_GAP_MINUTES
  );
}

/**
 * Returns the first ACTIVE booking that overlaps with [fromTime, toTime).
 * Adjacent slots (e.g. 08:45-10:25 and 10:25-12:30) do not overlap.
 */
export function findOverlappingBooking<
  T extends { id?: string; fromTime: string; toTime: string; status?: string },
>(existing: T[], fromTime: string, toTime: string): T | null {
  const newFrom = parseHHmmToMinutes(fromTime);
  const newTo = parseHHmmToMinutes(toTime);
  if (newFrom === null || newTo === null || newTo <= newFrom) return null;

  for (const b of existing) {
    if (b.status && b.status !== "ACTIVE") continue;
    const exFrom = parseHHmmToMinutes(b.fromTime);
    const exTo = parseHHmmToMinutes(b.toTime);
    if (exFrom === null || exTo === null) continue;
    if (newFrom < exTo && newTo > exFrom) {
      return b;
    }
  }
  return null;
}
