"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

type Plan = {
  code: string;
  name: string;
  price_minor: number | string | null;
  currency: string;
  interval: "month" | "year";
  trial_days: number;
  max_branches: number | null;
  max_employees: number | null;
  max_customers: number | null;
  storage_mb: number | null;
  features: Record<string, boolean | string>;
  plan_group: string;
};

function loadRazorpay(): Promise<void> {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined") return reject(new Error("Browser required"));
    if ((window as any).Razorpay) return resolve();
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Could not load Razorpay checkout"));
    document.body.appendChild(script);
  });
}

const money = (minor: number | string | null, currency: string) =>
  minor == null
    ? "Custom"
    : new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: currency || "INR",
        maximumFractionDigits: 0,
      }).format(Number(minor) / 100);

const limit = (value: number | null, label: string) =>
  value == null ? `Unlimited ${label}` : `${Number(value).toLocaleString("en-IN")} ${label}`;

const featureLabel = (key: string) =>
  key.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

export default function SubscribeForm({
  plans,
  changeMode = false,
}: {
  plans: Plan[];
  changeMode?: boolean;
}) {
  const router = useRouter();
  const [interval, setInterval] = useState<"month" | "year">("month");
  const [coupon, setCoupon] = useState("");
  const [selectedCode, setSelectedCode] = useState<string>(() => {
    const first = plans.find((p) => p.interval === "month" && p.plan_group === "starter");
    return first?.code || plans.find((p) => p.interval === "month")?.code || "";
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const visible = plans.filter((p) => p.interval === interval);
  const selected = visible.find((p) => p.code === selectedCode) || visible[0];

  async function subscribe() {
    if (!selected) return;
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          plan_code: selected.code,
          interval: selected.interval,
          mode: changeMode ? "plan_change" : "purchase",
          coupon_code: coupon,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not start checkout");

      if (data.zero_amount) {
        setLoading(false);
        router.push("/billing?paid=1");
        router.refresh();
        return;
      }

      await loadRazorpay();
      const razorpay = new (window as any).Razorpay({
        key: data.order.keyId,
        amount: data.order.amount,
        currency: data.order.currency,
        name: "PowerOS",
        description: `${data.plan.name} plan`,
        order_id: data.order.id,
        ...(data.checkout?.customerId
          ? {
              customer_id: data.checkout.customerId,
              recurring: data.checkout.recurring || "preferred",
            }
          : {}),
        theme: { color: "#F26A21" },
        handler: async (payment: any) => {
          const confirm = await fetch("/api/subscribe/confirm", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              invoice_id: data.invoice.id,
              razorpay_order_id: payment.razorpay_order_id,
              razorpay_payment_id: payment.razorpay_payment_id,
              razorpay_signature: payment.razorpay_signature,
            }),
          });
          const result = await confirm.json();
          if (!confirm.ok) {
            setError(result.error || "Payment verification failed");
            setLoading(false);
            return;
          }
          router.push("/billing?paid=1");
          router.refresh();
        },
      });
      razorpay.open();
      setLoading(false);
    } catch (e: any) {
      setError(e.message || "Could not start checkout");
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-navy-900 text-white py-10 px-4 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-7xl">
        <div className="mb-10 text-center">
          <h1 className="text-3xl font-bold">Choose the plan that fits your store</h1>
          <p className="mt-2 text-sm text-navy-200">Upgrade, downgrade or cancel anytime.</p>
          {changeMode && (
            <p className="mx-auto mt-3 max-w-2xl rounded-lg border border-brand-500/40 bg-navy-800 px-4 py-2 text-sm text-brand-200">
              Plan change: unused time on your current plan is credited automatically before payment.
            </p>
          )}
          <div className="mt-5 inline-flex overflow-hidden rounded-lg border border-navy-700">
            {(["month", "year"] as const).map((value) => (
              <button
                key={value}
                onClick={() => {
                  setInterval(value);
                  const replacement = value === "year" ? "_yearly" : "";
                  setSelectedCode((current) =>
                    current.replace(/_yearly$/, "") + replacement
                  );
                }}
                className={`px-5 py-2 text-sm font-medium ${
                  interval === value
                    ? "bg-brand-500 text-white"
                    : "bg-navy-800 text-navy-200"
                }`}
              >
                {value === "month" ? "Monthly" : "Yearly · save 2 months"}
              </button>
            ))}
          </div>
        </div>

        {visible.length === 0 ? (
          <p className="text-center text-navy-200">No plans are available yet. Please contact sales.</p>
        ) : (
          <div className="grid gap-6 md:grid-cols-3">
            {visible.map((plan) => {
              const isSelected = selected?.code === plan.code;
              return (
                <button
                  type="button"
                  key={plan.code}
                  onClick={() => setSelectedCode(plan.code)}
                  className={`rounded-2xl border p-6 text-left transition ${
                    isSelected
                      ? "border-brand-500 bg-navy-800"
                      : "border-navy-700 bg-white text-slate-900"
                  }`}
                >
                  <h2 className="text-xl font-bold">{plan.name}</h2>
                  <p className="mt-3 text-3xl font-bold">
                    {money(plan.price_minor, plan.currency)}
                    <span className="text-sm font-normal text-slate-500">
                      /{plan.interval === "year" ? "year" : "month"}
                    </span>
                  </p>
                  {plan.trial_days > 0 && (
                    <p className="mt-1 text-sm text-slate-500">{plan.trial_days}-day free trial</p>
                  )}
                  <ul className="mt-5 space-y-2 text-sm">
                    <li>{limit(plan.max_branches, "branches")}</li>
                    <li>{limit(plan.max_employees, "staff")}</li>
                    <li>{limit(plan.max_customers, "customers")}</li>
                    {plan.storage_mb != null && (
                      <li>{(Number(plan.storage_mb) / 1000).toFixed(1)} GB storage</li>
                    )}
                    {Object.entries(plan.features || {})
                      .filter(([, value]) => value)
                      .map(([key, value]) => (
                        <li key={key}>
                          {featureLabel(key)}
                          {typeof value === "string" ? ` (${value})` : ""}
                        </li>
                      ))}
                  </ul>
                  <span
                    className={`mt-6 block rounded-lg px-4 py-2 text-center text-sm font-semibold ${
                      isSelected
                        ? "bg-brand-500 text-white"
                        : "border border-navy-700 text-navy-900"
                    }`}
                  >
                    {isSelected ? "Selected" : "Select plan"}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        <div className="mx-auto mt-8 max-w-md">
          <label htmlFor="coupon" className="mb-2 block text-sm text-navy-200">
            Coupon code <span className="text-navy-400">(optional)</span>
          </label>
          <input
            id="coupon"
            value={coupon}
            onChange={(event) => setCoupon(event.target.value.toUpperCase())}
            placeholder="e.g. WELCOME10"
            autoComplete="off"
            className="w-full rounded-lg border border-navy-700 bg-navy-800 px-4 py-2 text-sm text-white outline-none focus:border-brand-500"
          />
        </div>

        {error && <p className="mt-6 text-center text-sm text-red-300">{error}</p>}

        <div className="mt-10 text-center">
          <p className="mb-4 text-sm text-navy-200">
            All prices include GST. A GST tax invoice is issued after payment.
            <br />
            Save a payment method at checkout to enable automatic renewals. Card
            details are handled only by Razorpay; PowerOS stores just the token
            identifier and the last four digits.
          </p>
          <button
            onClick={subscribe}
            disabled={loading || !selected}
            className="rounded-lg bg-brand-500 px-8 py-3 font-semibold text-white disabled:opacity-50"
          >
            {loading
              ? "Starting checkout..."
              : `Continue with ${selected?.name || "selected plan"}`}
          </button>
          <div className="mt-4">
            <Link href="/billing" className="text-sm text-navy-200 underline">
              Skip for now
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
