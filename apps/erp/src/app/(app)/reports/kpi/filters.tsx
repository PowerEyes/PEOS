"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarDays } from "lucide-react";

const pad = (n: number) => String(n).padStart(2, "0");
function istToday() {
  const d = new Date(Date.now() + 19_800_000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}
function shift(date: string, days: number) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}
const monthStart = (date: string) => `${date.slice(0, 8)}01`;
function addMonths(date: string, delta: number) {
  const [y, m] = date.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-01`;
}
function lastDayOfMonth(date: string) {
  const [y, m] = date.split("-").map(Number);
  const d = new Date(Date.UTC(y, m, 0));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export function KpiFilters({ from, to, branch, branches, tab }: {
  from: string; to: string; branch: string; branches: { id: string; name: string }[]; tab: string;
}) {
  const router = useRouter();
  const [f, setF] = useState(from), [t, setT] = useState(to), [b, setB] = useState(branch);
  function go(nf = f, nt = t, nb = b) {
    const p = new URLSearchParams({ from: nf, to: nt, tab });
    if (nb) p.set("branch", nb);
    router.push(`/reports/kpi?${p.toString()}`);
  }
  const today = istToday();
  const presets: [string, string, string][] = [
    ["Today", today, today],
    ["7 days", shift(today, -6), today],
    ["30 days", shift(today, -29), today],
    ["This month", monthStart(today), today],
    ["Last month", addMonths(monthStart(today), -1), lastDayOfMonth(addMonths(monthStart(today), -1))],
    ["This year", `${today.slice(0, 4)}-01-01`, today],
  ];
  return (
    <div className="card space-y-3 p-3 sm:p-4">
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-xs font-medium text-slate-600">From<input type="date" value={f} max={t} onChange={(e) => setF(e.target.value)} className="field mt-1 !py-1.5 text-sm" /></label>
        <label className="text-xs font-medium text-slate-600">To<input type="date" value={t} min={f} max={today} onChange={(e) => setT(e.target.value)} className="field mt-1 !py-1.5 text-sm" /></label>
        {branches.length > 1 && <label className="text-xs font-medium text-slate-600">Branch<select value={b} onChange={(e) => { setB(e.target.value); go(f, t, e.target.value); }} className="field mt-1 !py-1.5 text-sm"><option value="">All branches</option>{branches.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>}
        <button onClick={() => go()} className="btn btn-primary !py-2"><CalendarDays size={15} />Apply</button>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {presets.map(([label, pf, pt]) => <button key={label} type="button" onClick={() => { setF(pf); setT(pt); go(pf, pt); }} className={`rounded-full border px-3 py-1 text-xs font-medium ${f === pf && t === pt ? "border-navy-800 bg-navy-800 text-white" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`}>{label}</button>)}
      </div>
    </div>
  );
}
