"use client";
import { useState, useTransition } from "react";
import { openSession, closeSession, approveSession } from "./actions";

type S = { id: string; branch_id: string; cashier_id: string; opened_at: string; closed_at: string | null; opening_float: number; expected_cash: number | null; counted_cash: number | null; variance: number | null; variance_reason: string | null; status: "open" | "pending_approval" | "closed" };
const inr = (n: number | null) => n == null ? "—" : new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(Number(n));
const badge = { open: "bg-emerald-50 text-emerald-700", pending_approval: "bg-amber-50 text-amber-700", closed: "bg-slate-100 text-slate-600" };

export function SessionsView({ userId, branches, sessions }: { userId: string; branches: { id: string; name: string }[]; sessions: S[] }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [branch, setBranch] = useState(branches[0]?.id ?? "");
  const [float, setFloat] = useState("");
  const [counted, setCounted] = useState<Record<string, string>>({});
  const [reason, setReason] = useState<Record<string, string>>({});
  const bname = (id: string) => branches.find((b) => b.id === id)?.name ?? "—";
  const mine = sessions.find((s) => s.cashier_id === userId && s.status === "open");

  const run = (fn: () => Promise<any>) => start(async () => { const r = await fn(); setMsg(r.ok ? { ok: true, text: r.message ?? "Done." } : { ok: false, text: r.error }); });
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div><h1 className="text-2xl font-bold text-navy-900">Cash sessions</h1><p className="text-sm text-slate-500">Open your drawer with a float, count at the end, and a manager approves any variance.</p></div>
      {msg && <p role="status" className={`rounded-xl border p-3 text-sm ${msg.ok ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-rose-200 bg-rose-50 text-rose-800"}`}>{msg.text}</p>}

      {!mine && (
        <section className="card flex flex-wrap items-end gap-3 p-4">
          <label className="text-sm">Branch<select className="field mt-1" value={branch} onChange={(e) => setBranch(e.target.value)}>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
          <label className="text-sm">Opening float (₹)<input className="field mt-1 w-36" inputMode="decimal" value={float} onChange={(e) => setFloat(e.target.value)} /></label>
          <button disabled={pending || !branch || float === ""} onClick={() => run(() => openSession(branch, Number(float)))} className="min-h-10 rounded-xl bg-navy-800 px-4 text-sm font-semibold text-white disabled:opacity-50">Open session</button>
        </section>
      )}

      <div className="space-y-3">
        {sessions.length === 0 && <p className="card p-6 text-center text-sm text-slate-500">No cash sessions yet.</p>}
        {sessions.map((s) => (
          <section key={s.id} className="card space-y-2 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div><p className="font-semibold text-navy-900">{bname(s.branch_id)}</p><p className="text-xs text-slate-500">Opened {new Date(s.opened_at).toLocaleString("en-IN")}{s.closed_at ? ` · closed ${new Date(s.closed_at).toLocaleString("en-IN")}` : ""}</p></div>
              <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${badge[s.status]}`}>{s.status.replace("_", " ")}</span>
            </div>
            <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
              <div><dt className="text-slate-500">Float</dt><dd>{inr(s.opening_float)}</dd></div>
              <div><dt className="text-slate-500">Expected</dt><dd>{inr(s.expected_cash)}</dd></div>
              <div><dt className="text-slate-500">Counted</dt><dd>{inr(s.counted_cash)}</dd></div>
              <div><dt className="text-slate-500">Variance</dt><dd className={Number(s.variance) ? "font-semibold text-amber-700" : ""}>{inr(s.variance)}</dd></div>
            </dl>
            {s.variance_reason && <p className="text-sm text-slate-600">Reason: {s.variance_reason}</p>}
            {s.status === "open" && s.cashier_id === userId && (
              <div className="flex flex-wrap items-end gap-2 border-t pt-3">
                <label className="text-sm">Cash counted (₹)<input className="field mt-1 w-36" inputMode="decimal" value={counted[s.id] ?? ""} onChange={(e) => setCounted({ ...counted, [s.id]: e.target.value })} /></label>
                <label className="flex-1 text-sm">Reason (if different)<input className="field mt-1" value={reason[s.id] ?? ""} onChange={(e) => setReason({ ...reason, [s.id]: e.target.value })} /></label>
                <button disabled={pending || !counted[s.id]} onClick={() => run(() => closeSession(s.id, Number(counted[s.id]), reason[s.id] ?? ""))} className="min-h-10 rounded-xl bg-navy-800 px-4 text-sm font-semibold text-white disabled:opacity-50">Count & close</button>
              </div>
            )}
            {s.status === "pending_approval" && s.cashier_id !== userId && (
              <div className="border-t pt-3"><button disabled={pending} onClick={() => run(() => approveSession(s.id))} className="min-h-10 rounded-xl bg-gold-600 px-4 text-sm font-semibold text-white hover:bg-gold-700 disabled:opacity-50">Approve variance & close</button></div>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}
