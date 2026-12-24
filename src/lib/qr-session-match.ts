/** Strictly 20-second validity for generated Check-In / Check-Out OTP & QR codes. */
export const STRICT_OTP_TTL_MS = 20_000;
export const QR_GRACE_WINDOW_MS = STRICT_OTP_TTL_MS;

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
 * Finds the active QR session a scanned code belongs to. Strictly enforces the
 * 20-second lifetime from generation/rotation with no static or grace fallback.
 */
export async function findSessionForCode<T extends MatchableQrSession>(
  sessions: T[],
  code: string,
  today: string,
  nowMs: number,
  _secretFor?: (session: T) => string
): Promise<T | null> {
  void _secretFor;
  if (!/^\d{6}$/.test(code.trim())) return null;

  const ordered = [
    ...sessions.filter((s) => s.date === today),
    ...sessions.filter((s) => s.date !== today),
  ];

  for (const s of ordered) {
    const rotatedAtMs = s.rotatedAt ? new Date(s.rotatedAt).getTime() : 0;
    if (rotatedAtMs <= 0) continue;
    if (nowMs - rotatedAtMs > STRICT_OTP_TTL_MS || nowMs < rotatedAtMs - 2_000) {
      continue;
    }
    if (s.token === code) return s;
  }
  return null;
}
