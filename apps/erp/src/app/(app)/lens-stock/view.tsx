"use client";
import { useMemo, useState, useTransition } from "react";
import { adjustPower } from "./actions";
type Row = { id: string; branch_id: string; lens_package_id: string | null; product_id: string | null; sph: number; cyl: number; axis: number; add_power: number; qty: number; reserved: number };
export function PowerView({ branches, packages, products, grid, waiting }: { branches: { id: string; name: string }[]; packages: { id: string; name: string }[]; products: { id: string; model: string }[]; grid: Row[]; waiting: any[] }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const [branch, setBranch] = useState(branches[0]?.id ?? "");
  const items = useMemo(() => [...packages.map((p) => ({ id: p.id, name: `${p.name} (lens)`, kind: "package" as const })), ...products.map((p) => ({ id: p.id, name: `${p.model} (contact lens)`, kind: "product" as const }))], [packages, products]);
  const [item, setItem] = useState(items[0]?.id ?? "");
  const [f, setF] = useState({ sph: "", cyl: "0", axis: "0", add: "0", delta: "", reason: "opening", note: "" });
  const kind = items.find((i) => i.id === item)?.kind ?? "package";
  const rows = grid.filter((r) => r.branch_id === branch && (r.lens_package_id ?? r.product_id) === item);
  const cyls = [...new Set(rows.map((r) => `${r.cyl}/${r.axis}/${r.add_power}`))].sort();
  const sphs = [...new Set(rows.map((r) => r.sph))].sort((a, b) => a - b);
  const cell = (s: number, c: string) => rows.find((r) => r.sph === s && `${r.cyl}/${r.axis}/${r.add_power}` === c);
  const save = () => start(async () => {
    const r = await adjustPower({ branch, item, kind, sph: Number(f.sph), cyl: Number(f.cyl), axis: Number(f.axis), add: Number(f.add), delta: Number(f.delta), reason: f.reason, note: f.note });
    setErr(r.ok ? null : r.error); if (r.ok) setF({ ...f, delta: "", note: "" });
  });
  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div><h1 className="text-2xl font-bold text-navy-900">Lens power stock</h1><p className="text-sm text-slate-500">Exact-power stock for stock lenses and contact lenses. Powers are in 0.25 steps; a cylinder needs an axis (1–180). Reserved units cannot be sold.</p></div>
      {err && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{err}</p>}
      <div className="flex flex-wrap gap-3">
        <label className="text-sm">Branch<select className="field mt-1" value={branch} onChange={(e) => setBranch(e.target.value)}>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
        <label className="text-sm">Lens / product<select className="field mt-1" value={item} onChange={(e) => setItem(e.target.value)}>{items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</select></label>
      </div>
      <section className="card grid grid-cols-2 gap-2 p-4 sm:grid-cols-7">
        {([["sph", "SPH"], ["cyl", "CYL"], ["axis", "Axis"], ["add", "ADD"], ["delta", "± Qty"]] as const).map(([k, l]) => <label key={k} className="text-xs">{l}<input inputMode="decimal" className="field mt-1" value={(f as any)[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>)}
        <label className="text-xs">Reason<select className="field mt-1" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })}>{["opening", "purchase", "sale", "return", "adjustment", "damage"].map((r) => <option key={r}>{r}</option>)}</select></label>
        <label className="text-xs">Note<input className="field mt-1" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
        <button disabled={pending || f.sph === "" || !f.delta} onClick={save} className="min-h-10 rounded-xl bg-navy-800 px-4 text-sm font-semibold text-white disabled:opacity-50 sm:col-span-7 sm:w-40">Update stock</button>
      </section>
      <div className="card overflow-x-auto p-2">
        {rows.length === 0 ? <p className="p-6 text-center text-sm text-slate-500">No power stock recorded for this item at this branch.</p> : (
          <table className="w-full text-center text-xs"><thead><tr><th className="p-2 text-left">SPH ↓ / CYL·AXIS·ADD →</th>{cyls.map((c) => <th key={c} className="p-2 font-mono">{c}</th>)}</tr></thead><tbody>
            {sphs.map((s) => <tr key={s} className="border-t"><th className="p-2 text-left font-mono">{s > 0 ? "+" : ""}{s.toFixed(2)}</th>{cyls.map((c) => { const x = cell(s, c); return <td key={c} className={`p-2 ${x ? (x.qty - x.reserved <= 0 ? "bg-rose-50 text-rose-700" : x.qty <= 2 ? "bg-amber-50 text-amber-800" : "") : "text-slate-300"}`}>{x ? `${x.qty - x.reserved}${x.reserved ? ` (+${x.reserved}r)` : ""}` : "·"}</td>; })}</tr>)}
          </tbody></table>)}
      </div>
      <section className="card space-y-2 p-4"><h2 className="font-semibold text-navy-900">Lab orders waiting for lenses ({waiting.filter((w) => w.branch_id === branch).length})</h2>
        <p className="text-xs text-slate-500">Orders with no exact-power stock. Recording stock for the same lens and power fills the oldest orders first.</p>
        {waiting.filter((w) => w.branch_id === branch).length === 0 && <p className="text-sm text-slate-500">None.</p>}
        {waiting.filter((w) => w.branch_id === branch).map((w) => { const e = (s: any, c: any, a: any, d: any) => s == null ? "—" : `${s}/${c ?? 0}×${a ?? 0}${d ? ` add ${d}` : ""}`; return <p key={w.lab_order_id} className="border-t pt-2 text-sm"><span className="font-semibold">{w.code}</span> · {w.lens_desc} · OD {e(w.od_sph, w.od_cyl, w.od_axis, w.od_add)} · OS {e(w.os_sph, w.os_cyl, w.os_axis, w.os_add)}{w.power_stock_state === "partial" ? <span className="ml-1 text-amber-700"> (one eye reserved)</span> : null}</p>; })}
      </section>
    </div>
  );
}
