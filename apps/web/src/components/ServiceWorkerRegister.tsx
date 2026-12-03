"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";

type PushControls = {
  subscribe: () => Promise<boolean>;
  unsubscribe: () => Promise<boolean>;
  isSubscribed: () => Promise<boolean>;
};

declare global {
  interface Window {
    powerosPush?: PushControls;
  }
}

const VAPID_PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;

function urlBase64ToUint8Array(value: string): Uint8Array {
  const padding = "=".repeat((4 - (value.length % 4)) % 4);
  const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  return Uint8Array.from(raw, (char) => char.charCodeAt(0));
}

/** Registers the storefront worker and exposes window.powerosPush for opt-in/out. */
export default function ServiceWorkerRegister() {
  const [subscribed, setSubscribed] = useState(false);
  const busy = useRef(false);

  const isSubscribed = useCallback(async () => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator) || !("PushManager" in window)) return false;
    try {
      const registration = await navigator.serviceWorker.ready;
      return Boolean(await registration.pushManager.getSubscription());
    } catch {
      return false;
    }
  }, []);

  const unsubscribe = useCallback(async () => {
    if (busy.current) return false;
    busy.current = true;
    try {
      if (typeof window === "undefined" || !("serviceWorker" in navigator) || !("PushManager" in window)) return false;
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) {
        const endpoint = subscription.endpoint;
        const removed = await subscription.unsubscribe();
        if (removed) {
          const sb = supabaseBrowser();
          await sb.from("push_subscriptions").delete().eq("endpoint", endpoint);
        }
      }
      setSubscribed(false);
      return true;
    } catch {
      return false;
    } finally {
      busy.current = false;
    }
  }, []);

  const subscribe = useCallback(async () => {
    if (busy.current || !VAPID_PUBLIC_KEY) return false;
    if (typeof window === "undefined" || !("serviceWorker" in navigator) || !("PushManager" in window) || typeof Notification === "undefined") return false;
    busy.current = true;
    let created: PushSubscription | null = null;
    try {
      const sb = supabaseBrowser();
      const { data: { user } } = await sb.auth.getUser();
      // Customer-provider subscriptions need an authenticated identity; anon
      // visitors are not written into the tenant-scoped subscription table.
      if (!user) return false;
      if (Notification.permission !== "granted") {
        const permission = await Notification.requestPermission();
        if (permission !== "granted") return false;
      }
      const registration = await navigator.serviceWorker.ready;
      created = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY) as unknown as BufferSource,
      });
      const json = created.toJSON();
      if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
        await created.unsubscribe();
        created = null;
        return false;
      }
      const { error } = await sb.from("push_subscriptions").upsert({
        endpoint: json.endpoint,
        p256dh: json.keys.p256dh,
        auth: json.keys.auth,
        user_id: user.id,
        device_label: navigator.userAgent.slice(0, 200),
        last_seen_at: new Date().toISOString(),
      }, { onConflict: "endpoint" });
      if (error) {
        await created.unsubscribe();
        created = null;
        return false;
      }
      setSubscribed(true);
      created = null; // keep the browser subscription that was just saved
      return true;
    } catch {
      return false;
    } finally {
      if (created) {
        try {
          await created.unsubscribe();
        } catch {
          // Already gone; nothing else to clean up locally.
        }
      }
      busy.current = false;
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {});

    const controls: PushControls = { subscribe, unsubscribe, isSubscribed };
    window.powerosPush = controls;

    // Never prompt on load; only restore a subscription if permission exists.
    void isSubscribed().then((active) => {
      if (active) {
        setSubscribed(true);
      } else if (VAPID_PUBLIC_KEY && typeof Notification !== "undefined" && Notification.permission === "granted") {
        void subscribe();
      }
    });

    return () => {
      if (window.powerosPush === controls) delete window.powerosPush;
    };
  }, [subscribe, unsubscribe, isSubscribed]);

  if (!subscribed) return null;
  return (
    <div className="fixed bottom-3 right-3 z-40">
      <button
        type="button"
        onClick={() => void unsubscribe()}
        className="rounded-full border border-slate-300 bg-white/90 px-3 py-1 text-xs text-slate-600 shadow-sm hover:bg-white"
      >
        Turn off notifications
      </button>
    </div>
  );
}
