/**
 * Safe Web Storage wrappers for iOS WebKit / private / restricted contexts.
 *
 * On iOS (Safari and Chrome `CriOS`), enabling "Block All Cookies" or running
 * in certain restricted WebKit states causes `window.localStorage` /
 * `window.sessionStorage` access or `.setItem()` to throw `SecurityError` or
 * `QuotaExceededError`. These helpers never throw.
 */

export type StorageKind = "local" | "session";

function resolveStorage(kind: StorageKind): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return kind === "local" ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}

export function safeGetItem(kind: StorageKind, key: string): string | null {
  const storage = resolveStorage(kind);
  if (!storage) return null;
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

export function safeSetItem(kind: StorageKind, key: string, value: string): boolean {
  const storage = resolveStorage(kind);
  if (!storage) return false;
  try {
    storage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function safeRemoveItem(kind: StorageKind, key: string): boolean {
  const storage = resolveStorage(kind);
  if (!storage) return false;
  try {
    storage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}
