"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

type PaymentMethod = {
  id: string;
  method: string;
  brand: string | null;
  last4: string | null;
  expiry_month: number | null;
  expiry_year: number | null;
  is_recurring: boolean;
  is_default: boolean;
  status: string;
};

export default function PaymentMethods({ methods }: { methods: PaymentMethod[] }) {
  const router = useRouter();
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [warning, setWarning] = useState("");

  async function act(methodId: string, action: "default" | "remove") {
    setBusyId(methodId);
    setError("");
    setWarning("");
    try {
      const res = await fetch("/api/billing/payment-methods", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, method_id: methodId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not update payment method");
      if (data.warning) setWarning(data.warning);
      router.refresh();
    } catch (e: any) {
      setError(e.message || "Could not update payment method");
    } finally {
      setBusyId("");
    }
  }

  const label = (method: PaymentMethod) =>
    [method.brand, method.method === "card" ? "card" : method.method, method.last4 ? `•••• ${method.last4}` : null]
      .filter(Boolean)
      .join(" ");

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-navy-900">Saved payment methods</h2>
          <p className="mt-1 text-sm text-slate-600">
            Only Razorpay token identifiers are stored. We never see or keep your card number or CVV.
          </p>
        </div>
        <Link href="/subscribe" className="rounded-lg border border-slate-300 px-4 py-2 text-sm">
          Add at checkout
        </Link>
      </div>

      {error && <p className="mt-4 text-sm text-red-600">{error}</p>}
      {warning && <p className="mt-4 text-sm text-amber-700">{warning}</p>}

      {methods.length === 0 ? (
        <p className="mt-4 text-sm text-slate-600">
          No saved methods yet. Choose or change a plan and opt to save a payment method at checkout.
        </p>
      ) : (
        <ul className="mt-4 divide-y rounded-xl border border-slate-200">
          {methods.map((method) => (
            <li key={method.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div>
                <p className="text-sm font-medium text-navy-900">
                  {label(method)}
                  {method.is_default && (
                    <span className="ml-2 rounded-full bg-emerald-50 px-2 py-0.5 text-xs text-emerald-700">Default</span>
                  )}
                  {method.is_recurring && (
                    <span className="ml-2 rounded-full bg-blue-50 px-2 py-0.5 text-xs text-blue-700">Auto-pay</span>
                  )}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {method.expiry_month && method.expiry_year
                    ? `Expires ${method.expiry_month}/${method.expiry_year} · `
                    : ""}
                  Status: {method.status}
                </p>
              </div>
              <div className="flex gap-2">
                {!method.is_default && (
                  <button
                    disabled={busyId === method.id}
                    onClick={() => act(method.id, "default")}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm disabled:opacity-50"
                  >
                    Make default
                  </button>
                )}
                <button
                  disabled={busyId === method.id}
                  onClick={() => act(method.id, "remove")}
                  className="rounded-lg border border-red-200 px-3 py-1.5 text-sm text-red-600 disabled:opacity-50"
                >
                  Remove
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
