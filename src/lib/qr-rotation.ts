/**
 * Time-based rotating check-in codes (TOTP-style), shared by the browser and the server.
 *
 * Auto-rotating QR sessions no longer hit the API every N seconds. The admin console
 * receives a per-session secret once and derives the current 6-digit code locally;
 * the check-in API derives the same code to verify a scan. Rotation therefore costs
 * zero serverless invocations and zero DB writes, no matter how short the interval.
 *
 * Uses WebCrypto (`crypto.subtle`), available in browsers (secure contexts) and Node 20+.
 */

/** Index of the rotation window that contains `atMs`. */
export function rotationWindow(periodSec: number, atMs: number): number {
  return Math.floor(atMs / (Math.max(1, periodSec) * 1000));
}

/** Seconds until the window containing `atMs` ends (1..periodSec). */
export function secondsUntilNextRotation(periodSec: number, atMs: number): number {
  const periodMs = Math.max(1, periodSec) * 1000;
  return Math.max(1, Math.ceil((periodMs - (atMs % periodMs)) / 1000));
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
  const clean = hex.length % 2 === 0 ? hex : `0${hex}`;
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

/** Derives the 6-digit code for a given rotation window (RFC 4226-style truncation). */
export async function rotatingCodeForWindow(secretHex: string, window: number): Promise<string> {
  const key = await globalThis.crypto.subtle.importKey(
    "raw",
    hexToBytes(secretHex),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = new Uint8Array(
    await globalThis.crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`w:${window}`))
  );
  const offset = sig[sig.length - 1] & 0x0f;
  const bin =
    ((sig[offset] & 0x7f) << 24) |
    (sig[offset + 1] << 16) |
    (sig[offset + 2] << 8) |
    sig[offset + 3];
  return String(bin % 1_000_000).padStart(6, "0");
}

/** The code that is live at `atMs` for a session rotating every `periodSec` seconds. */
export function rotatingCodeAt(secretHex: string, periodSec: number, atMs: number): Promise<string> {
  return rotatingCodeForWindow(secretHex, rotationWindow(periodSec, atMs));
}
