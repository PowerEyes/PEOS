"use client";
import { useState, useTransition } from "react";
import { fulfilLine } from "./actions";
const tone: Record<string, string> = { paid: "bg-emerald-50 text-emerald-700", partial: "bg-amber-50 text-amber-700", unpaid: "bg-rose-50 text-rose-700", done: "bg-emerald-50 text-emerald-700", not_required: "bg-slate-100 text-slate-600", in_qc: "bg-sky-50 text-sky-700", in_workshop: "bg-amber-50 text-amber-700", awaiting_lens: "bg-amber-50 text-amber-700", fulfilled: "bg-emerald-50 text-emerald-700", ready_for_handover: "bg-sky-50 text-sky-700", unfulfilled: "bg-slate-100 text-slate-600", cancelled: "bg-slate-100 text-slate-500" };
const Chip = ({ label, v }: { label: string; v: string }) => <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${tone[v] ?? "bg-slate-100"}`}>{label}: {v.replace(/_/g, " ")}</span>;
export function BoardView({ states, lines }: { states: any[]; lines: any[] }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [qty, setQty] = useState<Record<string, string>>({});
  const inr = (n: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(Number(n));
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div><h1 className="text-2xl font-bold text-navy-900">Order board</h1><p className="text-sm text-slate-500">Each order has three independent states — payment, production and fulfilment. Items can be handed over in parts once the order is ready and paid in full.</p></div>
      {msg && <p role="status" className={`rounded-xl border p-3 text-sm ${msg.ok ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-rose-200 bg-rose-50 text-rose-800"}`}>{msg.t}</p>}
      {states.length === 0 && <p className="card p-6 text-center text-sm text-slate-500">No open orders.</p>}
      {states.map((s) => (
        <section key={s.sale_id} className="card space-y-2 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2"><p className="font-semibold text-navy-900">{s.code} <span className="text-sm font-normal text-slate-500">{inr(s.paid_total)} of {inr(s.grand_total)}</span></p>
            <div className="flex flex-wrap gap-1.5"><Chip label="Payment" v={s.payment_state} /><Chip label="Production" v={s.production_state} /><Chip label="Fulfilment" v={s.fulfilment_state} /></div></div>
          {lines.filter((l) => l.sale_id === s.sale_id).map((l) => (
            <div key={l.id} className="flex flex-wrap items-center justify-between gap-2 border-t pt-2 text-sm"><span>{l.description} <span className="text-slate-500">· {l.fulfilled_qty}/{l.qty} handed over</span></span>
              {l.fulfilled_qty < l.qty && s.legacy_status === "ready" && <span className="flex gap-1"><input aria-label="Quantity" inputMode="numeric" className="field w-16" value={qty[l.id] ?? "1"} onChange={(e) => setQty({ ...qty, [l.id]: e.target.value })} />
                <button disabled={pending} onClick={() => start(async () => { const r = await fulfilLine(l.id, Number(qty[l.id] ?? 1)); setMsg(r.ok ? { ok: true, t: r.message ?? "Done." } : { ok: false, t: r.error }); })} className="min-h-10 rounded-xl bg-gold-600 px-3 text-sm font-semibold text-white disabled:opacity-50">Hand over</button></span>}
            </div>))}
        </section>))}
    </div>
  );
}
