"use client";
import { useCallback, useEffect, useState } from "react";
import { listQueue, putItem, removeItem, emit, type QueueItem } from "@/lib/offline-queue";

/** Device-local queue: sales taken offline and waiting, plus the conflict screen for ones the server rejected. */
export function QueuePanel() {
  const [items, setItems] = useState<QueueItem[]>([]), [ready, setReady] = useState(false);
  const load = useCallback(async () => { try { setItems(await listQueue()); } catch { setItems([]); } setReady(true); }, []);
  useEffect(() => { load(); window.addEventListener("poweros-queue", load); return () => window.removeEventListener("poweros-queue", load); }, [load]);
  const pending = items.filter((i) => i.status === "pending"), conflicts = items.filter((i) => i.status === "conflict");
  const when = (d: string) => new Date(d).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
  if (!ready) return null;
  return (
    <div className="space-y-4">
      <div className="card p-5">
        <h2 className="mb-1 font-semibold">Waiting on this device ({pending.length})</h2>
        <p className="mb-3 text-xs text-slate-500">Sales taken while offline. They sync automatically when the connection returns; each is sent once only, so nothing can be duplicated.</p>
        {pending.length ? <ul className="divide-y text-sm">{pending.map((i) => <li key={i.id} className="flex justify-between gap-3 py-2"><span>{i.label}</span><span className="text-xs text-slate-500">{when(i.created_at)}</span></li>)}</ul> : <p className="text-sm text-slate-500">Nothing waiting.</p>}
      </div>
      {conflicts.length > 0 && (
        <div className="card border-rose-200 p-5">
          <h2 className="mb-1 font-semibold text-rose-700">Needs attention ({conflicts.length})</h2>
          <p className="mb-3 text-xs text-slate-500">The server refused these when they were synced. Nothing was created. Fix the cause (for example restock or approve a discount), then retry — or discard if the sale did not go ahead.</p>
          <ul className="divide-y text-sm">
            {conflicts.map((i) => (
              <li key={i.id} className="space-y-1 py-3">
                <div className="flex justify-between gap-3"><b>{i.label}</b><span className="text-xs text-slate-500">taken {when(i.created_at)}</span></div>
                <p className="text-xs text-rose-600">{i.error}</p>
                <div className="flex gap-2 pt-1">
                  <button className="btn btn-gold text-xs" onClick={async () => { await putItem({ ...i, status: "pending", error: undefined }); emit(); }}>Retry</button>
                  <button className="btn btn-ghost text-xs text-rose-600" onClick={async () => { if (window.confirm("Discard this offline sale? It will not be created.")) { await removeItem(i.id); emit(); } }}>Discard</button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-xs text-slate-500">Only cash orders and quotations can be taken offline. The queue lives in this browser: clearing site data or switching device loses unsynced sales, so reconnect before closing the app.</p>
    </div>
  );
}
