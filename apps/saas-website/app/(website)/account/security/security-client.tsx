"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

type Factor = { id: string; friendlyName: string; status: string };
type Enrollment = { factorId: string; secret: string; qrCode: string };

export default function SecurityClient({ email }: { email: string }) {
  const [factors, setFactors] = useState<Factor[]>([]);
  const [enrollment, setEnrollment] = useState<Enrollment | null>(null);
  const [code, setCode] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [currentEmailPassword, setCurrentEmailPassword] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [emailPending, setEmailPending] = useState(false);
  const [emailNotice, setEmailNotice] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<{ total: number; remaining: number } | null>(null);
  const [recoveryCodesPlain, setRecoveryCodesPlain] = useState<string[]>([]);
  const [recoveryMessage, setRecoveryMessage] = useState("");

  const loadFactors = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/mfa/factors");
      const data = await res.json();
      if (res.ok) setFactors(data.factors || []);
    } catch {
      // The page still works; factors simply stay empty.
    }
  }, []);

  const loadRecovery = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/mfa/recovery");
      const data = await res.json();
      if (res.ok) {
        setRecoveryCodes(data.status);
        if (data.message) setRecoveryMessage(data.message);
      }
    } catch {
      // Recovery codes are optional; leave the section in its empty state.
    }
  }, []);

  useEffect(() => {
    loadFactors();
    loadRecovery();
    const params = new URLSearchParams(window.location.search);
    if (params.get("email") === "confirmed") {
      setMessage("Email change confirmed. Sign in with your new address next time.");
    }
  }, [loadFactors, loadRecovery]);

  const verified = factors.find((factor) => factor.status === "verified");

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");
    setMessage("");
    try {
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not change password");
      setMessage(data.message || "Password changed.");
      setCurrentPassword("");
      setNewPassword("");
    } catch (err: any) {
      setError(err.message || "Could not change password");
    } finally {
      setLoading(false);
    }
  }

  async function changeEmail(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");
    setEmailNotice("");
    try {
      const res = await fetch("/api/auth/change-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          current_password: currentEmailPassword,
          new_email: newEmail,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not change email");
      setEmailPending(true);
      setEmailNotice(
        `A confirmation link was sent to ${data.pendingEmail || newEmail}. ` +
          "Follow it, then sign in with the new address.",
      );
      setCurrentEmailPassword("");
      setNewEmail("");
    } catch (err: any) {
      setError(err.message || "Could not change email");
    } finally {
      setLoading(false);
    }
  }

  async function startEnrollment() {
    setLoading(true);
    setError("");
    setMessage("");
    try {
      const res = await fetch("/api/auth/mfa/enroll", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not start 2FA setup");
      setEnrollment({
        factorId: data.factorId,
        secret: data.secret,
        qrCode: data.qrCode,
      });
    } catch (err: any) {
      setError(err.message || "Could not start 2FA setup");
    } finally {
      setLoading(false);
    }
  }

  async function verifyEnrollment(e: React.FormEvent) {
    e.preventDefault();
    if (!enrollment) return;
    setLoading(true);
    setError("");
    setMessage("");
    try {
      const challengeRes = await fetch("/api/auth/mfa/challenge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ factorId: enrollment.factorId }),
      });
      const challenge = await challengeRes.json();
      if (!challengeRes.ok) throw new Error(challenge.error || "Could not create challenge");

      const verifyRes = await fetch("/api/auth/mfa/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          factorId: enrollment.factorId,
          challengeId: challenge.challengeId,
          code,
        }),
      });
      const result = await verifyRes.json();
      if (!verifyRes.ok) throw new Error(result.error || "Could not verify code");
      setEnrollment(null);
      setCode("");
      setMessage(result.message || "Two-factor authentication enabled.");
      await loadFactors();
      await loadRecovery();
    } catch (err: any) {
      setError(err.message || "Could not verify code");
    } finally {
      setLoading(false);
    }
  }

  async function disableMfa() {
    if (!verified) return;
    setLoading(true);
    setError("");
    setMessage("");
    try {
      const res = await fetch("/api/auth/mfa/disable", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ factorId: verified.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not disable 2FA");
      setMessage(data.message || "Two-factor authentication disabled.");
      await loadFactors();
      await loadRecovery();
    } catch (err: any) {
      setError(err.message || "Could not disable 2FA");
    } finally {
      setLoading(false);
    }
  }

  async function manageRecovery(action: "generate" | "regenerate") {
    setLoading(true);
    setError("");
    setRecoveryMessage("");
    setRecoveryCodesPlain([]);
    try {
      const res = await fetch("/api/auth/mfa/recovery", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not update recovery codes");
      setRecoveryCodes((current) => ({
        total: data.total || current?.total || data.codes.length,
        remaining: data.codes.length,
      }));
      setRecoveryCodesPlain(data.codes || []);
      setRecoveryMessage(data.message || "Store these codes now. They will not be shown again.");
    } catch (err: any) {
      setError(err.message || "Could not update recovery codes");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-canvas px-4 py-10">
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold text-navy-900">Security settings</h1>
            <p className="mt-1 text-sm text-slate-600">{email}</p>
          </div>
          <Link href="/billing" className="text-sm text-navy-900 underline">Back to billing</Link>
        </div>

        {error && <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
        {message && <p className="rounded-lg bg-success-soft px-3 py-2 text-sm text-success">{message}</p>}

        <section className="rounded-2xl bg-white p-6 shadow-card">
          <h2 className="text-lg font-bold text-navy-900">Change password</h2>
          <form onSubmit={changePassword} className="mt-4 max-w-md space-y-4">
            <input
              type="password"
              required
              autoComplete="current-password"
              placeholder="Current password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="field"
            />
            <input
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              placeholder="New password (8+ characters)"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="field"
            />
            <button type="submit" disabled={loading} className="btn">Update password</button>
          </form>
        </section>

        <section className="rounded-2xl bg-white p-6 shadow-card">
          <h2 className="text-lg font-bold text-navy-900">Email address</h2>
          <p className="mt-1 text-sm text-slate-600">Current address: {email}</p>
          {emailPending && (
            <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800" role="status">
              {emailNotice}
            </p>
          )}
          <form onSubmit={changeEmail} className="mt-4 max-w-md space-y-4">
            <div>
              <label htmlFor="change-email-password" className="block text-sm font-medium text-slate-700">
                Current password
              </label>
              <input
                id="change-email-password"
                type="password"
                required
                autoComplete="current-password"
                value={currentEmailPassword}
                onChange={(e) => setCurrentEmailPassword(e.target.value)}
                className="field mt-1"
              />
            </div>
            <div>
              <label htmlFor="new-email" className="block text-sm font-medium text-slate-700">
                New email address
              </label>
              <input
                id="new-email"
                type="email"
                required
                maxLength={254}
                autoComplete="email"
                placeholder="you@example.com"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                className="field mt-1"
              />
            </div>
            <button type="submit" disabled={loading} className="btn">
              {emailPending ? "Send another confirmation" : "Change email"}
            </button>
          </form>
        </section>

        <section className="rounded-2xl bg-white p-6 shadow-card">
          <h2 className="text-lg font-bold text-navy-900">Two-factor authentication</h2>
          {verified ? (
            <div className="mt-4">
              <p className="text-sm text-slate-700">
                Authenticator app is enabled ({verified.friendlyName}).
              </p>
              <button
                onClick={disableMfa}
                disabled={loading}
                className="mt-4 rounded-lg border border-slate-300 px-4 py-2 text-sm disabled:opacity-50"
              >
                Disable 2FA
              </button>
            </div>
          ) : enrollment ? (
            <form onSubmit={verifyEnrollment} className="mt-4 max-w-md space-y-4">
              <p className="text-sm text-slate-700">
                Scan this QR code with Google Authenticator, Authy or a compatible app, then enter the 6-digit code.
              </p>
              {enrollment.qrCode && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={enrollment.qrCode} alt="Authenticator QR code" className="h-44 w-44" />
              )}
              <p className="break-all rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
                Manual key: {enrollment.secret}
              </p>
              <input
                inputMode="numeric"
                pattern="[0-9]{6}"
                maxLength={6}
                placeholder="6-digit code"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                className="field"
              />
              <button type="submit" disabled={loading} className="btn">Verify and enable 2FA</button>
            </form>
          ) : (
            <div className="mt-4">
              <p className="text-sm text-slate-700">
                Add an authenticator app for a second layer of protection on sign-in.
              </p>
              <button onClick={startEnrollment} disabled={loading} className="btn mt-4">
                Set up 2FA
              </button>
            </div>
          )}
        </section>

        {verified && (
          <section className="rounded-2xl bg-white p-6 shadow-card">
            <h2 className="text-lg font-bold text-navy-900">Recovery codes</h2>
            <p className="mt-1 text-sm text-slate-600">
              Single-use backup codes let you sign in if you lose your authenticator device.
              {recoveryCodes
                ? ` ${recoveryCodes.remaining} of ${recoveryCodes.total} codes remain.`
                : " No codes have been generated yet."}
            </p>
            {recoveryMessage && <p className="mt-3 text-sm text-slate-700">{recoveryMessage}</p>}

            {recoveryCodesPlain.length > 0 ? (
              <div className="mt-4">
                <div className="grid gap-2 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2">
                  {recoveryCodesPlain.map((value, index) => (
                    <code key={index} className="text-sm font-medium tracking-wide text-navy-900">
                      {value.match(/.{1,4}/g)?.join("-") || value}
                    </code>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => navigator.clipboard?.writeText(recoveryCodesPlain.join("\n"))}
                  className="mt-3 rounded-lg border border-slate-300 px-4 py-2 text-sm"
                >
                  Copy codes
                </button>
                <p className="mt-2 text-xs text-danger">
                  Save these now. They cannot be shown again, and each code works once.
                </p>
              </div>
            ) : (
              <button
                type="button"
                disabled={loading}
                onClick={() => manageRecovery(recoveryCodes ? "regenerate" : "generate")}
                className="btn mt-4 disabled:opacity-50"
              >
                {recoveryCodes ? "Regenerate codes" : "Generate recovery codes"}
              </button>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
