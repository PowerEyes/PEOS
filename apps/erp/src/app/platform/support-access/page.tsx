import Link from "next/link";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { requirePlatform } from "@/lib/platform-guard";
export const dynamic = "force-dynamic";

export default async function SupportAccess() {
  await requirePlatform();
  const admin = supabaseAdmin();
  const { data: grants } = await admin.from("break_glass_grants").select("id, org_id, platform_user_id, reason, granted_at, expires_at, viewed_at, revoked_at").order("granted_at", { ascending: false }).limit(200);
  const orgIds = Array.from(new Set((grants ?? []).map((g: any) => g.org_id)));
  const userIds = Array.from(new Set((grants ?? []).map((g: any) => g.platform_user_id)));
  const [{ data: orgs }, { data: users }] = await Promise.all([
    admin.from("organizations").select("id, name").in("id", orgIds.length ? orgIds : ["00000000-0000-0000-0000-000000000000"]),
    admin.from("platform_users").select("user_id, email").in("user_id", userIds.length ? userIds : ["00000000-0000-0000-0000-000000000000"]),
  ]);
  const on = new Map((orgs ?? []).map((o: any) => [o.id, o.name])), un = new Map((users ?? []).map((u: any) => [u.user_id, u.email]));
  const now = Date.now();
  const state = (g: any) => g.revoked_at ? "revoked" : new Date(g.expires_at).getTime() > now ? "active" : "expired";
  return (
    <div className="space-y-4">
      <h2 className="text-2xl font-semibold">Support access</h2>
      <p className="text-sm text-slate-400">Every time staff open a company's private records they need a reason-logged, 30-minute break-glass grant. Company owners can see these grants (reason and time, not the staff member) under Settings → Security. There is no “log in as the company” feature by design: staff never act with a customer's identity.</p>
      <div className="overflow-x-auto rounded-xl border border-slate-800">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-900 text-xs text-slate-400"><tr><th className="p-2">Granted</th><th>Company</th><th>Staff</th><th>Reason</th><th>State</th></tr></thead>
          <tbody>
            {(grants ?? []).map((g: any) => { const s = state(g); return (
              <tr key={g.id} className="border-t border-slate-800">
                <td className="p-2 whitespace-nowrap text-slate-400">{new Date(g.granted_at).toLocaleString("en-IN")}</td>
                <td><Link className="text-gold-400 hover:underline" href={`/platform/companies/${g.org_id}/records`}>{on.get(g.org_id) ?? g.org_id.slice(0, 8)}</Link></td>
                <td className="text-slate-300">{un.get(g.platform_user_id) ?? "—"}</td>
                <td className="max-w-xs truncate" title={g.reason}>{g.reason}</td>
                <td className={s === "active" ? "text-amber-400" : "text-slate-500"}>{s}{g.viewed_at ? " · viewed" : ""}</td>
              </tr>); })}
            {!(grants ?? []).length && <tr><td colSpan={5} className="p-4 text-slate-500">No support access has been granted.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-slate-500">To end an active grant early, open the company's Records page and use Revoke.</p>
    </div>
  );
}
