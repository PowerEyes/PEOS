"use client";
import { useState, useTransition } from "react";
import { CustomerPick, type PickedCustomer } from "@/components/CustomerPick";
import { createRequest, resolveRequest } from "./actions";

const KINDS: [string, string][] = [["access_export", "Access / export my data"], ["correction", "Correction"], ["erasure", "Erasure"], ["consent_withdrawal", "Withdraw consent"], ["grievance", "Grievance"]];
const badge: Record<string, string> = { open: "bg-amber-50 text-amber-700", in_review: "bg-sky-50 text-sky-700", completed: "bg-emerald-50 text-emerald-700", rejected: "bg-rose-50 text-rose-700" };

export function PrivacyView({ rows }: { rows: any[] }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [kind, setKind] = useState("access_export");
  const [details, setDetails] = useState("");
  const [cust, setCust] = useState<PickedCustomer | null>(null);
  const [note, setNote] = useState<Record<string, string>>({});
  const run = (fn: () => Promise<any>, after?: () => void) => start(async () => { const r = await fn(); setMsg(r.ok ? { ok: true, text: r.message ?? "Done." } : { ok: false, text: r.error }); if (r.ok) after?.(); });
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div><h1 className="text-2xl font-bold text-navy-900">Privacy requests</h1><p className="text-sm text-slate-500">DPDP rights requests from customers. Each has a 30-day deadline; only an owner or admin can resolve one.</p></div>
      {msg && <p role="status" className={`rounded-xl border p-3 text-sm ${msg.ok ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-rose-200 bg-rose-50 text-rose-800"}`}>{msg.text}</p>}
      <section className="card space-y-3 p-4">
        <h2 className="font-semibold text-navy-900">Log a request</h2>
        <CustomerPick value={cust} onChange={setCust} />
        <label className="block text-sm">Type<select className="field mt-1" value={kind} onChange={(e) => setKind(e.target.value)}>{KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label className="block text-sm">Details<textarea className="field mt-1" rows={2} value={details} onChange={(e) => setDetails(e.target.value)} /></label>
        <button disabled={pending} onClick={() => run(() => createRequest(kind, details, cust?.id ?? null), () => { setDetails(""); setCust(null); })} className="min-h-10 rounded-xl bg-navy-800 px-4 text-sm font-semibold text-white disabled:opacity-50">Log request</button>
      </section>
      <div className="space-y-3">
        {rows.length === 0 && <p className="card p-6 text-center text-sm text-slate-500">No privacy requests.</p>}
        {rows.map((r) => {
          const open = r.status === "open" || r.status === "in_review";
          const overdue = open && new Date(r.due_at) < new Date();
          return (
            <section key={r.id} className="card space-y-2 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div><p className="font-semibold text-navy-900">{KINDS.find(([k]) => k === r.kind)?.[1]}{r.customers?.full_name ? ` — ${r.customers.full_name}` : ""}</p>
                  <p className={`text-xs ${overdue ? "font-semibold text-rose-700" : "text-slate-500"}`}>Due {new Date(r.due_at).toLocaleDateString("en-IN")}{overdue ? " — OVERDUE" : ""}</p></div>
                <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${badge[r.status]}`}>{r.status.replace("_", " ")}</span>
              </div>
              {r.details && <p className="text-sm text-slate-600">{r.details}</p>}
              {r.decision_note && <p className="text-sm text-slate-600">Decision: {r.decision_note}</p>}
              {open && (
                <div className="flex flex-wrap items-end gap-2 border-t pt-3">
                  <label className="min-w-48 flex-1 text-sm">Decision note<input className="field mt-1" value={note[r.id] ?? ""} onChange={(e) => setNote({ ...note, [r.id]: e.target.value })} /></label>
                  {r.status === "open" && <button disabled={pending} onClick={() => run(() => resolveRequest(r.id, "in_review", note[r.id] ?? ""))} className="min-h-10 rounded-xl border px-3 text-sm font-semibold">Start review</button>}
                  <button disabled={pending} onClick={() => run(() => resolveRequest(r.id, "completed", note[r.id] ?? ""))} className="min-h-10 rounded-xl bg-gold-600 px-3 text-sm font-semibold text-white disabled:opacity-50">Complete</button>
                  <button disabled={pending} onClick={() => run(() => resolveRequest(r.id, "rejected", note[r.id] ?? ""))} className="min-h-10 rounded-xl border px-3 text-sm font-semibold">Reject</button>
                </div>)}
            </section>
          );
        })}
      </div>
    </div>
  );
}
