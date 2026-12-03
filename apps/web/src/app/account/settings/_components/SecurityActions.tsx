"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";

/** Signs the customer out of every session, not just this browser. */
export function LogoutAllButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function logoutAll() {
    setBusy(true);
    setError("");
    try {
      // Supabase Auth names the "all sessions" scope `global`. The default is
      // global too, but it is stated explicitly so a library default change
      // cannot silently turn this into a local-only sign-out.
      const { error } = await supabaseBrowser().auth.signOut({ scope: "global" });
      if (error) throw error;
      router.replace("/login");
      router.refresh();
    } catch {
      setError("Could not sign out everywhere. Please try again.");
      setBusy(false);
    }
  }

  return (
    <div>
      <button type="button" onClick={logoutAll} disabled={busy}
        className="rounded-full border border-rose-200 bg-white px-5 py-2.5 text-sm font-bold text-rose-700 transition hover:bg-rose-50 disabled:opacity-60">
        {busy ? "Signing out…" : "Sign out everywhere"}
      </button>
      {error && <p className="mt-2 text-xs text-rose-700" role="alert">{error}</p>}
    </div>
  );
}

type RequestKind = "export" | "privacy" | "closure";
type Status = "idle" | "sending" | "submitted" | "pending" | "error";

/**
 * Privacy / export / closure intake.
 *
 * There is no dedicated intake table in the current migration set. When an
 * operator provisions one, submissions are written there; until then the form
 * reports a pending state instead of pretending the request was recorded.
 */
const REQUEST_TABLE = "account_requests";

export function PrivacyRequestForm({ orgId }: { orgId: string | null }) {
  const [kind, setKind] = useState<RequestKind>("export");
  const [details, setDetails] = useState("");
  const [consent, setConsent] = useState(false);
  const [status, setStatus] = useState<Status>("idle");
  const [message, setMessage] = useState("");
  const [ready, setReady] = useState<boolean | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      const { error } = await supabaseBrowser().from(REQUEST_TABLE).select("id").limit(0);
      if (alive) setReady(!error);
    })().catch(() => { if (alive) setReady(false); });
    return () => { alive = false; };
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!consent) return;
    setStatus("sending");
    setMessage("");
    try {
      const sb = supabaseBrowser();
      const { data: { user } } = await sb.auth.getUser();
      if (!user) {
        setStatus("error");
        setMessage("Your session expired. Sign in again before submitting a request.");
        return;
      }
      const { error } = await sb.from(REQUEST_TABLE).insert({
        org_id: orgId,
        user_id: user.id,
        kind: `account_${kind}`,
        details: details.trim().slice(0, 2000) || null,
        status: "pending",
      });
      if (!error) {
        setReady(true);
        setStatus("submitted");
        setMessage("Your request has been recorded for review. No data is deleted automatically.");
        setDetails("");
        setConsent(false);
        return;
      }
      const code = String((error as any)?.code ?? "");
      const unavailable = code === "42P01" || code === "PGRST205" || code === "42501"
        || /does not exist|permission denied|could not find the table/i.test(error.message);
      if (unavailable) {
        setReady(false);
        setStatus("pending");
        setMessage("Request intake is not enabled yet. Contact the store to submit this request; nothing has been recorded here.");
      } else {
        setStatus("error");
        setMessage("We could not submit the request. Please try again or contact the store.");
      }
    } catch {
      setStatus("error");
      setMessage("We could not submit the request. Please try again or contact the store.");
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {ready === false && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800" role="status">
          Intake is pending: this store has not enabled online request submission yet. Please contact the store directly.
        </p>
      )}
      <label className="block">
        <span className="mb-1 block text-xs font-semibold text-slate-600">Request type</span>
        <select value={kind} onChange={(e) => setKind(e.target.value as RequestKind)}
          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-navy-700">
          <option value="export">Export a copy of my data</option>
          <option value="privacy">Privacy question or correction</option>
          <option value="closure">Account closure request</option>
        </select>
      </label>
      <label className="block">
        <span className="mb-1 block text-xs font-semibold text-slate-600">Details (optional)</span>
        <textarea value={details} onChange={(e) => setDetails(e.target.value)} rows={3} maxLength={2000}
          placeholder="Anything that would help the store understand your request."
          className="w-full resize-none rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-navy-700" />
      </label>
      <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-navy-800" />
        <span className="text-xs leading-relaxed text-slate-600">
          I understand that closure requests are reviewed against applicable retention obligations for fiscal and clinical records and do not cause an immediate deletion of those records.
        </span>
      </label>
      {message && (
        <p className={`rounded-xl p-3 text-xs ${status === "error" ? "bg-rose-50 text-rose-700" : status === "submitted" ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"}`}
          role={status === "error" ? "alert" : "status"}>{message}</p>
      )}
      <button type="submit" disabled={!consent || status === "sending"}
        className="rounded-full bg-navy-900 px-5 py-2.5 text-sm font-bold text-white transition hover:bg-navy-800 disabled:opacity-50">
        {status === "sending" ? "Submitting…" : "Submit request"}
      </button>
    </form>
  );
}
