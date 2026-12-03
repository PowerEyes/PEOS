"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

export default function BillingActions({
  autoRenew,
  status,
}: {
  autoRenew: boolean;
  status: string;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function setRenewal(cancel: boolean) {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/billing/renewal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cancel }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not update subscription");
      router.refresh();
    } catch (e: any) {
      setError(e.message || "Could not update subscription");
    } finally {
      setLoading(false);
    }
  }

  if (status === "none" || status === "inactive") {
    return <a href="/subscribe" className="rounded-lg bg-brand-500 px-5 py-2 text-sm font-semibold text-white">Choose a plan</a>;
  }

  return (
    <div className="text-right">
      <div className="flex flex-wrap justify-end gap-2">
        <Link
          href="/subscribe?change=1"
          className="rounded-lg bg-brand-500 px-4 py-2 text-sm font-semibold text-white"
        >
          Change plan
        </Link>
        <button
          disabled={loading}
          onClick={() => setRenewal(!autoRenew)}
          className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium disabled:opacity-50"
        >
          {loading ? "Saving..." : autoRenew ? "Cancel renewal" : "Resume renewal"}
        </button>
      </div>
      {error && <p className="mt-2 text-xs text-red-600">{error}</p>}
    </div>
  );
}
