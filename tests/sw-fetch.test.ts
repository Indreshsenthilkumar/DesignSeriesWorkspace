import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import vm from "node:vm";

function loadServiceWorker(options?: {
  fetchImpl?: (req: { url: string }) => Promise<{ status: number; clone: () => unknown }>;
  existingCaches?: Map<string, Map<string, unknown>>;
}) {
  const listeners = new Map<string, (event: unknown) => void>();
  const cacheMap = options?.existingCaches ?? new Map<string, Map<string, unknown>>();
  const deletedCaches: string[] = [];

  const caches = {
    async open(name: string) {
      if (!cacheMap.has(name)) cacheMap.set(name, new Map());
      const store = cacheMap.get(name)!;
      return {
        async addAll(urls: string[]) {
          for (const u of urls) store.set(u, { url: u, status: 200 });
        },
        async put(req: { url: string } | string, res: unknown) {
          const key = typeof req === "string" ? req : req.url;
          store.set(key, res);
        },
      };
    },
    async keys() {
      return Array.from(cacheMap.keys());
    },
    async delete(name: string) {
      deletedCaches.push(name);
      return cacheMap.delete(name);
    },
    async match(req: { url: string } | string) {
      const key = typeof req === "string" ? req : req.url;
      for (const store of cacheMap.values()) {
        if (store.has(key)) return store.get(key);
      }
      return undefined;
    },
  };

  const self = {
    location: { origin: "https://ds.kreateup.in" },
    addEventListener(type: string, fn: (event: unknown) => void) {
      listeners.set(type, fn);
    },
    skipWaiting() {},
    clients: {
      claim: async () => {},
      matchAll: async () => [],
    },
  };

  const swSource = fs.readFileSync(path.join(process.cwd(), "public/sw.js"), "utf8");
  const context = {
    self,
    caches,
    URL,
    Promise,
    Response: {
      error: () => ({ type: "error", status: 0 }),
    },
    fetch: options?.fetchImpl ?? (async () => ({ status: 200, clone: () => ({ status: 200 }) })),
  };

  vm.runInNewContext(swSource, context);

  return { listeners, cacheMap, deletedCaches };
}

describe("Service Worker navigation, OAuth bypass & cache fallback (public/sw.js)", () => {
  it("does not intercept navigation requests (/, /login, /dashboard, /api/auth/google)", () => {
    const { listeners } = loadServiceWorker();
    const onFetch = listeners.get("fetch");
    assert.ok(onFetch, "fetch listener must be registered");

    const navUrls = [
      "https://ds.kreateup.in/",
      "https://ds.kreateup.in/login",
      "https://ds.kreateup.in/dashboard",
      "https://ds.kreateup.in/api/auth/google",
      "https://ds.kreateup.in/api/auth/callback/google?code=123&state=abc",
    ];

    for (const url of navUrls) {
      let intercepted = false;
      onFetch({
        request: { method: "GET", mode: "navigate", url },
        respondWith() {
          intercepted = true;
        },
      });
      assert.equal(intercepted, false, `Expected SW to bypass navigation for ${url}`);
    }
  });

  it("does not intercept /api/* or cross-origin GET requests", () => {
    const { listeners } = loadServiceWorker();
    const onFetch = listeners.get("fetch")!;

    for (const url of [
      "https://ds.kreateup.in/api/support/live-check",
      "https://accounts.google.com/o/oauth2/v2/auth",
    ]) {
      let intercepted = false;
      onFetch({
        request: { method: "GET", mode: "cors", url },
        respondWith() {
          intercepted = true;
        },
      });
      assert.equal(intercepted, false, `Expected SW to bypass ${url}`);
    }
  });

  it("caches static assets on 200 and falls back gracefully on network error / cache miss", async () => {
    let shouldFail = false;
    const { listeners } = loadServiceWorker({
      fetchImpl: async (req) => {
        if (shouldFail) throw new Error("Network offline");
        return { status: 200, url: req.url, clone: () => ({ status: 200, cached: true, url: req.url }) };
      },
    });
    const onFetch = listeners.get("fetch")!;

    // 1. Warm cache with a static font request
    let firstPromise: Promise<unknown> | null = null;
    onFetch({
      request: { method: "GET", mode: "cors", url: "https://ds.kreateup.in/fonts/GoogleSansText-Regular.woff2" },
      respondWith(p: Promise<unknown>) {
        firstPromise = p;
      },
    });
    assert.ok(firstPromise);
    const firstRes = (await firstPromise!) as { status: number };
    assert.equal(firstRes.status, 200);

    // Allow async cache.put microtask to finish
    await new Promise((r) => setTimeout(r, 10));

    // 2. Offline hit returns cached asset
    shouldFail = true;
    let cachedPromise: Promise<unknown> | null = null;
    onFetch({
      request: { method: "GET", mode: "cors", url: "https://ds.kreateup.in/fonts/GoogleSansText-Regular.woff2" },
      respondWith(p: Promise<unknown>) {
        cachedPromise = p;
      },
    });
    const cachedRes = (await cachedPromise!) as { status: number; cached?: boolean };
    assert.equal(cachedRes.status, 200);
    assert.equal(cachedRes.cached, true);

    // 3. Offline miss returns Response.error() without throwing
    let missPromise: Promise<unknown> | null = null;
    onFetch({
      request: { method: "GET", mode: "cors", url: "https://ds.kreateup.in/icons/missing.png" },
      respondWith(p: Promise<unknown>) {
        missPromise = p;
      },
    });
    const missRes = (await missPromise!) as { type: string; status: number };
    assert.equal(missRes.type, "error");
    assert.equal(missRes.status, 0);
  });

  it("cleans up old designseries-v3 cache on activate", async () => {
    const existingCaches = new Map<string, Map<string, unknown>>([
      ["designseries-v3", new Map([["old", {}]])],
      ["designseries-v4", new Map([["new", {}]])],
    ]);
    const { listeners, deletedCaches, cacheMap } = loadServiceWorker({ existingCaches });
    const onActivate = listeners.get("activate")!;

    let waitPromise: Promise<unknown> | null = null;
    onActivate({
      waitUntil(p: Promise<unknown>) {
        waitPromise = p;
      },
    });
    await waitPromise;

    assert.deepEqual(deletedCaches, ["designseries-v3"]);
    assert.equal(cacheMap.has("designseries-v3"), false);
    assert.equal(cacheMap.has("designseries-v4"), true);
  });
});
