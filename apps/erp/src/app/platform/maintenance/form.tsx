"use client";
import { useState, useTransition } from "react";
import { setMaintenanceMode } from "../actions";

export function MaintenanceForm({ enabled, message, updatedAt }: { enabled: boolean; message: string; updatedAt: string | null }) {
  const [on, setOn] = useState(enabled);
  const [text, setText] = useState(message);
  const [msg, setMsg] = useState<{ error?: string; ok?: string }>({});
  const [pending, start] = useTransition();

  function save(e: React.FormEvent) {
    e.preventDefault();
    setMsg({});
    start(async () => setMsg(await setMaintenanceMode({ enabled: on, message: text })));
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-navy-900">Maintenance Mode</h1>
      <form onSubmit={save} className="card p-6 space-y-4">
        <label className="flex items-center gap-3">
          <input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} className="w-5 h-5" />
          <span className="font-medium">Enable Maintenance Mode</span>
        </label>
        <p className="text-sm text-slate-500">When enabled, all non-admin users will see the maintenance message.</p>
        <div>
          <label className="block text-sm font-medium mb-1">Maintenance Message</label>
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} className="field w-full" />
        </div>
        <div className="flex items-center gap-3">
          <button disabled={pending} className="btn btn-primary">{pending ? "Saving…" : "Save Settings"}</button>
          {updatedAt && <span className="text-xs text-slate-500">Last saved {new Date(updatedAt).toLocaleString()}</span>}
        </div>
        {msg.error && <p className="text-xs text-rose-400">{msg.error}</p>}
        {msg.ok && <p className="text-xs text-emerald-400">{msg.ok}</p>}
      </form>
    </div>
  );
}
