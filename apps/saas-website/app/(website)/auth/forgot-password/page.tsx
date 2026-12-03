"use client";
import { useState } from "react";
import Link from "next/link";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "busy" | "sent">("idle");
  const [error, setError] = useState("");
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError(""); setState("busy");
    const res = await fetch("/api/auth/forgot-password", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email }) });
    if (res.ok) return setState("sent");
    const d = await res.json().catch(() => ({})); setError(d.error || "Something went wrong."); setState("idle");
  }
  return (
    <div className="min-h-screen bg-white flex items-center justify-center px-4"><div className="max-w-md w-full">
      <h1 className="text-center text-2xl font-bold text-navy-900 mb-6">Reset your password</h1>
      <div className="bg-white rounded-xl p-8 shadow-lg">
        {state === "sent" ? <p role="status" className="text-sm text-slate-700">If an account exists for <b>{email}</b>, a reset link is on its way. It expires in about an hour.</p> : (
          <form onSubmit={submit} className="space-y-4">
            <label className="block text-sm font-medium text-navy-700">Email address
              <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1 w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-navy-900 focus:outline-none" /></label>
            {error && <div role="alert" className="text-red-600 text-sm bg-red-50 px-3 py-2 rounded-lg">{error}</div>}
            <button disabled={state === "busy"} className="w-full py-3 bg-navy-900 text-white font-semibold rounded-lg disabled:opacity-50">{state === "busy" ? "Sending…" : "Send reset link"}</button>
          </form>)}
        <p className="mt-6 text-center text-sm"><Link href="/auth/login" className="text-navy-900 font-medium">Back to sign in</Link></p>
      </div></div></div>
  );
}
