import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import vm from "node:vm";

import { safeGetItem, safeRemoveItem, safeSetItem } from "../src/lib/safe-storage";
import { themeBootScript } from "../src/components/ui/Theme";

const originalWindow = (globalThis as Record<string, unknown>).window;

afterEach(() => {
  if (originalWindow === undefined) {
    delete (globalThis as Record<string, unknown>).window;
  } else {
    (globalThis as Record<string, unknown>).window = originalWindow;
  }
});

describe("Safe Web Storage resilience (safe-storage.ts)", () => {
  it("returns null/false safely during SSR when window is undefined", () => {
    delete (globalThis as Record<string, unknown>).window;
    assert.equal(safeGetItem("local", "kup-theme"), null);
    assert.equal(safeSetItem("local", "kup-theme", "dark"), false);
    assert.equal(safeRemoveItem("local", "kup-theme"), false);
    assert.equal(safeGetItem("session", "k"), null);
    assert.equal(safeSetItem("session", "k", "v"), false);
  });

  it("never throws when accessing window.localStorage/sessionStorage throws SecurityError", () => {
    const blockedWindow = {};
    Object.defineProperty(blockedWindow, "localStorage", {
      get() {
        throw new DOMException("The operation is insecure.", "SecurityError");
      },
    });
    Object.defineProperty(blockedWindow, "sessionStorage", {
      get() {
        throw new DOMException("The operation is insecure.", "SecurityError");
      },
    });
    (globalThis as Record<string, unknown>).window = blockedWindow;

    assert.equal(safeGetItem("local", "kup-theme"), null);
    assert.equal(safeSetItem("local", "kup-theme", "dark"), false);
    assert.equal(safeRemoveItem("local", "kup-theme"), false);
    assert.equal(safeGetItem("session", "push_notif_prompt_dismissed"), null);
    assert.equal(safeSetItem("session", "push_notif_prompt_dismissed", "1"), false);
  });

  it("never throws when storage methods throw QuotaExceededError or SecurityError", () => {
    const throwingStorage = {
      getItem() {
        throw new DOMException("Denied", "SecurityError");
      },
      setItem() {
        throw new DOMException("Quota exceeded", "QuotaExceededError");
      },
      removeItem() {
        throw new DOMException("Denied", "SecurityError");
      },
    };
    (globalThis as Record<string, unknown>).window = {
      localStorage: throwingStorage,
      sessionStorage: throwingStorage,
    };

    assert.equal(safeGetItem("local", "kup-theme"), null);
    assert.equal(safeSetItem("local", "kup-theme", "dark"), false);
    assert.equal(safeRemoveItem("local", "kup-theme"), false);
  });

  it("reads, writes, and removes values normally when storage is available", () => {
    const store = new Map<string, string>();
    const memStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    };
    (globalThis as Record<string, unknown>).window = {
      localStorage: memStorage,
      sessionStorage: memStorage,
    };

    assert.equal(safeSetItem("local", "kup-theme", "dark"), true);
    assert.equal(safeGetItem("local", "kup-theme"), "dark");
    assert.equal(safeRemoveItem("local", "kup-theme"), true);
    assert.equal(safeGetItem("local", "kup-theme"), null);
  });
});

describe("Theme boot script & Object.hasOwn fallback", () => {
  it("installs Object.hasOwn polyfill if missing and survives blocked localStorage", () => {
    const classSet = new Set<string>();
    const context: Record<string, unknown> = {
      Object: { prototype: Object.prototype },
      window: {
        matchMedia: () => ({ matches: false }),
      },
      document: {
        documentElement: {
          classList: {
            toggle: (cls: string, force?: boolean) => {
              if (force) classSet.add(cls);
              else classSet.delete(cls);
            },
          },
          style: { colorScheme: "" },
        },
      },
    };
    Object.defineProperty(context, "localStorage", {
      get() {
        throw new Error("SecurityError");
      },
    });

    vm.runInNewContext(themeBootScript, context);
    const polyfilledObject = context.Object as { hasOwn?: (o: object, p: PropertyKey) => boolean };
    assert.equal(typeof polyfilledObject.hasOwn, "function");
    assert.equal(polyfilledObject.hasOwn!({ a: 1 }, "a"), true);
    assert.equal(polyfilledObject.hasOwn!({ a: 1 }, "b"), false);
  });
});
