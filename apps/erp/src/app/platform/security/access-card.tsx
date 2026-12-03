"use client";
import { useState, useTransition } from "react";
import { setIpAllowlist } from "../actions";
import { supabaseBrowser } from "@/lib/supabase/client";

export function AccessCard({ allowlist, myIp, canManage }: { allowlist: string[]; myIp: string; canManage: boolean }) {
  const [text, setText] = useState(allowlist.join("\n"));
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="card space-y-3 p-5">
      <h3 className="font-semibold text-navy-900">Platform access</h3>
      <p className="text-sm text-slate-500">Two-step verification is required for every platform user. Optionally restrict platform access to office/VPN IP addresses (one per line; empty = no restriction). Your current IP: <span className="font-mono">{myIp}</span></p>
      {msg && <p role="status" className={`rounded-lg p-2 text-sm ${msg.ok ? "bg-emerald-50 text-emerald-800" : "bg-rose-50 text-rose-800"}`}>{msg.t}</p>}
      {canManage && <>
        <textarea aria-label="Allowed IPs" rows={3} className="field w-full font-mono text-sm" value={text} onChange={(e) => setText(e.target.value)} />
        <button disabled={pending} onClick={() => start(async () => { const r = await setIpAllowlist(text.split(/[\s,]+/)); setMsg(r.error ? { ok: false, t: r.error } : { ok: true, t: r.ok ?? "Saved." }); })} className="min-h-10 rounded-xl bg-navy-800 px-4 text-sm font-semibold text-white disabled:opacity-50">Save allowlist</button></>}
      <button onClick={async () => { await supabaseBrowser().auth.signOut({ scope: "global" }); window.location.href = "/login"; }} className="min-h-10 rounded-xl border px-4 text-sm font-semibold">Sign out of all my devices</button>
    </div>
  );
}
