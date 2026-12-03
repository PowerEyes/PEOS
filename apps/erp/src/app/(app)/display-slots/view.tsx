"use client";
import { useState, useTransition } from "react";
import { addSlot, assignSlot, releaseSlot } from "./actions";
export function SlotsView({ branches, products, slots, assignments }: { branches: { id: string; name: string }[]; products: any[]; slots: any[]; assignments: any[] }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const [branch, setBranch] = useState(branches[0]?.id ?? "");
  const [n, setN] = useState({ floor: "G", zone: "", rack: "", tray: "1", slot: "" });
  const [a, setA] = useState({ code: "", unit: "", product: "" });
  const [why, setWhy] = useState<Record<string, string>>({});
  const run = (fn: () => Promise<any>, after?: () => void) => start(async () => { const r = await fn(); setErr(r.ok ? null : r.error); if (r.ok) after?.(); });
  const bySlot = new Map(assignments.map((x) => [x.slot_id, x]));
  const mine = slots.filter((s) => s.branch_id === branch);
  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div><h1 className="text-2xl font-bold text-navy-900">Display slots</h1><p className="text-sm text-slate-500">Floor → zone → rack → tray → slot. One unit per slot and one slot per unit. Scan the slot label (its code) to place a frame.</p></div>
      {err && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{err}</p>}
      <label className="block text-sm sm:w-64">Branch<select className="field mt-1" value={branch} onChange={(e) => setBranch(e.target.value)}>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
      <section className="card grid grid-cols-2 gap-2 p-4 sm:grid-cols-6">
        {(["floor", "zone", "rack", "tray", "slot"] as const).map((k) => <label key={k} className="text-xs capitalize">{k}<input className="field mt-1" value={n[k]} onChange={(e) => setN({ ...n, [k]: e.target.value })} /></label>)}
        <button disabled={pending} onClick={() => run(() => addSlot(branch, n), () => setN({ ...n, slot: "" }))} className="min-h-10 self-end rounded-xl bg-navy-800 px-3 text-sm font-semibold text-white disabled:opacity-50">Add slot</button>
      </section>
      <section className="card grid gap-2 p-4 sm:grid-cols-4">
        <label className="text-sm">Slot code<input className="field mt-1" placeholder="G-A-R1-1-1" value={a.code} onChange={(e) => setA({ ...a, code: e.target.value })} /></label>
        <label className="text-sm">Unit (scan barcode)<input className="field mt-1" value={a.unit} onChange={(e) => setA({ ...a, unit: e.target.value })} /></label>
        <label className="text-sm">Product<select className="field mt-1" value={a.product} onChange={(e) => setA({ ...a, product: e.target.value })}><option value="">Select…</option>{products.map((p) => <option key={p.id} value={p.id}>{p.model}</option>)}</select></label>
        <button disabled={pending || !a.code || !a.unit || !a.product} onClick={() => run(() => assignSlot(branch, a.code, a.unit, a.product), () => setA({ ...a, unit: "" }))} className="min-h-10 self-end rounded-xl bg-gold-600 px-3 text-sm font-semibold text-white disabled:opacity-50">Place unit</button>
      </section>
      <div className="grid gap-2 sm:grid-cols-2">
        {mine.length === 0 && <p className="card p-6 text-center text-sm text-slate-500 sm:col-span-2">No slots at this branch yet.</p>}
        {mine.map((s) => { const x = bySlot.get(s.id); return (
          <section key={s.id} className="card space-y-1 p-3"><p className="font-mono text-sm font-semibold text-navy-900">{s.code}</p>
            {x ? (<><p className="text-sm text-slate-600">{x.products?.model} · unit {x.unit_ref}</p>
              <div className="flex gap-1"><input aria-label="Release reason" placeholder="Sold / moved / damaged" className="field flex-1" value={why[x.id] ?? ""} onChange={(e) => setWhy({ ...why, [x.id]: e.target.value })} /><button disabled={pending || !why[x.id]} onClick={() => run(() => releaseSlot(x.id, why[x.id]))} className="rounded-lg border px-2 text-xs font-semibold disabled:opacity-40">Release</button></div></>) : <p className="text-sm text-emerald-700">Empty</p>}
          </section>); })}
      </div>
    </div>
  );
}
