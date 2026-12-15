import { rotatingCodeForWindow, rotationWindow } from "./qr-rotation";

/** How long a just-replaced token keeps working (scan in flight while the code changed). */
export const QR_GRACE_WINDOW_MS = 12_000;

export type MatchableQrSession = {
  id: string;
  date: string;
  type: string;
  token: string;
  previousToken: string | null;
  rotatedAt: Date | string | null;
  autoRotateSec: number;
};

/**
 * True when `code` is the live time-based code of an auto-rotating session. The previous and
 * next windows are accepted too, to absorb scan latency and small clock differences.
 */
export async function matchesRotatingCodeWithSecret(
  secretHex: string,
  periodSec: number,
  code: string,
  nowMs: number
): Promise<boolean> {
  if (periodSec <= 0 || !/^\d{6}$/.test(code)) return false;
  const current = rotationWindow(periodSec, nowMs);
  for (const w of [current, current - 1, current + 1]) {
    if ((await rotatingCodeForWindow(secretHex, w)) === code) return true;
  }
  return false;
}

/**
 * Finds the active QR session a scanned code belongs to. Pure: the caller supplies the
 * sessions and the per-session secret, so this is unit-tested without a DB or env.
 */
export async function findSessionForCode<T extends MatchableQrSession>(
  sessions: T[],
  code: string,
  today: string,
  nowMs: number,
  secretFor: (session: T) => string
): Promise<T | null> {
  // Prefer today's sessions so a code collision with an older session never wins.
  const ordered = [...sessions.filter((s) => s.date === today), ...sessions.filter((s) => s.date !== today)];

  for (const s of ordered) {
    const rotatedAtMs = s.rotatedAt ? new Date(s.rotatedAt).getTime() : 0;

    if (s.autoRotateSec > 0) {
      // Auto-rotating: the time-based live code, so a screenshot dies with its window.
      if (await matchesRotatingCodeWithSecret(secretFor(s), s.autoRotateSec, code, nowMs)) return s;
      // Compatibility: a console tab opened before this release still rotates the base token
      // through the API. Accept it only while that tab is actively rotating (rotatedAt within
      // one interval + grace), which is the previous security model. New consoles never
      // rotate through the API, so for them this never matches.
      const legacyAlive = rotatedAtMs > 0 && nowMs - rotatedAtMs <= s.autoRotateSec * 1000 + QR_GRACE_WINDOW_MS;
      if (legacyAlive && (s.token === code || s.previousToken === code)) return s;
      continue;
    }

    if (s.token === code) return s;
    if (s.previousToken === code && rotatedAtMs > 0 && rotatedAtMs >= nowMs - QR_GRACE_WINDOW_MS) return s;
  }
  return null;
}
