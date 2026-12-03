import { supabaseServer } from "@/lib/supabase/server";
import { QueuePanel } from "./queue-panel";

export const dynamic = "force-dynamic";

export default async function OfflineSyncPage() {
  const sb = supabaseServer();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return null;

  // Real queue state: offline clients write a row here when a transaction is
  // accepted while disconnected. Nothing on this page is invented in code.
  const [{ data: pending }, { count: failedCount }, { data: recent }] = await Promise.all([
    sb.from("offline_transactions")
      .select("id,entity,entity_id,status,attempts,last_error,created_at")
      .in("status", ["pending", "syncing"])
      .order("created_at")
      .limit(50),
    sb.from("offline_transactions")
      .select("id", { count: "exact", head: true })
      .eq("status", "failed"),
    sb.from("offline_transactions")
      .select("id,entity,status,synced_at")
      .eq("status", "synced")
      .order("synced_at", { ascending: false })
      .limit(5),
  ]);

  const when = (d: string) => new Date(d).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-navy-900">Offline Sync</h1>
      <p className="text-sm text-slate-500">Offline transaction synchronisation</p>
      <QueuePanel />
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="card p-5"><p className="text-sm text-slate-500">Pending</p><p className="text-3xl font-bold text-amber-600">{pending?.length ?? 0}</p></div>
        <div className="card p-5"><p className="text-sm text-slate-500">Failed</p><p className="text-3xl font-bold text-red-600">{failedCount ?? 0}</p></div>
        <div className="card p-5"><p className="text-sm text-slate-500">Last synced</p><p className="text-lg font-semibold text-navy-900">{recent?.[0]?.synced_at ? when(recent[0].synced_at) : "Never"}</p></div>
      </div>
      <div className="card p-5">
        <h2 className="mb-3 font-semibold">Pending transactions</h2>
        {!pending?.length ? (
          <p className="text-center text-sm text-slate-500">No pending offline transactions.</p>
        ) : (
          <ul className="divide-y text-sm">
            {pending.map((t: any) => (
              <li key={t.id} className="flex items-center justify-between gap-3 py-2">
                <span><b>{t.entity}</b>{t.entity_id ? ` · ${t.entity_id}` : ""}{t.last_error ? <span className="ml-2 text-xs text-rose-600">{t.last_error}</span> : null}</span>
                <span className="shrink-0 text-xs text-slate-500">{when(t.created_at)} · attempt {t.attempts}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
