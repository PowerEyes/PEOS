"use client";
import { useState, useTransition } from "react";
import { CustomerPick, type PickedCustomer } from "@/components/CustomerPick";
import { saveMeasurement } from "./actions";

const FIELDS: [string, string][] = [["pd_far_total", "PD far (total)"], ["pd_far_od", "PD far OD"], ["pd_far_os", "PD far OS"], ["pd_near", "PD near"], ["seg_height_od", "Seg ht OD"], ["seg_height_os", "Seg ht OS"], ["fit_height_od", "Fitting ht OD"], ["fit_height_os", "Fitting ht OS"], ["vertex_distance", "Vertex dist."], ["pantoscopic_tilt", "Pantoscopic tilt"], ["wrap_angle", "Wrap angle"], ["frame_a", "Frame A"], ["frame_b", "Frame B"], ["frame_dbl", "Frame DBL"]];

export function MeasView({ branches, rows }: { branches: { id: string; name: string }[]; rows: any[] }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [cust, setCust] = useState<PickedCustomer | null>(null);
  const [f, setF] = useState<Record<string, string>>({ branch_id: branches[0]?.id ?? "" });
  const set = (k: string, v: string) => setF((p) => ({ ...p, [k]: v }));
  const save = () => start(async () => { const r = await saveMeasurement(f); setMsg(r.ok ? { ok: true, text: r.message ?? "Saved." } : { ok: false, text: r.error }); if (r.ok) { setCust(null); setF({ branch_id: f.branch_id }); } });
  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div><h1 className="text-2xl font-bold text-navy-900">Optical measurements</h1><p className="text-sm text-slate-500">All values in mm. Measurements sent to the lab are locked — record a new one to change.</p></div>
      {msg && <p role="status" className={`rounded-xl border p-3 text-sm ${msg.ok ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-rose-200 bg-rose-50 text-rose-800"}`}>{msg.text}</p>}
      <section className="card space-y-3 p-4">
        <CustomerPick value={cust} onChange={(c) => { setCust(c); set("customer_id", c?.id ?? ""); }} />
        <label className="block text-sm sm:w-64">Branch<select className="field mt-1" value={f.branch_id} onChange={(e) => set("branch_id", e.target.value)}>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{FIELDS.map(([k, l]) => <label key={k} className="text-xs">{l}<input className="field mt-1" inputMode="decimal" value={f[k] ?? ""} onChange={(e) => set(k, e.target.value)} /></label>)}</div>
        <label className="block text-sm">Notes<textarea className="field mt-1" rows={2} value={f.notes ?? ""} onChange={(e) => set("notes", e.target.value)} /></label>
        <button disabled={pending || !cust} onClick={save} className="min-h-10 rounded-xl bg-navy-800 px-4 text-sm font-semibold text-white disabled:opacity-50">Save measurement</button>
      </section>
      <div className="space-y-2">
        {rows.length === 0 && <p className="card p-6 text-center text-sm text-slate-500">No measurements yet.</p>}
        {rows.map((r) => (
          <section key={r.id} className="card flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
            <div><p className="font-semibold text-navy-900">{r.customers?.full_name ?? "—"}</p><p className="text-xs text-slate-500">{new Date(r.measured_at).toLocaleString("en-IN")}</p></div>
            <p className="font-mono text-xs text-slate-600">PD {r.pd_far_total ?? "—"} ({r.pd_far_od ?? "—"}/{r.pd_far_os ?? "—"}) · near {r.pd_near ?? "—"} · seg {r.seg_height_od ?? "—"}/{r.seg_height_os ?? "—"}</p>
            {r.locked && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">locked</span>}
          </section>
        ))}
      </div>
    </div>
  );
}
