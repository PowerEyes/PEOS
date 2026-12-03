"use client";
import { useState, useTransition } from "react";
import { createRequest, submitRequest, decideRequest, convertRequest } from "./actions";
const badge: Record<string, string> = { draft: "bg-slate-100 text-slate-600", submitted: "bg-amber-50 text-amber-700", approved: "bg-emerald-50 text-emerald-700", rejected: "bg-rose-50 text-rose-700", converted: "bg-sky-50 text-sky-700" };
const blank = () => ({ description: "", qty: 1, rate: 0, tax_pct: 12 });
export function RequestsView({ userId, branches, rows }: { userId: string; branches: { id: string; name: string }[]; rows: any[] }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [branch, setBranch] = useState(branches[0]?.id ?? "");
  const [title, setTitle] = useState(""); const [supplier, setSupplier] = useState("");
  const [lines, setLines] = useState([blank()]);
  const [note, setNote] = useState<Record<string, string>>({});
  const run = (fn: () => Promise<any>, after?: () => void) => start(async () => { const r = await fn(); setMsg(r.ok ? { ok: true, t: r.message ?? "Done." } : { ok: false, t: r.error }); if (r.ok) after?.(); });
  const setLine = (i: number, k: string, v: string) => setLines(lines.map((l, n) => n === i ? { ...l, [k]: k === "description" ? v : Number(v) } : l));
  const total = (ls: any[]) => ls.reduce((a, l) => a + l.qty * l.rate * (1 + (l.tax_pct || 0) / 100), 0);
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div><h1 className="text-2xl font-bold text-navy-900">Purchase requests</h1><p className="text-sm text-slate-500">Request → manager approval → purchase order → goods receipt. You cannot approve your own request.</p></div>
      {msg && <p role="status" className={`rounded-xl border p-3 text-sm ${msg.ok ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-rose-200 bg-rose-50 text-rose-800"}`}>{msg.t}</p>}
      <section className="card space-y-3 p-4">
        <div className="grid gap-2 sm:grid-cols-3">
          <label className="text-sm">Title<input className="field mt-1" value={title} onChange={(e) => setTitle(e.target.value)} /></label>
          <label className="text-sm">Supplier<input className="field mt-1" value={supplier} onChange={(e) => setSupplier(e.target.value)} /></label>
          <label className="text-sm">Branch<select className="field mt-1" value={branch} onChange={(e) => setBranch(e.target.value)}>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
        </div>
        {lines.map((l, i) => (
          <div key={i} className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            <input aria-label="Item" placeholder="Item" className="field col-span-2" value={l.description} onChange={(e) => setLine(i, "description", e.target.value)} />
            <input aria-label="Qty" inputMode="numeric" placeholder="Qty" className="field" value={l.qty} onChange={(e) => setLine(i, "qty", e.target.value)} />
            <input aria-label="Rate" inputMode="decimal" placeholder="Rate" className="field" value={l.rate} onChange={(e) => setLine(i, "rate", e.target.value)} />
            <input aria-label="Tax %" inputMode="decimal" placeholder="Tax %" className="field" value={l.tax_pct} onChange={(e) => setLine(i, "tax_pct", e.target.value)} />
          </div>))}
        <div className="flex flex-wrap items-center gap-3"><button onClick={() => setLines([...lines, blank()])} className="text-sm font-semibold text-navy-800">+ Add line</button><span className="text-sm text-slate-500">Estimated total ₹{total(lines).toFixed(2)}</span>
          <button disabled={pending} onClick={() => run(() => createRequest({ branch, title, supplier, lines }), () => { setTitle(""); setSupplier(""); setLines([blank()]); })} className="ml-auto min-h-10 rounded-xl bg-navy-800 px-4 text-sm font-semibold text-white disabled:opacity-50">Save draft</button></div>
      </section>
      <div className="space-y-3">
        {rows.length === 0 && <p className="card p-6 text-center text-sm text-slate-500">No purchase requests.</p>}
        {rows.map((r) => (
          <section key={r.id} className="card space-y-2 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="font-semibold text-navy-900">{r.code} · {r.title}</p><p className="text-xs text-slate-500">{r.supplier_name ?? "No supplier"} · {r.lines.length} line(s) · ₹{total(r.lines).toFixed(2)}</p></div><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${badge[r.status]}`}>{r.status}</span></div>
            {r.decision_note && <p className="text-sm text-slate-600">Decision: {r.decision_note}</p>}
            <div className="flex flex-wrap items-end gap-2 border-t pt-2">
              {r.status === "draft" && <button disabled={pending} onClick={() => run(() => submitRequest(r.id))} className="min-h-10 rounded-xl bg-navy-800 px-3 text-sm font-semibold text-white">Submit for approval</button>}
              {r.status === "submitted" && r.requested_by !== userId && (<>
                <input aria-label="Decision note" placeholder="Note (required to reject)" className="field min-w-48 flex-1" value={note[r.id] ?? ""} onChange={(e) => setNote({ ...note, [r.id]: e.target.value })} />
                <button disabled={pending} onClick={() => run(() => decideRequest(r.id, true, note[r.id] ?? ""))} className="min-h-10 rounded-xl bg-gold-600 px-3 text-sm font-semibold text-white">Approve</button>
                <button disabled={pending} onClick={() => run(() => decideRequest(r.id, false, note[r.id] ?? ""))} className="min-h-10 rounded-xl border px-3 text-sm font-semibold">Reject</button></>)}
              {r.status === "approved" && <button disabled={pending} onClick={() => run(() => convertRequest(r.id))} className="min-h-10 rounded-xl bg-gold-600 px-3 text-sm font-semibold text-white">Create purchase order</button>}
            </div>
          </section>))}
      </div>
    </div>
  );
}
