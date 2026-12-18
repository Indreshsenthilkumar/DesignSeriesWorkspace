"use client";

import { useCallback, useEffect, useState } from "react";
import { usePathname } from "next/navigation";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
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
 * Shared browser PushManager subscription + backend sync helper.
 */
async function subscribeBrowserToPush(
  vapidPublicKey: string,
  ensurePreferenceEnabled = false
): Promise<{ ok: true } | { ok: false; reason: "denied" | "incomplete" | "error"; message?: string }> {
  const perm = await Notification.requestPermission();
  if (perm !== "granted") {
    return { ok: false, reason: "denied" };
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
      applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
    }));

  const json = sub.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
    return { ok: false, reason: "incomplete" };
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
    return { ok: false, reason: "error", message: payload.error };
  }

  if (ensurePreferenceEnabled) {
    await fetch("/api/push/preferences", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ announcementPushEnabled: true }),
    }).catch(() => {});
  }

  return { ok: true };
}

/**
 * Global manager mounted in AppShell:
 * - Registers `/sw.js` for all authenticated portal users.
 * - Syncs an existing granted subscription to the current user on account switch.
 * - On the Home page (`/dashboard`), shows a clean Allow Notifications prompt
 *   on every opening until the user enables push on this device.
 */
export function PushNotificationManager({ userId }: { userId: string }) {
  const pathname = usePathname();
  const toast = useToast();
  const isHomePage = pathname === "/dashboard";

  const [promptOpen, setPromptOpen] = useState(false);
  const [dismissedForVisit, setDismissedForVisit] = useState(false);
  const [busy, setBusy] = useState(false);
  const [promptState, setPromptState] = useState<{
    mode: "allow" | "denied" | "ios";
    vapidPublicKey: string | null;
  }>({ mode: "allow", vapidPublicKey: null });

  const evaluateHomePrompt = useCallback(async () => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;

    const ua = window.navigator.userAgent.toLowerCase();
    const isIos = /iphone|ipad|ipod/.test(ua);
    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    const isIosNonStandalone = isIos && !isStandalone;

    const supported =
      "PushManager" in window &&
      "Notification" in window &&
      !isIosNonStandalone;

    let reg: ServiceWorkerRegistration | null = null;
    try {
      reg = await navigator.serviceWorker.register("/sw.js", {
        updateViaCache: "none",
      });
    } catch {
      reg = null;
    }

    // Re-sync existing granted subscription on login / account switch
    let hasDeviceSub = false;
    if (
      reg &&
      "Notification" in window &&
      Notification.permission === "granted" &&
      "PushManager" in window &&
      reg.pushManager
    ) {
      const existing = await reg.pushManager.getSubscription().catch(() => null);
      if (existing) {
        hasDeviceSub = true;
        const json = existing.toJSON();
        if (json.endpoint && json.keys?.p256dh && json.keys?.auth) {
          await fetch("/api/push/subscribe", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              endpoint: json.endpoint,
              keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
            }),
          }).catch(() => {});
        }
      }
    }

    if (!isHomePage || dismissedForVisit) {
      setPromptOpen(false);
      return;
    }

    // Already allowed & subscribed on this device -> never show popup
    if (supported && Notification.permission === "granted" && hasDeviceSub) {
      setPromptOpen(false);
      return;
    }

    if (isIosNonStandalone) {
      setPromptState({ mode: "ios", vapidPublicKey: null });
      setPromptOpen(true);
      return;
    }

    if (!supported) {
      setPromptOpen(false);
      return;
    }

    if (Notification.permission === "denied") {
      setPromptState({ mode: "denied", vapidPublicKey: null });
      setPromptOpen(true);
      return;
    }

    // Fetch server VAPID config before prompting
    try {
      const res = await fetch("/api/push/status", { cache: "no-store" });
      const payload = await res.json();
      if (payload?.ok && payload.data?.configured && payload.data?.vapidPublicKey) {
        setPromptState({ mode: "allow", vapidPublicKey: payload.data.vapidPublicKey });
        setPromptOpen(true);
      }
    } catch {
      // ignore network error
    }
  }, [isHomePage, dismissedForVisit]);

  useEffect(() => {
    void evaluateHomePrompt();
  }, [userId, evaluateHomePrompt]);

  const handleClose = () => {
    setDismissedForVisit(true);
    setPromptOpen(false);
  };

  const handleAllow = async () => {
    if (!promptState.vapidPublicKey) return;
    setBusy(true);
    try {
      const result = await subscribeBrowserToPush(promptState.vapidPublicKey, true);
      if (result.ok) {
        setPromptOpen(false);
        toast.success("Notifications enabled", "You will receive alerts for new announcements.");
      } else if (result.reason === "denied") {
        setPromptState({ mode: "denied", vapidPublicKey: null });
      } else if (result.reason === "incomplete") {
        toast.error("Subscription error", "Browser returned an incomplete push subscription.");
      } else {
        toast.error("Could not save subscription", result.message);
      }
    } catch {
      toast.error("Could not enable notifications", "Check browser permissions and try again.");
    } finally {
      setBusy(false);
    }
  };

  if (!promptOpen) return null;

  return (
    <Modal
      open={promptOpen}
      onClose={handleClose}
      size="sm"
      title={
        promptState.mode === "ios"
          ? "Enable iPhone Alerts"
          : promptState.mode === "denied"
            ? "Notifications Blocked"
            : "Allow Notifications"
      }
      footer={
        promptState.mode === "allow" ? (
          <>
            <Button variant="ghost" onClick={handleClose} disabled={busy}>
              Not now
            </Button>
            <Button variant="primary" icon="bell" loading={busy} onClick={handleAllow}>
              Allow Notifications
            </Button>
          </>
        ) : promptState.mode === "denied" ? (
          <>
            <Button variant="ghost" onClick={handleClose}>
              Not now
            </Button>
            <Button variant="primary" onClick={() => void evaluateHomePrompt()}>
              Check again
            </Button>
          </>
        ) : (
          <Button variant="primary" onClick={handleClose}>
            Got it
          </Button>
        )
      }
    >
      <div className="flex items-start gap-3">
        <span
          className="grid h-10 w-10 shrink-0 place-items-center rounded-xl"
          style={{
            background:
              promptState.mode === "denied"
                ? "var(--color-brand-red-bg, rgba(234,67,53,0.12))"
                : "var(--accent-soft)",
            color:
              promptState.mode === "denied"
                ? "var(--color-brand-red)"
                : "var(--accent)",
          }}
        >
          <Icon name="bell" className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          {promptState.mode === "allow" ? (
            <p className="text-[13px] leading-relaxed" style={{ color: "var(--text-default)" }}>
              Stay updated with instant mobile &amp; desktop alerts whenever a new DesignSeries announcement is posted.
            </p>
          ) : promptState.mode === "ios" ? (
            <p className="text-[13px] leading-relaxed" style={{ color: "var(--text-default)" }}>
              On iPhone/iPad (iOS 16.4+), tap <strong>Share → Add to Home Screen</strong> and open DesignSeries from your Home Screen to allow notifications.
            </p>
          ) : (
            <p className="text-[13px] leading-relaxed" style={{ color: "var(--text-default)" }}>
              Notifications are blocked for this site. Open your browser site settings, set <strong>Notifications</strong> to <strong>Allow</strong>, then tap Check again.
            </p>
          )}
        </div>
      </div>
    </Modal>
  );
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
      const result = await subscribeBrowserToPush(
        state.vapidPublicKey,
        !state.announcementPushEnabled
      );
      if (result.ok) {
        toast.success("Announcement alerts enabled", "You will receive push notifications for new announcements.");
        await refreshStatus();
      } else if (result.reason === "denied") {
        await refreshStatus();
        if (Notification.permission === "denied") {
          toast.warning("Notifications blocked", "Enable notifications in your browser settings.");
        }
      } else if (result.reason === "incomplete") {
        toast.error("Subscription error", "Browser returned an incomplete push subscription.");
      } else {
        toast.error("Could not save subscription", result.message);
      }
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
