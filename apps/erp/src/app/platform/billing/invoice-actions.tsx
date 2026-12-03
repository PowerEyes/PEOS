"use client";
import { useState, useTransition } from "react";
import { issueCreditNote } from "../actions";

export function InvoiceActions({ invoiceId, totalRupees }: { invoiceId: string; totalRupees: number }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<"refund" | "credit">("refund");
  const [amount, setAmount] = useState(String(totalRupees));
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!open) return <button onClick={() => setOpen(true)} className="rounded-lg border border-slate-700 px-2 py-1 text-xs">Refund / credit</button>;
  const inp = "rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs";
  return (
    <div className="space-y-1 rounded-lg border border-slate-700 p-2">
      <div className="flex flex-wrap gap-1"><select aria-label="Type" className={inp} value={kind} onChange={(e) => setKind(e.target.value as any)}><option value="refund">Refund to customer (Razorpay)</option><option value="credit">Credit note only</option></select>
        <input aria-label="Amount" inputMode="decimal" className={`${inp} w-24`} value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
      <input aria-label="Reason" placeholder="Reason (required)" className={`${inp} w-full`} value={reason} onChange={(e) => setReason(e.target.value)} />
      {msg && <p role="status" className="text-xs text-amber-300">{msg}</p>}
      <div className="flex gap-1"><button disabled={pending || !reason.trim()} onClick={() => { if (confirm(kind === "refund" ? `Refund ₹${amount} to the customer? This cannot be undone.` : `Record a credit note of ₹${amount}?`)) start(async () => { const r = await issueCreditNote(invoiceId, kind, Number(amount), reason); setMsg(r.error ?? r.ok ?? null); }); }} className="rounded bg-amber-500 px-2 py-1 text-xs font-semibold text-slate-950 disabled:opacity-50">Confirm</button>
        <button onClick={() => setOpen(false)} className="rounded border border-slate-700 px-2 py-1 text-xs">Close</button></div>
    </div>
  );
}
