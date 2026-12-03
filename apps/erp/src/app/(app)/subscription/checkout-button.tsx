"use client";
import { useState, useTransition } from "react";
import { createCheckoutOrder, previewCoupon, verifyCheckoutPayment } from "./actions";

declare global {
  interface Window { Razorpay?: any; }
}

/** Razorpay Checkout is a third-party script — load it on demand, once. */
function loadCheckoutScript(): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  if (window.Razorpay) return Promise.resolve(true);
  return new Promise((resolve) => {
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.async = true;
    s.onload = () => resolve(true);
    s.onerror = () => resolve(false);
    document.body.appendChild(s);
  });
}

export function CheckoutButton({
  planId, planName, priceLabel, disabled,
}: { planId: string; planName: string; priceLabel?: string; disabled?: boolean }) {
  const [pending, startTransition] = useTransition();
  const [msg, setMsg] = useState<{ error?: string; ok?: string }>({});
  const [coupon, setCoupon] = useState("");
  const [applied, setApplied] = useState<string | null>(null);
  const applyCoupon = () => startTransition(async () => {
    const r = await previewCoupon(planId, coupon);
    if (r.error) { setApplied(null); setMsg({ error: r.error }); return; }
    setMsg({}); setApplied(`Coupon applied: ₹${((r.discountMinor ?? 0) / 100).toFixed(2)} off — you pay ₹${((r.totalMinor ?? 0) / 100).toFixed(2)} incl. GST`);
  });

  const pay = () => {
    setMsg({});
    startTransition(async () => {
      const started = await createCheckoutOrder(planId, applied ? coupon : undefined);
      if (started.error || !started.orderId || !started.keyId) {
        setMsg({ error: started.error || "Checkout is unavailable right now." });
        return;
      }
      if (!(await loadCheckoutScript()) || !window.Razorpay) {
        setMsg({ error: "Could not load the payment window. Check your connection and try again." });
        return;
      }

      const rzp = new window.Razorpay({
        key: started.keyId,
        amount: started.amountMinor,
        currency: started.currency,
        name: "PowerOS",
        description: `${started.planName} plan${priceLabel ? ` — ${priceLabel}` : ""}`,
        order_id: started.orderId,
        theme: { color: "#0f172a" },
        handler: async (res: {
          razorpay_payment_id?: string; razorpay_order_id?: string; razorpay_signature?: string;
        }) => {
          const done = await verifyCheckoutPayment({
            orderId: res.razorpay_order_id || started.orderId,
            paymentId: res.razorpay_payment_id,
            signature: res.razorpay_signature,
          });
          setMsg(done.error ? { error: done.error } : { ok: done.ok });
        },
        modal: {
          ondismiss: () => setMsg({ error: "Payment window closed before the payment completed." }),
        },
      });
      rzp.open();
    });
  };

  return (
    <span className="inline-flex flex-col gap-1">
      <span className="flex gap-1"><input aria-label="Coupon code" placeholder="Coupon code" className="field w-32 text-xs uppercase" value={coupon} onChange={(e) => { setCoupon(e.target.value); setApplied(null); }} />
        <button type="button" disabled={pending || !coupon.trim()} onClick={applyCoupon} className="rounded-lg border px-2 text-xs font-semibold disabled:opacity-40">Apply</button></span>
      {applied && <span role="status" className="text-xs text-emerald-700">{applied}</span>}
      <button type="button" disabled={pending || disabled} onClick={pay}
        className="btn bg-navy-800 text-white disabled:opacity-50">
        {pending ? "Starting checkout…" : `Subscribe${priceLabel ? ` · ${priceLabel}` : ""}`}
      </button>
      {msg.error && <span className="text-xs text-rose-600">{msg.error}</span>}
      {msg.ok && <span className="text-xs text-emerald-600">{msg.ok}</span>}
    </span>
  );
}
