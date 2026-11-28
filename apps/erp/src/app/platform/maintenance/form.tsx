"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setMaintenanceMode } from "../actions";

export function MaintenanceForm({
  enabled,
  message,
  updatedAt,
  persistedKeys = [true, true],
}: {
  enabled: boolean;
  message: string;
  updatedAt: string | null;
  persistedKeys?: [boolean, boolean];
}) {
  const router = useRouter();
  const [on, setOn] = useState(enabled);
  const [text, setText] = useState(message);
  const [msg, setMsg] = useState<{ error?: string; ok?: string }>({});
  const [pending, start] = useTransition();

  function save(e: React.FormEvent) {
    e.preventDefault();
    setMsg({});
    start(async () => {
      const result = await setMaintenanceMode({ enabled: on, message: text });
      setMsg(result);
      if (!result.error) router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-navy-900">Maintenance Mode</h1>
      <form onSubmit={save} className="card p-6 space-y-4">
        <label className="flex items-center gap-3">
          <input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} className="w-5 h-5" />
          <span className="font-medium">Enable Maintenance Mode</span>
        </label>
        <p className="text-sm text-slate-500">
          Saved in <code>platform_settings</code> as <code>maintenance_enabled</code> and{" "}
          <code>maintenance_message</code>. Each change is written to the platform audit log.
        </p>
        <div>
          <label className="block text-sm font-medium mb-1">Maintenance Message</label>
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} className="field w-full" />
        </div>
        <div className="flex items-center gap-3">
          <button disabled={pending} className="btn btn-primary">{pending ? "Saving…" : "Save Settings"}</button>
          {updatedAt && <span className="text-xs text-slate-500">Last saved {new Date(updatedAt).toLocaleString()}</span>}
        </div>
        {!persistedKeys.every(Boolean) && (
          <p className="text-xs text-amber-700">
            Some maintenance keys have not been written yet — saving will create them.
          </p>
        )}
        {msg.error && <p className="text-xs text-rose-400">{msg.error}</p>}
        {msg.ok && <p className="text-xs text-emerald-400">{msg.ok}</p>}
      </form>
    </div>
  );
}
