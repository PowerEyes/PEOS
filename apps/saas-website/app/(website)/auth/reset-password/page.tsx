"use client";
import { useEffect, useState } from "react";
import Link from "next/link";

export default function ResetPasswordPage() {
  const [cred, setCred] = useState<{ access_token?: string; token_hash?: string } | null>(null);
  const [pw, setPw] = useState(""); const [pw2, setPw2] = useState("");
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const [error, setError] = useState("");
  useEffect(() => {
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const q = new URLSearchParams(window.location.search);
    const access_token = hash.get("access_token") || undefined, token_hash = q.get("token_hash") || undefined;
    if (access_token || token_hash) setCred({ access_token, token_hash });
    history.replaceState(null, "", window.location.pathname);   // keep the token out of history
  }, []);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError("");
    if (pw.length < 8) return setError("Use at least 8 characters.");
    if (pw !== pw2) return setError("The two passwords do not match.");
    setState("busy");
    const res = await fetch("/api/auth/reset-password", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...cred, password: pw }) });
    if (res.ok) return setState("done");
    const d = await res.json().catch(() => ({})); setError(d.error || "Something went wrong."); setState("idle");
  }
  return (
    <div className="min-h-screen bg-white flex items-center justify-center px-4"><div className="max-w-md w-full">
      <h1 className="text-center text-2xl font-bold text-navy-900 mb-6">Choose a new password</h1>
      <div className="bg-white rounded-xl p-8 shadow-lg">
        {state === "done" ? <p role="status" className="text-sm text-slate-700">Password updated. <Link href="/auth/login" className="font-medium text-navy-900 underline">Sign in</Link></p>
        : !cred ? <p role="alert" className="text-sm text-slate-700">This reset link is missing or has expired. <Link href="/auth/forgot-password" className="font-medium text-navy-900 underline">Request a new one</Link></p> : (
          <form onSubmit={submit} className="space-y-4">
            <label className="block text-sm font-medium text-navy-700">New password<input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} className="mt-1 w-full px-3 py-2 border border-slate-300 rounded-lg" /></label>
            <label className="block text-sm font-medium text-navy-700">Confirm password<input type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} className="mt-1 w-full px-3 py-2 border border-slate-300 rounded-lg" /></label>
            {error && <div role="alert" className="text-red-600 text-sm bg-red-50 px-3 py-2 rounded-lg">{error}</div>}
            <button disabled={state === "busy"} className="w-full py-3 bg-navy-900 text-white font-semibold rounded-lg disabled:opacity-50">{state === "busy" ? "Saving…" : "Update password"}</button>
          </form>)}
      </div></div></div>
  );
}
