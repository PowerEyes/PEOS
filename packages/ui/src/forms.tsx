import React from "react";
import { Button } from "./design-system";
import { Modal } from "./overlays";
import { Skeleton } from "./motion";

const base = "w-full rounded-xl border bg-white px-3.5 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:ring-2 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500";
const ok = "border-slate-200 focus:border-navy-700 focus:ring-navy-700/15";
const bad = "border-rose-400 focus:border-rose-500 focus:ring-rose-500/15";
type Inv = { invalid?: boolean };

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement> & Inv>(function Input({ invalid, className = "", ...p }, ref) {
  return <input ref={ref} aria-invalid={invalid || undefined} {...p} className={`${base} h-10 ${invalid ? bad : ok} ${className}`} />;
});
export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement> & Inv>(function Select({ invalid, className = "", ...p }, ref) {
  return <select ref={ref} aria-invalid={invalid || undefined} {...p} className={`${base} h-10 pr-8 ${invalid ? bad : ok} ${className}`} />;
});
export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement> & Inv>(function Textarea({ invalid, className = "", ...p }, ref) {
  return <textarea ref={ref} aria-invalid={invalid || undefined} {...p} className={`${base} min-h-24 py-2.5 ${invalid ? bad : ok} ${className}`} />;
});

/** Confirmation for destructive / irreversible actions. */
export function ConfirmDialog({ open, title, description, confirmLabel = "Confirm", cancelLabel = "Cancel", danger, busy, onConfirm, onCancel }: {
  open: boolean; title: string; description?: React.ReactNode; confirmLabel?: string; cancelLabel?: string; danger?: boolean; busy?: boolean; onConfirm: () => void; onCancel: () => void;
}) {
  return <Modal open={open} onClose={onCancel} title={title}>
    {description && <p className="text-sm leading-6 text-slate-600">{description}</p>}
    <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
      <Button variant="secondary" onClick={onCancel} disabled={busy}>{cancelLabel}</Button>
      <Button variant={danger ? "danger" : "primary"} onClick={onConfirm} disabled={busy}>{busy ? "Working…" : confirmLabel}</Button>
    </div>
  </Modal>;
}

/** Placeholder rows shown while a table / list loads. */
export function TableSkeleton({ rows = 6, cols = 4 }: { rows?: number; cols?: number }) {
  return <div role="status" aria-label="Loading" className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
    <div className="flex gap-4 border-b border-slate-100 bg-slate-50 p-3">{Array.from({ length: cols }, (_, i) => <Skeleton key={i} className="h-3 flex-1" />)}</div>
    {Array.from({ length: rows }, (_, r) => <div key={r} className="flex gap-4 border-b border-slate-50 p-3 last:border-0">{Array.from({ length: cols }, (_, c) => <Skeleton key={c} className="h-4 flex-1" />)}</div>)}
  </div>;
}

export function PageSkeleton() {
  return <div className="mx-auto max-w-6xl space-y-5"><Skeleton className="h-8 w-56" /><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24" />)}</div><TableSkeleton /></div>;
}

/** Route-level error panel for error.tsx files. */
export function RouteError({ error, reset, home }: { error: Error & { digest?: string }; reset: () => void; home?: string }) {
  return <div role="alert" className="mx-auto mt-16 max-w-md rounded-2xl border border-rose-200 bg-white p-6 text-center shadow-card">
    <h2 className="text-base font-semibold text-slate-900">This page hit a problem</h2>
    <p className="mt-1 text-sm text-slate-600">Your data is safe. Try again, or go back to the dashboard.</p>
    {error?.digest && <p className="mt-2 font-mono text-[11px] text-slate-400">Ref: {error.digest}</p>}
    <div className="mt-4 flex justify-center gap-2"><Button onClick={reset}>Try again</Button>{home && <a href={home} className="inline-flex min-h-10 items-center rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50">Dashboard</a>}</div>
  </div>;
}
