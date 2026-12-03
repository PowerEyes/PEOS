"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { listQueue, putItem, removeItem, isNetworkError, emit } from "@/lib/offline-queue";
import { placeSale } from "@/app/(app)/sales/actions";
import { logOfflineOutcome } from "@/app/(app)/offline-sync/actions";

/** Mounted once in the app shell: shows connection state and drains the offline queue when the connection returns. */
export function OfflineAgent() {
  const [online, setOnline] = useState(true);
  const [pending, setPending] = useState(0), [conflicts, setConflicts] = useState(0);
  const running = useRef(false);

  const refresh = useCallback(async () => {
    try { const q = await listQueue(); setPending(q.filter((i) => i.status === "pending").length); setConflicts(q.filter((i) => i.status === "conflict").length); } catch { /* IndexedDB unavailable */ }
  }, []);

  const drain = useCallback(async () => {
    if (running.current || !navigator.onLine) return;
    running.current = true;
    try {
      for (const it of (await listQueue()).filter((i) => i.status === "pending")) {
        try {
          const r = await placeSale(it.payload);
          if (r?.error) {   // server rejected it (stock gone, discount rule, subscription…): needs a human decision
            await putItem({ ...it, status: "conflict", error: r.error, attempts: it.attempts + 1 });
            await logOfflineOutcome({ key: it.id, label: it.label, status: "failed", error: r.error, payload: it.payload });
          } else {
            await removeItem(it.id);
            await logOfflineOutcome({ key: it.id, label: it.label, status: "synced", entityId: r.id, payload: it.payload });
          }
        } catch (e) {
          if (isNetworkError(e)) break;   // still offline: stop, keep everything pending
          await putItem({ ...it, status: "conflict", error: String((e as any)?.message ?? e).slice(0, 200), attempts: it.attempts + 1 });
        }
        emit();
      }
    } finally { running.current = false; refresh(); }
  }, [refresh]);

  useEffect(() => {
    setOnline(navigator.onLine); refresh(); drain();
    const up = () => { setOnline(true); drain(); }, down = () => setOnline(false);
    window.addEventListener("online", up); window.addEventListener("offline", down); window.addEventListener("poweros-queue", refresh);
    const t = setInterval(drain, 60_000);
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
    return () => { window.removeEventListener("online", up); window.removeEventListener("offline", down); window.removeEventListener("poweros-queue", refresh); clearInterval(t); };
  }, [drain, refresh]);

  if (online && !pending && !conflicts) return null;
  return (
    <div className="fixed bottom-3 left-1/2 z-50 -translate-x-1/2 rounded-full bg-slate-900 px-4 py-2 text-xs text-white shadow-lg">
      {!online && <span className="mr-2 text-amber-300">● Offline</span>}
      {pending > 0 && <span className="mr-2">{pending} sale{pending > 1 ? "s" : ""} waiting to sync</span>}
      {conflicts > 0 && <span className="mr-2 text-rose-300">{conflicts} need attention</span>}
      <Link href="/offline-sync" className="underline">Open</Link>
    </div>
  );
}
