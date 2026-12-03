"use client";
import { useState, useTransition } from "react";
import { receiveLot, quarantineLot } from "./actions";
export function LotsView({ branches, products, lots }: { branches: { id: string; name: string }[]; products: any[]; lots: any[] }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const [f, setF] = useState({ branch: branches[0]?.id ?? "", product: "", lot: "", expiry: "", qty: "" });
  const [why, setWhy] = useState<Record<string, string>>({});
  const today = new Date().toISOString().slice(0, 10);
  const run = (fn: () => Promise<any>, after?: () => void) => start(async () => { const r = await fn(); setErr(r.ok ? null : r.error); if (r.ok) after?.(); });
  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div><h1 className="text-2xl font-bold text-navy-900">Lots & expiry</h1><p className="text-sm text-slate-500">Contact lenses and solutions sell first-expiry-first-out. Expired or quarantined lots can never be sold. Receive stock first, then record its lots.</p></div>
      {err && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{err}</p>}
      <section className="card grid gap-2 p-4 sm:grid-cols-6">
        <label className="text-sm sm:col-span-2">Product<select className="field mt-1" value={f.product} onChange={(e) => setF({ ...f, product: e.target.value })}><option value="">Select…</option>{products.map((p) => <option key={p.id} value={p.id}>{p.model} ({p.sku})</option>)}</select></label>
        <label className="text-sm">Branch<select className="field mt-1" value={f.branch} onChange={(e) => setF({ ...f, branch: e.target.value })}>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
        <label className="text-sm">Lot no.<input className="field mt-1" value={f.lot} onChange={(e) => setF({ ...f, lot: e.target.value })} /></label>
        <label className="text-sm">Expiry<input type="date" className="field mt-1" value={f.expiry} onChange={(e) => setF({ ...f, expiry: e.target.value })} /></label>
        <label className="text-sm">Qty<input inputMode="numeric" className="field mt-1" value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} /></label>
        <button disabled={pending || !f.product || !f.lot || !f.qty} onClick={() => run(() => receiveLot(f.branch, f.product, f.lot, f.expiry, Number(f.qty)), () => setF({ ...f, lot: "", qty: "", expiry: "" }))} className="min-h-10 rounded-xl bg-navy-800 px-4 text-sm font-semibold text-white disabled:opacity-50 sm:col-span-6 sm:w-40">Record lot</button>
      </section>
      <div className="card overflow-x-auto"><table className="w-full text-sm"><thead className="text-left text-xs text-slate-500"><tr><th className="p-2">Product</th><th>Branch</th><th>Lot</th><th>Expiry</th><th>On hand</th><th>Status</th><th></th></tr></thead><tbody>
        {lots.length === 0 && <tr><td colSpan={7} className="p-6 text-center text-slate-500">No lots recorded.</td></tr>}
        {lots.map((l) => {
          const expired = l.expiry_date && l.expiry_date <= today;
          const soon = !expired && l.expiry_date && l.expiry_date <= new Date(Date.now() + 90 * 864e5).toISOString().slice(0, 10);
          return (
            <tr key={l.id} className="border-t"><td className="p-2">{l.products?.model}</td><td>{l.branches?.name}</td><td>{l.lot_no}</td><td className={expired ? "font-semibold text-rose-700" : soon ? "font-semibold text-amber-700" : ""}>{l.expiry_date ?? "—"}</td><td>{l.qty_on_hand}/{l.qty_received}</td>
              <td>{expired ? "expired" : l.quarantined ? `quarantined: ${l.quarantine_reason}` : soon ? "expiring soon" : "sellable"}</td>
              <td className="p-2">{l.quarantined ? <button disabled={pending} onClick={() => run(() => quarantineLot(l.id, false, ""))} className="rounded-lg border px-2 text-xs font-semibold">Release</button> : (
                <span className="flex gap-1"><input aria-label="Quarantine reason" placeholder="Reason" className="field w-28" value={why[l.id] ?? ""} onChange={(e) => setWhy({ ...why, [l.id]: e.target.value })} /><button disabled={pending || !why[l.id]} onClick={() => run(() => quarantineLot(l.id, true, why[l.id]))} className="rounded-lg border px-2 text-xs font-semibold disabled:opacity-40">Quarantine</button></span>)}</td></tr>);
        })}
      </tbody></table></div>
    </div>
  );
}
