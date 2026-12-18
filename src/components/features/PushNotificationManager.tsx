"use client";

import { useCallback, useEffect, useState } from "react";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { useToast } from "@/components/ui/Toast";

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i++) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

/**
 * Deactivates the current browser's push subscription on the server (and
 * unsubscribes in PushManager) during logout so shared devices never receive
 * notifications for the previous user.
 */
export async function deactivateCurrentDevicePush(): Promise<void> {
  try {
    let endpoint: string | undefined;
    if (typeof window !== "undefined" && "serviceWorker" in navigator) {
      const reg =
        (await navigator.serviceWorker.getRegistration("/sw.js")) ??
        (await navigator.serviceWorker.getRegistration());
      const sub = await reg?.pushManager?.getSubscription();
      if (sub) {
        endpoint = sub.endpoint;
        await sub.unsubscribe().catch(() => {});
      }
    }
    if (!endpoint) return;
    await fetch("/api/push/unsubscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ endpoint }),
    }).catch(() => {});
  } catch {
    // Non-blocking on logout
  }
}

/**
 * Invisible global manager mounted in AppShell:
 * - Registers `/sw.js` for all authenticated portal users.
 * - If permission is already granted and this browser already has an active
 *   PushSubscription, re-syncs its endpoint to the current authenticated user
 *   (protecting against account switches on the same device).
 */
export function PushNotificationManager({ userId }: { userId: string }) {
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!("serviceWorker" in navigator)) return;

    let cancelled = false;
    navigator.serviceWorker
      .register("/sw.js", { updateViaCache: "none" })
      .then(async (reg) => {
        if (cancelled) return;
        if (!("Notification" in window) || Notification.permission !== "granted") return;
        if (!("PushManager" in window) || !reg.pushManager) return;

        const existing = await reg.pushManager.getSubscription();
        if (!existing || cancelled) return;

        const json = existing.toJSON();
        if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) return;

        await fetch("/api/push/subscribe", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            endpoint: json.endpoint,
            keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
          }),
        }).catch(() => {});
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [userId]);

  return null;
}

type PushStatusState = {
  loading: boolean;
  supported: boolean;
  isIosNonStandalone: boolean;
  permission: NotificationPermission | "unsupported";
  configured: boolean;
  vapidPublicKey: string | null;
  announcementPushEnabled: boolean;
  hasActiveSubscription: boolean;
  activeSubscriptionCount: number;
};

/**
 * Minimal, accessible Announcement Push control bar rendered on `/announcements`.
 * Requests browser permission ONLY on explicit user click.
 */
export function AnnouncementPushControls() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<PushStatusState>({
    loading: true,
    supported: false,
    isIosNonStandalone: false,
    permission: "default",
    configured: false,
    vapidPublicKey: null,
    announcementPushEnabled: true,
    hasActiveSubscription: false,
    activeSubscriptionCount: 0,
  });

  const refreshStatus = useCallback(async () => {
    if (typeof window === "undefined") return;
    const ua = window.navigator.userAgent.toLowerCase();
    const isIos = /iphone|ipad|ipod/.test(ua);
    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    const isIosNonStandalone = isIos && !isStandalone;

    const supported =
      "serviceWorker" in navigator &&
      "PushManager" in window &&
      "Notification" in window &&
      !isIosNonStandalone;

    const permission: NotificationPermission | "unsupported" =
      "Notification" in window ? Notification.permission : "unsupported";

    try {
      const res = await fetch("/api/push/status", { cache: "no-store" });
      const payload = await res.json();
      if (payload?.ok && payload.data) {
        setState({
          loading: false,
          supported,
          isIosNonStandalone,
          permission,
          configured: Boolean(payload.data.configured),
          vapidPublicKey: payload.data.vapidPublicKey || null,
          announcementPushEnabled: Boolean(payload.data.announcementPushEnabled),
          hasActiveSubscription: Boolean(payload.data.hasActiveSubscription),
          activeSubscriptionCount: Number(payload.data.activeSubscriptionCount ?? 0),
        });
        return;
      }
    } catch {
      // ignore fetch error
    }
    setState((prev) => ({
      ...prev,
      loading: false,
      supported,
      isIosNonStandalone,
      permission,
    }));
  }, []);

  useEffect(() => {
    refreshStatus();
  }, [refreshStatus]);

  const handleEnable = async () => {
    if (!state.supported) return;
    if (!state.configured || !state.vapidPublicKey) {
      toast.error("Push not configured", "Server VAPID keys are not set yet.");
      return;
    }

    setBusy(true);
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") {
        await refreshStatus();
        if (perm === "denied") {
          toast.warning("Notifications blocked", "Enable notifications in your browser settings.");
        }
        return;
      }

      const reg = await navigator.serviceWorker.register("/sw.js", {
        updateViaCache: "none",
      });
      await navigator.serviceWorker.ready;
      const existing = await reg.pushManager.getSubscription();
      const sub =
        existing ??
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(state.vapidPublicKey),
        }));

      const json = sub.toJSON();
      if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
        toast.error("Subscription error", "Browser returned an incomplete push subscription.");
        return;
      }

      const res = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          endpoint: json.endpoint,
          keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
        }),
      });
      const payload = await res.json();
      if (!payload.ok) {
        toast.error("Could not save subscription", payload.error);
        return;
      }

      if (!state.announcementPushEnabled) {
        await fetch("/api/push/preferences", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ announcementPushEnabled: true }),
        });
      }

      toast.success("Announcement alerts enabled", "You will receive push notifications for new announcements.");
      await refreshStatus();
    } catch {
      toast.error("Could not enable notifications", "Check browser permissions and try again.");
    } finally {
      setBusy(false);
    }
  };

  const handleTogglePreference = async () => {
    setBusy(true);
    try {
      const next = !state.announcementPushEnabled;
      const res = await fetch("/api/push/preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ announcementPushEnabled: next }),
      });
      const payload = await res.json();
      if (!payload.ok) {
        toast.error("Could not update preference", payload.error);
        return;
      }
      setState((prev) => ({ ...prev, announcementPushEnabled: next }));
      toast.success(next ? "Announcement push enabled" : "Announcement push paused");
    } catch {
      toast.error("Network problem");
    } finally {
      setBusy(false);
    }
  };

  const handleDisableDevice = async () => {
    setBusy(true);
    try {
      await deactivateCurrentDevicePush();
      toast.success("Device unsubscribed", "This device will no longer receive announcement push alerts.");
      await refreshStatus();
    } finally {
      setBusy(false);
    }
  };

  if (state.loading) return null;

  const isDeviceActive = state.permission === "granted" && state.hasActiveSubscription;

  return (
    <div
      className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5"
      style={{
        borderColor: "var(--line-soft)",
        background: "var(--surface-card)",
      }}
    >
      <div className="flex min-w-0 items-start gap-2.5">
        <span
          className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg"
          style={{
            background: isDeviceActive && state.announcementPushEnabled ? "var(--accent-soft)" : "var(--surface-inset)",
            color: isDeviceActive && state.announcementPushEnabled ? "var(--accent)" : "var(--text-muted)",
          }}
        >
          <Icon name="bell" className="h-3.5 w-3.5" />
        </span>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[12.5px] font-semibold" style={{ color: "var(--text-strong)" }}>
              Announcement Push Alerts
            </span>
            {state.isIosNonStandalone ? (
              <Badge tone="amber">iPhone Home Screen Required</Badge>
            ) : !state.supported ? (
              <Badge tone="slate">Unsupported Browser</Badge>
            ) : state.permission === "denied" ? (
              <Badge tone="red">Blocked in Browser</Badge>
            ) : !state.announcementPushEnabled ? (
              <Badge tone="amber">Paused</Badge>
            ) : isDeviceActive ? (
              <Badge tone="green">
                Enabled ({state.activeSubscriptionCount} {state.activeSubscriptionCount === 1 ? "device" : "devices"})
              </Badge>
            ) : (
              <Badge tone="slate">Not Enabled</Badge>
            )}
          </div>
          <p className="mt-0.5 text-[11.5px]" style={{ color: "var(--text-muted)" }}>
            {state.isIosNonStandalone
              ? "On iPhone/iPad (iOS 16.4+), tap Share → Add to Home Screen and open DesignSeries from your Home Screen to enable push."
              : !state.supported
                ? "This browser does not support Web Push notifications."
                : state.permission === "denied"
                  ? "Notifications are blocked. Open your browser or device site settings and allow Notifications for this site."
                  : "Receive mobile & desktop push alerts only when new announcements are published for you."}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {state.supported && state.permission !== "denied" && !isDeviceActive ? (
          <Button
            size="sm"
            variant="primary"
            icon="bell"
            loading={busy}
            disabled={!state.configured}
            onClick={handleEnable}
          >
            Enable Notifications
          </Button>
        ) : null}

        {isDeviceActive ? (
          <>
            <Button
              size="sm"
              variant={state.announcementPushEnabled ? "secondary" : "primary"}
              loading={busy}
              onClick={handleTogglePreference}
            >
              {state.announcementPushEnabled ? "Pause Push" : "Resume Push"}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              loading={busy}
              onClick={handleDisableDevice}
            >
              Disable Device
            </Button>
          </>
        ) : null}
      </div>
    </div>
  );
}
