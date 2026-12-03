import React from "react";

export function BarChart({ data, height = 140, format = (n: number) => String(n) }: { data: { label: string; value: number }[]; height?: number; format?: (n: number) => string }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  if (!data.length) return <div className="grid place-items-center text-sm text-slate-500" style={{ height }}>No data yet</div>;
  return <div role="img" aria-label="Bar chart" className="flex items-end gap-2" style={{ height }}>
    {data.map((d) => <div key={d.label} className="flex min-w-0 flex-1 flex-col items-center justify-end gap-1" title={`${d.label}: ${format(d.value)}`}>
      <span className="text-[10px] font-medium text-slate-500">{format(d.value)}</span>
      <div className="w-full rounded-t-md bg-navy-700 transition-all hover:bg-gold-600" style={{ height: `${Math.max(3, (d.value / max) * (height - 36))}px` }} />
      <span className="w-full truncate text-center text-[10px] text-slate-500">{d.label}</span>
    </div>)}
  </div>;
}

export function Sparkline({ values, className = "h-8 w-24" }: { values: number[]; className?: string }) {
  if (values.length < 2) return null;
  const min = Math.min(...values), max = Math.max(...values), r = max - min || 1;
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * 100},${28 - ((v - min) / r) * 24}`).join(" ");
  return <svg viewBox="0 0 100 30" preserveAspectRatio="none" className={className} aria-hidden><polyline points={pts} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" className="text-gold-600" /></svg>;
}

export type TimelineItem = { id?: string; title: React.ReactNode; meta?: React.ReactNode; detail?: React.ReactNode; tone?: "neutral" | "success" | "warning" | "danger" | "info" };
const dot = { neutral: "bg-slate-400", success: "bg-emerald-500", warning: "bg-amber-500", danger: "bg-rose-500", info: "bg-blue-500" };
export function Timeline({ items, empty = "No activity yet" }: { items: TimelineItem[]; empty?: string }) {
  if (!items.length) return <p className="py-6 text-center text-sm text-slate-500">{empty}</p>;
  return <ol className="relative space-y-4 border-l border-slate-200 pl-5">
    {items.map((it, i) => <li key={it.id ?? i} className="relative">
      <span className={`absolute -left-[26px] top-1.5 h-2.5 w-2.5 rounded-full ring-4 ring-white ${dot[it.tone ?? "neutral"]}`} />
      <div className="text-sm font-medium text-slate-900">{it.title}</div>
      {it.meta && <div className="text-xs text-slate-500">{it.meta}</div>}
      {it.detail && <div className="mt-1 text-sm text-slate-600">{it.detail}</div>}
    </li>)}
  </ol>;
}

export function Tabs({ tabs, value, onChange }: { tabs: { id: string; label: React.ReactNode; count?: number }[]; value: string; onChange: (id: string) => void }) {
  return <div role="tablist" className="flex gap-1 overflow-x-auto border-b border-slate-200 [scrollbar-width:none]">
    {tabs.map((t) => <button key={t.id} role="tab" aria-selected={value === t.id} onClick={() => onChange(t.id)}
      className={`-mb-px shrink-0 border-b-2 px-3.5 py-2.5 text-sm font-medium transition-colors ${value === t.id ? "border-gold-600 text-navy-900" : "border-transparent text-slate-500 hover:text-slate-800"}`}>
      {t.label}{t.count != null && <span className="ml-1.5 rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">{t.count}</span>}</button>)}
  </div>;
}
