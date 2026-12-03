"use client";
import { useState, useTransition } from "react";
import { revokePlatformAuthSession } from "../actions";

type Session = {
  id: string;
  user_id: string;
  email: string;
  platform_role: string;
  created_at: string;
  updated_at?: string;
  not_after: string;
  user_agent?: string | null;
  ip?: string | null;
  aal?: string | null;
  tag?: string | null;
};

function ago(value: string) {
  const ms = Date.now() - new Date(value).getTime();
  if (!Number.isFinite(ms)) return "—";
  const mins = Math.round(ms / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

export function SessionInventory({ sessions, currentSessionId }: { sessions: Session[]; currentSessionId: string | null }) {
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<{ error?: string; ok?: string }>({});

  const revoke = (id: string) => {
    setMessage({});
    start(async () => setMessage(await revokePlatformAuthSession(id)));
  };

  return (
    <div className="card p-5">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 className="font-semibold text-navy-900">Active platform sessions</h3>
        <span className="text-xs text-slate-500">{sessions.length} session{sessions.length === 1 ? "" : "s"}</span>
      </div>
      {message.error && <p className="mb-3 text-xs text-rose-400">{message.error}</p>}
      {message.ok && <p className="mb-3 text-xs text-emerald-400">{message.ok}</p>}
      {sessions.length === 0 && <p className="text-sm text-slate-500">No active platform sessions recorded.</p>}
      {sessions.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-sm">
            <thead className="text-left text-xs uppercase text-slate-500">
              <tr>
                <th className="py-1">Staff</th><th>Signed in</th><th>Expires</th>
                <th>IP</th><th>Device</th><th>Assurance</th><th></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {sessions.map((s) => {
                const current = s.id === currentSessionId;
                return (
                  <tr key={s.id} className="align-top">
                    <td className="py-2">
                      <p>{s.email || s.user_id}</p>
                      <p className="text-[11px] text-slate-500">{s.platform_role.replace("_", " ")}</p>
                    </td>
                    <td className="text-xs text-slate-300">{ago(s.created_at)}</td>
                    <td className="text-xs text-slate-300">{new Date(s.not_after).toLocaleString()}</td>
                    <td className="text-xs text-slate-300">{s.ip || "—"}</td>
                    <td className="max-w-[260px] truncate text-xs text-slate-400" title={s.user_agent || ""}>{s.user_agent || "—"}</td>
                    <td className="text-xs uppercase text-slate-300">{s.aal || "—"}</td>
                    <td>
                      {current ? (
                        <span className="text-xs text-emerald-400">This session</span>
                      ) : (
                        <button className="text-xs text-rose-400 hover:underline" disabled={pending} onClick={() => revoke(s.id)}>
                          Revoke
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
