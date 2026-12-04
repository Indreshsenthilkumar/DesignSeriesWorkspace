import { addDays, endOfSundayWeek, formatDay, startOfSundayWeek, toDayKey } from "./dates";

export const WEEKLY_LINKEDIN_TARGET = 2;

export const REACTION_TYPES = [
  { key: "LIKE", emoji: "👍", label: "Like" },
  { key: "CELEBRATE", emoji: "👏", label: "Celebrate" },
  { key: "INSIGHTFUL", emoji: "💡", label: "Insightful" },
  { key: "FIRE", emoji: "🔥", label: "Fire" },
] as const;

export type ReactionType = (typeof REACTION_TYPES)[number]["key"];

export type ParsedEmbedSubmission = {
  url: string;
  embedUrl: string;
  isLinkedinEmbed: boolean;
};

/**
 * Extracts and normalizes an embeddable URL from either:
 * 1) Full LinkedIn <iframe src="...">...</iframe> snippet
 * 2) Direct embed URL (https://www.linkedin.com/embed/feed/update/...)
 * 3) Standard LinkedIn post/activity URL (auto-converted to embed/feed/update/urn:li:...)
 * 4) Any valid external URL/link (auto-prefixing https:// if missing)
 */
export function parseEmbedSubmission(rawInput: string): ParsedEmbedSubmission | null {
  let raw = (rawInput || "").trim();
  if (!raw) return null;

  // If the user pasted a full <iframe ... src="..."> HTML snippet, extract src
  const iframeSrcMatch = raw.match(/<iframe[^>]*\bsrc\s*=\s*["']([^"']+)["']/i);
  if (iframeSrcMatch?.[1]) {
    raw = iframeSrcMatch[1].trim();
  }

  // Decode common HTML entities inside copied embed URLs
  raw = raw.replace(/&amp;/g, "&");

  if (!/^https?:\/\//i.test(raw)) {
    raw = `https://${raw}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(raw);
    if (!parsed.hostname || !parsed.hostname.includes(".")) return null;
  } catch {
    return null;
  }

  const normalizedUrl = parsed.toString();

  // Case 1: Already a LinkedIn embed URL
  if (/linkedin\.com\/embed\/feed\/update\//i.test(normalizedUrl)) {
    return {
      url: normalizedUrl,
      embedUrl: normalizedUrl,
      isLinkedinEmbed: true,
    };
  }

  // Case 2: Standard LinkedIn post/update URL containing URN or -activity-ID
  const urnMatch = normalizedUrl.match(/urn:li:(ugcPost|share|activity):\d+/i);
  if (urnMatch?.[0]) {
    return {
      url: normalizedUrl,
      embedUrl: `https://www.linkedin.com/embed/feed/update/${urnMatch[0]}`,
      isLinkedinEmbed: true,
    };
  }

  const activityMatch = normalizedUrl.match(/activity-(\d{10,})/i);
  if (activityMatch?.[1]) {
    return {
      url: normalizedUrl,
      embedUrl: `https://www.linkedin.com/embed/feed/update/urn:li:activity:${activityMatch[1]}`,
      isLinkedinEmbed: true,
    };
  }

  const ugcMatch = normalizedUrl.match(/ugcPost-(\d{10,})/i);
  if (ugcMatch?.[1]) {
    return {
      url: normalizedUrl,
      embedUrl: `https://www.linkedin.com/embed/feed/update/urn:li:ugcPost:${ugcMatch[1]}`,
      isLinkedinEmbed: true,
    };
  }

  // Case 3: General external URL (preserved as both url & embedUrl)
  return {
    url: normalizedUrl,
    embedUrl: normalizedUrl,
    isLinkedinEmbed: false,
  };
}

/**
 * Returns Sunday -> Saturday week boundaries and human-readable label.
 */
export function getSundayWeekWindow(anchorDay: string = toDayKey()) {
  const sunday = startOfSundayWeek(anchorDay);
  const saturday = endOfSundayWeek(anchorDay);
  const prevSunday = addDays(sunday, -7);
  const nextSunday = addDays(sunday, 7);
  const currentSunday = startOfSundayWeek(toDayKey());
  return {
    sunday,
    saturday,
    prevSunday,
    nextSunday,
    isCurrentWeek: sunday === currentSunday,
    label: `Sun ${formatDay(sunday, "short")} – Sat ${formatDay(saturday, "short")}`,
  };
}
