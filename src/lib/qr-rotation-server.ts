import "server-only";

import { createHmac } from "node:crypto";

import { findSessionForCode, type MatchableQrSession } from "./qr-session-match";

type QrSessionLike = {
  id: string;
  token: string;
  autoRotateSec: number;
};

function authSecret(): string {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("AUTH_SECRET is missing or shorter than 32 characters.");
  }
  return secret;
}

/**
 * Per-session rotation secret. Derived (not stored), so no schema change is needed.
 * It includes the session's base token, so a manual "rotate now" (which replaces the
 * token) also invalidates every rotating code issued before it.
 */
export function rotatingSecretFor(session: Pick<QrSessionLike, "id" | "token">): string {
  return createHmac("sha256", authSecret())
    .update(`checkin-qr:${session.id}:${session.token}`)
    .digest("hex");
}

/**
 * Adds `rotatingSecret` for auto-rotating sessions so the admin console can compute live
 * codes locally. Only call this in responses for users holding `permCheckIn`.
 */
export function withRotatingSecret<T extends QrSessionLike>(session: T): T & { rotatingSecret: string | null } {
  return {
    ...session,
    rotatingSecret: session.autoRotateSec > 0 ? rotatingSecretFor(session) : null,
  };
}

/** Server-side lookup of the session a scanned code belongs to. */
export function findQrSessionForScan<T extends MatchableQrSession>(
  sessions: T[],
  code: string,
  today: string,
  nowMs: number
): Promise<T | null> {
  return findSessionForCode(sessions, code, today, nowMs, rotatingSecretFor);
}
