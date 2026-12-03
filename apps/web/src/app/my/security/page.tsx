"use client";
import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";

export default function SecurityPage() {
  const sb = supabaseBrowser();
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [pw, setPw] = useState("");
  const [factor, setFactor] = useState<{ id: string; qr: string; secret: string } | null>(null);
  const [code, setCode] = useState("");
  const [verified, setVerified] = useState<string | null>(null);
  const say = (ok: boolean, t: string) => setMsg({ ok, t });
  const load = async () => { const { data } = await sb.auth.mfa.listFactors(); setVerified(data?.totp?.find((f) => f.status === "verified")?.id ?? null); };
  useEffect(() => { load(); }, []);

  async function changePw() {
    if (pw.length < 8) return say(false, "Use at least 8 characters.");
    setBusy(true); const { error } = await sb.auth.updateUser({ password: pw }); setBusy(false);
    error ? say(false, error.message) : (setPw(""), say(true, "Password changed."));
  }
  async function signOut(scope: "others" | "global") {
    setBusy(true); const { error } = await sb.auth.signOut({ scope }); setBusy(false);
    if (error) return say(false, error.message);
    if (scope === "global") { window.location.href = "/login"; return; }
    say(true, "Signed out of all other devices.");
  }
  async function enrol() {
    setBusy(true); const { data, error } = await sb.auth.mfa.enroll({ factorType: "totp" }); setBusy(false);
    if (error || !data) return say(false, error?.message ?? "Could not start setup.");
    setFactor({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
  }
  async function verify() {
    if (!factor) return; setBusy(true);
    const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: factor.id, code: code.trim() }); setBusy(false);
    if (error) return say(false, error.message);
    setFactor(null); setCode(""); say(true, "Two-step verification is on."); load();
  }
  async function disable() {
    if (!verified || !confirm("Turn off two-step verification?")) return;
    const { error } = await sb.auth.mfa.unenroll({ factorId: verified }); error ? say(false, error.message) : (say(true, "Two-step verification is off."), load());
  }
  async function request(kind: "access_export" | "erasure") {
    if (kind === "erasure" && !confirm("Request closure of your account and deletion of your data? Records we must keep by law (such as tax invoices) are retained for the legal period.")) return;
    setBusy(true);
    const { data: { user } } = await sb.auth.getUser();
    const { data: c } = await sb.from("customers").select("id").eq("auth_user_id", user?.id ?? "").limit(1).maybeSingle();
    const { error } = await sb.from("privacy_requests").insert({ kind, customer_id: c?.id ?? null, requested_by: user?.id, details: "Requested from My account" });
    setBusy(false);
    error ? say(false, "Could not log the request. Please contact the store.") : say(true, "Request received. We will respond within 30 days.");
  }
  const btn = "min-h-11 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-navy-900 hover:border-navy-700 disabled:opacity-50";
  return (
    <div className="space-y-5">
      <h1 className="font-display text-2xl font-bold text-navy-900">Account & security</h1>
      {msg && <p role="status" className={`rounded-xl border p-3 text-sm ${msg.ok ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-rose-200 bg-rose-50 text-rose-800"}`}>{msg.t}</p>}
      <section className="space-y-2 rounded-2xl border border-slate-100 bg-white p-5"><h2 className="font-semibold text-navy-900">Password</h2>
        <label className="block text-sm">New password<input type="password" autoComplete="new-password" className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2.5" value={pw} onChange={(e) => setPw(e.target.value)} /></label>
        <button disabled={busy || !pw} onClick={changePw} className={btn}>Change password</button></section>
      <section className="space-y-2 rounded-2xl border border-slate-100 bg-white p-5"><h2 className="font-semibold text-navy-900">Two-step verification</h2>
        <p className="text-sm text-slate-600">Use an authenticator app to protect your prescriptions and orders.</p>
        {verified ? <button onClick={disable} className={btn}>Turn off</button> : factor ? (
          <div className="space-y-2"><img src={factor.qr} alt="Scan with your authenticator app" className="h-40 w-40" /><p className="text-xs text-slate-500">Or enter this key: <span className="font-mono">{factor.secret}</span></p>
            <input aria-label="6-digit code" inputMode="numeric" maxLength={6} placeholder="123456" className="w-32 rounded-xl border border-slate-200 px-3 py-2.5" value={code} onChange={(e) => setCode(e.target.value)} />
            <button disabled={busy || code.length < 6} onClick={verify} className={`${btn} ml-2`}>Verify & turn on</button></div>
        ) : <button disabled={busy} onClick={enrol} className={btn}>Set up</button>}</section>
      <section className="space-y-2 rounded-2xl border border-slate-100 bg-white p-5"><h2 className="font-semibold text-navy-900">Devices</h2>
        <div className="flex flex-wrap gap-2"><button disabled={busy} onClick={() => signOut("others")} className={btn}>Sign out other devices</button><button disabled={busy} onClick={() => signOut("global")} className={btn}>Sign out everywhere</button></div></section>
      <section className="space-y-2 rounded-2xl border border-slate-100 bg-white p-5"><h2 className="font-semibold text-navy-900">Your data</h2>
        <p className="text-sm text-slate-600">Ask for a copy of your data, or close your account. Legally required records are kept for the retention period.</p>
        <div className="flex flex-wrap gap-2"><button disabled={busy} onClick={() => request("access_export")} className={btn}>Request my data</button><button disabled={busy} onClick={() => request("erasure")} className={`${btn} text-rose-700`}>Close my account</button></div></section>
    </div>
  );
}
