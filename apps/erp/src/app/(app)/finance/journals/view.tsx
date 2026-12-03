"use client";
import { useState, useTransition } from "react";
import { seedAccounts, postSimpleJournal, reverseJournal, closePeriod } from "./actions";

type A = { id: string; code: string; name: string; type: string };
type J = { id: string; journal_no: number; journal_date: string; reference: string | null; memo: string | null; reverses_id: string | null };
type L = { journal_id: string; account_id: string; debit: number; credit: number };
type P = { id: string; period_start: string; period_end: string; status: string };
const inr = (n: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(n);
const today = () => new Date().toISOString().slice(0, 10);

export function JournalsView({ accounts, journals, lines, periods }: { accounts: A[]; journals: J[]; lines: L[]; periods: P[] }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [date, setDate] = useState(today());
  const [dr, setDr] = useState(""); const [cr, setCr] = useState(""); const [amt, setAmt] = useState(""); const [memo, setMemo] = useState("");
  const [ps, setPs] = useState(""); const [pe, setPe] = useState("");
  const run = (fn: () => Promise<any>) => start(async () => { const r = await fn(); setMsg(r.ok ? { ok: true, text: r.message ?? "Done." } : { ok: false, text: r.error }); });
  const acc = (id: string) => accounts.find((a) => a.id === id);
  const total = (jid: string) => lines.filter((l) => l.journal_id === jid).reduce((s, l) => s + Number(l.debit), 0);
  const reversed = new Set(journals.filter((j) => j.reverses_id).map((j) => j.reverses_id));
  // trial balance from the loaded lines
  const tb = accounts.map((a) => ({ a, d: lines.filter((l) => l.account_id === a.id).reduce((s, l) => s + Number(l.debit), 0), c: lines.filter((l) => l.account_id === a.id).reduce((s, l) => s + Number(l.credit), 0) })).filter((r) => r.d || r.c);

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-2xl font-bold text-navy-900">Journals</h1><p className="text-sm text-slate-500">Double-entry records. Posted entries can't be edited — reverse them instead.</p></div>
        {accounts.length === 0 && <button disabled={pending} onClick={() => run(seedAccounts)} className="min-h-10 rounded-xl bg-navy-800 px-4 text-sm font-semibold text-white">Create default accounts</button>}
      </div>
      {msg && <p role="status" className={`rounded-xl border p-3 text-sm ${msg.ok ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-rose-200 bg-rose-50 text-rose-800"}`}>{msg.text}</p>}

      {accounts.length > 0 && (
        <section className="card grid gap-3 p-4 sm:grid-cols-6">
          <label className="text-sm sm:col-span-1">Date<input type="date" className="field mt-1" value={date} onChange={(e) => setDate(e.target.value)} /></label>
          <label className="text-sm sm:col-span-2">Debit<select className="field mt-1" value={dr} onChange={(e) => setDr(e.target.value)}><option value="">Choose…</option>{accounts.map((a) => <option key={a.id} value={a.code}>{a.code} · {a.name}</option>)}</select></label>
          <label className="text-sm sm:col-span-2">Credit<select className="field mt-1" value={cr} onChange={(e) => setCr(e.target.value)}><option value="">Choose…</option>{accounts.map((a) => <option key={a.id} value={a.code}>{a.code} · {a.name}</option>)}</select></label>
          <label className="text-sm sm:col-span-1">Amount (₹)<input className="field mt-1" inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value)} /></label>
          <label className="text-sm sm:col-span-5">Narration<input className="field mt-1" value={memo} onChange={(e) => setMemo(e.target.value)} /></label>
          <div className="flex items-end sm:col-span-1"><button disabled={pending || !dr || !cr || !amt} onClick={() => run(() => postSimpleJournal(date, dr, cr, Number(amt), memo))} className="min-h-10 w-full rounded-xl bg-navy-800 px-4 text-sm font-semibold text-white disabled:opacity-50">Post</button></div>
        </section>
      )}

      <section className="card overflow-x-auto"><table className="w-full text-sm"><thead className="bg-slate-50 text-left text-xs uppercase text-slate-500"><tr><th className="p-3">No.</th><th>Date</th><th>Reference</th><th>Narration</th><th className="text-right">Amount</th><th className="p-3" /></tr></thead>
        <tbody>{journals.length === 0 && <tr><td colSpan={6} className="p-6 text-center text-slate-500">No journals yet.</td></tr>}
          {journals.map((j) => (<tr key={j.id} className="border-t"><td className="p-3 font-mono">{j.journal_no}</td><td>{j.journal_date}</td><td>{j.reference}{j.reverses_id ? " (reversal)" : ""}</td><td>{j.memo}</td><td className="text-right">{inr(total(j.id))}</td>
            <td className="p-3 text-right">{!j.reverses_id && !reversed.has(j.id) && <button disabled={pending} onClick={() => { const r = window.prompt("Reason for reversing this entry?"); if (r) run(() => reverseJournal(j.id, r)); }} className="text-xs text-rose-700 underline">Reverse</button>}</td></tr>))}</tbody></table></section>

      <div className="grid gap-5 md:grid-cols-2">
        <section className="card p-4"><h2 className="mb-2 font-semibold text-navy-900">Trial balance (loaded entries)</h2>
          <table className="w-full text-sm"><tbody>{tb.map(({ a, d, c }) => <tr key={a.id} className="border-t"><td className="py-1.5">{a.code} {a.name}</td><td className="text-right">{inr(d)}</td><td className="text-right">{inr(c)}</td></tr>)}
            {tb.length > 0 && <tr className="border-t-2 font-semibold"><td className="py-1.5">Total</td><td className="text-right">{inr(tb.reduce((s, r) => s + r.d, 0))}</td><td className="text-right">{inr(tb.reduce((s, r) => s + r.c, 0))}</td></tr>}</tbody></table></section>
        <section className="card space-y-3 p-4"><h2 className="font-semibold text-navy-900">Period lock</h2>
          <div className="flex flex-wrap items-end gap-2"><label className="text-sm">From<input type="date" className="field mt-1" value={ps} onChange={(e) => setPs(e.target.value)} /></label><label className="text-sm">To<input type="date" className="field mt-1" value={pe} onChange={(e) => setPe(e.target.value)} /></label>
            <button disabled={pending || !ps || !pe} onClick={() => { if (window.confirm("Close this period? No new entries can be posted into it.")) run(() => closePeriod(ps, pe)); }} className="min-h-10 rounded-xl border border-slate-200 px-4 text-sm font-semibold hover:bg-slate-50 disabled:opacity-50">Close period</button></div>
          <ul className="text-sm text-slate-600">{periods.map((p) => <li key={p.id}>{p.period_start} → {p.period_end} · <b>{p.status}</b></li>)}</ul></section>
      </div>
    </div>
  );
}
