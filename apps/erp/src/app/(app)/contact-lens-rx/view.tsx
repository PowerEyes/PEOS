"use client";
import { useState, useTransition } from "react";
import { CustomerPick, type PickedCustomer } from "@/components/CustomerPick";
import { createRx, reviewRx } from "./actions";

const badge: Record<string, string> = { pending: "bg-amber-50 text-amber-700", approved: "bg-emerald-50 text-emerald-700", rejected: "bg-rose-50 text-rose-700" };
const EYES = [["od", "Right (OD)"], ["os", "Left (OS)"]] as const;
const FIELDS = [["sph", "SPH"], ["cyl", "CYL"], ["axis", "Axis"], ["add", "ADD"], ["bc", "BC (7–10)"], ["dia", "DIA (11–17)"]] as const;

export function RxView({ branches, rows }: { branches: { id: string; name: string }[]; rows: any[] }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [cust, setCust] = useState<PickedCustomer | null>(null);
  const [f, setF] = useState<Record<string, string>>({ branch_id: branches[0]?.id ?? "" });
  const [fit, setFit] = useState(false);
  const set = (k: string, v: string) => setF((p) => ({ ...p, [k]: v }));
  const run = (fn: () => Promise<any>, after?: () => void) => start(async () => { const r = await fn(); setMsg(r.ok ? { ok: true, text: r.message ?? "Done." } : { ok: false, text: r.error }); if (r.ok) after?.(); });
  const f2 = (e: string, k: string) => `${e}_${k}`;
  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div><h1 className="text-2xl font-bold text-navy-900">Contact-lens prescriptions</h1><p className="text-sm text-slate-500">A contact-lens Rx needs a fit assessment and optometrist approval before it can be dispensed against.</p></div>
      {msg && <p role="status" className={`rounded-xl border p-3 text-sm ${msg.ok ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-rose-200 bg-rose-50 text-rose-800"}`}>{msg.text}</p>}
      <section className="card space-y-3 p-4">
        <h2 className="font-semibold text-navy-900">New prescription</h2>
        <CustomerPick value={cust} onChange={(c) => { setCust(c); set("customer_id", c?.id ?? ""); }} />
        <div className="grid gap-2 sm:grid-cols-4">
          <label className="text-sm">Branch<select className="field mt-1" value={f.branch_id} onChange={(e) => set("branch_id", e.target.value)}>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
          <label className="text-sm">Brand<input className="field mt-1" value={f.brand ?? ""} onChange={(e) => set("brand", e.target.value)} /></label>
          <label className="text-sm">Modality<select className="field mt-1" value={f.modality ?? ""} onChange={(e) => set("modality", e.target.value)}><option value="">—</option>{["daily", "biweekly", "monthly", "yearly", "other"].map((m) => <option key={m}>{m}</option>)}</select></label>
          <label className="text-sm">Review due<input type="date" className="field mt-1" value={f.review_due ?? ""} onChange={(e) => set("review_due", e.target.value)} /></label>
        </div>
        {EYES.map(([e, label]) => (
          <div key={e}><p className="mb-1 text-xs font-semibold text-slate-500">{label}</p>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">{FIELDS.map(([k, l]) => <label key={k} className="text-xs">{l}<input className="field mt-1" inputMode="decimal" value={f[f2(e, k)] ?? ""} onChange={(ev) => set(f2(e, k), ev.target.value)} /></label>)}</div></div>
        ))}
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={fit} onChange={(e) => setFit(e.target.checked)} /> Fit assessed (trial lens on eye, movement and centration checked)</label>
        <label className="block text-sm">Fit notes<textarea className="field mt-1" rows={2} value={f.fit_notes ?? ""} onChange={(e) => set("fit_notes", e.target.value)} /></label>
        <button disabled={pending || !cust} onClick={() => run(() => createRx(f, fit), () => { setCust(null); setF({ branch_id: f.branch_id }); setFit(false); })} className="min-h-10 rounded-xl bg-navy-800 px-4 text-sm font-semibold text-white disabled:opacity-50">Save prescription</button>
      </section>
      <div className="space-y-3">
        {rows.length === 0 && <p className="card p-6 text-center text-sm text-slate-500">No contact-lens prescriptions yet.</p>}
        {rows.map((r) => (
          <section key={r.id} className="card space-y-2 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div><p className="font-semibold text-navy-900">{r.customers?.full_name ?? "—"}</p><p className="text-xs text-slate-500">{r.brand ?? "—"} · {r.modality ?? "—"} · issued {r.issue_date}{r.fit_assessed ? " · fit assessed" : " · fit NOT assessed"}</p></div>
              <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${badge[r.review_status]}`}>{r.review_status}</span>
            </div>
            <p className="font-mono text-xs text-slate-600">OD {r.od_sph ?? "—"}/{r.od_cyl ?? "—"}×{r.od_axis ?? "—"} BC{r.od_bc ?? "—"} DIA{r.od_dia ?? "—"} · OS {r.os_sph ?? "—"}/{r.os_cyl ?? "—"}×{r.os_axis ?? "—"} BC{r.os_bc ?? "—"} DIA{r.os_dia ?? "—"}</p>
            {r.review_status === "pending" && (
              <div className="flex gap-2 border-t pt-3">
                <button disabled={pending} onClick={() => run(() => reviewRx(r.id, "approved"))} className="min-h-10 rounded-xl bg-gold-600 px-4 text-sm font-semibold text-white disabled:opacity-50">Approve</button>
                <button disabled={pending} onClick={() => run(() => reviewRx(r.id, "rejected"))} className="min-h-10 rounded-xl border px-4 text-sm font-semibold text-slate-700 disabled:opacity-50">Reject</button>
              </div>)}
          </section>
        ))}
      </div>
    </div>
  );
}
