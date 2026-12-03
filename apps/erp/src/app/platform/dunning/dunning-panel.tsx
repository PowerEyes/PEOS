"use client";
import { useState, useTransition } from "react";
import {
  issueCreditNote,
  reactivateSubscription,
  runDunningSweep,
  sendDunningReminder,
  suspendSubscription,
} from "./actions";

type Row = {
  id: string; org_id: string; company: string; email: string; plan: string;
  status: string; dunning_stage: string; failed_payment_count: number;
  grace_ends_at: string | null; last_payment_failed_at: string | null;
  dunning_next_attempt_at: string | null; dunning_reminders_sent: number;
  suspended_at: string | null; grace_expired: boolean;
};
type Invoice = {
  id: string; invoice_no: string | null; company: string; amount_minor: number;
  status: string; issued_at: string; due_at: string | null;
};

const fmt = (v: string | null) => (v ? new Date(v).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "—");
const rupees = (v: number) => `₹${(Number(v) / 100).toLocaleString("en-IN", { minimumFractionDigits: 2 })}`;

export function DunningPanel({ rows, invoices, canOp }: { rows: Row[]; invoices: Invoice[]; canOp: boolean }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ error?: string; ok?: string }>({});
  const [invoiceId, setInvoiceId] = useState(invoices[0]?.id || "");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");

  const run = (fn: () => Promise<{ error?: string; ok?: string }>, reset?: () => void) => {
    setMsg({});
    start(async () => {
      const r = await fn();
      setMsg(r);
      if (r.ok) reset?.();
    });
  };

  return (
    <div className="space-y-4">
      {canOp && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 p-4">
          <div>
            <p className="text-sm font-semibold">Grace-window sweep</p>
            <p className="text-xs text-slate-400">Suspends past-due subscriptions whose grace period has ended. Safe to run repeatedly.</p>
          </div>
          <button className="btn bg-gold-500 text-slate-950 disabled:opacity-50" disabled={pending}
            onClick={() => run(() => runDunningSweep())}>
            {pending ? "Working…" : "Run sweep"}
          </button>
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-slate-800">
        <table className="w-full min-w-[1040px] text-sm">
          <thead className="bg-slate-900 text-left text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Company</th><th>Plan</th><th>Status</th><th>Stage</th>
              <th>Failed</th><th>Grace ends</th><th>Reminders</th><th>Next attempt</th>{canOp && <th className="px-4">Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800">
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="px-4 py-3">
                  <p className="font-medium">{r.company}</p>
                  <p className="text-[11px] text-slate-500">{r.email || "No billing email"}</p>
                </td>
                <td className="text-slate-400">{r.plan}</td>
                <td>
                  <span className={`rounded-full px-2 py-0.5 text-[11px] ${
                    ["past_due", "payment_failed", "payment_pending"].includes(r.status) ? "bg-amber-500/15 text-amber-400"
                    : ["suspended", "expired", "cancelled"].includes(r.status) ? "bg-rose-500/15 text-rose-400"
                    : "bg-slate-700 text-slate-300"
                  }`}>{r.status.replace("_", " ")}</span>
                </td>
                <td className="text-slate-400">
                  {r.dunning_stage}
                  {r.grace_expired && r.status !== "suspended" && <span className="ml-1 text-rose-400">(expired)</span>}
                </td>
                <td className="text-center">{r.failed_payment_count}</td>
                <td className="text-xs text-slate-400">{fmt(r.grace_ends_at)}</td>
                <td className="text-center">{r.dunning_reminders_sent}</td>
                <td className="text-xs text-slate-400">{fmt(r.dunning_next_attempt_at)}</td>
                {canOp && (
                  <td className="px-4 text-right text-xs">
                    <button className="mr-3 text-gold-400 hover:underline" disabled={pending || !r.email}
                      title={r.email ? "Email the billing contact" : "Add a billing email first"}
                      onClick={() => run(() => sendDunningReminder(r.org_id))}>Remind</button>
                    {r.status === "suspended" ? (
                      <button className="text-emerald-400 hover:underline" disabled={pending}
                        onClick={() => run(() => reactivateSubscription(r.org_id))}>Reactivate</button>
                    ) : (
                      <button className="text-rose-400 hover:underline" disabled={pending}
                        onClick={() => run(() => suspendSubscription(r.org_id))}>Suspend</button>
                    )}
                  </td>
                )}
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={canOp ? 9 : 8} className="px-4 py-6 text-center text-slate-500">No subscriptions need recovery.</td></tr>}
          </tbody>
        </table>
      </div>

      {canOp && invoices.length > 0 && (
        <div className="rounded-xl border border-slate-800 p-4">
          <p className="mb-1 text-sm font-semibold">Credit note / refund</p>
          <p className="mb-3 text-xs text-slate-400">Records a credited invoice and a refunded payment row. Use for manual adjustments after a failed or duplicate charge.</p>
          <form className="flex flex-wrap items-end gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              run(() => issueCreditNote(invoiceId, Math.round(Number(amount) * 100), reason), () => { setAmount(""); setReason(""); });
            }}>
            <label className="text-xs">
              <span className="mb-1 block text-slate-400">Invoice</span>
              <select className="input w-64 text-xs" value={invoiceId} onChange={(e) => setInvoiceId(e.target.value)}>
                {invoices.map((i) => (
                  <option key={i.id} value={i.id}>{i.invoice_no || i.id.slice(0, 8)} · {i.company} · {rupees(i.amount_minor)}</option>
                ))}
              </select>
            </label>
            <label className="text-xs">
              <span className="mb-1 block text-slate-400">Amount (₹)</span>
              <input className="input w-32 text-xs" type="number" min="0.01" step="0.01" required
                value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" />
            </label>
            <label className="min-w-[220px] flex-1 text-xs">
              <span className="mb-1 block text-slate-400">Reason</span>
              <input className="input w-full text-xs" required value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Duplicate charge" />
            </label>
            <button className="btn bg-gold-500 text-slate-950 disabled:opacity-50" disabled={pending || !invoiceId}>Issue credit note</button>
          </form>
        </div>
      )}

      {msg.error && <p className="text-xs text-rose-400">{msg.error}</p>}
      {msg.ok && <p className="text-xs text-emerald-400">{msg.ok}</p>}
    </div>
  );
}
