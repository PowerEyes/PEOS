"use client";
import { useState, useTransition } from "react";
import { OCR_PROVIDERS, type OcrProvider } from "@poweros/business-rules";
import { saveOcrConfig, removeOcrConfig } from "./actions";
export function OcrForm({ connected, label }: { connected: boolean; label: string }) {
  const [provider, setProvider] = useState<OcrProvider>("gemini"); const [key, setKey] = useState(""); const [model, setModel] = useState("");
  const [msg, setMsg] = useState<{ ok?: string; error?: string } | null>(null); const [pending, start] = useTransition();
  const p = OCR_PROVIDERS[provider];
  return (<div className="space-y-4">
    <section className="rounded-xl border bg-white p-4 text-sm">
      <div className="flex justify-between"><span className="text-slate-500">Status</span><span className={connected ? "text-emerald-700" : "text-slate-600"}>{connected ? `Active · ${label}` : "Not set up"}</span></div>
    </section>
    <section className="space-y-3 rounded-xl border bg-white p-4 text-sm">
      <label className="block"><span className="mb-1 block text-slate-500">Provider</span>
        <select value={provider} onChange={(e) => { setProvider(e.target.value as OcrProvider); setModel(""); }} className="w-full rounded-lg border px-3 py-2">
          {(Object.keys(OCR_PROVIDERS) as OcrProvider[]).map((k) => <option key={k} value={k}>{OCR_PROVIDERS[k].label}</option>)}</select></label>
      <p className="text-xs text-slate-500">{p.note} Get a free key: <a href={p.keyUrl} target="_blank" rel="noreferrer" className="text-brand-700 underline">{p.keyUrl.replace("https://", "")}</a></p>
      <label className="block"><span className="mb-1 block text-slate-500">API key {connected && "(leave blank to keep the current key)"}</span>
        <input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder={connected ? "••••••••••••" : "Paste your key"} className="w-full rounded-lg border px-3 py-2" /></label>
      <label className="block"><span className="mb-1 block text-slate-500">Model (optional)</span>
        <input value={model} onChange={(e) => setModel(e.target.value)} placeholder={p.defaultModel} className="w-full rounded-lg border px-3 py-2" /></label>
      {msg?.error && <p className="rounded-lg bg-red-50 px-3 py-2 text-red-700">{msg.error}</p>}
      {msg?.ok && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-emerald-700">{msg.ok}</p>}
      <div className="flex gap-2">
        <button disabled={pending || (!key && !connected)} onClick={() => start(async () => setMsg(await saveOcrConfig({ provider, apiKey: key, model })))} className="rounded-lg bg-brand-600 px-4 py-2 text-white disabled:opacity-50">{pending ? "Checking…" : "Test & save"}</button>
        {connected && <button disabled={pending} onClick={() => confirm("Turn off prescription scanning?") && start(async () => { setMsg(await removeOcrConfig()); setKey(""); })} className="rounded-lg border px-4 py-2 text-red-700 disabled:opacity-50">Remove key</button>}
      </div>
    </section>
    <p className="text-xs text-slate-500">Free tiers have daily limits; when a limit is reached customers see a polite “try again” message and can enter values manually. Customers must always confirm the values before ordering.</p>
  </div>);
}
