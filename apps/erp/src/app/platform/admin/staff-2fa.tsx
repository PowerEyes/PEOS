"use client";
import { useState, useTransition } from "react";
import { resetStaffTwoFactor } from "../actions";
export function StaffTwoFactor({ rows, canManage }: { rows: { user_id: string; email: string; enrolled: boolean }[]; canManage: boolean }) {
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="rounded-xl border border-slate-800 p-4">
      <p className="mb-2 text-sm font-semibold">Two-step verification</p>
      {msg && <p role="status" className="mb-2 text-xs text-amber-300">{msg}</p>}
      <ul className="divide-y divide-slate-800 text-sm">
        {rows.map((r) => (
          <li key={r.user_id} className="flex items-center justify-between gap-2 py-2">
            <span>{r.email}</span>
            <span className="flex items-center gap-2"><span className={r.enrolled ? "text-emerald-400" : "text-rose-400"}>{r.enrolled ? "On" : "Not set up"}</span>
              {canManage && r.enrolled && <button disabled={pending} onClick={() => { if (confirm(`Reset two-step verification for ${r.email}?`)) start(async () => { const x = await resetStaffTwoFactor(r.user_id); setMsg(x.error ?? x.ok ?? null); }); }} className="rounded-lg border border-slate-700 px-2 py-1 text-xs">Reset</button>}</span>
          </li>))}
      </ul>
    </div>
  );
}
