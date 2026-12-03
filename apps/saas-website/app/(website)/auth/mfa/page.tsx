"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

function safeNext(value: string) {
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return "";
  return value;
}

export default function MfaPage() {
  const router = useRouter();
  const [next, setNext] = useState("");
  const [factorId, setFactorId] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<{ total: number; remaining: number } | null>(null);
  const [code, setCode] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setNext(safeNext(params.get("next") || ""));
    fetch("/api/auth/mfa/factors")
      .then((res) => res.json())
      .then((data) => {
        const verified = (data.factors || []).find((f: any) => f.status === "verified");
        if (verified) setFactorId(verified.id);
        if (data.recoveryCodes) setRecoveryCodes(data.recoveryCodes);
      })
      .catch(() => undefined);
  }, []);

  function finish() {
    router.push(next || "/dashboard");
    router.refresh();
  }

  async function verifyTotp(e: React.FormEvent) {
    e.preventDefault();
    if (!factorId || !/^\d{6}$/.test(code)) return;
    setLoading(true);
    setError("");
    try {
      const challengeRes = await fetch("/api/auth/mfa/challenge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ factorId }),
      });
      const challenge = await challengeRes.json();
      if (!challengeRes.ok) throw new Error(challenge.error || "Could not start verification");

      const verifyRes = await fetch("/api/auth/mfa/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ factorId, challengeId: challenge.challengeId, code }),
      });
      const result = await verifyRes.json();
      if (!verifyRes.ok) throw new Error(result.error || "Invalid code");
      finish();
    } catch (err: any) {
      setError(err.message || "Verification failed");
    } finally {
      setLoading(false);
    }
  }

  async function verifyRecovery(e: React.FormEvent) {
    e.preventDefault();
    if (!recoveryCode.trim()) return;
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/auth/mfa/recovery/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: recoveryCode }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not verify recovery code");
      finish();
    } catch (err: any) {
      setError(err.message || "Verification failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-4 py-12">
      <div className="w-full max-w-md space-y-5">
        <div className="text-center">
          <h1 className="text-2xl font-bold text-navy-900">Two-factor verification</h1>
          <p className="mt-2 text-sm text-slate-600">
            Enter a code from your authenticator app to finish signing in.
          </p>
        </div>

        {error && <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}

        <form onSubmit={verifyTotp} className="space-y-4 rounded-2xl bg-white p-6 shadow-card">
          <input
            inputMode="numeric"
            pattern="[0-9]{6}"
            maxLength={6}
            autoFocus
            placeholder="6-digit code"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            className="field"
          />
          <button type="submit" disabled={loading || !factorId} className="btn w-full">
            {loading ? "Verifying..." : "Verify and continue"}
          </button>
          {!factorId && (
            <p className="text-xs text-slate-500">
              No authenticator factor was found. <Link href="/auth/login" className="underline">Sign in again</Link>.
            </p>
          )}
        </form>

        {recoveryCodes && recoveryCodes.remaining > 0 && (
          <form onSubmit={verifyRecovery} className="space-y-4 rounded-2xl bg-white p-6 shadow-card">
            <h2 className="text-sm font-semibold text-navy-900">Lost your authenticator?</h2>
            <p className="text-xs text-slate-600">
              Use an unused recovery code. {recoveryCodes.remaining} of {recoveryCodes.total} remain.
            </p>
            <input
              placeholder="Recovery code"
              value={recoveryCode}
              onChange={(e) => setRecoveryCode(e.target.value)}
              className="field"
            />
            <button type="submit" disabled={loading} className="w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm">
              Use recovery code
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
