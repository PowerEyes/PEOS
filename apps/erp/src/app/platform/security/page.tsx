import { supabaseServer } from "@/lib/supabase/server";
import { EnforcementCard } from "./enforcement-card";
import { AccessCard } from "./access-card";
import { getPlatformUser, clientIp } from "@/lib/platform-guard";

export const dynamic = "force-dynamic";

export default async function PlatformSecurityPage() {
  const sb = supabaseServer();
  const dayAgo = new Date(Date.now() - 864e5).toISOString();
  const [{ data: modeRow }, { data: logs }, { count: failedCount }, { count: eventCount }, { data: actors }] = await Promise.all([
    sb.from("platform_settings").select("value").eq("key", "entitlement_enforcement").maybeSingle(),
    sb.from("platform_audit_logs").select("*").order("created_at", { ascending: false }).limit(50),
    sb.from("platform_audit_logs").select("id", { count: "exact", head: true }).gte("created_at", dayAgo).ilike("action", "%failed%"),
    sb.from("platform_audit_logs").select("id", { count: "exact", head: true }),
    sb.from("platform_audit_logs").select("actor_id").gte("created_at", dayAgo).limit(1000),
  ]);

  const { data: ipRow } = await sb.from("platform_settings").select("value").eq("key", "platform_ip_allowlist").maybeSingle();
  const pu = await getPlatformUser();
  const mode = typeof modeRow?.value === "string" ? modeRow.value : "log";
  const activeActors = new Set((actors ?? []).map((a: any) => a.actor_id).filter(Boolean)).size;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-navy-900">Platform Security</h1>
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="card p-5"><p className="text-sm text-slate-500">Failed events (24h)</p><p className="text-3xl font-bold text-red-600">{failedCount ?? 0}</p></div>
        <div className="card p-5"><p className="text-sm text-slate-500">Active admins (24h)</p><p className="text-3xl font-bold text-navy-900">{activeActors}</p></div>
        <div className="card p-5"><p className="text-sm text-slate-500">Security Events</p><p className="text-3xl font-bold text-amber-600">{eventCount ?? 0}</p></div>
      </div>

      <EnforcementCard mode={mode} />
      <AccessCard allowlist={Array.isArray(ipRow?.value) ? (ipRow!.value as string[]) : []} myIp={clientIp()} canManage={pu?.platform_role === "super_admin"} />

      <div className="card p-5">
        <h3 className="font-semibold text-navy-900 mb-3">Recent Security Events</h3>
        {(!logs || logs.length === 0) && <p className="text-sm text-slate-500">No security events recorded</p>}
        {!!logs?.length && (
          <ul className="divide-y divide-slate-800 text-sm">
            {logs.map((l) => (
              <li key={l.id} className="flex items-center justify-between gap-3 py-2">
                <span className="text-slate-300">{l.action}</span>
                <span className="text-xs text-slate-500">{new Date(l.created_at).toLocaleString()}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
