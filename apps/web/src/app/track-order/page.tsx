
"use client";
import { progressPhrases, TONE_CLS } from "@/lib/order-progress";
import { useEffect, useState } from "react";
import { useSite } from "@/lib/site-context";
import Link from "next/link";
import { Search, Package, Check, Clock, Truck, MapPin, Phone, ChevronRight } from "lucide-react";
import { waHref } from "@/lib/wa";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import {
  buildTimeline,
  isTerminalStatus,
  statusLabel,
  STATUS_BADGE,
  type OrderEvent,
} from "@/lib/order-timeline";

const STEP_ICONS: Record<string, any> = {
  draft: Check,
  lab_pending: Package,
  in_workshop: Package,
  qc: Check,
  ready: Package,
  delivered: Truck,
};
const inr = (n:any) => `₹${Number(n||0).toLocaleString("en-IN")}`;

export default function TrackOrderPage() {
  const site = useSite();
  const { whatsappNumber } = useSite();
  const [code, setCode] = useState("");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [order, setOrder] = useState<any>(null);

  // Checkout can hand the guest straight into a pre-filled tracker.
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const qc = p.get("code");
    const qp = p.get("phone");
    if (qc) setCode(qc.toUpperCase());
    if (qp) setPhone(qp.replace(/\D/g, "").slice(0, 10));
  }, []);

  async function track(e: React.FormEvent) {
    e.preventDefault();
    if (!code.trim() || !phone.trim()) return setErr("Please enter both your order number and phone number.");
    setBusy(true); setErr(""); setOrder(null);
    try {
      const r = await fetch(`/api/track-order?code=${encodeURIComponent(code.trim().toUpperCase())}&phone=${encodeURIComponent(phone.trim().replace(/\D/g,"").slice(-10))}`);
      const d = await r.json();
      if (!r.ok || d.error) {
        setErr(d.error || "Order not found. Please check your order number and phone number.");
        return;
      }
      setOrder(d);
    } catch {
      setErr("Something went wrong. Please try again or contact us on WhatsApp.");
    } finally {
      setBusy(false);
    }
  }

  const st = order?.status ?? "draft";
  const timelineEvents = (order?.events ?? []) as OrderEvent[];
  const steps = buildTimeline(st, timelineEvents, Boolean(order?.needs_lab));
  const terminal = isTerminalStatus(st);

  return (
    <div className="min-h-screen bg-slate-50">
      <Header/>
      <div className="border-b border-slate-100 bg-white px-4 py-2 text-xs text-slate-500 flex items-center gap-1">
        <Link href="/" className="hover:underline">Home</Link><ChevronRight size={11}/><span className="font-medium text-slate-700">Track Order</span>
      </div>

      <div className="mx-auto max-w-2xl px-4 py-10 sm:px-6 space-y-6">
        {/* Hero */}
        <div className="rounded-2xl bg-gradient-to-r from-navy-900 to-navy-700 text-white px-7 py-10 text-center">
          <Truck size={40} className="mx-auto mb-4 text-gold-400"/>
          <h1 className="font-extrabold text-3xl">Track Your Order</h1>
          <p className="text-slate-300 mt-2">Enter your order number and registered phone number to see your order status — no login required.</p>
        </div>

        {/* Track form */}
        <div className="rounded-2xl bg-white border border-slate-100 shadow-sm p-6">
          <form onSubmit={track} className="space-y-4">
            <label className="block">
              <span className="text-sm font-semibold text-navy-900 mb-1.5 block">Order Number *</span>
              <input value={code} onChange={e=>setCode(e.target.value.toUpperCase())} placeholder="e.g. ORD-0001 or PE10234" required
                className="w-full rounded-xl border border-slate-200 px-4 py-3.5 text-sm font-mono outline-none focus:border-navy-700 uppercase tracking-wide"/>
              <p className="text-xs text-slate-400 mt-1">Found in your order confirmation WhatsApp message or email.</p>
            </label>
            <label className="block">
              <span className="text-sm font-semibold text-navy-900 mb-1.5 block">Phone Number *</span>
              <div className="flex">
                <span className="flex items-center rounded-l-xl border border-r-0 border-slate-200 bg-slate-50 px-4 text-sm font-medium text-slate-500 select-none">+91</span>
                <input value={phone} onChange={e=>setPhone(e.target.value.replace(/\D/g,"").slice(0,10))} placeholder="10-digit mobile number" required maxLength={10}
                  className="flex-1 rounded-r-xl border border-slate-200 px-4 py-3.5 text-sm outline-none focus:border-navy-700"/>
              </div>
              <p className="text-xs text-slate-400 mt-1">The phone number used when placing your order.</p>
            </label>
            {err && <div className="rounded-xl bg-rose-50 border border-rose-200 p-3.5 text-sm text-rose-700">{err}</div>}
            <button disabled={busy} className="w-full rounded-xl bg-navy-800 py-4 text-sm font-bold text-white hover:bg-navy-700 transition disabled:opacity-60 flex items-center justify-center gap-2">
              <Search size={16}/>{busy ? "Tracking…" : "Track My Order"}
            </button>
          </form>
        </div>

        {/* Order result */}
        {order && (
          <div className="space-y-4">
            {/* Status header */}
            <div className="rounded-2xl bg-white border border-slate-100 shadow-sm p-5">
              <div className="flex flex-wrap items-start justify-between gap-3 mb-5">
                <div>
                  <p className="text-xs text-slate-400 mb-0.5">Order Number</p>
                  <p className="font-extrabold text-xl text-navy-900">#{order.code}</p>
                  <p className="text-sm text-slate-500 mt-0.5">Placed on {new Date(order.created_at).toLocaleDateString("en-IN",{dateStyle:"medium"})}</p>
                </div>
                <span className={`rounded-full px-4 py-1.5 text-xs font-bold ${STATUS_BADGE[st]||"bg-slate-400 text-white"}`}>
                  {statusLabel(st)}
                </span>
              </div>
              {progressPhrases(order.progress).length > 0 && <div className="mt-3 flex flex-wrap gap-1.5">{progressPhrases(order.progress).map((x) => <span key={x.text} className={`rounded-full px-2.5 py-1 text-xs font-medium ${TONE_CLS[x.tone]}`}>{x.text}</span>)}</div>}

              {/* Step progress — from the same event history as the logged-in view */}
              <div className="relative">
                <div className="absolute left-3.5 top-3 bottom-3 w-px bg-slate-200"/>
                <div className="space-y-4">
                  {steps.map((s) => {
                    const Icon = STEP_ICONS[s.key] ?? Package;
                    return (
                      <div key={s.key} className="flex items-center gap-4">
                        <div className={`grid h-7 w-7 shrink-0 place-items-center rounded-full border-2 z-10 ${
                          s.done || s.current ? "bg-navy-800 border-navy-800 text-white"
                            : s.skipped ? "bg-slate-50 border-slate-200 text-slate-300"
                            : "bg-white border-slate-200 text-slate-300"
                        }`}>
                          {s.done ? <Check size={13}/> : s.skipped ? <span className="text-[11px]">—</span> : <Icon size={13}/>}
                        </div>
                        <div className="flex-1">
                          <p className={`text-sm font-medium ${s.done || s.current ? "text-navy-900" : s.skipped ? "text-slate-300 line-through" : "text-slate-400"}`}>
                            {s.label}
                          </p>
                          {s.current && <p className="text-xs text-gold-600 font-semibold">← Current status</p>}
                          {s.skipped && <p className="text-xs text-slate-400">Not needed for this order</p>}
                          {s.at && !s.current && !s.skipped && (
                            <p className="text-[11px] text-slate-400 mt-0.5">
                              {new Date(s.at).toLocaleDateString("en-IN", { dateStyle: "medium" })}
                            </p>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {terminal && (
                <div className="mt-4 rounded-xl bg-rose-50 border border-rose-200 p-3 text-sm text-rose-700">
                  ✗ This order was {statusLabel(st).toLowerCase()}. If you paid online, your refund will be processed within 5–7 business days.
                </div>)}

              {order.needs_lab && st !== "delivered" && !terminal && (
                <div className="mt-4 rounded-xl bg-blue-50 border border-blue-100 p-3 text-sm text-blue-700">
                  🔭 Your prescription lenses are being prepared. We'll WhatsApp you on {phone} when they're ready.
                </div>)}
            </div>

            {/* Status history */}
            <div className="rounded-2xl bg-white border border-slate-100 shadow-sm p-5">
              <p className="font-bold text-navy-900 mb-4">Status History</p>
              {timelineEvents.length === 0 ? (
                <p className="text-sm text-slate-500">No status changes yet — updates appear here automatically.</p>
              ) : (
                <div className="relative">
                  <div className="absolute left-3.5 top-3 bottom-3 w-px bg-slate-200"/>
                  <div className="space-y-4">
                    {timelineEvents.map((e, i) => {
                      const latest = i === timelineEvents.length - 1;
                      return (
                        <div key={e.id ?? `${e.at ?? "event"}-${i}`} className="flex items-start gap-4 relative">
                          <div className={`z-10 mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full border-2 ${latest ? "border-navy-800 bg-navy-800" : "border-slate-200 bg-white"}`}>
                            {latest ? <Check size={13} className="text-white"/> : <Clock size={13} className="text-slate-400"/>}
                          </div>
                          <div className="flex-1">
                            <p className="text-sm font-semibold text-navy-900">
                              {e.to_status ? statusLabel(e.to_status) : "Updated"}
                              {e.from_status && <span className="font-normal text-slate-400">{" "}from {statusLabel(e.from_status)}</span>}
                            </p>
                            {e.note && <p className="text-xs text-slate-500">{e.note}</p>}
                            {e.at && (
                              <p className="text-xs text-slate-400 mt-0.5">
                                {new Date(e.at).toLocaleDateString("en-IN", { dateStyle: "medium", timeStyle: "short" })}
                              </p>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Order items */}
            {order.lines?.length > 0 && (
              <div className="rounded-2xl bg-white border border-slate-100 shadow-sm overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-100"><p className="font-bold text-navy-900 text-sm">Items in this order</p></div>
                <div className="divide-y divide-slate-100">
                  {order.lines.map((l:any,i:number)=>(
                    <div key={i} className="flex items-center gap-3 px-5 py-3">
                      <div className="h-12 w-12 shrink-0 rounded-lg bg-slate-100 flex items-center justify-center text-xl">{l.line_type==="lens"?"🔭":"👓"}</div>
                      <div className="flex-1 min-w-0"><p className="text-sm font-medium text-navy-900 truncate">{l.description}</p><p className="text-xs text-slate-400">Qty: {l.qty}</p></div>
                      <p className="text-sm font-semibold text-navy-900 shrink-0">{inr(l.line_total)}</p>
                    </div>))}
                </div>
                <div className="px-5 py-3 bg-slate-50 border-t border-slate-100 flex justify-between text-sm font-bold">
                  <span className="text-slate-600">Total</span><span className="text-navy-900">{inr(order.grand_total)}</span>
                </div>
              </div>)}

            {/* Contact */}
            <div className="rounded-2xl bg-white border border-slate-100 shadow-sm p-5">
              <p className="font-bold text-navy-900 mb-3">Need help with this order?</p>
              <div className="grid grid-cols-2 gap-3">
                <a href={waHref(whatsappNumber, `Status of order ${order.code}`)} target="_blank"
                  className="flex items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 text-sm font-bold text-white hover:bg-emerald-700 transition">💬 WhatsApp</a>
                <a href={`tel:${site.phones[0] ?? ""}`} className="flex items-center justify-center gap-2 rounded-xl border border-navy-800 py-3 text-sm font-bold text-navy-800 hover:bg-navy-50 transition"><Phone size={14}/>Call Us</a>
              </div>
              <p className="text-xs text-slate-400 text-center mt-3">{site.hours} · {site.phones.join(" | ")}</p>
            </div>

            {/* Sign up prompt */}
            <div className="rounded-2xl border border-slate-100 bg-gradient-to-r from-navy-50 to-blue-50 p-5 text-center">
              <p className="font-semibold text-navy-900">Track all orders in one place</p>
              <p className="text-sm text-slate-500 mt-1">Create a free account to see all your orders, prescriptions and appointments.</p>
              <Link href="/my/login" className="mt-3 inline-flex rounded-lg bg-navy-800 px-6 py-2.5 text-sm font-bold text-white hover:bg-navy-700 transition">Create Free Account →</Link>
            </div>
          </div>)}
      </div>
      <Footer/>
    </div>);
}

