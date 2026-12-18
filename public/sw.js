// Service Worker for DesignSeries Portal (PWA & Push Notifications)

const CACHE_NAME = "designseries-v4";
const STATIC_ASSETS = [
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/brand/designseries-logo.png",
  "/brand/designseries-square.png",
];

// Install: Cache essential assets
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(STATIC_ASSETS).catch(() => {
        // Continue even if some optional assets are missed
      });
    })
  );
  self.skipWaiting();
});

// Activate: Clean old caches and claim clients immediately
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

// Fetch: Bypass navigations, OAuth/API routes, and cross-origin requests;
// cache only same-origin static media/fonts so iOS WebKit redirects never break.
self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  if (!event.request.url.startsWith("http")) return;

  // Never intercept document navigations (e.g. /, /login, /dashboard, OAuth 307 redirects)
  if (event.request.mode === "navigate") return;

  let url;
  try {
    url = new URL(event.request.url);
  } catch {
    return;
  }

  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;

  const isStaticAsset =
    url.pathname.startsWith("/icons/") ||
    url.pathname.startsWith("/brand/") ||
    url.pathname.startsWith("/fonts/");

  if (!isStaticAsset) return;

  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response.status === 200) {
          const cloned = response.clone();
          caches
            .open(CACHE_NAME)
            .then((cache) => cache.put(event.request, cloned))
            .catch(() => {});
        }
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(event.request);
        if (cached) return cached;
        return Response.error();
      })
  );
});

function sanitizeTargetUrl(raw) {
  const fallback = "/announcements";
  if (typeof raw !== "string" || !raw.trim()) return fallback;
  const trimmed = raw.trim();
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed, self.location.origin);
    if (parsed.origin === self.location.origin) {
      return `${parsed.pathname}${parsed.search}${parsed.hash}` || fallback;
    }
  } catch {
    // Fall back to safe internal route
  }
  return fallback;
}

// Web Push: display announcement notification safely
self.addEventListener("push", (event) => {
  let payload = null;
  if (event.data) {
    try {
      payload = event.data.json();
    } catch {
      try {
        const text = event.data.text();
        payload = text ? { body: text } : null;
      } catch {
        payload = null;
      }
    }
  }

  const title =
    payload && typeof payload.title === "string" && payload.title.trim()
      ? payload.title.trim().slice(0, 100)
      : "DesignSeries WorkSpace";
  const body =
    payload && typeof payload.body === "string" && payload.body.trim()
      ? payload.body.trim().slice(0, 160)
      : "You have a new announcement.";
  const tag =
    payload && typeof payload.tag === "string" && payload.tag.trim()
      ? payload.tag.trim().slice(0, 80)
      : "ds-announcement";
  const url = sanitizeTargetUrl(payload?.url);

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      tag,
      data: { url },
    })
  );
});

// Handle browser subscription rotation
self.addEventListener("pushsubscriptionchange", (event) => {
  const options = event.oldSubscription && event.oldSubscription.options;
  if (!options || !self.registration.pushManager) return;
  event.waitUntil(
    self.registration.pushManager
      .subscribe(options)
      .then((newSub) => {
        const json = newSub.toJSON();
        if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) return;
        return fetch("/api/push/subscribe", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            endpoint: json.endpoint,
            keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
          }),
        });
      })
      .catch(() => {})
  );
});

// Push notification clicks — allow only same-origin internal destinations
self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  const targetPath = sanitizeTargetUrl(event.notification.data?.url);
  const targetFullUrl = new URL(targetPath, self.location.origin).href;

  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ("focus" in client && client.url.startsWith(self.location.origin)) {
          if ("navigate" in client) {
            return client.navigate(targetFullUrl).then((navigated) => (navigated || client).focus());
          }
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(targetFullUrl);
      }
    })
  );
});
