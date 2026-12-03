"use client";
import { useState, useTransition } from "react";
import { replayWebhook } from "../actions";
export function ReplayButton({ eventId }: { eventId: string }) {
  const [p, start] = useTransition(); const [msg, setMsg] = useState("");
  return (
    <span className="text-xs">
      <button disabled={p} onClick={() => start(async () => { const r = await replayWebhook(eventId); setMsg(r.error ?? r.ok ?? ""); })} className="rounded bg-slate-800 px-2 py-1 hover:bg-slate-700 disabled:opacity-50">{p ? "…" : "Replay"}</button>
      {msg && <span className="ml-2 text-slate-400">{msg}</span>}
    </span>
  );
}
