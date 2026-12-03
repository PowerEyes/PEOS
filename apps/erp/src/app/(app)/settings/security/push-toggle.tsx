"use client";
import { useEffect, useState } from "react";
import { savePushSubscription, removePushSubscription } from "./push-actions";

const b64 = (s: string) => { const p = "=".repeat((4 - (s.length % 4)) % 4), r = atob((s + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(Array.from(r).map((c) => c.charCodeAt(0))); };

/** Per-device opt-in for notifications (new tasks, lab orders ready). */
export function PushToggle({ vapidKey }: { vapidKey: string }) {
  const [state, setState] = useState<"loading" | "unsupported" | "off" | "on" | "denied">("loading");
  const [msg, setMsg] = useState("");
  useEffect(() => {
    (async () => {
      if (!vapidKey || !("serviceWorker" in navigator) || !("PushManager" in window)) return setState("unsupported");
      if (Notification.permission === "denied") return setState("denied");
      const reg = await navigator.serviceWorker.getRegistration("/sw.js") ?? await navigator.serviceWorker.register("/sw.js");
      setState((await reg.pushManager.getSubscription()) ? "on" : "off");
    })().catch(() => setState("unsupported"));
  }, [vapidKey]);
  async function enable() {
    setMsg("");
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") return setState(perm === "denied" ? "denied" : "off");
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(vapidKey) });
      const r = await savePushSubscription(sub.toJSON() as any, navigator.userAgent);
      if (r.error) { await sub.unsubscribe(); return setMsg(r.error); }
      setState("on");
    } catch (e: any) { setMsg(e?.message ?? "Could not turn on notifications."); }
  }
  async function disable() {
    const reg = await navigator.serviceWorker.ready; const sub = await reg.pushManager.getSubscription();
    if (sub) { await removePushSubscription(sub.endpoint); await sub.unsubscribe(); }
    setState("off");
  }
  return (
    <div className="card p-4">
      <p className="font-semibold text-navy-900">Notifications on this device</p>
      <p className="mb-2 text-xs text-slate-500">Get an alert when a task is assigned to you or a lab order is ready for hand-over. Each device is set up separately.</p>
      {state === "loading" && <p className="text-sm text-slate-400">Checking…</p>}
      {state === "unsupported" && <p className="text-sm text-slate-500">Not available on this browser or this server. On iPhone, add the app to the Home Screen first.</p>}
      {state === "denied" && <p className="text-sm text-amber-700">Notifications are blocked in this browser's settings for this site. Allow them there, then come back.</p>}
      {state === "off" && <button className="btn btn-primary text-sm" onClick={enable}>Turn on notifications</button>}
      {state === "on" && <div className="flex items-center gap-3 text-sm"><span className="text-emerald-700">● On for this device</span><button className="btn btn-ghost text-sm" onClick={disable}>Turn off</button></div>}
      {msg && <p className="mt-2 text-xs text-rose-600">{msg}</p>}
    </div>
  );
}
