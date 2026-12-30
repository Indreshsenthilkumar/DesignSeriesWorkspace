"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Field, Input, Select } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { ACTIVITY_TYPE_LABELS, type ActivityType } from "@/lib/activities";
import {
  BOOKING_CATEGORIES,
  COLLEGE_END_MINUTES,
  COLLEGE_END_TIME,
  COLLEGE_START_MINUTES,
  COLLEGE_START_TIME,
  findOverlappingBooking,
  format12hTime,
  getBookingCategoryMeta,
  getUnbookedStudioMinutes,
  isFullDayCoveredByBookings,
  parseHHmmToMinutes,
  type BookingCategory,
} from "@/lib/activity-booking";
import { addDays, formatDay } from "@/lib/dates";
import { PS_COURSES, PS_LEVEL_GROUPS } from "@/lib/ps-slot";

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
  participationStatus: string;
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

type StudentBookingItem = {
  id: string;
  date: string;
  fromTime: string;
  toTime: string;
  category: string;
  remarks: string;
  course: string;
  level: string;
  status: string;
  psStatus?: string;
  cancelReason: string;
  cancelledAt: string | null;
  createdAt: string;
};

type TimelineEvent =
  | {
      kind: "activity";
      id: string;
      startMin: number;
      endMin: number;
      activity: StudentActivityItem & { displayStatus: string };
    }
  | {
      kind: "booking";
      id: string;
      startMin: number;
      endMin: number;
      booking: StudentBookingItem;
    };

type PositionedEvent = TimelineEvent & {
  col: number;
  totalCols: number;
};

const HOUR_HEIGHT = 64; // px per hour

function formatHourLabel(hour: number): string {
  const period = hour >= 12 ? "PM" : "AM";
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${h12}:00 ${period}`;
}

function formatMinutesAsDuration(mins: number): string {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

function format12hFromIso(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
    timeZone: "Asia/Kolkata",
  });
}

function resolveDisplayStatus(act: StudentActivityItem): string {
  if (act.participationStatus && act.participationStatus !== "NOT_STARTED") {
    return act.participationStatus;
  }
  if (act.status === "ACTIVE" && act.attendance?.startAt && !act.attendance?.endAt) {
    return "IN_PROGRESS";
  }
  if (act.attendance?.startAt && act.attendance?.endAt) {
    return "COMPLETED";
  }
  if (act.leave?.status === "APPROVED") return "APPROVED_LEAVE";
  if (act.leave?.status === "PENDING") return "PENDING_LEAVE";
  return act.participationStatus || "NOT_STARTED";
}

function statusLabel(status: string): string {
  switch (status) {
    case "COMPLETED":
      return "Completed";
    case "IN_PROGRESS":
      return "In Progress";
    case "NOT_STARTED":
      return "Scheduled";
    case "APPROVED_LEAVE":
      return "Approved Leave";
    case "PENDING_LEAVE":
      return "Leave Pending";
    case "MISSED":
      return "Missed";
    default:
      return status;
  }
}

function statusTone(status: string) {
  switch (status) {
    case "COMPLETED":
    case "APPROVED_LEAVE":
      return "green" as const;
    case "IN_PROGRESS":
      return "blue" as const;
    case "NOT_STARTED":
    case "PENDING_LEAVE":
      return "amber" as const;
    case "MISSED":
      return "red" as const;
    default:
      return "slate" as const;
  }
}

function calendarChipStyle(status: string): string {
  switch (status) {
    case "COMPLETED":
      return "border-l-[3px] border-[#1e8e3e] bg-[#e6f4ea] text-[#137333]";
    case "IN_PROGRESS":
      return "border-l-[3px] border-[#1a73e8] bg-[#e8f0fe] text-[#1967d2]";
    case "NOT_STARTED":
      return "border-l-[3px] border-[#f9ab00] bg-[#fef7e0] text-[#b06000]";
    case "PENDING_LEAVE":
      return "border-l-[3px] border-[#e37400] bg-[#feefe3] text-[#b06000]";
    case "APPROVED_LEAVE":
      return "border-l-[3px] border-[#8430ce] bg-[#f3e8fd] text-[#7627bb]";
    case "MISSED":
      return "border-l-[3px] border-[#d93025] bg-[#fce8e6] text-[#c5221f]";
    default:
      return "border-l-[3px] border-[#5f6368] bg-[#f1f3f4] text-[#3c4043]";
  }
}

function bookingChipStyle(category: string, status: string): string {
  if (status === "CANCELLED") {
    return "border-l-[3px] border-[#d93025] bg-[#fce8e6]/80 text-[#c5221f] line-through opacity-75";
  }
  const meta = getBookingCategoryMeta(category);
  switch (meta.tone) {
    case "teal":
      return "border-l-[3px] border-[#1e8e3e] bg-[#e6f4ea] text-[#137333]";
    case "indigo":
      return "border-l-[3px] border-[#8430ce] bg-[#f3e8fd] text-[#7627bb]";
    case "amber":
      return "border-l-[3px] border-[#e37400] bg-[#fef7e0] text-[#b06000]";
    case "slate":
      return "border-l-[3px] border-[#5f6368] bg-[#f1f3f4] text-[#3c4043]";
    default:
      return "border-l-[3px] border-[#1a73e8] bg-[#e8f0fe] text-[#1967d2]";
  }
}

function formatTotalDuration(act: StudentActivityItem): string {
  if (act.attendance?.startAt && act.attendance?.endAt) {
    return act.attendance.durationLabel || `${act.attendance.durationMinutes}m`;
  }
  if (act.participationStatus === "MISSED" && act.attendance?.startAt) {
    return "Incomplete";
  }
  if (act.attendance?.startAt && !act.attendance?.endAt) {
    return "In Progress";
  }
  return "—";
}

function buildCalendarDays(year: number, monthIndex: number) {
  const firstDay = new Date(Date.UTC(year, monthIndex, 1));
  const startWeekday = firstDay.getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const prevMonthDays = new Date(Date.UTC(year, monthIndex, 0)).getUTCDate();

  const cells: Array<{
    dateKey: string;
    dayNum: number;
    inMonth: boolean;
    isWeekend: boolean;
  }> = [];

  for (let i = startWeekday - 1; i >= 0; i--) {
    const d = prevMonthDays - i;
    const prevDate = new Date(Date.UTC(year, monthIndex - 1, d));
    const wd = prevDate.getUTCDay();
    cells.push({
      dateKey: prevDate.toISOString().slice(0, 10),
      dayNum: d,
      inMonth: false,
      isWeekend: wd === 0 || wd === 6,
    });
  }

  for (let d = 1; d <= daysInMonth; d++) {
    const cur = new Date(Date.UTC(year, monthIndex, d));
    const wd = cur.getUTCDay();
    cells.push({
      dateKey: cur.toISOString().slice(0, 10),
      dayNum: d,
      inMonth: true,
      isWeekend: wd === 0 || wd === 6,
    });
  }

  const remaining = (7 - (cells.length % 7)) % 7;
  for (let d = 1; d <= remaining; d++) {
    const nextDate = new Date(Date.UTC(year, monthIndex + 1, d));
    const wd = nextDate.getUTCDay();
    cells.push({
      dateKey: nextDate.toISOString().slice(0, 10),
      dayNum: d,
      inMonth: false,
      isWeekend: wd === 0 || wd === 6,
    });
  }

  return cells;
}

function getWeekDays(anchorDayKey: string): string[] {
  const d = new Date(`${anchorDayKey}T00:00:00Z`);
  const dow = d.getUTCDay();
  const sunday = addDays(anchorDayKey, -dow);
  return Array.from({ length: 7 }, (_, i) => addDays(sunday, i));
}

/**
 * Google Calendar-style column packing so overlapping admin activities
 * and student bookings render side-by-side proportionally.
 */
function layoutTimelineEvents(events: TimelineEvent[]): PositionedEvent[] {
  if (events.length === 0) return [];
  const sorted = [...events].sort(
    (a, b) => a.startMin - b.startMin || b.endMin - a.endMin
  );

  // Connected overlap clusters
  const clusters: TimelineEvent[][] = [];
  let currentCluster: TimelineEvent[] = [];
  let clusterEnd = -1;

  for (const ev of sorted) {
    if (currentCluster.length === 0 || ev.startMin < clusterEnd) {
      currentCluster.push(ev);
      clusterEnd = Math.max(clusterEnd, ev.endMin);
    } else {
      clusters.push(currentCluster);
      currentCluster = [ev];
      clusterEnd = ev.endMin;
    }
  }
  if (currentCluster.length > 0) clusters.push(currentCluster);

  const positioned: PositionedEvent[] = [];
  for (const cluster of clusters) {
    const colEnds: number[] = [];
    const itemsWithCol: Array<{ ev: TimelineEvent; col: number }> = [];

    for (const ev of cluster) {
      let assignedCol = colEnds.findIndex((endMin) => endMin <= ev.startMin);
      if (assignedCol === -1) {
        assignedCol = colEnds.length;
        colEnds.push(ev.endMin);
      } else {
        colEnds[assignedCol] = ev.endMin;
      }
      itemsWithCol.push({ ev, col: assignedCol });
    }

    const totalCols = Math.max(1, colEnds.length);
    for (const item of itemsWithCol) {
      positioned.push({ ...item.ev, col: item.col, totalCols });
    }
  }

  return positioned;
}

export function StudentActivitiesTab() {
  const { push } = useToast();
  const [loading, setLoading] = useState(true);
  const [migrationPending, setMigrationPending] = useState(false);
  const [activities, setActivities] = useState<StudentActivityItem[]>([]);
  const [bookings, setBookings] = useState<StudentBookingItem[]>([]);
  const [approvedLeaves, setApprovedLeaves] = useState<
    Array<{ id: string; leaveType: string; fromDate: string; toDate: string; reason: string }>
  >([]);
  const [viewMode, setViewMode] = useState<"day" | "week" | "month">("day");

  const nowIst = useMemo(() => {
    const d = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
    return {
      year: d.getUTCFullYear(),
      month: d.getUTCMonth(),
      todayKey: d.toISOString().slice(0, 10),
    };
  }, []);

  const [selectedDate, setSelectedDate] = useState(nowIst.todayKey);
  const [calYear, setCalYear] = useState(nowIst.year);
  const [calMonth, setCalMonth] = useState(nowIst.month);
  const [selectedActivity, setSelectedActivity] = useState<StudentActivityItem | null>(null);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [leaveReason, setLeaveReason] = useState("");
  const [leaveBusy, setLeaveBusy] = useState(false);
  const [selectedBooking, setSelectedBooking] = useState<StudentBookingItem | null>(null);
  const [psUpdating, setPsUpdating] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);

  // Book Slot Modal state
  const [bookOpen, setBookOpen] = useState(false);
  const [bookBusy, setBookBusy] = useState(false);
  const [bookForm, setBookForm] = useState<{
    date: string;
    fromTime: string;
    toTime: string;
    category: BookingCategory;
    remarks: string;
    courseName: string;
    level: string;
  }>({
    date: nowIst.todayKey,
    fromTime: COLLEGE_START_TIME,
    toTime: "10:25",
    category: "ACADEMICS",
    remarks: "",
    courseName: "",
    level: "",
  });
  const [courseQuery, setCourseQuery] = useState("");
  const [customCourse, setCustomCourse] = useState("");
  const [courseDropdownOpen, setCourseDropdownOpen] = useState(false);
  const courseContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (
        courseContainerRef.current &&
        !courseContainerRef.current.contains(e.target as Node)
      ) {
        setCourseDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", onOutside);
    return () => document.removeEventListener("mousedown", onOutside);
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [actRes, bookRes, leaveRes] = await Promise.all([
        fetch("/api/activities"),
        fetch("/api/activities/bookings"),
        fetch("/api/leaves"),
      ]);
      const actJson = await actRes.json();
      if (!actRes.ok) throw new Error(actJson.error ?? "Failed to load activities");
      const actPayload = actJson.data ?? actJson;
      setMigrationPending(Boolean(actPayload.migrationPending));
      setActivities(
        (actPayload.activities ?? []).filter(
          (a: StudentActivityItem) => a.status !== "CANCELLED"
        )
      );

      if (bookRes.ok) {
        const bookJson = await bookRes.json();
        const bookPayload = bookJson.data ?? bookJson;
        const rows: StudentBookingItem[] = Array.isArray(bookPayload)
          ? bookPayload
          : (bookPayload.bookings ?? []);
        setBookings(rows.filter((b) => b.status !== "CANCELLED"));
      }
      if (leaveRes.ok) {
        const leaveJson = await leaveRes.json();
        const leaveRows = Array.isArray(leaveJson.data)
          ? leaveJson.data
          : (leaveJson.data?.leaves ?? []);
        setApprovedLeaves(
          leaveRows.filter((l: { status?: string }) => l.status === "APPROVED")
        );
      }
    } catch (err) {
      push({
        kind: "error",
        title: "Failed to load schedule",
        description: err instanceof Error ? err.message : "Unknown error",
      });
    } finally {
      setLoading(false);
    }
  }, [push]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const enrichedActivities = useMemo(
    () =>
      activities.map((a) => ({
        ...a,
        displayStatus: resolveDisplayStatus(a),
      })),
    [activities]
  );

  const activitiesByDate = useMemo(() => {
    const map = new Map<string, (StudentActivityItem & { displayStatus: string })[]>();
    for (const act of enrichedActivities) {
      const list = map.get(act.date) ?? [];
      list.push(act);
      map.set(act.date, list);
    }
    return map;
  }, [enrichedActivities]);

  const bookingsByDate = useMemo(() => {
    const map = new Map<string, StudentBookingItem[]>();
    for (const b of bookings) {
      const list = map.get(b.date) ?? [];
      list.push(b);
      map.set(b.date, list);
    }
    return map;
  }, [bookings]);

  const selectedDayBookings = useMemo(
    () => bookingsByDate.get(selectedDate) ?? [],
    [bookingsByDate, selectedDate]
  );
  const selectedDayActivities = useMemo(
    () => activitiesByDate.get(selectedDate) ?? [],
    [activitiesByDate, selectedDate]
  );

  const selectedDayCoverage = useMemo(() => {
    const active = selectedDayBookings.filter((b) => b.status === "ACTIVE");
    return {
      hasActive: active.length > 0,
      isFullDayExempt: isFullDayCoveredByBookings(active),
      ...getUnbookedStudioMinutes(active),
    };
  }, [selectedDayBookings]);

  // Compute dynamic hour bounds (default 8 AM – 5 PM, expands for earlier/later activities or PS bookings)
  const timelineBounds = useMemo(() => {
    let minHour = 8;
    let maxHour = 17; // 5:00 PM line
    for (const act of selectedDayActivities) {
      const s = parseHHmmToMinutes(act.startTime);
      const e = parseHHmmToMinutes(act.endTime);
      if (s !== null) minHour = Math.min(minHour, Math.floor(s / 60));
      if (e !== null) maxHour = Math.max(maxHour, Math.ceil(e / 60));
    }
    for (const b of selectedDayBookings) {
      const s = parseHHmmToMinutes(b.fromTime);
      const e = parseHHmmToMinutes(b.toTime);
      if (s !== null) minHour = Math.min(minHour, Math.floor(s / 60));
      if (e !== null) maxHour = Math.max(maxHour, Math.ceil(e / 60));
    }
    const hours: number[] = [];
    for (let h = minHour; h < maxHour; h++) {
      hours.push(h);
    }
    return {
      minHour,
      maxHour,
      startMinutes: minHour * 60,
      hours,
      totalHeight: hours.length * HOUR_HEIGHT,
    };
  }, [selectedDayActivities]);

  const positionedDayEvents = useMemo(() => {
    const events: TimelineEvent[] = [];
    for (const act of selectedDayActivities) {
      const s = parseHHmmToMinutes(act.startTime);
      const e = parseHHmmToMinutes(act.endTime);
      if (s === null || e === null || e <= s) continue;
      events.push({ kind: "activity", id: act.id, startMin: s, endMin: e, activity: act });
    }
    for (const b of selectedDayBookings) {
      const s = parseHHmmToMinutes(b.fromTime);
      const e = parseHHmmToMinutes(b.toTime);
      if (s === null || e === null || e <= s) continue;
      events.push({ kind: "booking", id: b.id, startMin: s, endMin: e, booking: b });
    }
    return layoutTimelineEvents(events);
  }, [selectedDayActivities, selectedDayBookings]);

  const modalOverlap = useMemo(() => {
    const dayActive = bookings.filter(
      (b) => b.date === bookForm.date && b.status === "ACTIVE"
    );
    return findOverlappingBooking(dayActive, bookForm.fromTime, bookForm.toTime);
  }, [bookings, bookForm.date, bookForm.fromTime, bookForm.toTime]);

  const modalTimeError = useMemo(() => {
    const s = parseHHmmToMinutes(bookForm.fromTime);
    const e = parseHHmmToMinutes(bookForm.toTime);
    if (s === null || e === null) return "Select valid start and end times.";
    if (
      bookForm.category !== "PERSONALIZED_SKILLS" &&
      (s < COLLEGE_START_MINUTES || e > COLLEGE_END_MINUTES)
    ) {
      return "Bookings must be between 8:45 AM and 4:30 PM (except Personalized Skills).";
    }
    if (e <= s) return "End time must be after start time.";
    return null;
  }, [bookForm.category, bookForm.fromTime, bookForm.toTime]);

  const openBookModal = (dateKey: string, fromTime?: string, toTime?: string) => {
    const safeDate = dateKey < nowIst.todayKey ? nowIst.todayKey : dateKey;
    setBookForm({
      date: safeDate,
      fromTime: fromTime ?? COLLEGE_START_TIME,
      toTime: toTime ?? "10:25",
      category: "ACADEMICS",
      remarks: "",
      courseName: "",
      level: "",
    });
    setCourseQuery("");
    setCustomCourse("");
    setCourseDropdownOpen(false);
    setBookOpen(true);
  };

  const handleHourSlotTap = (hour: number) => {
    if (selectedDate < nowIst.todayKey) {
      push({
        kind: "info",
        title: "Past date",
        description: "You can only book slots for today or future dates.",
      });
      return;
    }
    const clampedFromMin = Math.max(COLLEGE_START_MINUTES, hour * 60);
    const clampedToMin = Math.min(COLLEGE_END_MINUTES, (hour + 1) * 60);
    if (clampedFromMin >= COLLEGE_END_MINUTES || clampedToMin <= clampedFromMin) {
      openBookModal(selectedDate, COLLEGE_START_TIME, "10:25");
      return;
    }
    const fmt = (m: number) =>
      `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
    openBookModal(selectedDate, fmt(clampedFromMin), fmt(clampedToMin));
  };

  const filteredPsCourses = useMemo(() => {
    const q = courseQuery.trim().toLowerCase();
    if (!q) return PS_COURSES.slice(0, 40);
    return PS_COURSES.filter(
      (c) =>
        c.name.toLowerCase().includes(q) || c.category.toLowerCase().includes(q)
    ).slice(0, 40);
  }, [courseQuery]);

  const submitBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (modalTimeError) {
      push({ kind: "error", title: "Invalid timing", description: modalTimeError });
      return;
    }
    if (modalOverlap) {
      push({
        kind: "error",
        title: "Overlapping booking",
        description: `Overlaps with ${format12hTime(modalOverlap.fromTime)} – ${format12hTime(
          modalOverlap.toTime
        )}. Students cannot overlap bookings.`,
      });
      return;
    }

    const resolvedCourse =
      bookForm.courseName === "__OTHER__"
        ? customCourse.trim()
        : bookForm.courseName.trim();

    if (bookForm.category === "PERSONALIZED_SKILLS") {
      if (!resolvedCourse) {
        push({
          kind: "error",
          title: "Course required",
          description: "Select a Personalized Skill course.",
        });
        return;
      }
      if (!bookForm.level.trim()) {
        push({
          kind: "error",
          title: "Level required",
          description: "Select the level for this Personalized Skill slot.",
        });
        return;
      }
    }

    setBookBusy(true);
    try {
      const res = await fetch("/api/activities/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          date: bookForm.date,
          fromTime: bookForm.fromTime,
          toTime: bookForm.toTime,
          category: bookForm.category,
          remarks: bookForm.remarks.trim(),
          course:
            bookForm.category === "PERSONALIZED_SKILLS" ? resolvedCourse : "",
          level:
            bookForm.category === "PERSONALIZED_SKILLS"
              ? bookForm.level.trim()
              : "",
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed to book slot");

      push({
        kind: "success",
        title: "Slot booked",
        description: `${getBookingCategoryMeta(bookForm.category).label} (${format12hTime(
          bookForm.fromTime
        )} – ${format12hTime(bookForm.toTime)})`,
      });
      setBookOpen(false);
      setSelectedDate(bookForm.date);
      await loadAll();
    } catch (err) {
      push({
        kind: "error",
        title: "Booking failed",
        description: err instanceof Error ? err.message : "Could not book slot",
      });
    } finally {
      setBookBusy(false);
    }
  };

  const updatePsStatus = async (bookingId: string, psStatus: "COMPLETED" | "NOT_COMPLETED") => {
    setPsUpdating(true);
    try {
      const res = await fetch("/api/activities/bookings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: bookingId, psStatus }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Could not update status");

      setBookings((prev) =>
        prev.map((b) => (b.id === bookingId ? { ...b, psStatus } : b))
      );
      setSelectedBooking((prev) => (prev && prev.id === bookingId ? { ...prev, psStatus } : prev));
      push({
        kind: "success",
        title: psStatus === "COMPLETED" ? "Marked Completed" : "Marked Not Completed",
        description: "Synced with Personalized Skill & My Skills.",
      });
    } catch (err) {
      push({
        kind: "error",
        title: "Update failed",
        description: err instanceof Error ? err.message : "Could not update PS status",
      });
    } finally {
      setPsUpdating(false);
    }
  };

  const submitActivityLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedActivity) return;
    const reason = leaveReason.trim();
    if (reason.length < 3) {
      push({
        kind: "error",
        title: "Reason required",
        description: "Please enter a brief reason (at least 3 characters).",
      });
      return;
    }

    setLeaveBusy(true);
    try {
      const res = await fetch("/api/leaves", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          leaveType: "Activity Leave",
          activityId: selectedActivity.id,
          fromDate: `${selectedActivity.date}T${selectedActivity.startTime}`,
          toDate: `${selectedActivity.date}T${selectedActivity.endTime}`,
          reason,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error ?? "Failed to apply activity leave");
      }
      push({
        kind: "success",
        title: "Activity Leave submitted",
        description: `Leave request sent for ${selectedActivity.title}.`,
      });
      setLeaveOpen(false);
      setLeaveReason("");
      setSelectedActivity(null);
      await loadAll();
    } catch (err) {
      push({
        kind: "error",
        title: "Leave request failed",
        description: err instanceof Error ? err.message : "Could not submit activity leave",
      });
    } finally {
      setLeaveBusy(false);
    }
  };

  const stepSelectedDate = (deltaDays: number) => {
    const next = addDays(selectedDate, deltaDays);
    setSelectedDate(next);
    const [y, m] = next.split("-").map(Number);
    if (y && m) {
      setCalYear(y);
      setCalMonth(m - 1);
    }
  };

  const goToday = () => {
    setSelectedDate(nowIst.todayKey);
    setCalYear(nowIst.year);
    setCalMonth(nowIst.month);
  };

  const weekDays = useMemo(() => getWeekDays(selectedDate), [selectedDate]);
  const calendarCells = useMemo(
    () => buildCalendarDays(calYear, calMonth),
    [calYear, calMonth]
  );

  const monthTitle = useMemo(
    () =>
      new Date(Date.UTC(calYear, calMonth, 1)).toLocaleDateString("en-US", {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      }),
    [calYear, calMonth]
  );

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
    <div
      className="space-y-3.5"
      style={{ fontFamily: "'Google Sans', 'Google Sans Text', sans-serif" }}
    >
      {/* Clean Google-style Schedule Toolbar */}
      <div className="surface rounded-[16px] p-3.5 sm:p-4 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="inline-flex rounded-full border border-[var(--line-default)] bg-[var(--surface-sunken)] p-0.5">
            {(
              [
                { id: "day", label: "Day" },
                { id: "week", label: "Week" },
                { id: "month", label: "Month" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setViewMode(tab.id)}
                className={`rounded-full px-3.5 py-1 text-[12.5px] font-medium transition-colors cursor-pointer ${
                  viewMode === tab.id
                    ? "bg-[#1a73e8] text-white shadow-xs"
                    : "text-[var(--text-muted)] hover:text-[var(--text-strong)]"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setRulesOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--line-default)] bg-[var(--surface-raised)] px-3 py-1 text-[12px] font-medium text-[var(--text-muted)] hover:border-[#1a73e8] hover:text-[#1a73e8] transition-colors cursor-pointer"
          >
            <Icon name="info" className="h-3.5 w-3.5" />
            <span>Rules</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--line-soft)]">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                stepSelectedDate(viewMode === "week" ? -7 : viewMode === "month" ? -30 : -1)
              }
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--line-default)] bg-[var(--surface-raised)] text-[var(--text-strong)] hover:bg-[var(--surface-sunken)] cursor-pointer"
              aria-label="Previous"
            >
              ‹
            </button>
            <div className="px-2 text-[14px] font-semibold text-[var(--text-strong)]">
              {viewMode === "month" ? monthTitle : formatDay(selectedDate)}
              {selectedDate === nowIst.todayKey && viewMode !== "month" && (
                <span className="ml-2 rounded-full bg-[#e8f0fe] px-2 py-0.5 text-[11px] font-medium text-[#1967d2]">
                  Today
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() =>
                stepSelectedDate(viewMode === "week" ? 7 : viewMode === "month" ? 30 : 1)
              }
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--line-default)] bg-[var(--surface-raised)] text-[var(--text-strong)] hover:bg-[var(--surface-sunken)] cursor-pointer"
              aria-label="Next"
            >
              ›
            </button>
            <Button size="sm" variant="secondary" onClick={goToday} className="rounded-full ml-1">
              Today
            </Button>
          </div>

          <div className="flex items-center gap-2">
            {selectedDayCoverage.hasActive && (
              <Badge tone={selectedDayCoverage.isFullDayExempt ? "green" : "amber"}>
                {selectedDayCoverage.isFullDayExempt
                  ? "Full-Day Check-In Exempt"
                  : `${selectedDayCoverage.totalUncoveredMinutes}m unbooked · Check-In required`}
              </Badge>
            )}
          </div>
        </div>
      </div>

      {loading ? (
        <Card>
          <div className="py-10 text-center text-sm text-[var(--text-muted)]">
            Loading your schedule…
          </div>
        </Card>
      ) : viewMode === "day" ? (
        <div className="surface rounded-[16px] overflow-hidden shadow-xs">
          <div className="flex items-center justify-between border-b border-[var(--line-soft)] bg-[var(--surface-raised)] px-4 py-2.5">
            <span className="text-[12px] text-[var(--text-muted)]">
              Tap any hour between 8:45 AM – 4:30 PM to book (no overlapping self-bookings)
            </span>
            <span className="text-[11.5px] font-medium text-[var(--text-faint)]">
              {positionedDayEvents.length} item{positionedDayEvents.length === 1 ? "" : "s"}
            </span>
          </div>

          {/* Proportional Day Timeline */}
          <div className="relative flex" style={{ height: `${timelineBounds.totalHeight}px` }}>
            {/* Left Hour Labels Column */}
            <div className="w-[72px] sm:w-[84px] shrink-0 border-r border-[var(--line-soft)] bg-[var(--surface-raised)] select-none">
              {timelineBounds.hours.map((hour) => (
                <div
                  key={hour}
                  style={{ height: `${HOUR_HEIGHT}px` }}
                  className="border-b border-[var(--line-soft)] last:border-b-0 px-2 pt-1.5 text-right text-[11px] font-medium text-[var(--text-faint)]"
                >
                  {formatHourLabel(hour)}
                </div>
              ))}
            </div>

            {/* Right Interactive Grid + Positioned Event Cards */}
            <div className="relative flex-1 bg-[var(--surface-raised)]">
              {/* Background Hour Click Targets */}
              {timelineBounds.hours.map((hour) => {
                const canBookHour = hour >= 8 && hour < 17;
                return (
                  <button
                    key={hour}
                    type="button"
                    disabled={!canBookHour}
                    onClick={() => canBookHour && handleHourSlotTap(hour)}
                    style={{ height: `${HOUR_HEIGHT}px` }}
                    className={`block w-full border-b border-[var(--line-soft)] last:border-b-0 text-left transition-colors ${
                      canBookHour
                        ? "hover:bg-[#e8f0fe]/35 cursor-pointer"
                        : "bg-[var(--surface-sunken)]/25 cursor-default"
                    }`}
                    aria-label={canBookHour ? `Book slot at ${formatHourLabel(hour)}` : undefined}
                  />
                );
              })}

              {/* 8:45 AM & 4:30 PM College Window Subtle Markers */}
              {timelineBounds.minHour <= 8 && (
                <div
                  className="pointer-events-none absolute left-0 right-0 border-t border-dashed border-[#1a73e8]/30"
                  style={{
                    top: `${((COLLEGE_START_MINUTES - timelineBounds.startMinutes) / 60) * HOUR_HEIGHT}px`,
                  }}
                />
              )}
              {timelineBounds.maxHour >= 17 && (
                <div
                  className="pointer-events-none absolute left-0 right-0 border-t border-dashed border-[#1a73e8]/30"
                  style={{
                    top: `${((COLLEGE_END_MINUTES - timelineBounds.startMinutes) / 60) * HOUR_HEIGHT}px`,
                  }}
                />
              )}

              {/* Continuously Spanning Event Cards */}
              {positionedDayEvents.map((ev) => {
                const topPx =
                  ((ev.startMin - timelineBounds.startMinutes) / 60) * HOUR_HEIGHT + 2;
                const rawHeightPx = ((ev.endMin - ev.startMin) / 60) * HOUR_HEIGHT - 4;
                const heightPx = Math.max(38, rawHeightPx);
                const widthPct = 100 / ev.totalCols;
                const leftPct = ev.col * widthPct;

                if (ev.kind === "activity") {
                  const act = ev.activity;
                  return (
                    <button
                      key={`act-${act.id}`}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedActivity(act);
                      }}
                      style={{
                        top: `${topPx}px`,
                        height: `${heightPx}px`,
                        left: `calc(${leftPct}% + 6px)`,
                        width: `calc(${widthPct}% - 12px)`,
                      }}
                      className={`absolute z-10 overflow-hidden rounded-[10px] px-3 py-1.5 text-left shadow-xs transition-shadow hover:shadow-md cursor-pointer flex flex-col justify-between ${calendarChipStyle(
                        act.displayStatus
                      )}`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center justify-between gap-2 text-[10.5px] font-semibold uppercase tracking-wide">
                          <span className="truncate">
                            Admin · {statusLabel(act.displayStatus)}
                          </span>
                          <span className="shrink-0">
                            {format12hTime(act.startTime)} – {format12hTime(act.endTime)}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[13px] font-semibold truncate">
                          {act.title}
                        </div>
                      </div>
                      {heightPx >= 64 && (
                        <div className="text-[11px] opacity-80 truncate">
                          {ACTIVITY_TYPE_LABELS[act.activityType as ActivityType] ??
                            act.activityType}
                          {act.location ? ` · ${act.location}` : ` · ${act.mode}`}
                        </div>
                      )}
                    </button>
                  );
                }

                const b = ev.booking;
                const meta = getBookingCategoryMeta(b.category);
                return (
                  <button
                    key={`bk-${b.id}`}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedBooking(b);
                    }}
                    style={{
                      top: `${topPx}px`,
                      height: `${heightPx}px`,
                      left: `calc(${leftPct}% + 6px)`,
                      width: `calc(${widthPct}% - 12px)`,
                    }}
                    className={`absolute z-10 overflow-hidden rounded-[10px] px-3 py-1.5 text-left shadow-xs transition-shadow hover:shadow-md cursor-pointer flex flex-col justify-between ${bookingChipStyle(
                      b.category,
                      b.status
                    )}`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center justify-between gap-2 text-[10.5px] font-semibold uppercase tracking-wide">
                        <span className="truncate">
                          {meta.label}
                          {b.status === "CANCELLED" ? " · Cancelled" : ""}
                        </span>
                        <span className="shrink-0">
                          {format12hTime(b.fromTime)} – {format12hTime(b.toTime)}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[13px] font-semibold truncate">
                        {b.course
                          ? `${b.course}${b.level ? ` · ${b.level}` : ""}`
                          : b.remarks || meta.label}
                      </div>
                    </div>
                    {heightPx >= 64 && (
                      <div className="flex items-center justify-between gap-2 text-[11px] opacity-80">
                        <span className="truncate">
                          {b.course && b.remarks ? b.remarks : "Self-booked"}
                        </span>
                        <span className="shrink-0 font-medium">
                          {b.status === "CANCELLED" ? "Cancelled" : "Admin cancel only"}
                        </span>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      ) : viewMode === "week" ? (
        <div className="space-y-3">
          <div className="grid grid-cols-7 gap-1.5">
            {weekDays.map((dayKey) => {
              const d = new Date(`${dayKey}T00:00:00Z`);
              const wd = d.toLocaleDateString("en-US", {
                weekday: "short",
                timeZone: "UTC",
              });
              const dayNum = d.getUTCDate();
              const isSelected = dayKey === selectedDate;
              const isToday = dayKey === nowIst.todayKey;
              const count =
                (activitiesByDate.get(dayKey)?.length ?? 0) +
                (bookingsByDate.get(dayKey)?.length ?? 0);
              return (
                <button
                  key={dayKey}
                  type="button"
                  onClick={() => setSelectedDate(dayKey)}
                  className={`rounded-[12px] border p-2 text-center transition-colors cursor-pointer ${
                    isSelected
                      ? "border-[#1a73e8] bg-[#e8f0fe] text-[#1967d2]"
                      : "border-[var(--line-soft)] bg-[var(--surface-raised)] text-[var(--text-strong)] hover:bg-[var(--surface-sunken)]"
                  }`}
                >
                  <div className="text-[10.5px] font-semibold uppercase text-[var(--text-faint)]">
                    {wd}
                  </div>
                  <div
                    className={`mx-auto mt-1 inline-flex h-7 w-7 items-center justify-center rounded-full text-[13px] font-bold ${
                      isToday ? "bg-[#1a73e8] text-white" : ""
                    }`}
                  >
                    {dayNum}
                  </div>
                  <div className="mt-1 text-[10px] font-medium text-[var(--text-muted)]">
                    {count > 0 ? `${count} item${count > 1 ? "s" : ""}` : "Free"}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="surface rounded-[16px] p-4 space-y-3 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-[14.5px] font-semibold text-[var(--text-strong)]">
                {formatDay(selectedDate)}
              </h3>
              <Button size="sm" variant="secondary" onClick={() => setViewMode("day")}>
                Open Day Timeline
              </Button>
            </div>

            {selectedDayActivities.length === 0 && selectedDayBookings.length === 0 ? (
              <EmptyState
                title="No bookings or activities"
                description="Tap Book Slot to reserve hours on this day."
                action={
                  selectedDate >= nowIst.todayKey ? (
                    <Button size="sm" icon="plus" onClick={() => openBookModal(selectedDate)}>
                      Book Slot
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {selectedDayActivities.map((act) => (
                  <button
                    key={act.id}
                    type="button"
                    onClick={() => setSelectedActivity(act)}
                    className={`rounded-[10px] p-3 text-left cursor-pointer ${calendarChipStyle(
                      act.displayStatus
                    )}`}
                  >
                    <div className="text-[10.5px] font-bold uppercase">
                      Admin · {statusLabel(act.displayStatus)}
                    </div>
                    <div className="mt-0.5 text-[13.5px] font-semibold">{act.title}</div>
                    <div className="text-[11.5px] opacity-85">
                      {format12hTime(act.startTime)} – {format12hTime(act.endTime)}
                      {act.location ? ` · ${act.location}` : ""}
                    </div>
                  </button>
                ))}
                {selectedDayBookings.map((b) => {
                  const meta = getBookingCategoryMeta(b.category);
                  return (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => setSelectedBooking(b)}
                      className={`rounded-[10px] p-3 text-left cursor-pointer ${bookingChipStyle(
                        b.category,
                        b.status
                      )}`}
                    >
                      <div className="text-[10.5px] font-bold uppercase">
                        {meta.label}
                        {b.status === "CANCELLED" ? " · Cancelled" : ""}
                      </div>
                      <div className="mt-0.5 text-[13.5px] font-semibold">
                        {b.course
                          ? `${b.course}${b.level ? ` · ${b.level}` : ""}`
                          : b.remarks || meta.label}
                      </div>
                      <div className="text-[11.5px] opacity-85">
                        {format12hTime(b.fromTime)} – {format12hTime(b.toTime)}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="surface rounded-[16px] overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <div className="min-w-[660px]">
              <div className="grid grid-cols-7 border-b border-[var(--line-soft)] bg-[var(--surface-sunken)]">
                {["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"].map((day) => (
                  <div
                    key={day}
                    className="border-r border-[var(--line-soft)] last:border-r-0 px-2 py-2 text-center text-[11px] font-semibold tracking-wider text-[var(--text-muted)]"
                  >
                    {day}
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-7">
                {calendarCells.map((cell) => {
                  const dayActs = activitiesByDate.get(cell.dateKey) ?? [];
                  const dayBooks = bookingsByDate.get(cell.dateKey) ?? [];
                  const isToday = cell.dateKey === nowIst.todayKey;
                  return (
                    <div
                      key={cell.dateKey}
                      onClick={() => {
                        setSelectedDate(cell.dateKey);
                        setViewMode("day");
                      }}
                      className={`min-h-[104px] border-b border-r border-[var(--line-soft)] last:border-r-0 p-1.5 transition-colors cursor-pointer ${
                        !cell.inMonth
                          ? "bg-[var(--surface-sunken)]/60"
                          : cell.isWeekend
                          ? "bg-[var(--surface-sunken)]/30"
                          : "bg-[var(--surface-raised)]"
                      }`}
                    >
                      <div className="mb-1 flex items-center justify-center">
                        <span
                          className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-[11.5px] font-semibold ${
                            isToday
                              ? "bg-[#1a73e8] text-white shadow-xs"
                              : cell.inMonth
                              ? "text-[var(--text-strong)]"
                              : "text-[var(--text-faint)]"
                          }`}
                        >
                          {cell.dayNum}
                        </span>
                      </div>
                      <div className="space-y-1">
                        {dayActs.map((act) => (
                          <button
                            key={act.id}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedActivity(act);
                            }}
                            className={`w-full truncate rounded-[5px] px-1.5 py-0.5 text-left text-[10.5px] font-medium hover:opacity-85 cursor-pointer ${calendarChipStyle(
                              act.displayStatus
                            )}`}
                          >
                            {format12hTime(act.startTime)} {act.title}
                          </button>
                        ))}
                        {dayBooks.map((b) => (
                          <button
                            key={b.id}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedBooking(b);
                            }}
                            className={`w-full truncate rounded-[5px] px-1.5 py-0.5 text-left text-[10.5px] font-medium hover:opacity-85 cursor-pointer ${bookingChipStyle(
                              b.category,
                              b.status
                            )}`}
                          >
                            {format12hTime(b.fromTime)}{" "}
                            {b.course || b.remarks || getBookingCategoryMeta(b.category).label}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Simple Google-style Book Activity Slot Modal */}
      <Modal
        open={bookOpen}
        onClose={() => setBookOpen(false)}
        title="Book Activity Slot"
        footer={
          <div className="flex w-full items-center justify-end gap-2">
            <Button
              variant="secondary"
              onClick={() => setBookOpen(false)}
              disabled={bookBusy}
              className="flex-1 sm:flex-initial rounded-full"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="student-booking-form"
              loading={bookBusy}
              disabled={Boolean(modalTimeError) || Boolean(modalOverlap)}
              icon={bookBusy ? undefined : "check"}
              className="flex-1 sm:flex-initial rounded-full"
            >
              Book Slot
            </Button>
          </div>
        }
      >
        <form
          id="student-booking-form"
          onSubmit={submitBooking}
          className="space-y-4"
          style={{ fontFamily: "'Google Sans', 'Google Sans Text', sans-serif" }}
        >
          <div>
            <div className="mb-1.5 text-[12px] font-medium text-[var(--text-strong)]">
              Category <span className="text-[#d93025]">*</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {BOOKING_CATEGORIES.map((c) => {
                const active = bookForm.category === c.value;
                return (
                  <button
                    key={c.value}
                    type="button"
                    onClick={() =>
                      setBookForm((prev) => ({ ...prev, category: c.value }))
                    }
                    className={`rounded-full border px-3 py-1.5 text-[12px] font-medium transition-colors cursor-pointer ${
                      active
                        ? "border-[#1a73e8] bg-[#1a73e8] text-white"
                        : "border-[var(--line-default)] bg-[var(--surface-raised)] text-[var(--text-muted)] hover:text-[var(--text-strong)]"
                    }`}
                  >
                    {c.label}
                  </button>
                );
              })}
            </div>
          </div>

          {bookForm.category === "PERSONALIZED_SKILLS" && (
            <div className="space-y-3 rounded-[12px] border border-[var(--line-soft)] bg-[var(--surface-sunken)] p-3">
              <Field label="Course Name" htmlFor="bk-course" required>
                <div ref={courseContainerRef} className="relative space-y-2">
                  <Input
                    id="bk-course"
                    value={courseQuery}
                    onFocus={() => setCourseDropdownOpen(true)}
                    onChange={(e) => {
                      const val = e.target.value;
                      setCourseQuery(val);
                      setCourseDropdownOpen(true);
                      const exact = PS_COURSES.find(
                        (c) => c.name.toLowerCase() === val.trim().toLowerCase()
                      );
                      setBookForm((prev) => ({
                        ...prev,
                        courseName: exact ? exact.name : "",
                      }));
                      if (!exact) setCustomCourse("");
                    }}
                    placeholder="Search PS course…"
                  />
                  {courseDropdownOpen && (
                    <div className="max-h-44 overflow-y-auto rounded-[10px] border border-[var(--line-default)] bg-[var(--surface-raised)] shadow-md">
                      {filteredPsCourses.map((c) => (
                        <button
                          key={c.name}
                          type="button"
                          onClick={() => {
                            setBookForm((prev) => ({ ...prev, courseName: c.name }));
                            setCourseQuery(c.name);
                            setCustomCourse("");
                            setCourseDropdownOpen(false);
                          }}
                          className="flex w-full items-center justify-between px-3 py-2 text-left text-[12.5px] hover:bg-[var(--surface-sunken)] cursor-pointer"
                        >
                          <span className="font-medium text-[var(--text-strong)]">
                            {c.name}
                          </span>
                          <span className="text-[11px] text-[var(--text-faint)]">
                            {c.category}
                          </span>
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => {
                          setBookForm((prev) => ({
                            ...prev,
                            courseName: "__OTHER__",
                          }));
                          setCourseQuery("Other (Custom Course)");
                          setCourseDropdownOpen(false);
                        }}
                        className="w-full border-t border-[var(--line-soft)] px-3 py-2 text-left text-[12.5px] font-semibold text-[#1a73e8] hover:bg-[var(--surface-sunken)] cursor-pointer"
                      >
                        + Other (Enter custom course)
                      </button>
                    </div>
                  )}
                  {bookForm.courseName === "__OTHER__" && (
                    <Input
                      value={customCourse}
                      onChange={(e) => setCustomCourse(e.target.value)}
                      placeholder="Enter custom course name…"
                    />
                  )}
                </div>
              </Field>

              <Field label="Level" htmlFor="bk-level" required>
                <Select
                  id="bk-level"
                  value={bookForm.level}
                  onChange={(e) =>
                    setBookForm((prev) => ({ ...prev, level: e.target.value }))
                  }
                >
                  <option value="">Select level…</option>
                  {PS_LEVEL_GROUPS.map((grp) => (
                    <optgroup key={grp.label} label={grp.label}>
                      {grp.levels.map((lv) => (
                        <option key={lv} value={lv}>
                          {lv}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </Select>
              </Field>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field label="Date" htmlFor="bk-date" required>
              <Input
                id="bk-date"
                type="date"
                min={nowIst.todayKey}
                value={bookForm.date}
                onChange={(e) =>
                  setBookForm((prev) => ({ ...prev, date: e.target.value }))
                }
              />
            </Field>
            <Field label="From" htmlFor="bk-from" required>
              <Input
                id="bk-from"
                type="time"
                min={
                  bookForm.category === "PERSONALIZED_SKILLS"
                    ? undefined
                    : COLLEGE_START_TIME
                }
                max={bookForm.category === "PERSONALIZED_SKILLS" ? undefined : "16:29"}
                value={bookForm.fromTime}
                onChange={(e) =>
                  setBookForm((prev) => ({ ...prev, fromTime: e.target.value }))
                }
              />
            </Field>
            <Field label="To" htmlFor="bk-to" required>
              <Input
                id="bk-to"
                type="time"
                min={bookForm.category === "PERSONALIZED_SKILLS" ? undefined : "08:46"}
                max={
                  bookForm.category === "PERSONALIZED_SKILLS"
                    ? undefined
                    : COLLEGE_END_TIME
                }
                value={bookForm.toTime}
                onChange={(e) =>
                  setBookForm((prev) => ({ ...prev, toTime: e.target.value }))
                }
              />
            </Field>
          </div>

          {bookForm.category !== "PERSONALIZED_SKILLS" && (
            <div className="flex items-center justify-between text-[11.5px] text-[var(--text-muted)]">
              <span>College hours: 8:45 AM – 4:30 PM</span>
              <button
                type="button"
                onClick={() =>
                  setBookForm((prev) => ({
                    ...prev,
                    fromTime: COLLEGE_START_TIME,
                    toTime: COLLEGE_END_TIME,
                  }))
                }
                className="font-medium text-[#1a73e8] hover:underline cursor-pointer"
              >
                Use Full Day (8:45 – 4:30)
              </button>
            </div>
          )}

          {(modalTimeError || modalOverlap) && (
            <div className="rounded-[10px] border border-[#d93025]/30 bg-[#fce8e6] px-3 py-2 text-[12px] text-[#c5221f]">
              {modalTimeError
                ? modalTimeError
                : modalOverlap
                ? `Overlaps with your existing booking (${format12hTime(
                    modalOverlap.fromTime
                  )} – ${format12hTime(modalOverlap.toTime)}). Choose a free time slot.`
                : null}
            </div>
          )}

          <Field label="Remarks (Optional)" htmlFor="bk-remarks">
            <Input
              id="bk-remarks"
              value={bookForm.remarks}
              onChange={(e) =>
                setBookForm((prev) => ({ ...prev, remarks: e.target.value }))
              }
              placeholder="Optional note…"
            />
          </Field>
        </form>
      </Modal>

      {/* Activity & Booking Rules Overlay Modal */}
      <Modal
        open={rulesOpen}
        onClose={() => setRulesOpen(false)}
        title="Activity & Attendance Rules"
        size="md"
      >
        <div
          className="space-y-3 text-[13px] text-[var(--text-muted)]"
          style={{ fontFamily: "'Google Sans', 'Google Sans Text', sans-serif" }}
        >
          <div className="rounded-[12px] border border-[var(--line-soft)] bg-[var(--surface-sunken)] p-3 space-y-2">
            <p>
              <strong className="text-[var(--text-strong)]">1. Booking Window:</strong>{" "}
              Academics, Club Activity, Events &amp; Others can be booked between{" "}
              <strong className="text-[var(--text-strong)]">8:45 AM – 4:30 PM</strong>.
              Personalized Skills can be booked for any time.
            </p>
            <p>
              <strong className="text-[var(--text-strong)]">2. Break &amp; Lunch Exclusion:</strong>{" "}
              Morning break (<strong className="text-[var(--text-strong)]">10:25–10:40 AM</strong>),
              Lunch (<strong className="text-[var(--text-strong)]">12:15–1:45 PM</strong>), and
              Afternoon break (<strong className="text-[var(--text-strong)]">3:10–3:25 PM</strong>) are
              excluded automatically.
            </p>
            <p>
              <strong className="text-[var(--text-strong)]">3. Check-In / Out Requirement:</strong>{" "}
              If more than <strong className="text-[var(--text-strong)]">15 minutes</strong> of
              active studio time (outside breaks/lunch) is unbooked, you must Check-In &amp; Check-Out,
              otherwise Missed Check-In/Out RP deduction applies.
            </p>
            <p>
              <strong className="text-[var(--text-strong)]">4. Admin-Assigned Activities:</strong>{" "}
              Start &amp; End OTPs are mandatory for Admin-assigned activities even if you have a
              self-booked slot (missed OTPs deduct RP unless covered by an approved leave).
            </p>
            <p>
              <strong className="text-[var(--text-strong)]">5. No Overlaps &amp; Admin Cancel:</strong>{" "}
              Students cannot overlap self-bookings; once booked, only an Admin can cancel.
            </p>
          </div>
        </div>
      </Modal>

      {/* Self-Booked Slot Detail Modal */}
      <Modal
        open={Boolean(selectedBooking)}
        onClose={() => setSelectedBooking(null)}
        title={
          selectedBooking
            ? getBookingCategoryMeta(selectedBooking.category).label
            : "Booking Details"
        }
      >
        {selectedBooking && (
          <div
            className="space-y-3"
            style={{ fontFamily: "'Google Sans', 'Google Sans Text', sans-serif" }}
          >
            <div className="flex items-center justify-between rounded-[12px] border border-[var(--line-soft)] bg-[var(--surface-sunken)] px-3.5 py-2.5">
              <span className="text-[12.5px] font-semibold text-[var(--text-strong)]">
                {formatDay(selectedBooking.date)}
              </span>
              <Badge tone={selectedBooking.status === "CANCELLED" ? "red" : "green"} dot>
                {selectedBooking.status === "CANCELLED" ? "Cancelled by Admin" : "Booked"}
              </Badge>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="rounded-[10px] border border-[var(--line-soft)] bg-[var(--surface-raised)] p-3">
                <div className="text-[11px] text-[var(--text-faint)]">Timing</div>
                <div className="mt-0.5 text-[13px] font-semibold text-[var(--text-strong)]">
                  {format12hTime(selectedBooking.fromTime)} –{" "}
                  {format12hTime(selectedBooking.toTime)}
                </div>
              </div>
              <div className="rounded-[10px] border border-[var(--line-soft)] bg-[var(--surface-raised)] p-3">
                <div className="text-[11px] text-[var(--text-faint)]">Category</div>
                <div className="mt-0.5 text-[13px] font-semibold text-[var(--text-strong)]">
                  {getBookingCategoryMeta(selectedBooking.category).label}
                </div>
              </div>
            </div>

            {selectedBooking.course && (
              <div className="rounded-[10px] border border-[var(--line-soft)] bg-[var(--surface-sunken)] p-3 text-xs space-y-2.5">
                <div>
                  <div className="text-[11px] text-[var(--text-faint)]">
                    Personalized Skill Course &amp; Level
                  </div>
                  <div className="mt-0.5 text-[13px] font-semibold text-[var(--text-strong)]">
                    {selectedBooking.course}
                    {selectedBooking.level ? ` · ${selectedBooking.level}` : ""}
                  </div>
                </div>

                {selectedBooking.category === "PERSONALIZED_SKILLS" && (
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--line-soft)]">
                    <span className="text-[11.5px] font-medium text-[var(--text-muted)]">
                      Update Status
                    </span>
                    <div className="inline-flex items-center gap-1 rounded-full border border-[var(--line-default)] bg-[var(--surface-raised)] p-0.5">
                      <button
                        type="button"
                        disabled={psUpdating}
                        onClick={() => updatePsStatus(selectedBooking.id, "COMPLETED")}
                        className={`rounded-full px-3 py-1 text-[11.5px] font-semibold transition-colors cursor-pointer disabled:opacity-60 ${
                          selectedBooking.psStatus === "COMPLETED"
                            ? "bg-emerald-600 text-white"
                            : "text-[var(--text-muted)] hover:text-[var(--text-strong)]"
                        }`}
                      >
                        Completed
                      </button>
                      <button
                        type="button"
                        disabled={psUpdating}
                        onClick={() => updatePsStatus(selectedBooking.id, "NOT_COMPLETED")}
                        className={`rounded-full px-3 py-1 text-[11.5px] font-semibold transition-colors cursor-pointer disabled:opacity-60 ${
                          selectedBooking.psStatus === "NOT_COMPLETED"
                            ? "bg-rose-600 text-white"
                            : "text-[var(--text-muted)] hover:text-[var(--text-strong)]"
                        }`}
                      >
                        Not Completed
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {selectedBooking.remarks && (
              <div className="rounded-[10px] border border-[var(--line-soft)] bg-[var(--surface-sunken)] p-3 text-xs">
                <div className="text-[11px] text-[var(--text-faint)]">Remarks</div>
                <div className="mt-0.5 text-[13px] text-[var(--text-default)]">
                  {selectedBooking.remarks}
                </div>
              </div>
            )}

            {selectedBooking.status === "CANCELLED" ? (
              <div className="rounded-[10px] border border-[#d93025]/25 bg-[#fce8e6] p-3 text-xs text-[#c5221f]">
                <strong>Cancelled by Admin:</strong>{" "}
                {selectedBooking.cancelReason || "Cancelled by administrator."}
              </div>
            ) : (
              <div className="rounded-[10px] border border-[var(--line-soft)] bg-[var(--surface-sunken)] p-3 text-[12px] text-[var(--text-muted)]">
                Self-booked slots are locked and can only be cancelled by an Admin.
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Admin Activity Details Modal (12-hour format) */}
      <Modal
        open={Boolean(selectedActivity)}
        onClose={() => {
          setSelectedActivity(null);
          setLeaveOpen(false);
          setLeaveReason("");
        }}
        title={selectedActivity?.title ?? "Activity Details"}
      >
        {selectedActivity &&
          (() => {
            const dispStatus = resolveDisplayStatus(selectedActivity);
            return (
              <div
                className="space-y-4"
                style={{ fontFamily: "'Google Sans', 'Google Sans Text', sans-serif" }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[var(--line-soft)] bg-[var(--surface-sunken)] px-3.5 py-2.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#1a73e8]">
                    <Icon name="calendar" className="h-3.5 w-3.5" />
                    <span>
                      {ACTIVITY_TYPE_LABELS[selectedActivity.activityType as ActivityType] ??
                        selectedActivity.activityType}{" "}
                      · {selectedActivity.mode}
                    </span>
                  </div>
                  <Badge tone={statusTone(dispStatus)} dot>
                    {statusLabel(dispStatus)}
                  </Badge>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div className="rounded-[10px] border border-[var(--line-soft)] bg-[var(--surface-raised)] p-3">
                    <div className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-faint)]">
                      Scheduled Date &amp; Time
                    </div>
                    <div className="mt-1 text-[13px] font-semibold text-[var(--text-strong)]">
                      {selectedActivity.date}
                    </div>
                    <div className="text-[12px] text-[var(--text-muted)]">
                      {format12hTime(selectedActivity.startTime)} –{" "}
                      {format12hTime(selectedActivity.endTime)}
                    </div>
                  </div>

                  <div className="rounded-[10px] border border-[var(--line-soft)] bg-[var(--surface-raised)] p-3">
                    <div className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-faint)]">
                      Location / Mode
                    </div>
                    <div className="mt-1 text-[13px] font-semibold text-[var(--text-strong)]">
                      {selectedActivity.location || selectedActivity.mode}
                    </div>
                    <div className="text-[12px] text-[var(--text-muted)]">
                      {selectedActivity.mode} Session
                    </div>
                  </div>
                </div>

                {selectedActivity.description && (
                  <div className="rounded-[10px] border border-[var(--line-soft)] bg-[var(--surface-sunken)] p-3 text-[12.5px] text-[var(--text-default)]">
                    {selectedActivity.description}
                  </div>
                )}

                <div className="rounded-[12px] border border-[var(--line-soft)] bg-[var(--surface-sunken)] p-3.5">
                  <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-faint)]">
                    Your Attendance Summary
                  </div>
                  <div className="grid grid-cols-3 gap-3 text-xs">
                    <div className="rounded-[8px] bg-[var(--surface-raised)] p-2.5 border border-[var(--line-soft)]">
                      <div className="text-[11px] text-[var(--text-faint)]">Start Time</div>
                      <div className="mt-0.5 text-[13px] font-semibold text-[var(--text-strong)]">
                        {format12hFromIso(selectedActivity.attendance?.startAt)}
                      </div>
                    </div>
                    <div className="rounded-[8px] bg-[var(--surface-raised)] p-2.5 border border-[var(--line-soft)]">
                      <div className="text-[11px] text-[var(--text-faint)]">End Time</div>
                      <div className="mt-0.5 text-[13px] font-semibold text-[var(--text-strong)]">
                        {format12hFromIso(selectedActivity.attendance?.endAt)}
                      </div>
                    </div>
                    <div className="rounded-[8px] bg-[var(--surface-raised)] p-2.5 border border-[var(--line-soft)]">
                      <div className="text-[11px] text-[var(--text-faint)]">Total Duration</div>
                      <div
                        className={`mt-0.5 text-[13px] font-semibold ${
                          dispStatus === "MISSED"
                            ? "text-[#c5221f]"
                            : dispStatus === "COMPLETED"
                            ? "text-[#137333]"
                            : "text-[#1a73e8]"
                        }`}
                      >
                        {formatTotalDuration(selectedActivity)}
                      </div>
                    </div>
                  </div>
                </div>

                {(() => {
                  const actStartMs = new Date(`${selectedActivity.date}T${selectedActivity.startTime}:00+05:30`).getTime();
                  const actEndMs = new Date(`${selectedActivity.date}T${selectedActivity.endTime}:00+05:30`).getTime();
                  const coveringApprovedLeave =
                    !selectedActivity.leave &&
                    approvedLeaves.find((lr) => {
                      const fromStr = lr.fromDate.includes("T") ? `${lr.fromDate}:00+05:30` : `${lr.fromDate}T00:00:00+05:30`;
                      const toStr = lr.toDate.includes("T") ? `${lr.toDate}:00+05:30` : `${lr.toDate}T23:59:59+05:30`;
                      const lf = new Date(fromStr).getTime();
                      const lt = new Date(toStr).getTime();
                      return !Number.isNaN(lf) && !Number.isNaN(lt) && lf <= actEndMs + 3600000 && lt >= actStartMs - 3600000;
                    });
                  const effectiveLeave = selectedActivity.leave ?? (coveringApprovedLeave
                    ? {
                        status: "APPROVED",
                        reason: `${coveringApprovedLeave.leaveType}${coveringApprovedLeave.reason ? `: ${coveringApprovedLeave.reason}` : ""}`,
                        reviewNote: "Covered by active approved leave — no Activity Leave needed",
                      }
                    : null);
                  return effectiveLeave ? (
                  <div className="rounded-[10px] border border-[var(--line-soft)] bg-[#fef7e0] p-3 text-xs text-[#3c4043]">
                    <strong>Leave Covered ({effectiveLeave.status}):</strong>{" "}
                    {effectiveLeave.reason}
                    {effectiveLeave.reviewNote
                      ? ` · ${effectiveLeave.reviewNote}`
                      : ""}
                  </div>
                ) : selectedActivity.status !== "COMPLETED" &&
                  selectedActivity.status !== "CANCELLED" &&
                  !selectedActivity.attendance?.startAt ? (
                  leaveOpen ? (
                    <form
                      onSubmit={submitActivityLeave}
                      className="rounded-[12px] border border-[#1a73e8]/30 bg-[#e8f0fe]/40 p-3.5 space-y-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[12.5px] font-semibold text-[#1a73e8]">
                          Apply Activity Leave (Auto-filled)
                        </span>
                        <button
                          type="button"
                          onClick={() => setLeaveOpen(false)}
                          className="text-[11.5px] text-[var(--text-muted)] hover:text-[var(--text-strong)] cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11.5px] text-[var(--text-muted)]">
                        <div className="rounded-[8px] bg-[var(--surface-raised)] px-2.5 py-1.5 border border-[var(--line-soft)]">
                          <span className="text-[10px] uppercase text-[var(--text-faint)] block">
                            Activity
                          </span>
                          <span className="font-semibold text-[var(--text-strong)] truncate block">
                            {selectedActivity.title}
                          </span>
                        </div>
                        <div className="rounded-[8px] bg-[var(--surface-raised)] px-2.5 py-1.5 border border-[var(--line-soft)]">
                          <span className="text-[10px] uppercase text-[var(--text-faint)] block">
                            Date &amp; Timing
                          </span>
                          <span className="font-semibold text-[var(--text-strong)]">
                            {selectedActivity.date} · {format12hTime(selectedActivity.startTime)} –{" "}
                            {format12hTime(selectedActivity.endTime)}
                          </span>
                        </div>
                      </div>
                      <Field label="Reason for Activity Leave" htmlFor="act-leave-reason" required>
                        <Input
                          id="act-leave-reason"
                          value={leaveReason}
                          onChange={(e) => setLeaveReason(e.target.value)}
                          placeholder="Enter reason for missing this activity…"
                        />
                      </Field>
                      <div className="flex justify-end">
                        <Button type="submit" size="sm" loading={leaveBusy} className="rounded-full">
                          Submit Activity Leave
                        </Button>
                      </div>
                    </form>
                  ) : (
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <Link
                        href="/checkin?scan=1"
                        prefetch={false}
                        className="inline-flex items-center gap-1.5 rounded-full bg-[#1a73e8] px-4 py-1.5 text-[12.5px] font-semibold text-white shadow-xs hover:bg-[#1967d2] transition-colors"
                      >
                        <Icon name="qr" className="h-3.5 w-3.5" />
                        <span>
                          {selectedActivity.attendance?.startAt
                            ? "End OTP · Scan QR"
                            : "Start OTP · Scan QR"}
                        </span>
                      </Link>
                      {!selectedActivity.attendance?.startAt && (
                        <Button
                          size="sm"
                          variant="secondary"
                          icon="calendar"
                          onClick={() => setLeaveOpen(true)}
                          className="rounded-full"
                        >
                          Apply Activity Leave
                        </Button>
                      )}
                    </div>
                  )
                ) : selectedActivity.status !== "COMPLETED" &&
                  selectedActivity.status !== "CANCELLED" &&
                  !selectedActivity.leave &&
                  selectedActivity.attendance?.startAt &&
                  !selectedActivity.attendance?.endAt ? (
                  <div className="flex justify-end">
                    <Link
                      href="/checkin?scan=1"
                      prefetch={false}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#1a73e8] px-4 py-1.5 text-[12.5px] font-semibold text-white shadow-xs hover:bg-[#1967d2] transition-colors"
                    >
                      <Icon name="qr" className="h-3.5 w-3.5" />
                      <span>End OTP · Scan QR</span>
                    </Link>
                  </div>
                ) : null;
                })()}
              </div>
            );
          })()}
      </Modal>
    </div>
  );
}
