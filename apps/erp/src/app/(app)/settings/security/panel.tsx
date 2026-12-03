"use client";
import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";

type Factor = { id: string; friendly_name?: string | null; status: string };

export function SecurityPanel({ email }: { email: string }) {
  const sb = supabaseBrowser();
  const [factors, setFactors] = useState<Factor[]>([]);
  const [aal, setAal] = useState<string>("aal1");
  const [enroll, setEnroll] = useState<{ id: string; qr: string; secret: string } | null>(null);
  const [code, setCode] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [pw, setPw] = useState("");

  const say = (ok: boolean, text: string) => setMsg({ ok, text });
  async function load() {
    const { data } = await sb.auth.mfa.listFactors();
    setFactors(((data?.all ?? []) as Factor[]).filter((f) => (f as any).factor_type === "totp" || true));
    const a = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
    setAal(a.data?.currentLevel ?? "aal1");
  }
  useEffect(() => { load(); }, []);
  const verified = factors.find((f) => f.status === "verified");

  async function start() {
    setBusy(true); setMsg(null);
    // clear any abandoned, unverified enrolment first
    for (const f of factors.filter((x) => x.status !== "verified")) await sb.auth.mfa.unenroll({ factorId: f.id });
    const { data, error } = await sb.auth.mfa.enroll({ factorType: "totp", friendlyName: `PowerOS ${new Date().toISOString().slice(0, 10)}` });
    setBusy(false);
    if (error || !data) return say(false, error?.message ?? "Could not start setup.");
    setEnroll({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
  }
  async function confirm(e: React.FormEvent) {
    e.preventDefault(); if (!enroll) return;
    setBusy(true);
    const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: enroll.id, code: code.trim() });
    setBusy(false);
    if (error) return say(false, "That code didn't match. Try the newest code.");
    setEnroll(null); setCode(""); say(true, "Two-step verification is on. You'll be asked for a code each time you sign in."); load();
  }
  async function disable() {
    if (!verified) return;
    if (aal !== "aal2") return say(false, "Sign in with your code first, then turn it off.");
    if (!window.confirm("Turn off two-step verification?")) return;
    const { error } = await sb.auth.mfa.unenroll({ factorId: verified.id });
    if (error) return say(false, error.message); say(true, "Two-step verification is off."); load();
  }
  async function signOutScope(scope: "others" | "global") {
    if (!window.confirm(scope === "global" ? "Sign out of every device, including this one?" : "Sign out of all other devices?")) return;
    const { error } = await sb.auth.signOut({ scope });
    if (error) return say(false, error.message);
    if (scope === "global") { window.location.href = "/login"; return; }
    say(true, "Other devices have been signed out.");
  }
  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    if (pw.length < 10) return say(false, "Use at least 10 characters.");
    const { error } = await sb.auth.updateUser({ password: pw });
    if (error) return say(false, error.message); setPw(""); say(true, "Password changed.");
  }

  const btn = "min-h-10 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50";
  return (
    <div className="space-y-5">
      {msg && <p role="status" className={`rounded-xl border p-3 text-sm ${msg.ok ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-rose-200 bg-rose-50 text-rose-800"}`}>{msg.text}</p>}

      <section className="card space-y-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h2 className="font-semibold text-navy-900">Two-step verification</h2>
            <p className="text-sm text-slate-500">{verified ? "On — an authenticator code is required at sign-in." : "Off — owners and admins should turn this on."}</p></div>
          {verified ? <button className={btn} onClick={disable}>Turn off</button> : !enroll && <button className="min-h-10 rounded-xl bg-navy-800 px-4 text-sm font-semibold text-white hover:bg-navy-700" onClick={start} disabled={busy}>Set up</button>}
        </div>
        {enroll && (
          <form onSubmit={confirm} className="space-y-3 rounded-xl bg-slate-50 p-4">
            <p className="text-sm text-slate-700">Scan this QR code with Google Authenticator, Microsoft Authenticator or Authy, then enter the 6-digit code.</p>
            <img src={enroll.qr} alt="Authenticator QR code" className="h-40 w-40 rounded-lg border bg-white p-2" />
            <p className="break-all text-xs text-slate-500">Can't scan? Enter this key: <span className="font-mono">{enroll.secret}</span></p>
            <div className="flex gap-2">
              <input inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} aria-label="6-digit code" className="field w-40 text-center tracking-widest" />
              <button disabled={busy || code.length !== 6} className="min-h-10 rounded-xl bg-navy-800 px-4 text-sm font-semibold text-white disabled:opacity-50">Verify & turn on</button>
            </div>
          </form>
        )}
      </section>

      <section className="card space-y-3 p-5">
        <h2 className="font-semibold text-navy-900">Devices & sessions</h2>
        <p className="text-sm text-slate-500">Signed in as {email}. If a phone or computer is lost, sign out everywhere and change your password.</p>
        <div className="flex flex-wrap gap-2"><button className={btn} onClick={() => signOutScope("others")}>Sign out other devices</button><button className={btn} onClick={() => signOutScope("global")}>Sign out everywhere</button></div>
      </section>

      <form onSubmit={changePassword} className="card space-y-3 p-5">
        <h2 className="font-semibold text-navy-900">Change password</h2>
        <input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="New password (10+ characters)" className="field max-w-sm" />
        <div><button className={btn} disabled={!pw}>Update password</button></div>
      </form>
    </div>
  );
}
