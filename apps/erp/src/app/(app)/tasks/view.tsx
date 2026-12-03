"use client";
import { useState, useTransition } from "react";
import { createTask, setTaskStatus } from "./actions";
const badge: Record<string, string> = { open: "bg-sky-50 text-sky-700", blocked: "bg-rose-50 text-rose-700", done: "bg-emerald-50 text-emerald-700" };
export function TasksView({ userId, tasks, people }: { userId: string; tasks: any[]; people: { id: string; full_name: string | null }[] }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const [f, setF] = useState({ title: "", detail: "", assignee: userId, due: "", evidence: false });
  const [note, setNote] = useState<Record<string, string>>({});
  const [mine, setMine] = useState(true);
  const run = (fn: () => Promise<any>, after?: () => void) => start(async () => { const r = await fn(); setMsg(r.ok ? null : r.error); if (r.ok) after?.(); });
  const today = new Date().toISOString().slice(0, 10);
  const shown = tasks.filter((t) => !mine || t.assignee === userId);
  const name = (id: string) => people.find((p) => p.id === id)?.full_name ?? "—";
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div><h1 className="text-2xl font-bold text-navy-900">Daily tasks</h1><p className="text-sm text-slate-500">Blocking a task needs a reason; some tasks need evidence before they can be marked done.</p></div>
      {msg && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{msg}</p>}
      <section className="card space-y-3 p-4">
        <div className="grid gap-2 sm:grid-cols-3">
          <label className="text-sm sm:col-span-2">Task<input className="field mt-1" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></label>
          <label className="text-sm">Due<input type="date" className="field mt-1" value={f.due} onChange={(e) => setF({ ...f, due: e.target.value })} /></label>
          <label className="text-sm">Assign to<select className="field mt-1" value={f.assignee} onChange={(e) => setF({ ...f, assignee: e.target.value })}>{people.map((p) => <option key={p.id} value={p.id}>{p.full_name ?? "Unnamed"}</option>)}</select></label>
          <label className="text-sm sm:col-span-2">Details<input className="field mt-1" value={f.detail} onChange={(e) => setF({ ...f, detail: e.target.value })} /></label>
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.evidence} onChange={(e) => setF({ ...f, evidence: e.target.checked })} /> Require evidence to complete</label>
        <button disabled={pending} onClick={() => run(() => createTask(f), () => setF({ ...f, title: "", detail: "", due: "", evidence: false }))} className="min-h-10 rounded-xl bg-navy-800 px-4 text-sm font-semibold text-white disabled:opacity-50">Add task</button>
      </section>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> Only my tasks</label>
      <div className="space-y-2">
        {shown.length === 0 && <p className="card p-6 text-center text-sm text-slate-500">No tasks.</p>}
        {shown.map((t) => (
          <section key={t.id} className="card space-y-2 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div><p className="font-semibold text-navy-900">{t.title}</p><p className={`text-xs ${t.status !== "done" && t.due_date && t.due_date < today ? "font-semibold text-rose-700" : "text-slate-500"}`}>{name(t.assignee)}{t.due_date ? ` · due ${t.due_date}` : ""}{t.require_evidence ? " · evidence required" : ""}</p></div>
              <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${badge[t.status]}`}>{t.status}</span>
            </div>
            {t.detail && <p className="text-sm text-slate-600">{t.detail}</p>}
            {t.blocked_reason && <p className="text-sm text-rose-700">Blocked: {t.blocked_reason}</p>}
            {t.status !== "done" && (
              <div className="flex flex-wrap items-end gap-2 border-t pt-2">
                <input aria-label="Reason or evidence" placeholder="Reason (to block) or evidence link/note (to complete)" className="field min-w-48 flex-1" value={note[t.id] ?? ""} onChange={(e) => setNote({ ...note, [t.id]: e.target.value })} />
                <button disabled={pending} onClick={() => run(() => setTaskStatus(t.id, "done", note[t.id] ?? ""))} className="min-h-10 rounded-xl bg-gold-600 px-3 text-sm font-semibold text-white disabled:opacity-50">Done</button>
                <button disabled={pending} onClick={() => run(() => setTaskStatus(t.id, "blocked", note[t.id] ?? ""))} className="min-h-10 rounded-xl border px-3 text-sm font-semibold">Block</button>
              </div>)}
          </section>
        ))}
      </div>
    </div>
  );
}
