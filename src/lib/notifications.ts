export type NotificationAudienceTargets = {
  all?: boolean;
  years?: string[];
  domains?: string[];
  roles?: string[];
  userIds?: string[];
};

export function normalizeAudienceTargets(input?: NotificationAudienceTargets | null): NotificationAudienceTargets {
  if (!input || input.all) {
    return { all: true, years: [], domains: [], roles: [], userIds: [] };
  }
  const years = Array.from(new Set((input.years ?? []).map((v) => v.trim()).filter(Boolean)));
  const domains = Array.from(new Set((input.domains ?? []).map((v) => v.trim()).filter(Boolean)));
  const roles = Array.from(new Set((input.roles ?? []).map((v) => v.trim()).filter(Boolean)));
  const userIds = Array.from(new Set((input.userIds ?? []).map((v) => v.trim()).filter(Boolean)));

  const hasSpecific = years.length > 0 || domains.length > 0 || roles.length > 0 || userIds.length > 0;
  return {
    all: !hasSpecific,
    years,
    domains,
    roles,
    userIds,
  };
}

export function parseAudienceTargets(notification: {
  audience: string;
  audienceValue: string;
  audienceTargets?: string | null;
}): NotificationAudienceTargets {
  if (notification.audienceTargets) {
    try {
      const parsed = JSON.parse(notification.audienceTargets) as NotificationAudienceTargets;
      if (parsed && typeof parsed === "object") {
        return normalizeAudienceTargets(parsed);
      }
    } catch {
      /* fall through to legacy single-target parsing */
    }
  }

  const aud = (notification.audience || "ALL").toUpperCase();
  const val = (notification.audienceValue || "").trim();

  if (aud === "ALL" || !val) return { all: true, years: [], domains: [], roles: [], userIds: [] };
  if (aud === "YEAR") return { all: false, years: [val], domains: [], roles: [], userIds: [] };
  if (aud === "DOMAIN") return { all: false, years: [], domains: [val], roles: [], userIds: [] };
  if (aud === "ROLE") return { all: false, years: [], domains: [], roles: [val], userIds: [] };
  if (aud === "USER") return { all: false, years: [], domains: [], roles: [], userIds: [val] };

  return { all: true, years: [], domains: [], roles: [], userIds: [] };
}

export function doesUserMatchTargets(
  user: { id: string; year: string; domain: string; role: string },
  targets: NotificationAudienceTargets
): boolean {
  if (targets.all) return true;
  if (targets.userIds?.includes(user.id)) return true;
  if (user.year && targets.years?.includes(user.year)) return true;
  if (user.domain && targets.domains?.includes(user.domain)) return true;
  if (targets.roles && targets.roles.length > 0) {
    if (targets.roles.includes(user.role)) return true;
    if (
      user.role === "STUDENT_ADMIN" &&
      (targets.roles.includes("STUDENT") || targets.roles.includes("ADMIN"))
    ) {
      return true;
    }
  }
  return false;
}

export function summarizeAudienceTargets(targets: NotificationAudienceTargets): {
  audience: string;
  audienceValue: string;
  summary: string;
} {
  const norm = normalizeAudienceTargets(targets);
  if (norm.all) {
    return { audience: "ALL", audienceValue: "", summary: "Everyone" };
  }

  const parts: string[] = [];
  if (norm.years?.length) {
    parts.push(norm.years.length === 1 ? norm.years[0] : `${norm.years.length} years`);
  }
  if (norm.domains?.length) {
    parts.push(norm.domains.length === 1 ? norm.domains[0] : `${norm.domains.length} domains`);
  }
  if (norm.roles?.length) {
    const isEveryStudent =
      !norm.years?.length &&
      !norm.domains?.length &&
      !norm.userIds?.length &&
      norm.roles.length === 2 &&
      norm.roles.includes("STUDENT") &&
      norm.roles.includes("STUDENT_ADMIN");
    parts.push(
      isEveryStudent
        ? "Every Student"
        : norm.roles.length === 1
          ? norm.roles[0]
          : `${norm.roles.length} roles`
    );
  }
  if (norm.userIds?.length) {
    parts.push(norm.userIds.length === 1 ? "1 specific student" : `${norm.userIds.length} students`);
  }

  const summary = parts.join(" · ") || "Custom";

  // Keep clean legacy columns when only a single rule is set
  const activeKinds = [
    norm.years?.length ? "YEAR" : null,
    norm.domains?.length ? "DOMAIN" : null,
    norm.roles?.length ? "ROLE" : null,
    norm.userIds?.length ? "USER" : null,
  ].filter(Boolean) as string[];

  if (activeKinds.length === 1) {
    const kind = activeKinds[0];
    const vals =
      kind === "YEAR"
        ? norm.years!
        : kind === "DOMAIN"
          ? norm.domains!
          : kind === "ROLE"
            ? norm.roles!
            : norm.userIds!;
    if (vals.length === 1 && kind !== "USER") {
      return { audience: kind, audienceValue: vals[0], summary };
    }
  }

  return {
    audience: "MULTI",
    audienceValue: summary.slice(0, 120),
    summary,
  };
}
