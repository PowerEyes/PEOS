"use client";
import { useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";

/** Platform staff must enrol an authenticator before they can open /platform. */
export default function PlatformTwoFactorPage() {
  const sb = supabaseBrowser();
  const [factor, setFactor] = useState<{ id: string; qr: string; secret: string } | null>(null);
  const [code, setCode] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function start() {
    setBusy(true); setErr(null);
    // Remove an abandoned, unverified attempt first so enrolment can be retried.
    const { data: list } = await sb.auth.mfa.listFactors();
    for (const f of (list?.all ?? []).filter((x) => x.status === "unverified")) await sb.auth.mfa.unenroll({ factorId: f.id });
    const { data, error } = await sb.auth.mfa.enroll({ factorType: "totp" });
    setBusy(false);
    if (error || !data) return setErr(error?.message ?? "Could not start setup.");
    setFactor({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
  }
  async function verify(e: React.FormEvent) {
    e.preventDefault(); if (!factor) return;
    setBusy(true); setErr(null);
    const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: factor.id, code: code.trim() });
    setBusy(false);
    if (error) return setErr("That code didn't work. Check your phone's clock and use the newest code.");
    window.location.href = "/platform";
  }
  return (
    <main className="mx-auto mt-16 max-w-md space-y-4 rounded-2xl border bg-white p-6 shadow-card">
      <h1 className="text-xl font-bold text-navy-900">Set up two-step verification</h1>
      <p className="text-sm text-slate-600">Platform access requires an authenticator app (Google Authenticator, Authy, 1Password…). Set it up once; you will enter a code each time you sign in.</p>
      {err && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{err}</p>}
      {!factor ? <button disabled={busy} onClick={start} className="min-h-11 rounded-xl bg-navy-800 px-5 text-sm font-semibold text-white disabled:opacity-50">Start setup</button> : (
        <form onSubmit={verify} className="space-y-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={factor.qr} alt="Scan this QR code with your authenticator app" className="mx-auto h-44 w-44" />
          <p className="text-center text-xs text-slate-500">Or type this key: <span className="font-mono">{factor.secret}</span></p>
          <input aria-label="6-digit code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="123456" className="field w-full text-center text-lg tracking-widest" value={code} onChange={(e) => setCode(e.target.value)} />
          <button disabled={busy || code.length < 6} className="min-h-11 w-full rounded-xl bg-gold-600 text-sm font-semibold text-white disabled:opacity-50">Verify and continue</button>
        </form>)}
    </main>
  );
}
