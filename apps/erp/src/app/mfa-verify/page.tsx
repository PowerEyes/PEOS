"use client";
import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";

export default function MfaVerifyPage() {
  const sb = supabaseBrowser();
  const [factorId, setFactorId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      const { data, error } = await sb.auth.mfa.listFactors();
      if (error) { setErr(error.message); return; }
      const f = data?.totp?.[0];
      if (!f) { window.location.href = "/"; return; }
      setFactorId(f.id);
    })();
  }, []);

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    if (!factorId) return;
    setBusy(true); setErr(null);
    const { error } = await sb.auth.mfa.challengeAndVerify({ factorId, code: code.trim() });
    setBusy(false);
    if (error) { setErr("That code didn't work. Check the time on your phone and try the newest code."); return; }
    const n = new URLSearchParams(window.location.search).get("next");
    window.location.href = n && /^\/[A-Za-z0-9\/_-]*$/.test(n) ? n : "/";
  }
  async function signOut() { await sb.auth.signOut(); window.location.href = "/login"; }

  return (
    <main className="grid min-h-screen place-items-center bg-slate-50 p-4">
      <form onSubmit={verify} className="w-full max-w-sm space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-xl font-bold text-navy-900">Two-step verification</h1>
        <p className="text-sm text-slate-600">Enter the 6-digit code from your authenticator app.</p>
        <input autoFocus inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} aria-label="6-digit code"
          className="h-12 w-full rounded-xl border border-slate-200 px-3 text-center text-2xl tracking-[0.4em] outline-none focus:border-navy-700 focus:ring-2 focus:ring-navy-700/15" />
        {err && <p role="alert" className="text-sm text-rose-600">{err}</p>}
        <button disabled={busy || code.length !== 6 || !factorId} className="min-h-11 w-full rounded-xl bg-navy-800 px-4 text-sm font-semibold text-white hover:bg-navy-700 disabled:opacity-50">{busy ? "Checking…" : "Verify"}</button>
        <button type="button" onClick={signOut} className="w-full text-sm text-slate-500 underline">Sign out</button>
      </form>
    </main>
  );
}
