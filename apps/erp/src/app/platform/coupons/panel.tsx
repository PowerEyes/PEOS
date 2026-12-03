"use client";
import { useState, useTransition } from "react";
import { createCoupon, setCouponActive } from "../actions";

export function CouponsPanel({ coupons, used, plans, canManage }: { coupons: any[]; used: Record<string, number>; plans: { code: string; name: string }[]; canManage: boolean }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const [f, setF] = useState({ code: "", kind: "percent" as "percent" | "amount", value: "", max: "", until: "", description: "", plans: [] as string[] });
  const run = (fn: () => Promise<{ error?: string; ok?: string }>, after?: () => void) => start(async () => { const r = await fn(); setMsg(r.error ?? r.ok ?? null); if (!r.error) after?.(); });
  const inp = "rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm";
  return (
    <div className="space-y-6">
      <div><h2 className="text-2xl font-semibold">Coupons</h2><p className="text-sm text-slate-400">Discount codes customers enter at checkout. Amounts are before GST. A 100% discount is not allowed.</p></div>
      {msg && <p role="status" className="rounded-lg border border-slate-700 bg-slate-900 p-3 text-sm">{msg}</p>}
      {canManage && (
        <div className="grid gap-2 rounded-xl border border-slate-800 p-4 sm:grid-cols-3">
          <input aria-label="Code" placeholder="CODE" className={`${inp} uppercase`} value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} />
          <select aria-label="Type" className={inp} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as any })}><option value="percent">Percent off</option><option value="amount">Fixed ₹ off</option></select>
          <input aria-label="Value" placeholder={f.kind === "percent" ? "10 (%)" : "500 (₹)"} inputMode="numeric" className={inp} value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} />
          <input aria-label="Max redemptions" placeholder="Max redemptions (blank = unlimited)" inputMode="numeric" className={inp} value={f.max} onChange={(e) => setF({ ...f, max: e.target.value })} />
          <input aria-label="Valid until" type="date" className={inp} value={f.until} onChange={(e) => setF({ ...f, until: e.target.value })} />
          <input aria-label="Description" placeholder="Description (internal)" className={inp} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 sm:col-span-3">Only for: {plans.map((p) => <label key={p.code} className="flex items-center gap-1"><input type="checkbox" checked={f.plans.includes(p.code)} onChange={(e) => setF({ ...f, plans: e.target.checked ? [...f.plans, p.code] : f.plans.filter((x) => x !== p.code) })} />{p.name}</label>)}<span>(none ticked = all plans)</span></div>
          <button disabled={pending} onClick={() => run(() => createCoupon({ code: f.code, kind: f.kind, value: Number(f.value), maxRedemptions: f.max ? Number(f.max) : null, planCodes: f.plans, validUntil: f.until, description: f.description }), () => setF({ code: "", kind: "percent", value: "", max: "", until: "", description: "", plans: [] }))} className="rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950 disabled:opacity-50 sm:col-span-3 sm:w-40">Create coupon</button>
        </div>)}
      <div className="rounded-xl border border-slate-800 p-4">
        <table className="w-full text-sm"><thead className="text-left text-xs uppercase text-slate-500"><tr><th className="py-1">Code</th><th>Discount</th><th>Used</th><th>Valid until</th><th>Plans</th><th></th></tr></thead><tbody className="divide-y divide-slate-800">
          {coupons.length === 0 && <tr><td colSpan={6} className="py-3 text-slate-500">No coupons yet.</td></tr>}
          {coupons.map((c) => (
            <tr key={c.id}><td className="py-2 font-mono">{c.code}</td><td>{c.kind === "percent" ? `${c.value}%` : `₹${(c.value / 100).toLocaleString("en-IN")}`}</td><td>{used[c.id] ?? 0}{c.max_redemptions ? ` / ${c.max_redemptions}` : ""}</td><td>{c.valid_until ? new Date(c.valid_until).toLocaleDateString("en-IN") : "—"}</td><td>{c.plan_codes?.join(", ") ?? "all"}</td>
              <td>{canManage && <button disabled={pending} onClick={() => run(() => setCouponActive(c.id, !c.active))} className="rounded-lg border border-slate-700 px-2 py-1 text-xs">{c.active ? "Deactivate" : "Activate"}</button>}</td></tr>))}
        </tbody></table>
      </div>
    </div>
  );
}
