import { unstable_cache } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getLeaveMinutesOnDay, parseDateTimeBoundary } from "@/lib/attendance-leave";
import { resolveActivityParticipationStatus } from "@/lib/activities";
import { isFullDayCoveredByBookings } from "@/lib/activity-booking";
import {
  CHECKIN_REWARD_CUTOFF_MINUTES,
  DEFAULT_EXCESS_LEAVE_DEDUCTION,
  DEFAULT_MONTHLY_FREE_LEAVE_ALLOWANCE,
  DEFAULT_REWARD_DEDUCTION,
  isWorklogExtensionActive,
  roundRewardScore,
} from "@/lib/constants";
import {
  addDays,
  endOfSundayWeek,
  fromDayKey,
  minutesSinceMidnight,
  startOfMonth,
  startOfSundayWeek,
  toDayKey,
} from "@/lib/dates";
import { doesHolidayApplyToUser } from "@/lib/holidays";
import {
  getAllowanceUsageByMonth,
  parseNonWorkingWeekdays,
  roundLeaveDays,
} from "@/lib/leave-allowance";
import { WEEKLY_LINKEDIN_TARGET } from "@/lib/linkedin";
import { sendUserPush } from "@/lib/push";

export type RewardCategory =
  | "CHECKIN"
  | "LINKEDIN"
  | "WORKLOG"
  | "EXTENSION"
  | "LEAVE"
  | "TASK"
  | "MANUAL";

export const CORE_REWARD_RULES = {
  CHECKIN_CHECKOUT_MISSED: {
    code: "CHECKIN_CHECKOUT_MISSED",
    name: "Missed Check-In or Check-Out",
    category: "CHECKIN" as RewardCategory,
    description:
      "Deducted on Mon–Sat working days (excluding Scheduled Holidays and any active approved leave type) if Check-In or final Check-Out is not completed by 4:35 PM IST.",
    defaultPoints: DEFAULT_REWARD_DEDUCTION,
    defaultGracePeriodDays: 0,
  },
  LINKEDIN_WEEKLY_TARGET_MISSED: {
    code: "LINKEDIN_WEEKLY_TARGET_MISSED",
    name: "Weekly LinkedIn Target Missed",
    category: "LINKEDIN" as RewardCategory,
    description: `Deducted for completed Sun–Sat weeks inside the calculation window when fewer than ${WEEKLY_LINKEDIN_TARGET} LinkedIn posts are submitted.`,
    defaultPoints: DEFAULT_REWARD_DEDUCTION,
    defaultGracePeriodDays: 0,
  },
  LINKEDIN_PEER_LOW_SCORE: {
    code: "LINKEDIN_PEER_LOW_SCORE",
    name: "LinkedIn Post Low Peer Evaluation Score",
    category: "LINKEDIN" as RewardCategory,
    description:
      "Deducted when a submitted LinkedIn post receives an average peer evaluation score below the configured passing threshold.",
    defaultPoints: DEFAULT_REWARD_DEDUCTION,
    defaultGracePeriodDays: 0,
  },
  LINKEDIN_PEER_EVAL_MISSED: {
    code: "LINKEDIN_PEER_EVAL_MISSED",
    name: "Missed LinkedIn Peer Evaluation",
    category: "LINKEDIN" as RewardCategory,
    description:
      "Deducted when an assigned peer evaluator fails to complete their peer evaluations before the cycle deadline.",
    defaultPoints: DEFAULT_REWARD_DEDUCTION,
    defaultGracePeriodDays: 0,
  },
  WORKLOG_MISSED: {
    code: "WORKLOG_MISSED",
    name: "Missed Daily Worklog",
    category: "WORKLOG" as RewardCategory,
    description:
      "Deducted on Mon–Sat working days (excluding Scheduled Holidays and any active approved leave type) when no daily worklog is submitted.",
    defaultPoints: DEFAULT_REWARD_DEDUCTION,
    defaultGracePeriodDays: 0,
  },
  WORKLOG_EXTENSION_USED: {
    code: "WORKLOG_EXTENSION_USED",
    name: "Worklog Submitted via Extension",
    category: "EXTENSION" as RewardCategory,
    description:
      "Deducted whenever a worklog inside the calculation window is submitted using an approved extension request (excluding Scheduled Holidays).",
    defaultPoints: DEFAULT_REWARD_DEDUCTION,
    defaultGracePeriodDays: 0,
  },
  WORKLOG_EXTENSION_EXPIRED: {
    code: "WORKLOG_EXTENSION_EXPIRED",
    name: "Unused Worklog Extension Penalty",
    category: "EXTENSION" as RewardCategory,
    description:
      "Deducted when a worklog extension is approved but the student still fails to submit within 12 hours of approval (in addition to Missed Daily Worklog).",
    defaultPoints: DEFAULT_REWARD_DEDUCTION,
    defaultGracePeriodDays: 0,
  },
  EXCESS_LEAVE_DEDUCTION: {
    code: "EXCESS_LEAVE_DEDUCTION",
    name: "Excess Monthly Leave (> 3 Free Days)",
    category: "LEAVE" as RewardCategory,
    description:
      "Personal Leave, Sick Leave & Emergency Leave include 3 free working days per month (excluding Scheduled Holidays & Sundays). Days beyond this limit deduct per excess day.",
    defaultPoints: DEFAULT_EXCESS_LEAVE_DEDUCTION,
    defaultGracePeriodDays: DEFAULT_MONTHLY_FREE_LEAVE_ALLOWANCE,
  },
  TASK_OVERDUE: {
    code: "TASK_OVERDUE",
    name: "Task Overdue (Worklog Not Linked by Deadline)",
    category: "TASK" as RewardCategory,
    description:
      "Deducted when an assigned task's due date passes without a linked worklog submitted on or before the deadline. Not reverted if submitted after the deadline.",
    defaultPoints: DEFAULT_REWARD_DEDUCTION,
    defaultGracePeriodDays: 0,
  },
  ACTIVITY_MISSED: {
    code: "ACTIVITY_MISSED",
    name: "Missed Assigned Activity",
    category: "CHECKIN" as RewardCategory,
    description:
      "Deducted when an assigned activity's end window passes without completed participation and without an approved Activity Leave.",
    defaultPoints: DEFAULT_REWARD_DEDUCTION,
    defaultGracePeriodDays: 0,
  },
} as const;

export type CoreRuleCode = keyof typeof CORE_REWARD_RULES;

const CORE_CODE_LIST: CoreRuleCode[] = [
  "CHECKIN_CHECKOUT_MISSED",
  "LINKEDIN_WEEKLY_TARGET_MISSED",
  "LINKEDIN_PEER_LOW_SCORE",
  "LINKEDIN_PEER_EVAL_MISSED",
  "WORKLOG_MISSED",
  "WORKLOG_EXTENSION_USED",
  "WORKLOG_EXTENSION_EXPIRED",
  "EXCESS_LEAVE_DEDUCTION",
  "TASK_OVERDUE",
  "ACTIVITY_MISSED",
];

export type YearRuleOverride = {
  points?: number;
  isEnabled?: boolean;
  gracePeriodDays?: number;
};

export function parseYearRulesJson(
  raw?: string | null
): Partial<Record<CoreRuleCode, YearRuleOverride>> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Partial<Record<CoreRuleCode, YearRuleOverride>>;
    }
  } catch {
    /* ignore malformed json */
  }
  return {};
}

function isSunday(dayKey: string): boolean {
  return fromDayKey(dayKey).getDay() === 0;
}

async function fetchOrSeedPolicyAndRules() {
  const today = toDayKey();
  const defaultStart = startOfMonth(today);

  let policy = await prisma.rewardPolicy.findFirst({
    where: { isActive: true },
    include: { rules: true, yearConfigs: true },
  });

  if (!policy) {
    policy = await prisma.rewardPolicy.create({
      data: {
        name: "DesignSeries 100% Compliance Policy",
        baseScore: 100,
        maxScore: 100,
        minScore: 0,
        isActive: true,
        periodType: "CUSTOM",
        startDate: defaultStart,
        endDate: null,
        description:
          "All students start at 100%. Configurable deductions apply for missed Check-In/Out, missed weekly LinkedIn targets, missed daily worklogs, extension worklog/check-out usage, and personal leaves above the monthly free allowance, exempting Scheduled Holidays and active approved leaves.",
      },
      include: { rules: true, yearConfigs: true },
    });
  } else if (!policy.startDate) {
    policy = await prisma.rewardPolicy.update({
      where: { id: policy.id },
      data: {
        startDate: defaultStart,
        baseScore: 100,
        maxScore: 100,
        minScore: 0,
      },
      include: { rules: true, yearConfigs: true },
    });
  }

  // Clean out legacy/obsolete automated rules outside our canonical criteria
  const obsoleteRuleIds = policy.rules
    .filter((r) => !CORE_CODE_LIST.includes(r.code as CoreRuleCode))
    .map((r) => r.id);

  if (obsoleteRuleIds.length > 0) {
    await prisma.$transaction([
      prisma.rewardTransaction.deleteMany({
        where: { isManual: false, ruleCode: { notIn: CORE_CODE_LIST } },
      }),
      prisma.rewardRule.deleteMany({
        where: { id: { in: obsoleteRuleIds } },
      }),
    ]);
  }

  const existingByCode = new Map(policy.rules.map((r) => [r.code, r]));

  for (const code of CORE_CODE_LIST) {
    const def = CORE_REWARD_RULES[code];
    if (!existingByCode.has(code)) {
      await prisma.rewardRule.upsert({
        where: { code },
        update: {
          policyId: policy.id,
          name: def.name,
          category: def.category,
          type: "DEDUCTION",
          description: def.description,
          ...(code === "EXCESS_LEAVE_DEDUCTION"
            ? { gracePeriodDays: def.defaultGracePeriodDays }
            : {}),
        },
        create: {
          policyId: policy.id,
          code: def.code,
          name: def.name,
          category: def.category,
          subCategory: def.code,
          type: "DEDUCTION",
          points: def.defaultPoints,
          gracePeriodDays: def.defaultGracePeriodDays,
          isPercentage: true,
          isEnabled: true,
          description: def.description,
        },
      });
    }
  }

  const refreshed = await prisma.rewardPolicy.findUniqueOrThrow({
    where: { id: policy.id },
    include: {
      rules: {
        where: { code: { in: CORE_CODE_LIST } },
        orderBy: { createdAt: "asc" },
      },
      yearConfigs: {
        orderBy: { year: "asc" },
      },
    },
  });

  const orderedRules = [...refreshed.rules].sort(
    (a, b) =>
      CORE_CODE_LIST.indexOf(a.code as CoreRuleCode) -
      CORE_CODE_LIST.indexOf(b.code as CoreRuleCode)
  );

  return { ...refreshed, rules: orderedRules };
}

const getCachedPolicyAndRules = unstable_cache(
  async () => fetchOrSeedPolicyAndRules(),
  ["reward-policy-and-rules-v2"],
  { revalidate: 60, tags: ["reward-policy"] }
);

/**
 * Ensures one active RewardPolicy and the 6 core deduction rules exist cleanly,
 * along with per-year overrides. Cached for 60s and invalidated on admin edits.
 */
export async function ensureDefaultPolicyAndRules() {
  const cached = await getCachedPolicyAndRules();
  return {
    ...cached,
    createdAt: new Date(cached.createdAt),
    updatedAt: new Date(cached.updatedAt),
    rules: cached.rules
      .filter((r) => CORE_CODE_LIST.includes(r.code as CoreRuleCode))
      .map((r) => ({
        ...r,
        createdAt: new Date(r.createdAt),
        updatedAt: new Date(r.updatedAt),
      })),
    yearConfigs: cached.yearConfigs.map((yc) => ({
      ...yc,
      createdAt: new Date(yc.createdAt),
      updatedAt: new Date(yc.updatedAt),
    })),
  };
}

export type PolicyWithRules = Awaited<ReturnType<typeof ensureDefaultPolicyAndRules>>;

/**
 * Resolves effective baseline, date window, and rule parameters for a specific batch `year`,
 * merging global defaults with any matching `RewardYearConfig` row.
 */
export function resolvePolicyForYear(
  policy: PolicyWithRules,
  year?: string | null
) {
  const cleanYear = (year || "").trim();
  const yc = cleanYear
    ? policy.yearConfigs.find((item) => item.year === cleanYear)
    : undefined;
  const overrides = parseYearRulesJson(yc?.rulesJson);

  const rules = policy.rules.map((r) => {
    const ov = overrides[r.code as CoreRuleCode];
    return {
      ...r,
      points:
        ov?.points !== undefined && Number.isFinite(ov.points)
          ? roundRewardScore(ov.points)
          : r.points,
      isEnabled:
        ov?.isEnabled !== undefined ? Boolean(ov.isEnabled) : r.isEnabled,
      gracePeriodDays:
        ov?.gracePeriodDays !== undefined && Number.isFinite(ov.gracePeriodDays)
          ? Math.max(0, Math.round(ov.gracePeriodDays))
          : r.gracePeriodDays,
    };
  });

  return {
    id: policy.id,
    name: policy.name,
    year: cleanYear || null,
    isYearOverridden: Boolean(yc),
    baseScore:
      yc?.baseScore !== null && yc?.baseScore !== undefined
        ? roundRewardScore(yc.baseScore)
        : policy.baseScore,
    maxScore: policy.maxScore,
    minScore: policy.minScore,
    startDate: yc?.startDate !== undefined && yc?.startDate !== null
      ? yc.startDate
      : policy.startDate,
    endDate: yc?.endDate !== undefined && yc?.endDate !== null
      ? yc.endDate
      : policy.endDate,
    description: policy.description,
    rules,
  };
}

type EvaluationUser = {
  id: string;
  year: string;
  domain: string;
  rewardPoints: number;
  rewardPointsEnabled: boolean;
  checkInRecords: Array<{
    id: string;
    date: string;
    checkInAt: Date | null;
    checkOutAt: Date | null;
    status?: string;
    completedSessionCount?: number;
    hasOpenSession?: boolean;
    isMultiSession?: boolean;
    checkoutOverride?: boolean;
    checkoutViaExtension: boolean;
    rewardPenalty: number | null;
  }>;
  leaveRequests: Array<{
    id: string;
    leaveType: string;
    fromDate: string;
    toDate: string;
    status: string;
    reason: string;
    duration: string;
    activityId?: string | null;
  }>;
  worklogs: Array<{
    id: string;
    date: string;
    taskId?: string | null;
    createdAt: Date;
  }>;
  tasksAssigned?: Array<{
    id: string;
    title: string;
    dueDate: string | null;
    createdAt: Date;
  }>;
  activityAssignments?: Array<{
    activity: {
      id: string;
      title: string;
      date: string;
      startTime: string;
      endTime: string;
      status: string;
      startOtpGraceMinutes: number;
      endOtpGraceMinutes: number;
      requireBothOtps: boolean;
      allowLateStart: boolean;
      rewardDeductionEnabled?: boolean;
    };
  }>;
  activityAttendances?: Array<{
    activityId: string;
    startAt: Date | null;
    endAt: Date | null;
  }>;
  activityLeaves?: Array<{
    activityId: string;
    status: string;
  }>;
  studentActivityBookings?: Array<{
    date: string;
    fromTime: string;
    toTime: string;
    status: string;
  }>;
  extensions: Array<{
    date: string;
    type: string;
    reviewedAt?: Date | null;
    createdAt?: Date;
  }>;
  linkedinPosts: Array<{
    id?: string;
    postedOn: string;
    reviewStatus: string;
    peerAssignments?: Array<{
      status: string;
      scorePct: number | null;
      cycle: {
        id: string;
        evalWeekSunday: string;
        evalWeekSaturday: string;
        deadlineAt: Date | string;
        minPassingScorePct: number;
        lowScorePenaltyPoints: number;
      };
    }>;
  }>;
  linkedinPeerAssignments?: Array<{
    id: string;
    status: string;
    cycle: {
      id: string;
      sourceWeekSunday: string;
      evalWeekSunday: string;
      evalWeekSaturday: string;
      deadlineAt: Date | string;
      missedEvalPenaltyPoints: number;
    };
  }>;
  rewardTransactions: Array<{
    ruleId: string | null;
    ruleCode: string;
    points: number;
    entityType: string;
    entityId: string;
    reason: string;
    meta: string;
    actorId: string | null;
    createdAt: Date;
  }>;
};

type EvaluationHoliday = {
  date: string;
  title: string;
  targetType: string;
  targetYears: string;
  targetDomains: string;
  targetUserIds: string;
};

export function parseLeaveBoundaryMsIST(raw: string, bound: "start" | "end"): number | null {
  const s = (raw || "").trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const timePart = bound === "start" ? "00:00:00" : "23:59:59";
    const d = new Date(`${s}T${timePart}+05:30`);
    return Number.isNaN(d.getTime()) ? null : d.getTime();
  }
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(s)) {
    const normalized = s.length === 16 ? `${s}:00+05:30` : `${s}+05:30`;
    const d = new Date(normalized);
    return Number.isNaN(d.getTime()) ? null : d.getTime();
  }
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.getTime();
}

export function doesApprovedLeaveCoverActivity(
  leave: { status: string; fromDate: string; toDate: string; activityId?: string | null },
  activity: { id: string; date: string; startTime: string; endTime: string },
  proximityMinutes = 60
): boolean {
  if (leave.status !== "APPROVED") return false;
  if (leave.activityId && leave.activityId === activity.id) return true;

  const actStart = new Date(`${activity.date}T${activity.startTime}:00+05:30`).getTime();
  const actEnd = new Date(`${activity.date}T${activity.endTime}:00+05:30`).getTime();
  if (Number.isNaN(actStart) || Number.isNaN(actEnd)) return false;

  const leaveFrom = parseLeaveBoundaryMsIST(leave.fromDate, "start");
  const leaveTo = parseLeaveBoundaryMsIST(leave.toDate, "end");
  if (leaveFrom === null || leaveTo === null) return false;

  const bufferMs = Math.max(0, proximityMinutes) * 60000;
  return leaveFrom <= actEnd + bufferMs && leaveTo >= actStart - bufferMs;
}

export function evaluateUserCompliance(
  user: EvaluationUser,
  policy: PolicyWithRules,
  scheduledHolidays: EvaluationHoliday[],
  today: string,
  nowMs: number = Date.now()
) {
  const effectivePolicy = resolvePolicyForYear(policy, user.year);

  const emptyBreakdown: Record<
    RewardCategory,
    { additions: number; deductions: number; net: number; count: number }
  > = {
    CHECKIN: { additions: 0, deductions: 0, net: 0, count: 0 },
    LINKEDIN: { additions: 0, deductions: 0, net: 0, count: 0 },
    WORKLOG: { additions: 0, deductions: 0, net: 0, count: 0 },
    EXTENSION: { additions: 0, deductions: 0, net: 0, count: 0 },
    LEAVE: { additions: 0, deductions: 0, net: 0, count: 0 },
    TASK: { additions: 0, deductions: 0, net: 0, count: 0 },
    MANUAL: { additions: 0, deductions: 0, net: 0, count: 0 },
  };

  if (user.rewardPointsEnabled === false) {
    return {
      userId: user.id,
      score: roundRewardScore(user.rewardPoints),
      baseScore: effectivePolicy.baseScore,
      maxScore: effectivePolicy.maxScore,
      minScore: effectivePolicy.minScore,
      enabled: false,
      breakdown: emptyBreakdown,
      finalTransactions: [] as Array<{
        ruleId?: string;
        ruleCode: string;
        category: RewardCategory;
        type: "DEDUCTION" | "ADJUSTMENT";
        points: number;
        previousScore: number;
        newScore: number;
        entityType: string;
        entityId: string;
        reason: string;
        meta?: string;
        isManual?: boolean;
        actorId?: string | null;
        sortMs: number;
        createdAt: Date;
      }>,
      penalizedCheckInDays: new Map<string, number>(),
    };
  }

  const windowStart = effectivePolicy.startDate || startOfMonth(today);
  const windowEnd =
    effectivePolicy.endDate && effectivePolicy.endDate < today
      ? effectivePolicy.endDate
      : today;

  // User-specific Scheduled Holidays where NO deductions may ever be applied
  const userApplicableHolidays = scheduledHolidays.filter((h) =>
    doesHolidayApplyToUser(h, user)
  );
  const holidayDateSet = new Set(userApplicableHolidays.map((h) => h.date));

  const isHolidayOrSunday = (dayKey: string) =>
    isSunday(dayKey) || holidayDateSet.has(dayKey);

  // Precompute covered leave dates in [windowStart..windowEnd] once: O(L + coveredDays) instead of O(D * L)
  // Activity Leaves ("Activity Leave" / activityId) must never exempt regular Check-In/Out or Worklog obligations.
  const approvedLeaveDateSet = new Set<string>();
  if (windowStart <= windowEnd) {
    for (const leave of user.leaveRequests) {
      if (leave.leaveType === "Activity Leave" || leave.activityId) continue;
      const from = parseDateTimeBoundary(leave.fromDate, false);
      const to = parseDateTimeBoundary(leave.toDate, true);
      if (!from || !to) continue;
      const startDay = from.day > windowStart ? from.day : windowStart;
      const endDay = to.day < windowEnd ? to.day : windowEnd;
      if (startDay > endDay) continue;

      let day = startDay;
      let guard = 0;
      while (day <= endDay && guard < 1500) {
        guard++;
        if (day !== from.day && day !== to.day) {
          approvedLeaveDateSet.add(day);
        } else if (getLeaveMinutesOnDay(day, leave) !== null) {
          approvedLeaveDateSet.add(day);
        }
        day = addDays(day, 1);
      }
    }
  }

  // Considers ALL approved leave types (Leave, Sick Leave, Emergency Leave, OD, GP, etc.)
  const hasApprovedLeaveOnDate = (dayKey: string) => approvedLeaveDateSet.has(dayKey);

  // Index check-ins, worklogs, active self-bookings, and approved extensions by type
  const checkInByDate = new Map(user.checkInRecords.map((c) => [c.date, c]));
  const worklogByDate = new Map(user.worklogs.map((w) => [w.date, w]));
  const bookingsByDate = new Map<string, Array<{ fromTime: string; toTime: string }>>();
  for (const b of user.studentActivityBookings ?? []) {
    if (b.status !== "ACTIVE") continue;
    const list = bookingsByDate.get(b.date) ?? [];
    list.push({ fromTime: b.fromTime, toTime: b.toTime });
    bookingsByDate.set(b.date, list);
  }
  const approvedWorklogExtDates = new Set(
    user.extensions
      .filter((e) => (e.type || "WORKLOG") === "WORKLOG")
      .map((e) => e.date)
  );

  const ruleMap = new Map(
    effectivePolicy.rules.map((r) => [r.code as CoreRuleCode, r])
  );

  type CandidateTx = {
    ruleId?: string;
    ruleCode: string;
    category: RewardCategory;
    type: "DEDUCTION" | "ADJUSTMENT";
    points: number;
    entityType: string;
    entityId: string;
    reason: string;
    meta?: string;
    isManual?: boolean;
    actorId?: string | null;
    sortMs: number;
    createdAt: Date;
  };

  const candidates: CandidateTx[] = [];
  const penalizedCheckInDays = new Map<string, number>();

  const dateToSortMs = (dayKey: string, istHour = 12, istMinute = 0) => {
    const h = String(Math.min(23, Math.max(0, istHour))).padStart(2, "0");
    const m = String(Math.min(59, Math.max(0, istMinute))).padStart(2, "0");
    const parsed = new Date(`${dayKey}T${h}:${m}:00+05:30`);
    if (!Number.isNaN(parsed.getTime())) return parsed.getTime();
    return fromDayKey(dayKey).getTime();
  };

  if (windowStart <= windowEnd) {
    const checkinRule = ruleMap.get("CHECKIN_CHECKOUT_MISSED");
    const worklogRule = ruleMap.get("WORKLOG_MISSED");
    const extensionRule = ruleMap.get("WORKLOG_EXTENSION_USED");
    const extensionExpiredRule = ruleMap.get("WORKLOG_EXTENSION_EXPIRED");
    const linkedinRule = ruleMap.get("LINKEDIN_WEEKLY_TARGET_MISSED");
    const excessLeaveRule = ruleMap.get("EXCESS_LEAVE_DEDUCTION");
    const nowMins = minutesSinceMidnight(new Date(nowMs));

    // 1 & 3. Daily evaluation across [windowStart .. windowEnd]
    let cursor = windowStart;
    let safety = 0;
    while (cursor <= windowEnd && safety < 1500) {
      safety++;
      const isClosedDay = cursor < today;
      const isTodayPastRewardCutoff = cursor === today && nowMins > CHECKIN_REWARD_CUTOFF_MINUTES;
      const shouldEvaluateCheckIn = isClosedDay || isTodayPastRewardCutoff;
      const exemptByHolidayOrSunday = isHolidayOrSunday(cursor);
      const exemptByLeave = !exemptByHolidayOrSunday && hasApprovedLeaveOnDate(cursor);

      if (!exemptByHolidayOrSunday && !exemptByLeave) {
        // Check-In / Check-Out Rule (evaluates past days or today after 4:35 PM IST)
        if (checkinRule && checkinRule.isEnabled && checkinRule.points > 0) {
          const rec = checkInByDate.get(cursor);
          const hasCompletedBoth = rec?.isMultiSession
            ? !rec.hasOpenSession && ((rec.completedSessionCount ?? 0) > 0 || Boolean(rec.checkoutOverride))
            : Boolean((rec?.checkInAt && rec?.checkOutAt) || rec?.status === "CHECKED_OUT" || rec?.checkoutOverride);
          const checkedOutWithoutCheckIn = Boolean(
            rec && !rec.checkInAt && rec.checkOutAt && rec.status !== "CHECKED_OUT"
          );

          const isExemptByFullDayBooking = isFullDayCoveredByBookings(
            bookingsByDate.get(cursor) ?? []
          );

          if (
            !hasCompletedBoth &&
            !isExemptByFullDayBooking &&
            (shouldEvaluateCheckIn || checkedOutWithoutCheckIn)
          ) {
            const pts = roundRewardScore(checkinRule.points);
            let reason = `Missed both Check-In and Check-Out on ${cursor} (no active approved leave)`;
            if (checkedOutWithoutCheckIn) {
              reason = `Checked out via admin unlock without Check-In on ${cursor}`;
            } else if (rec?.hasOpenSession || (rec?.checkInAt && !rec.checkOutAt)) {
              reason = `Checked in without completing Check-Out by 4:35 PM IST on ${cursor}`;
            }

            candidates.push({
              ruleId: checkinRule.id,
              ruleCode: checkinRule.code,
              category: "CHECKIN",
              type: "DEDUCTION",
              points: -Math.abs(pts),
              entityType: "CheckInRecord",
              entityId: `checkin_${cursor}`,
              reason,
              meta: JSON.stringify({ date: cursor }),
              sortMs: dateToSortMs(cursor, 16, 35),
              createdAt: new Date(dateToSortMs(cursor, 16, 35)),
            });
            penalizedCheckInDays.set(cursor, pts);
          }
        }

        // Worklog Missed Rule (closed working days < today)
        if (isClosedDay && worklogRule && worklogRule.isEnabled && worklogRule.points > 0) {
          if (!worklogByDate.has(cursor)) {
            const pts = roundRewardScore(worklogRule.points);
            candidates.push({
              ruleId: worklogRule.id,
              ruleCode: worklogRule.code,
              category: "WORKLOG",
              type: "DEDUCTION",
              points: -Math.abs(pts),
              entityType: "Worklog",
              entityId: `missed_worklog_${cursor}`,
              reason: `Daily worklog not submitted for ${cursor} (no active approved leave)`,
              meta: JSON.stringify({ date: cursor }),
              sortMs: dateToSortMs(cursor, 23, 59),
              createdAt: new Date(dateToSortMs(cursor, 23, 59)),
            });
          }
        }
      }

      cursor = addDays(cursor, 1);
    }

    // 4a. Worklog Submitted via Extension Rule
    if (extensionRule && extensionRule.isEnabled && extensionRule.points > 0) {
      for (const wl of user.worklogs) {
        if (wl.date < windowStart || wl.date > windowEnd) continue;
        if (holidayDateSet.has(wl.date)) continue;
        if (!approvedWorklogExtDates.has(wl.date)) continue;

        const pts = roundRewardScore(extensionRule.points);
        candidates.push({
          ruleId: extensionRule.id,
          ruleCode: extensionRule.code,
          category: "EXTENSION",
          type: "DEDUCTION",
          points: -Math.abs(pts),
          entityType: "ExtensionRequest",
          entityId: `extension_worklog_${wl.date}`,
          reason: `Worklog for ${wl.date} submitted through extension request`,
          meta: JSON.stringify({ date: wl.date, worklogId: wl.id }),
          sortMs: dateToSortMs(wl.date, 23),
          createdAt: wl.createdAt,
        });
      }
    }

    // 4a-bis. Unused Worklog Extension Penalty (approved extension missed past 24h from applied time)
    if (extensionExpiredRule && extensionExpiredRule.isEnabled && extensionExpiredRule.points > 0) {
      for (const ext of user.extensions) {
        if ((ext.type || "WORKLOG") !== "WORKLOG") continue;
        if (worklogByDate.has(ext.date)) continue;
        if (ext.date < windowStart || ext.date > windowEnd) continue;
        if (holidayDateSet.has(ext.date)) continue;
        if (
          isWorklogExtensionActive(
            {
              status: "APPROVED",
              date: ext.date,
              reviewedAt: ext.reviewedAt,
              createdAt: ext.createdAt,
            },
            nowMs
          )
        ) {
          continue;
        }

        const pts = roundRewardScore(extensionExpiredRule.points);
        candidates.push({
          ruleId: extensionExpiredRule.id,
          ruleCode: extensionExpiredRule.code,
          category: "EXTENSION",
          type: "DEDUCTION",
          points: -Math.abs(pts),
          entityType: "ExtensionRequest",
          entityId: `extension_worklog_expired_${ext.date}`,
          reason: `Approved worklog extension for ${ext.date} expired unused (missed 12-hour window from approval)`,
          meta: JSON.stringify({ date: ext.date, expiredUnused: true }),
          sortMs: dateToSortMs(ext.date, 23),
          createdAt: ext.reviewedAt ?? ext.createdAt ?? new Date(dateToSortMs(ext.date, 23)),
        });
      }
    }

    // 5. Excess Monthly Leave Rule (Leave / Sick Leave / Emergency Leave > configured free days/mo excluding Scheduled Holidays & weekly off)
    if (excessLeaveRule && excessLeaveRule.isEnabled && excessLeaveRule.points > 0) {
      const freeLimit = Math.max(
        0,
        Math.round(excessLeaveRule.gracePeriodDays ?? DEFAULT_MONTHLY_FREE_LEAVE_ALLOWANCE)
      );
      const nonWorkingWeekdays = parseNonWorkingWeekdays(excessLeaveRule.configJson);
      const allowanceByMonth = getAllowanceUsageByMonth({
        user,
        leaves: user.leaveRequests,
        scheduledHolidays,
        statuses: ["APPROVED"],
        nonWorkingWeekdays,
      });

      const ratePerDay = roundRewardScore(excessLeaveRule.points);
      for (const [monthKey, dayEntries] of allowanceByMonth.entries()) {
        let runningTotal = 0;
        for (const entry of dayEntries) {
          const prevTotal = runningTotal;
          runningTotal = roundLeaveDays(runningTotal + entry.units);
          const excessBefore = Math.max(0, roundLeaveDays(prevTotal - freeLimit));
          const excessAfter = Math.max(0, roundLeaveDays(runningTotal - freeLimit));
          const dayExcessUnits = roundLeaveDays(excessAfter - excessBefore);
          if (dayExcessUnits <= 0) continue;
          if (entry.date < windowStart || entry.date > windowEnd) continue;

          const deductPts = roundRewardScore(dayExcessUnits * ratePerDay);
          if (deductPts <= 0) continue;

          candidates.push({
            ruleId: excessLeaveRule.id,
            ruleCode: excessLeaveRule.code,
            category: "LEAVE",
            type: "DEDUCTION",
            points: -Math.abs(deductPts),
            entityType: "LeaveRequest",
            entityId: `excess_leave_${entry.date}`,
            reason: `Excess personal/sick/emergency leave on ${entry.date} (${dayExcessUnits} excess ${dayExcessUnits === 1 ? "day" : "days"}; ${runningTotal}/${freeLimit} in ${monthKey})`,
            meta: JSON.stringify({
              date: entry.date,
              month: monthKey,
              dayUnits: entry.units,
              excessUnits: dayExcessUnits,
              cumulativeMonthDays: runningTotal,
              freeAllowance: freeLimit,
            }),
            sortMs: dateToSortMs(entry.date, 18, 0),
            createdAt: new Date(dateToSortMs(entry.date, 18, 0)),
          });
        }
      }
    }

    // 2. Weekly LinkedIn Target Missed Rule (Sun–Sat completed weeks overlapping window)
    if (linkedinRule && linkedinRule.isEnabled && linkedinRule.points > 0) {
      const postCountByWeekSun = new Map<string, number>();
      for (const p of user.linkedinPosts) {
        if (p.reviewStatus === "FLAGGED") continue;
        const wkSun = startOfSundayWeek(p.postedOn);
        postCountByWeekSun.set(wkSun, (postCountByWeekSun.get(wkSun) ?? 0) + 1);
      }

      let weekSun = startOfSundayWeek(windowStart);
      let weekGuard = 0;

      while (weekSun <= windowEnd && weekGuard < 260) {
        weekGuard++;
        const weekSat = endOfSundayWeek(weekSun);

        const weekEnded =
          weekSat < today ||
          (Boolean(effectivePolicy.endDate) &&
            weekSat <= (effectivePolicy.endDate ?? "") &&
            weekSat <= today);

        if (weekEnded) {
          // Verify at least 1 non-holiday working day (Mon–Sat) in this week falls in [windowStart..windowEnd]
          let hasActiveWorkingDay = false;
          for (let i = 0; i < 7; i++) {
            const d = addDays(weekSun, i);
            if (d < windowStart || d > windowEnd) continue;
            if (!isHolidayOrSunday(d)) {
              hasActiveWorkingDay = true;
              break;
            }
          }

          if (hasActiveWorkingDay) {
            const submittedCount = postCountByWeekSun.get(weekSun) ?? 0;

            if (submittedCount < WEEKLY_LINKEDIN_TARGET) {
              const pts = roundRewardScore(linkedinRule.points);
              candidates.push({
                ruleId: linkedinRule.id,
                ruleCode: linkedinRule.code,
                category: "LINKEDIN",
                type: "DEDUCTION",
                points: -Math.abs(pts),
                entityType: "LinkedinPost",
                entityId: `linkedin_week_${weekSun}`,
                reason: `Weekly LinkedIn target missed for ${weekSun} to ${weekSat} (${submittedCount}/${WEEKLY_LINKEDIN_TARGET} submitted)`,
                meta: JSON.stringify({
                  weekSunday: weekSun,
                  weekSaturday: weekSat,
                  submittedCount,
                  target: WEEKLY_LINKEDIN_TARGET,
                }),
                sortMs: dateToSortMs(weekSat, 23, 59),
                createdAt: new Date(dateToSortMs(weekSat, 23, 59)),
              });
            }
          }
        }

        weekSun = addDays(weekSun, 7);
      }
    }

    // 4b. Evaluate LinkedIn Peer Evaluation penalties (Low-Score Author & Missed Evaluator)
    const peerLowScoreRule = ruleMap.get("LINKEDIN_PEER_LOW_SCORE");
    const peerEvalMissedRule = ruleMap.get("LINKEDIN_PEER_EVAL_MISSED");

    if (!peerLowScoreRule || peerLowScoreRule.isEnabled) {
      for (const post of user.linkedinPosts) {
        if (!post.id || !post.peerAssignments || post.peerAssignments.length === 0) continue;
        if (post.postedOn < windowStart) continue;
        if (windowEnd && post.postedOn > windowEnd) continue;

        const firstCycle = post.peerAssignments[0]?.cycle;
        if (!firstCycle) continue;
        const deadlineMs = new Date(firstCycle.deadlineAt).getTime();
        if (nowMs <= deadlineMs) continue;

        const completed = post.peerAssignments.filter(
          (a) => a.status === "COMPLETED" && typeof a.scorePct === "number"
        );
        if (completed.length === 0) continue;

        const avgPct =
          Math.round(
            (completed.reduce((s, a) => s + (a.scorePct ?? 0), 0) / completed.length) * 100
          ) / 100;
        if (avgPct < firstCycle.minPassingScorePct) {
          const rawPts =
            firstCycle.lowScorePenaltyPoints > 0
              ? firstCycle.lowScorePenaltyPoints
              : peerLowScoreRule?.points ?? DEFAULT_REWARD_DEDUCTION;
          const pts = roundRewardScore(rawPts);
          if (pts > 0) {
            candidates.push({
              ruleId: peerLowScoreRule?.id,
              ruleCode: "LINKEDIN_PEER_LOW_SCORE",
              category: "LINKEDIN",
              type: "DEDUCTION",
              points: -Math.abs(pts),
              entityType: "LinkedinPost",
              entityId: `linkedin_peer_low_${post.id}`,
              reason: `LinkedIn post (${post.postedOn}) scored ${avgPct.toFixed(1)}% in peer evaluation (below ${firstCycle.minPassingScorePct}%)`,
              meta: JSON.stringify({
                postId: post.id,
                postedOn: post.postedOn,
                avgPct,
                minPassingScorePct: firstCycle.minPassingScorePct,
                reviewCount: completed.length,
              }),
              sortMs: deadlineMs,
              createdAt: new Date(deadlineMs),
            });
          }
        }
      }
    }

    if (
      (!peerEvalMissedRule || peerEvalMissedRule.isEnabled) &&
      user.linkedinPeerAssignments &&
      user.linkedinPeerAssignments.length > 0
    ) {
      const byCycle = new Map<
        string,
        {
          cycle: NonNullable<EvaluationUser["linkedinPeerAssignments"]>[number]["cycle"];
          pending: number;
          total: number;
        }
      >();
      for (const a of user.linkedinPeerAssignments) {
        const entry = byCycle.get(a.cycle.id) ?? {
          cycle: a.cycle,
          pending: 0,
          total: 0,
        };
        entry.total += 1;
        if (a.status !== "COMPLETED") entry.pending += 1;
        byCycle.set(a.cycle.id, entry);
      }
      for (const { cycle, pending, total } of byCycle.values()) {
        if (pending <= 0) continue;
        if (cycle.evalWeekSaturday < windowStart) continue;
        if (windowEnd && cycle.evalWeekSunday > windowEnd) continue;
        const deadlineMs = new Date(cycle.deadlineAt).getTime();
        if (nowMs <= deadlineMs) continue;

        const rawPts =
          cycle.missedEvalPenaltyPoints > 0
            ? cycle.missedEvalPenaltyPoints
            : peerEvalMissedRule?.points ?? DEFAULT_REWARD_DEDUCTION;
        const pts = roundRewardScore(rawPts);
        if (pts > 0) {
          candidates.push({
            ruleId: peerEvalMissedRule?.id,
            ruleCode: "LINKEDIN_PEER_EVAL_MISSED",
            category: "LINKEDIN",
            type: "DEDUCTION",
            points: -Math.abs(pts),
            entityType: "LinkedinPeerCycle",
            entityId: `linkedin_peer_missed_${cycle.id}`,
            reason: `Missed ${pending}/${total} assigned LinkedIn peer evaluations for ${cycle.evalWeekSunday} – ${cycle.evalWeekSaturday}`,
            meta: JSON.stringify({
              cycleId: cycle.id,
              sourceWeekSunday: cycle.sourceWeekSunday,
              evalWeekSunday: cycle.evalWeekSunday,
              pending,
              total,
            }),
            sortMs: deadlineMs,
            createdAt: new Date(deadlineMs),
          });
        }
      }
    }

    // Evaluate overdue assigned tasks where no worklog was linked on or before dueDate.
    // Once the deadline passes without a linked worklog, the deduction is never reverted
    // even if a worklog is linked to the task after the deadline.
    const taskOverdueRule = ruleMap.get("TASK_OVERDUE");
    if (
      taskOverdueRule &&
      taskOverdueRule.isEnabled &&
      taskOverdueRule.points > 0 &&
      user.tasksAssigned &&
      user.tasksAssigned.length > 0
    ) {
      const earliestWorklogDateByTask = new Map<string, string>();
      for (const wl of user.worklogs) {
        if (!wl.taskId) continue;
        const existing = earliestWorklogDateByTask.get(wl.taskId);
        if (!existing || wl.date < existing) {
          earliestWorklogDateByTask.set(wl.taskId, wl.date);
        }
      }

      for (const task of user.tasksAssigned) {
        if (!task.dueDate) continue;
        if (task.dueDate < windowStart || task.dueDate > windowEnd) continue;
        if (task.dueDate >= today) continue;

        const linkedDate = earliestWorklogDateByTask.get(task.id);
        const submittedWithinDeadline = Boolean(linkedDate && linkedDate <= task.dueDate);
        if (!submittedWithinDeadline) {
          candidates.push({
            ruleId: taskOverdueRule.id || undefined,
            ruleCode: "TASK_OVERDUE",
            category: "TASK",
            type: "DEDUCTION",
            points: -taskOverdueRule.points,
            entityType: "Task",
            entityId: `task_overdue_${task.id}`,
            reason: `Task overdue (${task.title}): no worklog linked by due date ${task.dueDate}`,
            meta: JSON.stringify({
              taskId: task.id,
              title: task.title,
              dueDate: task.dueDate,
              linkedWorklogDate: linkedDate ?? null,
            }),
            sortMs: dateToSortMs(task.dueDate, 23, 59),
            createdAt: new Date(dateToSortMs(task.dueDate, 23, 59)),
          });
        }
      }
    }

    const activityMissedRule = ruleMap.get("ACTIVITY_MISSED");
    if (
      activityMissedRule &&
      activityMissedRule.isEnabled &&
      activityMissedRule.points > 0 &&
      user.activityAssignments &&
      user.activityAssignments.length > 0
    ) {
      const approvedLeaveActivityIds = new Set<string>();
      for (const al of user.activityLeaves ?? []) {
        if (al.status === "APPROVED") approvedLeaveActivityIds.add(al.activityId);
      }
      for (const lr of user.leaveRequests) {
        if (lr.status === "APPROVED" && lr.activityId) {
          approvedLeaveActivityIds.add(lr.activityId);
        }
      }
      const attendanceByActivityId = new Map(
        (user.activityAttendances ?? []).map((a) => [a.activityId, a])
      );
      const evalNow = new Date();

      for (const assign of user.activityAssignments) {
        const act = assign.activity;
        if (!act || act.status === "CANCELLED" || act.status === "DRAFT") continue;
        if (!act.rewardDeductionEnabled) continue;
        if (act.date < windowStart || act.date > windowEnd) continue;
        if (approvedLeaveActivityIds.has(act.id)) continue;
        if (user.leaveRequests.some((lr) => doesApprovedLeaveCoverActivity(lr, act))) {
          continue;
        }

        const pStatus = resolveActivityParticipationStatus({
          activity: act,
          attendance: attendanceByActivityId.get(act.id) ?? null,
          leave: null,
          now: evalNow,
        });
        if (pStatus === "MISSED") {
          const endBase = new Date(`${act.date}T${act.endTime}:00+05:30`);
          const actCutoffMs = !Number.isNaN(endBase.getTime())
            ? endBase.getTime() + Math.max(0, act.endOtpGraceMinutes) * 60000
            : dateToSortMs(act.date, 23, 59);
          candidates.push({
            ruleId: activityMissedRule.id || undefined,
            ruleCode: "ACTIVITY_MISSED",
            category: "CHECKIN",
            type: "DEDUCTION",
            points: -activityMissedRule.points,
            entityType: "Activity",
            entityId: `activity_missed_${act.id}`,
            reason: `Missed assigned activity (${act.title}) on ${act.date}`,
            meta: JSON.stringify({
              activityId: act.id,
              title: act.title,
              date: act.date,
            }),
            sortMs: actCutoffMs,
            createdAt: new Date(actCutoffMs),
          });
        }
      }
    }
  }

  // Include Manual Adjustments
  for (const m of user.rewardTransactions) {
    candidates.push({
      ruleId: m.ruleId || undefined,
      ruleCode: m.ruleCode,
      category: "MANUAL",
      type: "ADJUSTMENT",
      points: roundRewardScore(m.points),
      entityType: m.entityType,
      entityId: m.entityId,
      reason: m.reason,
      meta: m.meta,
      isManual: true,
      actorId: m.actorId,
      sortMs: new Date(m.createdAt).getTime(),
      createdAt: new Date(m.createdAt),
    });
  }

  // Chronological computation starting from year-resolved baseScore (default 100%)
  candidates.sort((a, b) => a.sortMs - b.sortMs);

  let currentScore = roundRewardScore(effectivePolicy.baseScore);
  const finalTransactions: Array<
    CandidateTx & { previousScore: number; newScore: number }
  > = [];

  const breakdown = { ...emptyBreakdown };

  for (const cand of candidates) {
    const prev = currentScore;
    const rawNext = prev + cand.points;
    const next = roundRewardScore(
      Math.max(effectivePolicy.minScore, Math.min(effectivePolicy.maxScore, rawNext))
    );
    currentScore = next;

    finalTransactions.push({
      ...cand,
      previousScore: prev,
      newScore: next,
    });

    const cat = cand.category in breakdown ? cand.category : "MANUAL";
    breakdown[cat].count++;
    if (cand.points > 0) {
      breakdown[cat].additions = roundRewardScore(
        breakdown[cat].additions + cand.points
      );
    } else {
      breakdown[cat].deductions = roundRewardScore(
        breakdown[cat].deductions + Math.abs(cand.points)
      );
    }
    breakdown[cat].net = roundRewardScore(breakdown[cat].net + cand.points);
  }

  return {
    userId: user.id,
    score: currentScore,
    baseScore: effectivePolicy.baseScore,
    maxScore: effectivePolicy.maxScore,
    minScore: effectivePolicy.minScore,
    enabled: true,
    breakdown,
    finalTransactions,
    penalizedCheckInDays,
  };
}

/**
 * Returns the Prisma update operation that increments `rewardVersion` and flags `rewardDirty=true`.
 * Designed to be passed into `prisma.$transaction([...])` batched operations with zero interactive lock hold.
 */
export function markUserRewardDirtyOp(userId: string) {
  return prisma.user.update({
    where: { id: userId },
    data: {
      rewardDirty: true,
      rewardVersion: { increment: 1 },
    },
  });
}

export async function markUserRewardDirty(
  userId: string,
  db: Pick<typeof prisma, "user"> = prisma
) {
  await db.user.update({
    where: { id: userId },
    data: {
      rewardDirty: true,
      rewardVersion: { increment: 1 },
    },
  });
}

/**
 * Rebuilds a single user's reward ledger ONLY when `rewardDirty` is true.
 */
export async function syncUserRewardsIfDirty(userId: string, actorId?: string) {
  const status = await prisma.user.findUnique({
    where: { id: userId },
    select: { rewardDirty: true, rewardPointsEnabled: true },
  });
  if (!status || !status.rewardDirty || status.rewardPointsEnabled === false) {
    return null;
  }
  return calculateUserRewardScore(userId, { persist: true, actorId });
}

async function notifyTodayRewardDeductions(
  userId: string,
  today: string,
  newDeductions: Array<{ points: number; reason: string }>
): Promise<void> {
  if (newDeductions.length === 0) return;
  const totalAbs = roundRewardScore(
    newDeductions.reduce((sum, d) => sum + Math.abs(d.points), 0)
  );
  const body =
    newDeductions.length === 1
      ? `Today your reward points were deducted (${totalAbs}%): ${newDeductions[0].reason}`
      : `Today your reward points were deducted (-${totalAbs}%) across ${newDeductions.length} items.`;
  await sendUserPush({
    userId,
    title: "Reward Points Deducted",
    body,
    tag: `reward-deduction-${userId}-${today}`,
    url: "/rewards",
  }).catch(() => {});
}

/**
 * Evaluates real-time compliance deductions from the 100% baseline within [fromDate, toDate].
 * Uses optimistic monotonic `rewardVersion` + atomic batch `$transaction([...])`
 * so concurrent check-ins/worklogs never lose updates, duplicate rows, or hit P2028 timeouts.
 */
export async function calculateUserRewardScore(
  userId: string,
  options: {
    persist?: boolean;
    actorId?: string;
    policy?: PolicyWithRules;
  } = { persist: true }
) {
  const policy = options.policy ?? (await ensureDefaultPolicyAndRules());
  const [user, scheduledHolidays] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      include: {
        checkInRecords: true,
        leaveRequests: { where: { status: "APPROVED" } },
        worklogs: true,
        tasksAssigned: {
          where: { dueDate: { not: null } },
          select: { id: true, title: true, dueDate: true, createdAt: true },
        },
        activityAssignments: {
          include: {
            activity: {
              select: {
                id: true,
                title: true,
                date: true,
                startTime: true,
                endTime: true,
                status: true,
                startOtpGraceMinutes: true,
                endOtpGraceMinutes: true,
                requireBothOtps: true,
                allowLateStart: true,
                rewardDeductionEnabled: true,
              },
            },
          },
        },
        activityAttendances: {
          select: { activityId: true, startAt: true, endAt: true },
        },
        activityLeaves: {
          where: { status: "APPROVED" },
          select: { activityId: true, status: true },
        },
        studentActivityBookings: {
          where: { status: "ACTIVE" },
          select: { date: true, fromTime: true, toTime: true, status: true },
        },
        extensions: { where: { status: "APPROVED" } },
        linkedinPosts: {
          include: {
            peerAssignments: {
              select: {
                status: true,
                scorePct: true,
                cycle: {
                  select: {
                    id: true,
                    evalWeekSunday: true,
                    evalWeekSaturday: true,
                    deadlineAt: true,
                    minPassingScorePct: true,
                    lowScorePenaltyPoints: true,
                  },
                },
              },
            },
          },
        },
        linkedinPeerAssignments: {
          select: {
            id: true,
            status: true,
            cycle: {
              select: {
                id: true,
                sourceWeekSunday: true,
                evalWeekSunday: true,
                evalWeekSaturday: true,
                deadlineAt: true,
                missedEvalPenaltyPoints: true,
              },
            },
          },
        },
        rewardTransactions: { where: { isManual: true } },
      },
    }),
    prisma.scheduledHoliday.findMany({
      select: {
        date: true,
        title: true,
        targetType: true,
        targetYears: true,
        targetDomains: true,
        targetUserIds: true,
      },
    }),
  ]);

  if (!user) {
    throw new Error(`User not found: ${userId}`);
  }

  const today = toDayKey();
  const capturedVersion = user.rewardVersion;
  const evaluated = evaluateUserCompliance(
    user,
    policy,
    scheduledHolidays,
    today
  );

  if (evaluated.enabled && options.persist) {
    const existingNonManuals = await prisma.rewardTransaction.findMany({
      where: { userId, isManual: false },
      select: { ruleCode: true, entityId: true },
    });
    const existingKeySet = new Set(
      existingNonManuals.map((t) => `${t.ruleCode}::${t.entityId}`)
    );

    const ops = [];
    ops.push(
      prisma.rewardTransaction.deleteMany({
        where: { userId, isManual: false },
      })
    );

    const nonManuals = evaluated.finalTransactions.filter((t) => !t.isManual);
    if (nonManuals.length > 0) {
      ops.push(
        prisma.rewardTransaction.createMany({
          data: nonManuals.map((t) => ({
            userId,
            ruleId: t.ruleId || null,
            ruleCode: t.ruleCode,
            category: t.category,
            type: t.type,
            points: t.points,
            previousScore: t.previousScore,
            newScore: t.newScore,
            entityType: t.entityType,
            entityId: t.entityId,
            reason: t.reason,
            meta: t.meta || "",
            isManual: false,
            createdAt: t.createdAt,
          })),
          skipDuplicates: true,
        })
      );
    }

    for (const m of evaluated.finalTransactions.filter((t) => t.isManual)) {
      ops.push(
        prisma.rewardTransaction.updateMany({
          where: {
            userId,
            ruleCode: m.ruleCode,
            entityId: m.entityId,
            isManual: true,
          },
          data: {
            previousScore: m.previousScore,
            newScore: m.newScore,
          },
        })
      );
    }

    for (const ci of user.checkInRecords) {
      const penalty = evaluated.penalizedCheckInDays.get(ci.date) ?? null;
      if ((ci.rewardPenalty ?? null) !== penalty) {
        ops.push(
          prisma.checkInRecord.update({
            where: { id: ci.id },
            data: { rewardPenalty: penalty },
          })
        );
      }
    }

    // Only clear rewardDirty if no newer operational write incremented rewardVersion mid-flight
    ops.push(
      prisma.user.updateMany({
        where: { id: userId, rewardVersion: capturedVersion },
        data: {
          rewardPoints: evaluated.score,
          rewardDirty: false,
          rewardSyncedVersion: capturedVersion,
        },
      })
    );

    await prisma.$transaction(ops);

    const newTodayDeductions = nonManuals.filter(
      (t) =>
        t.points < 0 &&
        toDayKey(t.createdAt) === today &&
        !existingKeySet.has(`${t.ruleCode}::${t.entityId}`)
    );
    await notifyTodayRewardDeductions(userId, today, newTodayDeductions);
  } else if (!evaluated.enabled && options.persist && user.rewardDirty) {
    await prisma.user.updateMany({
      where: { id: userId, rewardVersion: capturedVersion },
      data: {
        rewardDirty: false,
        rewardSyncedVersion: capturedVersion,
      },
    });
  }

  return {
    userId: evaluated.userId,
    score: evaluated.score,
    baseScore: evaluated.baseScore,
    maxScore: evaluated.maxScore,
    minScore: evaluated.minScore,
    enabled: evaluated.enabled,
    breakdown: evaluated.breakdown,
    transactions: evaluated.finalTransactions,
  };
}

/**
 * Bulk-recalculates scores for all active students and STUDENT_ADMINs cleanly
 * without interactive transaction timeouts.
 */
export async function recalculateAllRewardScores(_actorId?: string) {
  void _actorId;
  const policy = await ensureDefaultPolicyAndRules();

  const [users, scheduledHolidays] = await Promise.all([
    prisma.user.findMany({
      where: {
        role: { in: ["STUDENT", "STUDENT_ADMIN"] },
        systemStatus: "ACTIVE",
      },
      include: {
        checkInRecords: true,
        leaveRequests: { where: { status: "APPROVED" } },
        worklogs: true,
        tasksAssigned: {
          where: { dueDate: { not: null } },
          select: { id: true, title: true, dueDate: true, createdAt: true },
        },
        activityAssignments: {
          include: {
            activity: {
              select: {
                id: true,
                title: true,
                date: true,
                startTime: true,
                endTime: true,
                status: true,
                startOtpGraceMinutes: true,
                endOtpGraceMinutes: true,
                requireBothOtps: true,
                allowLateStart: true,
                rewardDeductionEnabled: true,
              },
            },
          },
        },
        activityAttendances: {
          select: { activityId: true, startAt: true, endAt: true },
        },
        activityLeaves: {
          where: { status: "APPROVED" },
          select: { activityId: true, status: true },
        },
        studentActivityBookings: {
          where: { status: "ACTIVE" },
          select: { date: true, fromTime: true, toTime: true, status: true },
        },
        extensions: { where: { status: "APPROVED" } },
        linkedinPosts: {
          include: {
            peerAssignments: {
              select: {
                status: true,
                scorePct: true,
                cycle: {
                  select: {
                    id: true,
                    evalWeekSunday: true,
                    evalWeekSaturday: true,
                    deadlineAt: true,
                    minPassingScorePct: true,
                    lowScorePenaltyPoints: true,
                  },
                },
              },
            },
          },
        },
        linkedinPeerAssignments: {
          select: {
            id: true,
            status: true,
            cycle: {
              select: {
                id: true,
                sourceWeekSunday: true,
                evalWeekSunday: true,
                evalWeekSaturday: true,
                deadlineAt: true,
                missedEvalPenaltyPoints: true,
              },
            },
          },
        },
        rewardTransactions: { where: { isManual: true } },
      },
    }),
    prisma.scheduledHoliday.findMany({
      select: {
        date: true,
        title: true,
        targetType: true,
        targetYears: true,
        targetDomains: true,
        targetUserIds: true,
      },
    }),
  ]);

  const today = toDayKey();
  const existingNonManuals = await prisma.rewardTransaction.findMany({
    where: { isManual: false },
    select: { userId: true, ruleCode: true, entityId: true },
  });
  const existingBulkKeySet = new Set(
    existingNonManuals.map((t) => `${t.userId}::${t.ruleCode}::${t.entityId}`)
  );
  const results: Array<{
    userId: string;
    name: string;
    rollNo: string;
    score: number;
  }> = [];

  const nonManualInsertRows: Array<{
    userId: string;
    ruleId: string | null;
    ruleCode: string;
    category: string;
    type: string;
    points: number;
    previousScore: number;
    newScore: number;
    entityType: string;
    entityId: string;
    reason: string;
    meta: string;
    isManual: boolean;
    createdAt: Date;
  }> = [];

  const userUpdates: Array<{ id: string; score: number; rewardVersion: number }> = [];
  const checkInUpdates: Array<{ id: string; penalty: number | null }> = [];
  const manualUpdates: Array<{
    userId: string;
    ruleCode: string;
    entityId: string;
    previousScore: number;
    newScore: number;
  }> = [];

  for (const user of users) {
    if (user.rewardPointsEnabled === false) continue;

    const evaluated = evaluateUserCompliance(
      user,
      policy,
      scheduledHolidays,
      today
    );

    results.push({
      userId: user.id,
      name: user.name,
      rollNo: user.rollNo,
      score: evaluated.score,
    });

    for (const t of evaluated.finalTransactions) {
      if (t.isManual) {
        manualUpdates.push({
          userId: user.id,
          ruleCode: t.ruleCode,
          entityId: t.entityId,
          previousScore: t.previousScore,
          newScore: t.newScore,
        });
      } else {
        nonManualInsertRows.push({
          userId: user.id,
          ruleId: t.ruleId || null,
          ruleCode: t.ruleCode,
          category: t.category,
          type: t.type,
          points: t.points,
          previousScore: t.previousScore,
          newScore: t.newScore,
          entityType: t.entityType,
          entityId: t.entityId,
          reason: t.reason,
          meta: t.meta || "",
          isManual: false,
          createdAt: t.createdAt,
        });
      }
    }

    if (
      roundRewardScore(user.rewardPoints) !== evaluated.score ||
      user.rewardDirty ||
      user.rewardSyncedVersion !== user.rewardVersion
    ) {
      userUpdates.push({
        id: user.id,
        score: evaluated.score,
        rewardVersion: user.rewardVersion,
      });
    }

    for (const ci of user.checkInRecords) {
      const penalty = evaluated.penalizedCheckInDays.get(ci.date) ?? null;
      if ((ci.rewardPenalty ?? null) !== penalty) {
        checkInUpdates.push({ id: ci.id, penalty });
      }
    }
  }

  // Clear obsolete legacy RewardEntry ledger & rebuild non-manual transactions
  await Promise.all([
    prisma.rewardEntry.deleteMany({}).catch(() => {}),
    prisma.rewardTransaction.deleteMany({ where: { isManual: false } }),
  ]);

  const txChunks: Array<typeof nonManualInsertRows> = [];
  for (let i = 0; i < nonManualInsertRows.length; i += 500) {
    txChunks.push(nonManualInsertRows.slice(i, i + 500));
  }
  for (let i = 0; i < txChunks.length; i += 4) {
    await Promise.all(
      txChunks.slice(i, i + 4).map((chunk) =>
        prisma.rewardTransaction.createMany({
          data: chunk,
          skipDuplicates: true,
        })
      )
    );
  }

  const newDeductionsByUser = new Map<
    string,
    Array<{ points: number; reason: string }>
  >();
  for (const row of nonManualInsertRows) {
    if (
      row.points < 0 &&
      toDayKey(row.createdAt) === today &&
      !existingBulkKeySet.has(`${row.userId}::${row.ruleCode}::${row.entityId}`)
    ) {
      const list = newDeductionsByUser.get(row.userId) ?? [];
      list.push({ points: row.points, reason: row.reason });
      newDeductionsByUser.set(row.userId, list);
    }
  }
  if (newDeductionsByUser.size > 0) {
    await Promise.allSettled(
      Array.from(newDeductionsByUser.entries()).map(([uid, items]) =>
        notifyTodayRewardDeductions(uid, today, items)
      )
    );
  }

  // Group user updates by (score, rewardVersion) so concurrent mutations
  // during recalculation cannot have their rewardDirty flag overwritten.
  const scoreVersionBuckets = new Map<
    string,
    { score: number; rewardVersion: number; ids: string[] }
  >();
  for (const u of userUpdates) {
    const key = `${u.score}::${u.rewardVersion}`;
    const bucket = scoreVersionBuckets.get(key) ?? {
      score: u.score,
      rewardVersion: u.rewardVersion,
      ids: [],
    };
    bucket.ids.push(u.id);
    scoreVersionBuckets.set(key, bucket);
  }
  await Promise.all(
    Array.from(scoreVersionBuckets.values()).map((bucket) =>
      prisma.user.updateMany({
        where: { id: { in: bucket.ids }, rewardVersion: bucket.rewardVersion },
        data: {
          rewardPoints: bucket.score,
          rewardDirty: false,
          rewardSyncedVersion: bucket.rewardVersion,
        },
      })
    )
  );

  // Group check-in penalty updates by penalty value (null vs e.g. 0.15)
  const penaltyBuckets = new Map<string, { penalty: number | null; ids: string[] }>();
  for (const ci of checkInUpdates) {
    const key = ci.penalty === null ? "NULL" : String(ci.penalty);
    const bucket = penaltyBuckets.get(key) ?? { penalty: ci.penalty, ids: [] };
    bucket.ids.push(ci.id);
    penaltyBuckets.set(key, bucket);
  }
  await Promise.all(
    Array.from(penaltyBuckets.values()).map((bucket) =>
      prisma.checkInRecord.updateMany({
        where: { id: { in: bucket.ids } },
        data: { rewardPenalty: bucket.penalty },
      })
    )
  );

  for (let i = 0; i < manualUpdates.length; i += 10) {
    await Promise.all(
      manualUpdates.slice(i, i + 10).map((m) =>
        prisma.rewardTransaction.updateMany({
          where: {
            userId: m.userId,
            ruleCode: m.ruleCode,
            entityId: m.entityId,
            isManual: true,
          },
          data: {
            previousScore: m.previousScore,
            newScore: m.newScore,
          },
        })
      )
    );
  }

  return {
    totalRecalculated: results.length,
    results,
  };
}

/**
 * Manually adjust points for a user (optional reason).
 */
export async function manuallyAdjustPoints(params: {
  userId: string;
  points: number;
  reason?: string;
  actorId: string;
}) {
  const { userId, points, reason, actorId } = params;
  const cleanPoints = roundRewardScore(points);
  if (!Number.isFinite(cleanPoints) || cleanPoints === 0) {
    throw new Error("Adjustment value cannot be zero.");
  }

  const policy = await ensureDefaultPolicyAndRules();
  const cleanReason =
    reason && reason.trim().length > 0
      ? reason.trim()
      : `Manual ${cleanPoints > 0 ? "credit" : "deduction"} by staff`;

  for (let attempt = 0; attempt < 4; attempt++) {
    // Ensure any dirty ledger rows are flushed first so prevScore reflects exact current state
    await syncUserRewardsIfDirty(userId, actorId);

    const user = await prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { id: true, name: true, year: true, rewardPoints: true, rewardVersion: true },
    });

    const effectivePolicy = resolvePolicyForYear(policy, user.year);
    const prevScore = roundRewardScore(user.rewardPoints);
    const newScore = roundRewardScore(
      Math.max(effectivePolicy.minScore, Math.min(effectivePolicy.maxScore, prevScore + cleanPoints))
    );
    const nextVersion = user.rewardVersion + 1;

    try {
      const [tx] = await prisma.$transaction([
        prisma.rewardTransaction.create({
          data: {
            userId,
            ruleCode: "MANUAL_ADJUSTMENT",
            category: "MANUAL",
            type: "ADJUSTMENT",
            points: cleanPoints,
            previousScore: prevScore,
            newScore,
            entityType: "Manual",
            entityId: `manual_${crypto.randomUUID()}`,
            reason: cleanReason,
            isManual: true,
            actorId,
          },
          include: {
            user: { select: { name: true, rollNo: true, department: true } },
            rule: { select: { name: true, code: true } },
            actor: { select: { name: true, role: true } },
          },
        }),
        prisma.user.update({
          where: { id: userId, rewardVersion: user.rewardVersion },
          data: {
            rewardPoints: newScore,
            rewardVersion: nextVersion,
            rewardSyncedVersion: nextVersion,
            rewardDirty: false,
          },
        }),
      ]);

      return {
        transaction: tx,
        previousScore: prevScore,
        newScore,
      };
    } catch (err: unknown) {
      const code = (err as { code?: string } | null)?.code;
      if (code === "P2025" && attempt < 3) {
        continue;
      }
      throw err;
    }
  }
  throw new Error("Could not apply adjustment due to concurrent updates. Please retry.");
}

/**
 * Revokes a previously applied manual adjustment transaction and recalculates the user's score cleanly.
 */
export async function revokeManualAdjustment(params: {
  transactionId: string;
  actorId: string;
}) {
  const { transactionId, actorId } = params;

  const existing = await prisma.rewardTransaction.findUnique({
    where: { id: transactionId },
    select: {
      id: true,
      userId: true,
      points: true,
      reason: true,
      isManual: true,
    },
  });

  if (!existing) {
    throw new Error("That adjustment transaction no longer exists.");
  }
  if (!existing.isManual) {
    throw new Error("Only manual score adjustments can be revoked.");
  }

  await prisma.rewardTransaction.delete({ where: { id: transactionId } });
  const updated = await calculateUserRewardScore(existing.userId, {
    persist: true,
    actorId,
  });

  return {
    revokedTransaction: existing,
    newScore: updated.score,
  };
}

/**
 * Fetch detailed reward summary for an individual student (or STUDENT_ADMIN).
 */
export async function getUserRewardSummary(
  userId: string,
  preloadedUser?: {
    id: string;
    name: string;
    rollNo: string;
    department: string;
    year: string;
    role: string;
    rewardPoints: number;
    rewardPointsEnabled: boolean;
  }
) {
  const [policy, user, transactions] = await Promise.all([
    ensureDefaultPolicyAndRules(),
    preloadedUser
      ? Promise.resolve(preloadedUser)
      : prisma.user.findUniqueOrThrow({
          where: { id: userId },
          select: {
            id: true,
            name: true,
            rollNo: true,
            department: true,
            year: true,
            role: true,
            rewardPoints: true,
            rewardPointsEnabled: true,
          },
        }),
    prisma.rewardTransaction.findMany({
      where: { userId },
      orderBy: [{ createdAt: "desc" }],
      include: {
        rule: { select: { name: true, code: true, category: true } },
        actor: { select: { id: true, name: true, role: true } },
      },
      take: 300,
    }),
  ]);

  const effectivePolicy = resolvePolicyForYear(policy, user.year);

  const score = roundRewardScore(user.rewardPoints);

  let tier: "OUTSTANDING" | "GOOD" | "SATISFACTORY" | "AT_RISK" = "OUTSTANDING";
  let tierLabel = "Outstanding (95%+)";
  if (score < 70) {
    tier = "AT_RISK";
    tierLabel = "Needs Attention (< 70%)";
  } else if (score < 85) {
    tier = "SATISFACTORY";
    tierLabel = "Satisfactory (70%–84.9%)";
  } else if (score < 95) {
    tier = "GOOD";
    tierLabel = "Good Standing (85%–94.9%)";
  }

  const breakdown: Record<
    RewardCategory,
    { additions: number; deductions: number; net: number; count: number }
  > = {
    CHECKIN: { additions: 0, deductions: 0, net: 0, count: 0 },
    LINKEDIN: { additions: 0, deductions: 0, net: 0, count: 0 },
    WORKLOG: { additions: 0, deductions: 0, net: 0, count: 0 },
    EXTENSION: { additions: 0, deductions: 0, net: 0, count: 0 },
    LEAVE: { additions: 0, deductions: 0, net: 0, count: 0 },
    TASK: { additions: 0, deductions: 0, net: 0, count: 0 },
    MANUAL: { additions: 0, deductions: 0, net: 0, count: 0 },
  };

  for (const t of transactions) {
    const cat = (
      t.category in breakdown ? t.category : "MANUAL"
    ) as RewardCategory;
    breakdown[cat].count++;
    if (t.points > 0) {
      breakdown[cat].additions = roundRewardScore(
        breakdown[cat].additions + t.points
      );
    } else {
      breakdown[cat].deductions = roundRewardScore(
        breakdown[cat].deductions + Math.abs(t.points)
      );
    }
    breakdown[cat].net = roundRewardScore(breakdown[cat].net + t.points);
  }

  const pct =
    effectivePolicy.maxScore > 0
      ? roundRewardScore((score / effectivePolicy.maxScore) * 100)
      : score;

  return {
    user,
    policy: effectivePolicy,
    score,
    maxScore: effectivePolicy.maxScore,
    baseScore: effectivePolicy.baseScore,
    minScore: effectivePolicy.minScore,
    percentage: pct,
    tier,
    tierLabel,
    breakdown,
    transactions,
  };
}

/**
 * Syncs up to `batchSize` pending dirty active students cleanly.
 * Returns the remaining dirty count so callers can render explicit sync status or paginate safely.
 */
export async function syncPendingDirtyRewardBatch(options: {
  batchSize?: number;
  year?: string;
  policy?: PolicyWithRules;
} = {}) {
  const batchSize = Math.min(25, Math.max(1, options.batchSize ?? 25));
  const policy = options.policy ?? (await ensureDefaultPolicyAndRules());
  const whereDirty = {
    role: { in: ["STUDENT", "STUDENT_ADMIN"] },
    systemStatus: "ACTIVE",
    rewardPointsEnabled: true,
    rewardDirty: true,
    ...(options.year && options.year !== "ALL" ? { year: options.year } : {}),
  };

  const dirtyStudents = await prisma.user.findMany({
    where: whereDirty,
    orderBy: [{ rewardVersion: "desc" }, { id: "asc" }],
    select: { id: true },
    take: batchSize,
  });

  for (let i = 0; i < dirtyStudents.length; i += 5) {
    await Promise.all(
      dirtyStudents.slice(i, i + 5).map((s) =>
        calculateUserRewardScore(s.id, { persist: true, policy }).catch(() => {})
      )
    );
  }

  const remainingDirtyCount = await prisma.user.count({ where: whereDirty });
  return {
    syncedInBatch: dirtyStudents.length,
    remainingDirtyCount,
    isFullySynced: remainingDirtyCount === 0,
  };
}

/**
 * Fetch comprehensive cohort analytics & deduction transaction feed for admin console.
 */
export async function getAdminRewardAnalytics() {
  const policy = await ensureDefaultPolicyAndRules();

  // Flush a bounded batch of pending dirty student ledgers cleanly without risking SSR timeout,
  // and report exact remaining pending count so UI never masks partially synced analytics.
  const syncResult = await syncPendingDirtyRewardBatch({ batchSize: 25, policy });

  const [users, allTransactions, scheduledHolidays, rosterYears] = await Promise.all([
    prisma.user.findMany({
      where: {
        role: { in: ["STUDENT", "STUDENT_ADMIN"] },
        systemStatus: "ACTIVE",
      },
      select: {
        id: true,
        name: true,
        rollNo: true,
        department: true,
        year: true,
        domain: true,
        role: true,
        rewardPoints: true,
        rewardPointsEnabled: true,
        portalNavDisabled: true,
      },
      orderBy: [{ rewardPoints: "desc" }, { name: "asc" }],
    }),
    prisma.rewardTransaction.findMany({
      orderBy: { createdAt: "desc" },
      take: 1000,
      include: {
        user: { select: { name: true, rollNo: true, department: true } },
        rule: { select: { name: true, code: true } },
        actor: { select: { name: true, role: true } },
      },
    }),
    prisma.scheduledHoliday.findMany({
      orderBy: { date: "asc" },
    }),
    prisma.rosterOption.findMany({
      where: { category: "YEAR" },
      orderBy: { order: "asc" },
      select: { value: true },
    }),
  ]);

  const yearSet = new Set<string>();
  for (const r of rosterYears) {
    if (r.value.trim()) yearSet.add(r.value.trim());
  }
  for (const u of users) {
    if (u.year && u.year.trim()) yearSet.add(u.year.trim());
  }
  for (const yc of policy.yearConfigs) {
    if (yc.year.trim()) yearSet.add(yc.year.trim());
  }
  const availableYears = Array.from(yearSet).sort();

  const totalUsers = users.length;
  const scores = users.map((u) => roundRewardScore(u.rewardPoints));
  const avgScore =
    totalUsers > 0
      ? roundRewardScore(scores.reduce((a, b) => a + b, 0) / totalUsers)
      : 100;
  const maxScore = totalUsers > 0 ? Math.max(...scores) : 100;
  const minScore = totalUsers > 0 ? Math.min(...scores) : 100;

  const distribution = {
    outstanding: users.filter((u) => u.rewardPoints >= 95).length,
    good: users.filter((u) => u.rewardPoints >= 85 && u.rewardPoints < 95)
      .length,
    satisfactory: users.filter(
      (u) => u.rewardPoints >= 70 && u.rewardPoints < 85
    ).length,
    atRisk: users.filter((u) => u.rewardPoints < 70).length,
  };

  return {
    policy,
    availableYears,
    scheduledHolidays,
    syncStatus: {
      pendingCount: syncResult.remainingDirtyCount,
      syncedInRequest: syncResult.syncedInBatch,
      isFullySynced: syncResult.isFullySynced,
    },
    summary: {
      totalStudents: totalUsers,
      averageScore: avgScore,
      maxScore,
      minScore,
      goodStandingPercent:
        totalUsers > 0
          ? Math.round(
              ((distribution.outstanding + distribution.good) / totalUsers) *
                100
            )
          : 100,
      distribution,
    },
    users: users.map((u) => ({
      ...u,
      rewardPoints: roundRewardScore(u.rewardPoints),
    })),
    recentTransactions: allTransactions.slice(0, 400),
  };
}
