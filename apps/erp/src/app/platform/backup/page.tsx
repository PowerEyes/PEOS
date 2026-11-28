import { supabaseAdmin } from "@/lib/supabase/admin";
import { requirePlatform } from "@/lib/platform-guard";

export const dynamic = "force-dynamic";

export default async function BackupMonitoringPage() {
  await requirePlatform();
  const db = supabaseAdmin();
  const { data: runs } = await db.from("backup_runs")
    .select("id,org_id,trigger,status,started_at,finished_at,file_name,size_bytes,drive_file_id,error")
    .order("started_at", { ascending: false })
    .limit(100);

  const list = runs ?? [];
  const last = list[0];
  const status = !last ? "No backups" : last.status === "ok" ? "Healthy" : last.status === "failed" ? "Failed" : "Running";
  const retained = list.filter((r: any) => r.status === "ok" && r.drive_file_id).length;
  const fmt = (d: string) => d ? new Date(d).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "—";
  const kb = (n: number | null) => n == null ? "—" : n > 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB";

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-navy-900">Backup Monitoring</h1>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="card p-5"><p className="text-sm text-slate-500">Last Backup</p><p className="text-xl font-bold text-navy-900">{last ? fmt(last.started_at) : "Never"}</p></div>
        <div className="card p-5"><p className="text-sm text-slate-500">Backup Status</p><p className={`text-xl font-bold ${status === "Healthy" ? "text-green-600" : status === "Failed" ? "text-red-600" : "text-amber-600"}`}>{status}</p></div>
        <div className="card p-5"><p className="text-sm text-slate-500">Backups retained</p><p className="text-xl font-bold text-navy-900">{retained}</p></div>
      </div>
      <div className="card p-5">
        <h3 className="font-semibold text-navy-900 mb-3">Backup History</h3>
        {!list.length ? (
          <p className="text-sm text-slate-500">No backup runs recorded yet.</p>
        ) : (
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead><tr className="text-left text-slate-500"><th className="py-1">When</th><th>Company</th><th>Type</th><th>Status</th><th>File</th><th>Size</th></tr></thead>
            <tbody>{list.map((r: any) => (
              <tr key={r.id} className="border-t align-top">
                <td className="py-1.5">{fmt(r.started_at)}</td>
                <td className="font-mono text-xs">{r.org_id}</td>
                <td>{r.trigger === "cron" ? "Automatic" : "Manual"}</td>
                <td className={r.status === "ok" ? "text-emerald-700" : r.status === "failed" ? "text-red-600" : "text-amber-600"}>{r.status}{r.error ? <div className="max-w-xs text-xs text-red-500">{r.error}</div> : null}</td>
                <td className="break-all">{r.file_name ?? "—"}</td>
                <td>{kb(r.size_bytes)}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </div>
    </div>
  );
}
