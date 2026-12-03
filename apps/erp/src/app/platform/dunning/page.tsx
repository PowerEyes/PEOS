import { supabaseAdmin } from "@/lib/supabase/admin";
import { platformClientIp, requirePlatform } from "@/lib/platform-guard";
import { DunningPanel } from "./dunning-panel";

export const dynamic = "force-dynamic";

export default async function PlatformDunning() {
  const pu = await requirePlatform(platformClientIp());
  const admin = supabaseAdmin();
  const now = new Date().toISOString();
  const [{ data: subs }, { data: orgs }, { data: plans }, { data: invoices }, { data: events }] = await Promise.all([
    admin.from("org_subscriptions")
      .select("*")
      .in("status", ["past_due", "payment_failed", "payment_pending", "suspended", "expired"])
      .order("created_at", { ascending: false }),
    admin.from("organizations").select("id, name, business_email"),
    admin.from("billing_plans").select("id, name, code"),
    admin.from("subscription_invoices")
      .select("id, invoice_no, org_id, amount_minor, status, issued_at, due_at")
      .in("status", ["issued", "overdue"])
      .order("issued_at", { ascending: false }).limit(50),
    admin.from("subscription_events")
      .select("id, org_id, event_type, payload, created_at")
      .ilike("event_type", "%dunning%")
      .order("created_at", { ascending: false }).limit(20),
  ]);

  const orgMap = new Map((orgs ?? []).map((o: any) => [o.id, o]));
  const planMap = new Map((plans ?? []).map((p: any) => [p.id, p]));
  const rows = (subs ?? []).map((s: any) => ({
    id: s.id,
    org_id: s.org_id,
    company: (orgMap.get(s.org_id) as any)?.name || "Unknown company",
    email: (orgMap.get(s.org_id) as any)?.business_email || "",
    plan: (planMap.get(s.plan_id) as any)?.name || "—",
    status: s.status,
    dunning_stage: s.dunning_stage,
    failed_payment_count: Number(s.failed_payment_count || 0),
    grace_ends_at: s.grace_ends_at,
    last_payment_failed_at: s.last_payment_failed_at,
    dunning_next_attempt_at: s.dunning_next_attempt_at,
    dunning_reminders_sent: Number(s.dunning_reminders_sent || 0),
    suspended_at: s.suspended_at,
    grace_expired: !!s.grace_ends_at && s.grace_ends_at < now,
  }));
  const invoiceRows = (invoices ?? []).map((i: any) => ({ ...i, company: (orgMap.get(i.org_id) as any)?.name || "Unknown company" }));

  const pastDue = rows.filter((r) => r.status === "past_due" || r.status === "payment_failed").length;
  const expired = rows.filter((r) => r.grace_expired && r.status !== "suspended").length;
  const reminders = rows.reduce((a, r) => a + r.dunning_reminders_sent, 0);
  const canOp = ["super_admin", "finance", "billing"].includes(pu.platform_role);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold">Dunning &amp; recovery</h2>
        <p className="text-sm text-slate-400">Failed payments, grace windows, reminders and manual recovery actions.</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4"><p className="text-xs text-slate-400">Past due / failed</p><p className="mt-1 text-2xl font-bold text-amber-400">{pastDue}</p></div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4"><p className="text-xs text-slate-400">Grace expired</p><p className="mt-1 text-2xl font-bold text-rose-400">{expired}</p></div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4"><p className="text-xs text-slate-400">Reminders sent</p><p className="mt-1 text-2xl font-bold">{reminders}</p></div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4"><p className="text-xs text-slate-400">Suspended</p><p className="mt-1 text-2xl font-bold">{rows.filter((r) => r.status === "suspended").length}</p></div>
      </div>

      <DunningPanel rows={rows} invoices={invoiceRows} canOp={canOp} />

      <div className="rounded-xl border border-slate-800 p-4">
        <p className="mb-2 text-sm font-semibold">Recent dunning events</p>
        <ul className="space-y-1 text-xs text-slate-400">
          {(events ?? []).map((e: any) => (
            <li key={e.id}>
              <span className="text-slate-300">{(orgMap.get(e.org_id) as any)?.name || e.org_id}</span> · {e.event_type} · {new Date(e.created_at).toLocaleString()}
            </li>
          ))}
          {!(events ?? []).length && <li className="text-slate-500">No dunning events yet.</li>}
        </ul>
      </div>
    </div>
  );
}
