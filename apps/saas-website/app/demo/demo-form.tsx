"use client";

import { useState } from "react";

export function DemoForm() {
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [error, setError] = useState("");
  const [form, setForm] = useState({
    full_name: "",
    business_name: "",
    email: "",
    phone: "",
    branches: "1",
    preferred_date: "",
    preferred_time: "10:00",
    notes: "",
    website: "",
  });

  const set = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    setForm((current) => ({ ...current, [key]: event.target.value }));
  };

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setStatus("sending");
    setError("");
    try {
      const response = await fetch("/api/lead", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          full_name: form.full_name,
          business_name: form.business_name,
          email: form.email,
          phone: form.phone,
          branches: Number(form.branches),
          plan_code: "demo",
          source: "demo",
          message: `Preferred: ${form.preferred_date || "flexible"} ${form.preferred_time}. ${form.notes}`.trim(),
          website: form.website,
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Could not send your request.");
      setStatus("sent");
    } catch (err: any) {
      setStatus("error");
      setError(err?.message || "Could not send your request.");
    }
  }

  if (status === "sent") {
    return (
      <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-6 text-sm text-emerald-800">
        <p className="font-semibold">Your demo request is in.</p>
        <p className="mt-1">We will email {form.email} to confirm a time. If we need a detail, we will call {form.phone || "you"}.</p>
      </div>
    );
  }

  const field = "mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm";

  return (
    <form onSubmit={submit} className="grid gap-5 rounded-xl border border-slate-200 bg-white p-6 sm:grid-cols-2">
      <label className="text-sm font-medium text-slate-700">
        Your name
        <input className={field} autoComplete="name" required maxLength={120} value={form.full_name} onChange={set("full_name")} />
      </label>
      <label className="text-sm font-medium text-slate-700">
        Business name
        <input className={field} autoComplete="organization" required maxLength={160} value={form.business_name} onChange={set("business_name")} />
      </label>
      <label className="text-sm font-medium text-slate-700">
        Work email
        <input className={field} type="email" autoComplete="email" required maxLength={254} value={form.email} onChange={set("email")} />
      </label>
      <label className="text-sm font-medium text-slate-700">
        Phone
        <input className={field} type="tel" autoComplete="tel" maxLength={20} value={form.phone} onChange={set("phone")} />
      </label>
      <label className="text-sm font-medium text-slate-700">
        Number of branches
        <select className={field} value={form.branches} onChange={set("branches")}>
          {[1, 2, 3, 5, 10, 20].map((n) => <option key={n} value={n}>{n}{n === 20 ? "+" : ""}</option>)}
        </select>
      </label>
      <label className="text-sm font-medium text-slate-700">
        Preferred date
        <input className={field} type="date" value={form.preferred_date} onChange={set("preferred_date")} />
      </label>
      <label className="text-sm font-medium text-slate-700">
        Preferred time
        <select className={field} value={form.preferred_time} onChange={set("preferred_time")}>
          {["10:00", "12:00", "15:00", "17:00"].map((time) => <option key={time} value={time}>{time}</option>)}
        </select>
      </label>
      <label className="text-sm font-medium text-slate-700 sm:col-span-2">
        What would you like to see?
        <textarea className={field} rows={3} maxLength={700} value={form.notes} onChange={set("notes")} placeholder="e.g. billing, lab workflow, multi-branch stock" />
      </label>
      <label className="sr-only" aria-hidden="true">
        Leave this field empty
        <input tabIndex={-1} autoComplete="off" value={form.website} onChange={set("website")} />
      </label>
      <div className="sm:col-span-2">
        <button type="submit" disabled={status === "sending"} className="rounded-lg bg-gold-600 px-6 py-3 text-sm font-semibold text-white hover:bg-gold-700 disabled:opacity-60">
          {status === "sending" ? "Sending…" : "Request my demo"}
        </button>
        {status === "error" && <p className="mt-3 text-sm text-rose-600" role="alert">{error}</p>}
      </div>
    </form>
  );
}
