"use client";
import { useState, useTransition } from "react";
import { saveEntitlementOverride, clearEntitlementOverride, requestOffboarding, cancelOffboarding, purgeCompany } from "../../actions";

const box = "rounded-xl border border-slate-800 bg-slate-900/50 p-4";
const inp = "w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-sm";
const btn = "rounded bg-gold-500 px-3 py-1.5 text-sm font-medium text-slate-900 disabled:opacity-50";
const FEATURES = ["reports", "multi_branch", "api_access", "ai_ocr", "drive_backup"]; // toggles offered; any other feature key still works via the plan

export function LimitsEditor({ orgId, override, planLimits, canEdit }: { orgId: string; override: any; planLimits: Record<string, number | null>; canEdit: boolean }) {
  const ol = override?.limits ?? {};
  const keys = ["branches", "employees", "customers", "storage_mb"];
  const init = (k: string) => (k in ol ? (ol[k] === null ? "unlimited" : String(ol[k])) : "");
  const [vals, setVals] = useState<Record<string, string>>(Object.fromEntries(keys.map((k) => [k, init(k)])));
  const [feat, setFeat] = useState<Record<string, boolean | undefined>>({ ...(override?.features ?? {}) });
  const [note, setNote] = useState(override?.note ?? "");
  const [exp, setExp] = useState(override?.expires_at ? String(override.expires_at).slice(0, 10) : "");
  const [msg, setMsg] = useState(""); const [p, start] = useTransition();
  const save = () => start(async () => {
    const limits: Record<string, number | null> = {};
    for (const k of keys) { const v = vals[k].trim().toLowerCase(); if (v === "") continue; if (v === "unlimited") limits[k] = null; else if (/^\d+$/.test(v)) limits[k] = Number(v); else { setMsg(`${k}: enter a whole number, "unlimited", or leave blank`); return; } }
    const features: Record<string, boolean> = {}; for (const [k, v] of Object.entries(feat)) if (v !== undefined) features[k] = v;
    const r = await saveEntitlementOverride(orgId, { limits, features, note, expires_at: exp ? new Date(exp + "T23:59:59").toISOString() : null });
    setMsg(r.error ?? r.ok ?? "");
  });
  return (
    <div className={box}>
      <p className="mb-1 text-sm font-semibold">Limit overrides {override && <span className="ml-1 rounded bg-amber-500/20 px-1.5 text-xs text-amber-300">active</span>}</p>
      <p className="mb-3 text-xs text-slate-500">Blank = use the plan. Type a number or “unlimited”. Overrides never lift a suspension or expiry.</p>
      <div className="grid grid-cols-2 gap-2">
        {keys.map((k) => (
          <label key={k} className="text-xs text-slate-400">{k.replace("_", " ")} <span className="text-slate-600">(plan: {k === "storage_mb" ? "—" : planLimits[k] ?? "unlimited"})</span>
            <input disabled={!canEdit} className={inp} value={vals[k]} onChange={(e) => setVals({ ...vals, [k]: e.target.value })} placeholder="plan default" />
          </label>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-3 text-xs text-slate-300">
        {FEATURES.map((f) => (
          <label key={f} className="flex items-center gap-1">
            <select disabled={!canEdit} className="rounded border border-slate-700 bg-slate-950 px-1 py-0.5" value={feat[f] === undefined ? "" : feat[f] ? "on" : "off"} onChange={(e) => setFeat({ ...feat, [f]: e.target.value === "" ? undefined : e.target.value === "on" })}>
              <option value="">plan</option><option value="on">on</option><option value="off">off</option>
            </select>{f}
          </label>
        ))}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <input disabled={!canEdit} className={inp} placeholder="Why? (required, audited)" value={note} onChange={(e) => setNote(e.target.value)} />
        <input disabled={!canEdit} type="date" className={inp} value={exp} onChange={(e) => setExp(e.target.value)} title="Expires (optional)" />
      </div>
      {canEdit && (
        <div className="mt-3 flex items-center gap-2">
          <button className={btn} disabled={p} onClick={save}>Save override</button>
          {override && <button className="rounded bg-slate-800 px-3 py-1.5 text-sm" disabled={p} onClick={() => start(async () => { const r = await clearEntitlementOverride(orgId); setMsg(r.error ?? r.ok ?? ""); })}>Remove</button>}
          <span className="text-xs text-slate-400">{msg}</span>
        </div>
      )}
    </div>
  );
}

export function OffboardingPanel({ orgId, orgName, ob, canEdit }: { orgId: string; orgName: string; ob: any; canEdit: boolean }) {
  const [reason, setReason] = useState(""); const [days, setDays] = useState("30"); const [confirm, setConfirm] = useState("");
  const [msg, setMsg] = useState(""); const [p, start] = useTransition();
  const run = (f: () => Promise<{ error?: string; ok?: string }>) => start(async () => { const r = await f(); setMsg(r.error ?? r.ok ?? ""); });
  const pending = ob?.status === "requested";
  const due = pending && new Date(ob.delete_after) <= new Date();
  return (
    <div className={`${box} border-rose-900/50`}>
      <p className="mb-1 text-sm font-semibold text-rose-300">Offboarding & deletion</p>
      {!canEdit && <p className="text-xs text-slate-500">Super admins only.</p>}
      {canEdit && !pending && (
        <div className="space-y-2">
          <p className="text-xs text-slate-500">Suspends the company immediately. Deletion is possible only after the grace period and after a data export has been downloaded.</p>
          <input className={inp} placeholder="Reason (required)" value={reason} onChange={(e) => setReason(e.target.value)} />
          <div className="flex items-center gap-2 text-xs text-slate-400">Grace days <input className={`${inp} w-20`} value={days} onChange={(e) => setDays(e.target.value)} />
            <button className="rounded bg-rose-600 px-3 py-1.5 text-sm text-white disabled:opacity-50" disabled={p || !reason.trim()} onClick={() => run(() => requestOffboarding(orgId, reason, Number(days)))}>Start offboarding</button></div>
        </div>
      )}
      {pending && (
        <div className="space-y-2 text-sm">
          <p className="text-slate-300">Requested {new Date(ob.requested_at).toLocaleDateString("en-IN")} — “{ob.reason}”. Deletable from <b>{new Date(ob.delete_after).toLocaleDateString("en-IN")}</b>.</p>
          <p className="text-xs">Data export: {ob.export_confirmed_at ? <span className="text-emerald-400">downloaded {new Date(ob.export_confirmed_at).toLocaleString("en-IN")}</span> : <span className="text-amber-400">not yet generated</span>}</p>
          {canEdit && (
            <div className="flex flex-wrap items-center gap-2">
              <a className="rounded bg-slate-800 px-3 py-1.5 text-sm" href={`/platform/companies/${orgId}/export`}>Download full export</a>
              <button className="rounded bg-slate-800 px-3 py-1.5 text-sm" disabled={p} onClick={() => run(() => cancelOffboarding(orgId))}>Cancel offboarding</button>
            </div>
          )}
          {canEdit && due && ob.export_confirmed_at && (
            <div className="space-y-2 rounded border border-rose-900 p-2">
              <p className="text-xs text-rose-300">Permanent. Deletes every record and all login accounts of this company. Retain the export for your statutory record-keeping (e.g. GST invoices) before continuing.</p>
              <input className={inp} placeholder={`Type “${orgName}” to confirm`} value={confirm} onChange={(e) => setConfirm(e.target.value)} />
              <button className="rounded bg-rose-600 px-3 py-1.5 text-sm text-white disabled:opacity-50" disabled={p || confirm !== orgName} onClick={() => run(() => purgeCompany(orgId, confirm))}>Delete company permanently</button>
            </div>
          )}
        </div>
      )}
      {ob?.status === "cancelled" && !pending && <p className="mt-2 text-xs text-slate-500">Last offboarding was cancelled {new Date(ob.cancelled_at).toLocaleDateString("en-IN")}.</p>}
      {msg && <p className="mt-2 text-xs text-slate-300">{msg}</p>}
    </div>
  );
}
