"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { savePlan } from "../../actions";

export function NewPlanForm() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ error?: string; ok?: string }>({});
  const [f, setF] = useState({
    code: "", name: "", description: "", price: "", interval: "month" as "month" | "year",
    trial_days: 14, grace_days: 7, max_branches: "", max_employees: "", max_customers: "", storage_mb: "",
  });
  const num = (v: string) => (v === "" ? null : Number(v));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setMsg({});
    start(async () => {
      const r = await savePlan({
        code: f.code.trim(), name: f.name.trim(),
        price_minor: f.price === "" ? null : Math.round(Number(f.price) * 100),
        interval: f.interval,
        trial_days: f.trial_days, grace_days: f.grace_days,
        max_branches: num(f.max_branches), max_employees: num(f.max_employees),
        max_customers: num(f.max_customers), storage_mb: num(f.storage_mb),
        features: f.description.trim() ? { description: f.description.trim() } : {},
      });
      setMsg(r);
      if (r.ok) { router.push("/platform/plans"); router.refresh(); }
    });
  }

  return (
    <div className="max-w-lg mx-auto space-y-6">
      <h1 className="text-2xl font-bold text-navy-900">Create Subscription Plan</h1>
      <form onSubmit={submit} className="card p-6 space-y-4">
        <div className="grid grid-cols-2 gap-4">
          <div><label className="block text-sm font-medium mb-1">Plan code *</label><input name="code" required value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} className="field w-full" placeholder="growth" /></div>
          <div><label className="block text-sm font-medium mb-1">Plan Name *</label><input name="name" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className="field w-full" placeholder="Growth" /></div>
        </div>
        <div><label className="block text-sm font-medium mb-1">Description</label><textarea name="description" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} className="field w-full" rows={2} /></div>
        <div className="grid grid-cols-2 gap-4">
          <div><label className="block text-sm font-medium mb-1">Price (₹)</label><input name="price" type="number" min="0" step="0.01" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} className="field w-full" /></div>
          <div><label className="block text-sm font-medium mb-1">Billing interval</label><select value={f.interval} onChange={(e) => setF({ ...f, interval: e.target.value as "month" | "year" })} className="field w-full"><option value="month">Monthly</option><option value="year">Yearly</option></select></div>
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div><label className="block text-sm font-medium mb-1">Branch Limit</label><input type="number" min="0" value={f.max_branches} onChange={(e) => setF({ ...f, max_branches: e.target.value })} className="field w-full" placeholder="unlimited" /></div>
          <div><label className="block text-sm font-medium mb-1">Employee Limit</label><input type="number" min="0" value={f.max_employees} onChange={(e) => setF({ ...f, max_employees: e.target.value })} className="field w-full" placeholder="unlimited" /></div>
        </div>
        <div className="grid grid-cols-3 gap-4">
          <div><label className="block text-sm font-medium mb-1">Trial days</label><input type="number" min="0" value={f.trial_days} onChange={(e) => setF({ ...f, trial_days: Number(e.target.value) })} className="field w-full" /></div>
          <div><label className="block text-sm font-medium mb-1">Grace days</label><input type="number" min="0" value={f.grace_days} onChange={(e) => setF({ ...f, grace_days: Number(e.target.value) })} className="field w-full" /></div>
          <div><label className="block text-sm font-medium mb-1">Customer limit</label><input type="number" min="0" value={f.max_customers} onChange={(e) => setF({ ...f, max_customers: e.target.value })} className="field w-full" placeholder="unlimited" /></div>
        </div>
        <div><label className="block text-sm font-medium mb-1">Storage (MB)</label><input type="number" min="0" value={f.storage_mb} onChange={(e) => setF({ ...f, storage_mb: e.target.value })} className="field w-full" placeholder="unlimited" /></div>
        <button type="submit" disabled={pending} className="btn btn-primary w-full">{pending ? "Creating…" : "Create Plan"}</button>
        {msg.error && <p className="text-xs text-rose-400">{msg.error}</p>}
        {msg.ok && <p className="text-xs text-emerald-400">{msg.ok}</p>}
      </form>
    </div>
  );
}
