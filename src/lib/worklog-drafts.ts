import { addDays } from "./dates";

/** Drafts live only on the student's device until the server accepts them. */
export const WORKLOG_DRAFT_PREFIX = "kup-worklog-draft-";

/** How far back an unsent draft is still worth telling the student about. */
const DRAFT_LOOKBACK_DAYS = 7;

/**
 * Days that have a written draft on this device but no worklog on the server,
 * newest first. These are the logs a student believes they submitted.
 */
export function findUnsentDraftDates(
  storage: Pick<Storage, "length" | "key" | "getItem">,
  submittedDates: Set<string>,
  today: string
): string[] {
  const oldest = addDays(today, -DRAFT_LOOKBACK_DAYS);
  const dates: string[] = [];
  for (let i = 0; i < storage.length; i += 1) {
    const key = storage.key(i);
    if (!key?.startsWith(WORKLOG_DRAFT_PREFIX)) continue;
    const date = key.slice(WORKLOG_DRAFT_PREFIX.length);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < oldest || date > today) continue;
    if (submittedDates.has(date)) continue;
    try {
      const draft = JSON.parse(storage.getItem(key) ?? "{}") as Record<string, unknown>;
      const written = ["s1", "s2", "s3", "s4", "s5"].some(
        (slot) => typeof draft[slot] === "string" && (draft[slot] as string).trim() !== ""
      );
      if (written) dates.push(date);
    } catch {
      /* a corrupt draft cannot be recovered, so do not advertise it */
    }
  }
  return dates.sort().reverse();
}
