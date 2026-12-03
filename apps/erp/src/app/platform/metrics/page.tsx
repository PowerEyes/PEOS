import Link from "next/link";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { requirePlatform } from "@/lib/platform-guard";
export const dynamic = "force-dynamic";

const inr = (minor: number | null | undefined) => minor == null ? "—" : `₹${Math.round(Number(minor) / 100).toLocaleString("en-IN")}`;
const pct = (v: number | null | undefined) => v == null ? "—" : `${v}%`;

export default async function PlatformMetrics({ searchParams }: { searchParams: { days?: string } }) {
  await requirePlatform();
  const days = [7, 30, 90].includes(Number(searchParams.days)) ? Number(searchParams.days) : 30;
  const { data, error } = await supabaseAdmin().rpc("platform_metrics", { p_days: days });
  if (error || !data) return <p className="text-rose-400">Could not load metrics: {error?.message}</p>;
  const m: any = data;
  const tiles = [
    ["MRR", inr(m.mrr_minor), "Paying companies only (active + past due). Trials excluded."],
    ["ARR", inr(m.arr_minor), "MRR × 12"],
    ["Paying companies", String(m.paying_orgs), `${m.trialing_orgs} on trial`],
    ["ARPU / month", inr(m.arpu_minor), "MRR ÷ paying companies"],
    [`New (${days}d)`, `${m.new_orgs} · ${inr(m.new_mrr_minor)}`, "Became paying in the window"],
    [`Churned (${days}d)`, `${m.churned_orgs} · ${inr(m.churned_mrr_minor)}`, "Paying → cancelled / expired / suspended"],
    ["Logo churn", pct(m.logo_churn_pct), "Churned ÷ paying at window start"],
    ["Revenue churn", pct(m.revenue_churn_pct), "Lost MRR ÷ MRR at window start"],
    ["Trial → paid (90d)", pct(m.trial_conversion_pct), `${m.trial_converted} of ${m.trial_cohort} trials`],
    ["Net new MRR", inr(m.net_new_mrr_minor), "New − churned"],
  ];
  const rev: any[] = m.revenue ?? [];
  const max = Math.max(1, ...rev.map((r) => Number(r.collected_minor)));
  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <h2 className="text-2xl font-semibold">Metrics</h2>
        <div className="ml-auto flex gap-2 text-sm">
          {[7, 30, 90].map((d) => <Link key={d} href={`/platform/metrics?days=${d}`} className={`rounded px-2 py-1 ${d === days ? "bg-gold-500 text-slate-900" : "bg-slate-800 text-slate-300"}`}>{d}d</Link>)}
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {tiles.map(([l, v, h]) => (
          <div key={l} className="rounded-xl border border-slate-800 bg-slate-900/50 p-4">
            <p className="text-xs text-slate-400">{l}</p><p className="mt-1 text-xl font-semibold">{v}</p><p className="mt-1 text-[11px] text-slate-500">{h}</p>
          </div>
        ))}
      </div>
      <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4">
        <p className="mb-3 text-sm font-semibold">Collected vs refunded — last 6 months</p>
        <div className="space-y-2">
          {rev.map((r) => (
            <div key={r.month} className="grid grid-cols-[64px_1fr_auto] items-center gap-3 text-sm">
              <span className="text-slate-400">{r.month}</span>
              <div className="h-2 rounded bg-slate-800"><div className="h-full rounded bg-gold-500" style={{ width: `${(Number(r.collected_minor) / max) * 100}%` }} /></div>
              <span>{inr(r.collected_minor)}{Number(r.refunded_minor) > 0 && <span className="ml-2 text-rose-400">−{inr(r.refunded_minor)}</span>}</span>
            </div>
          ))}
        </div>
      </div>
      <p className="text-xs text-slate-500">Yearly plans are counted at one-twelfth per month. Churn is measured from status changes recorded since this feature was installed; earlier history is not available.</p>
    </div>
  );
}
