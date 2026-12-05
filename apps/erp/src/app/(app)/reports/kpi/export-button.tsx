"use client";
import { Download, Printer } from "lucide-react";

export type ExportRow = { group: string; metric: string; value: string | number; previous?: string | number | null };

function csv(rows: ExportRow[]) {
  const esc = (v: unknown) => { const s = v == null ? "" : String(v); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return [["Group", "Metric", "Value", "Previous"], ...rows.map((r) => [r.group, r.metric, r.value, r.previous ?? ""])].map((r) => r.map(esc).join(",")).join("\r\n");
}

export function ExportKpis({ rows, from, to }: { rows: ExportRow[]; from: string; to: string }) {
  function download() {
    const url = URL.createObjectURL(new Blob(["\uFEFF" + csv(rows)], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = `poweros-kpis-${from}_to_${to}.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <div className="flex gap-2 print:hidden"><button onClick={download} className="btn btn-ghost !py-2 text-sm"><Download size={15} />Export CSV</button><button onClick={() => window.print()} className="btn btn-ghost !py-2 text-sm"><Printer size={15} />Print / PDF</button></div>;
}
