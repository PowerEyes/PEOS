"use client";

import { useEffect, useState } from "react";
import { Bell, BellOff } from "lucide-react";

export function PushNotificationToggle() {
  const [status, setStatus] = useState<"loading" | "unsupported" | "denied" | "on" | "off">("loading");
  const [busy, setBusy] = useState(false);

  const refresh = async () => {
    if (
      typeof window === "undefined" ||
      !("serviceWorker" in navigator) ||
      !("PushManager" in window) ||
      typeof Notification === "undefined"
    ) {
      setStatus("unsupported");
      return;
    }
    if (!process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY) {
      setStatus("unsupported");
      return;
    }
    if (Notification.permission === "denied") {
      setStatus("denied");
      return;
    }
    const active = await window.powerosPush?.isSubscribed();
    setStatus(active ? "on" : "off");
  };

  useEffect(() => {
    void refresh();
    const onState = () => void refresh();
    window.addEventListener("pe_push_state", onState);
    return () => window.removeEventListener("pe_push_state", onState);
  }, []);

  const toggle = async () => {
    if (!window.powerosPush || busy) return;
    setBusy(true);
    try {
      if (status === "on") {
        await window.powerosPush.unsubscribe();
      } else {
        await window.powerosPush.subscribe();
      }
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-start gap-3">
        <div className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${status === "on" ? "bg-emerald-50 text-emerald-600" : "bg-navy-50 text-navy-900"}`}>
          {status === "on" ? <Bell size={18} /> : <BellOff size={18} />}
        </div>
        <div>
          <p className="font-bold text-navy-900">Device Push Notifications</p>
          <p className="text-xs text-slate-500 mt-0.5">
            {status === "on" && "Enabled on this device. You will receive instant order, eye test & offer alerts."}
            {status === "off" && "Turn on push notifications for real-time order status and prescription reminders."}
            {status === "denied" && "Notifications are blocked in your browser settings. Allow them for this site to enable alerts."}
            {status === "unsupported" && "Web push is unavailable on this browser or server configuration."}
            {status === "loading" && "Checking notification status…"}
          </p>
        </div>
      </div>
      {(status === "on" || status === "off") && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void toggle()}
          className={`rounded-full px-5 py-2 text-xs font-bold transition ${
            status === "on"
              ? "border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
              : "bg-navy-900 text-white hover:bg-navy-800"
          }`}
        >
          {busy ? "Please wait…" : status === "on" ? "Turn Off" : "Enable Push Alerts"}
        </button>
      )}
    </div>
  );
}
