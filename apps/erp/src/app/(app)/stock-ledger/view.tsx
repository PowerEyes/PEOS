"use client";
import { useState, useTransition } from "react";
import { reverseMovement } from "./actions";
export function LedgerView({ rows }: { rows: any[] }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const [reason, setReason] = useState<Record<number, string>>({});
  const reversed = new Set(rows.filter((r) => r.reverses_id).map((r) => r.reverses_id));
  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <div><h1 className="text-2xl font-bold text-navy-900">Stock ledger</h1><p className="text-sm text-slate-500">Movements are permanent. A mistake is corrected by a reversal, which posts an equal and opposite entry.</p></div>
      {err && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{err}</p>}
      <div className="card overflow-x-auto"><table className="w-full text-sm"><thead className="text-left text-xs text-slate-500"><tr><th className="p-2">#</th><th>When</th><th>Branch</th><th>Product</th><th>Qty</th><th>Reason</th><th></th></tr></thead><tbody>
        {rows.map((r) => (
          <tr key={r.id} className="border-t align-top">
            <td className="p-2">{r.id}</td><td>{new Date(r.created_at).toLocaleString("en-IN")}</td><td>{r.branches?.name}</td><td>{r.products?.model} <span className="text-xs text-slate-400">{r.products?.sku}</span></td>
            <td className={r.delta < 0 ? "font-semibold text-rose-700" : "font-semibold text-emerald-700"}>{r.delta > 0 ? "+" : ""}{r.delta}</td><td>{r.reason}{r.note ? <span className="block text-xs text-slate-500">{r.note}</span> : null}</td>
            <td className="p-2">{reversed.has(r.id) ? <span className="text-xs text-slate-400">reversed</span> : r.reverses_id ? <span className="text-xs text-slate-400">reversal</span> : (
              <span className="flex gap-1"><input aria-label="Reversal reason" placeholder="Reason" className="field w-32" value={reason[r.id] ?? ""} onChange={(e) => setReason({ ...reason, [r.id]: e.target.value })} />
              <button disabled={pending || !reason[r.id]} onClick={() => start(async () => { const x = await reverseMovement(r.id, reason[r.id]); setErr(x.ok ? null : x.error); })} className="rounded-lg border px-2 text-xs font-semibold disabled:opacity-40">Reverse</button></span>)}</td>
          </tr>))}
      </tbody></table></div>
    </div>
  );
}
