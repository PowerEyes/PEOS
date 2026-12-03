import { supabaseServer } from "@/lib/supabase/server";
import { SecurityPanel } from "./panel";
import { PushToggle } from "./push-toggle";
import { supabaseAdmin } from "@/lib/supabase/admin";

export default async function SecuritySettingsPage() {
  const { data: { user } } = await supabaseServer().auth.getUser();
  if (!user) return null;
  // Service-role read, scoped to the caller's own company and only for owners/admins (no staff identities selected).
  const sb = supabaseServer();
  const [{ data: org }, { data: isAdmin }] = await Promise.all([sb.rpc("current_org"), sb.rpc("is_admin")]);
  let log: any[] = [];
  if (org && isAdmin === true) {
    const { data } = await supabaseAdmin().from("break_glass_grants").select("reason, granted_at, expires_at, revoked_at, viewed_at").eq("org_id", org as string).order("granted_at", { ascending: false }).limit(100);
    log = data ?? [];
  }
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div><h1 className="text-2xl font-bold text-navy-900">Security</h1><p className="text-sm text-slate-500">Two-step verification, devices and password</p></div>
      <SecurityPanel email={user.email ?? ""} />
      <PushToggle vapidKey={process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? ""} />
      <div className="card p-4">
        <p className="font-semibold text-navy-900">Support access log</p>
        <p className="mb-2 text-xs text-slate-500">Each time PowerOS support opens your company's private records, it needs a time-limited, reason-logged grant. Shown to owners and admins only.</p>
        {log.length ? (
          <ul className="divide-y text-sm">
            {log.map((g, i) => (
              <li key={i} className="py-2">
                <span className="text-slate-700">{g.reason}</span>
                <span className="block text-xs text-slate-500">{new Date(g.granted_at).toLocaleString("en-IN")} · {g.revoked_at ? "revoked" : new Date(g.expires_at) > new Date() ? "active" : "expired"}{g.viewed_at ? " · records viewed" : " · not used"}</span>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-slate-500">No support access to your data has been granted.</p>}
      </div>
    </div>
  );
}
