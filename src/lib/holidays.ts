export type ScheduledHolidayScopeInput = {
  targetType?: string | null;
  targetYears?: string | null;
  targetDomains?: string | null;
  targetUserIds?: string | null;
};

const EMPTY_TARGET_LIST = Object.freeze([] as string[]) as string[];
const parsedTargetListCache = new Map<string, string[]>();
const MAX_TARGET_LIST_CACHE_SIZE = 500;

export function parseHolidayTargetList(raw?: string | null): string[] {
  if (!raw) return EMPTY_TARGET_LIST;
  const trimmed = raw.trim();
  if (!trimmed) return EMPTY_TARGET_LIST;
  const cached = parsedTargetListCache.get(trimmed);
  if (cached) return cached;

  let result: string[] | null = null;
  if (trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        result = Array.from(
          new Set(parsed.map((v) => String(v).trim()).filter(Boolean))
        );
      }
    } catch {
      /* fallback to comma split */
    }
  }
  if (!result) {
    result = Array.from(
      new Set(trimmed.split(",").map((s) => s.trim()).filter(Boolean))
    );
  }
  if (parsedTargetListCache.size >= MAX_TARGET_LIST_CACHE_SIZE) {
    parsedTargetListCache.clear();
  }
  const frozen = Object.freeze(result) as string[];
  parsedTargetListCache.set(trimmed, frozen);
  return frozen;
}

/**
 * Returns true if the scheduled holiday exempts the given user on its date.
 * - Global holidays (no year/domain/user filters) apply to everyone.
 * - Specific User selections match those exact user IDs directly.
 * - Year and/or Domain filters match users satisfying the chosen cohort criteria.
 */
export function doesHolidayApplyToUser(
  holiday: ScheduledHolidayScopeInput,
  user: { id: string; year?: string | null; domain?: string | null }
): boolean {
  const years = parseHolidayTargetList(holiday.targetYears);
  const domains = parseHolidayTargetList(holiday.targetDomains);
  const userIds = parseHolidayTargetList(holiday.targetUserIds);

  const hasFilters = years.length > 0 || domains.length > 0 || userIds.length > 0;
  if ((holiday.targetType === "ALL" || !holiday.targetType) && !hasFilters) {
    return true;
  }
  if (!hasFilters) return true;

  if (userIds.length > 0 && userIds.includes(user.id)) {
    return true;
  }

  if (years.length > 0 || domains.length > 0) {
    const yearMatch =
      years.length === 0 || (Boolean(user.year) && years.includes(String(user.year)));
    const domainMatch =
      domains.length === 0 || (Boolean(user.domain) && domains.includes(String(user.domain)));
    return yearMatch && domainMatch;
  }

  return false;
}

export function summarizeHolidayScope(
  holiday: ScheduledHolidayScopeInput,
  userLookup?: Map<string, { name: string; rollNo: string }>
): Array<{ tone: "blue" | "amber" | "green" | "slate"; label: string }> {
  const years = parseHolidayTargetList(holiday.targetYears);
  const domains = parseHolidayTargetList(holiday.targetDomains);
  const userIds = parseHolidayTargetList(holiday.targetUserIds);

  if (years.length === 0 && domains.length === 0 && userIds.length === 0) {
    return [{ tone: "green", label: "All Students" }];
  }

  const badges: Array<{ tone: "blue" | "amber" | "green" | "slate"; label: string }> = [];
  for (const y of years) {
    badges.push({ tone: "blue", label: `Year: ${y}` });
  }
  for (const d of domains) {
    badges.push({ tone: "amber", label: `Domain: ${d}` });
  }
  if (userIds.length > 0) {
    const first = userLookup?.get(userIds[0]);
    const text =
      userIds.length === 1 && first
        ? `${first.name} (${first.rollNo})`
        : `${userIds.length} Specific User${userIds.length === 1 ? "" : "s"}`;
    badges.push({ tone: "slate", label: text });
  }
  return badges;
}
