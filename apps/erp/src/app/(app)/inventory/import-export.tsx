"use client";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Modal, useToast } from "@poweros/ui";
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Loader2, UploadCloud } from "lucide-react";
import { exportProductSheet, getProductSheetTemplate, importProductSheet } from "./products-actions";

type ExportFormat = "csv" | "xlsx";
type Props = { open: boolean; onClose: () => void; filters: { kind?: string; brandId?: string; q?: string; stock?: string } };

function downloadBase64(base64: string, filename: string, mime: string) {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  const a = document.createElement("a");
  a.href = url; a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function fileToBase64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let bin = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) bin += String.fromCharCode(...bytes.subarray(i, i + step));
  return btoa(bin);
}

const fmtBytes = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export function ProductImportExport({ open, onClose, filters }: Props) {
  const router = useRouter(), toast = useToast();
  const [tab, setTab] = useState<"import" | "export">("import");
  const [format, setFormat] = useState<ExportFormat>("xlsx");
  const [mode, setMode] = useState<"create" | "upsert">("create");
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState("");
  const [drag, setDrag] = useState(false);
  const [pending, start] = useTransition();
  const inputRef = useRef<HTMLInputElement>(null);

  const reset = () => { setFile(null); setResult(null); setError(""); };

  function choose(f: File | null | undefined) {
    if (!f) return;
    if (!/\.(csv|xlsx|xls|xlsm)$/i.test(f.name)) { setError("Choose a .csv, .xlsx or .xls file."); return; }
    setError(""); setResult(null); setFile(f);
  }

  function preview() {
    if (!file) return;
    setError(""); setResult(null);
    start(async () => {
      try {
        const base64 = await fileToBase64(file);
        const r = await importProductSheet({ filename: file.name, base64, mode, dryRun: true });
        if (r.error) { setError(r.error); return; }
        setResult(r);
      } catch { setError("The file could not be read. Try re-saving it and upload again."); }
    });
  }

  function commit() {
    if (!file) return;
    start(async () => {
      try {
        const base64 = await fileToBase64(file);
        const r = await importProductSheet({ filename: file.name, base64, mode, dryRun: false });
        if (r.error) { setError(r.error); return; }
        setResult(r); toast(r.ok ?? "Import finished");
        if ((r.created ?? 0) + (r.updated ?? 0) > 0) { router.refresh(); reset(); }
      } catch { setError("The import did not finish. Check your connection and try again."); }
    });
  }

  function downloadTemplate(f: ExportFormat) {
    start(async () => {
      const r = await getProductSheetTemplate(f);
      if (r.error || !r.base64) { setError(r.error ?? "Template unavailable."); return; }
      downloadBase64(r.base64, r.filename!, r.mime!);
    });
  }

  function exportNow(all: boolean) {
    start(async () => {
      const r = await exportProductSheet({ format, ...(all ? {} : filters) });
      if (r.error || !r.base64) { setError(r.error ?? "Export failed."); return; }
      downloadBase64(r.base64, r.filename!, r.mime!);
      toast(`Exported ${r.rows} product${r.rows === 1 ? "" : "s"}`);
    });
  }

  const stats = result && (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {([["Rows", result.total], ["Ready", result.valid], ["New", result.createCount ?? result.created ?? 0], ["Updates", result.updateCount ?? result.updated ?? 0]] as const).map(([label, value]) => (
        <div key={label} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"><p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">{label}</p><p className="text-lg font-bold text-navy-900">{value ?? 0}</p></div>
      ))}
    </div>
  );

  return (
    <Modal open={open} onClose={onClose} title="Product import & export" subtitle="Move your full catalogue in and out as CSV or Excel." wide
      footer={<div className="flex flex-wrap items-center justify-between gap-2"><div className="flex gap-1 rounded-xl bg-slate-100 p-1">
        <button onClick={() => { setTab("import"); setError(""); }} className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${tab === "import" ? "bg-white text-navy-900 shadow-sm" : "text-slate-500"}`}>Import</button>
        <button onClick={() => { setTab("export"); setError(""); }} className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${tab === "export" ? "bg-white text-navy-900 shadow-sm" : "text-slate-500"}`}>Export</button>
      </div><div className="flex gap-2"><button onClick={onClose} className="btn btn-ghost">Close</button>
        {tab === "import" && <button onClick={result ? commit : preview} disabled={!file || pending} className="btn btn-primary">{pending ? <><Loader2 size={15} className="animate-spin" />Working…</> : result ? "Import now" : "Preview file"}</button>}
        {tab === "export" && <button onClick={() => exportNow(false)} disabled={pending} className="btn btn-primary">{pending ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}Export {format.toUpperCase()}</button>}
      </div></div>}>
      <div className="space-y-4">
        {tab === "export" ? (
          <>
            <div className="rounded-2xl border border-slate-200 p-4">
              <p className="font-semibold text-navy-900">Choose a format</p>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {(["xlsx", "csv"] as const).map((f) => (
                  <button key={f} type="button" onClick={() => setFormat(f)} className={`flex items-center gap-3 rounded-xl border p-3 text-left ${format === f ? "border-gold-500 bg-amber-50" : "border-slate-200 hover:bg-slate-50"}`}>
                    <FileSpreadsheet size={22} className={format === f ? "text-gold-600" : "text-slate-400"} />
                    <span><span className="block text-sm font-semibold">{f === "xlsx" ? "Excel workbook (.xlsx)" : "CSV file (.csv)"}</span><span className="block text-xs text-slate-500">{f === "xlsx" ? "Opens directly in Excel or Google Sheets" : "Works with any accounting tool"}</span></span>
                  </button>
                ))}
              </div>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <button onClick={() => exportNow(false)} disabled={pending} className="btn btn-ghost justify-start"><Download size={16} />Export the current view ({filters.q || filters.kind || filters.brandId || filters.stock ? "filtered" : "all products"})</button>
              <button onClick={() => exportNow(true)} disabled={pending} className="btn btn-ghost justify-start"><Download size={16} />Export the entire catalogue</button>
            </div>
            <p className="text-xs text-slate-500">Cost prices are included only when your role can see them. Website publishing flags are preserved, so re-importing a file updates products without taking them offline.</p>
          </>
        ) : (
          <>
            <div onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={(e) => { e.preventDefault(); setDrag(false); choose(e.dataTransfer.files?.[0]); }}
              className={`rounded-2xl border-2 border-dashed p-6 text-center transition ${drag ? "border-gold-500 bg-amber-50" : "border-slate-300 bg-slate-50/60"}`}>
              <UploadCloud size={28} className="mx-auto text-slate-400" />
              <p className="mt-2 text-sm font-semibold text-navy-900">{file ? file.name : "Drop a CSV or Excel file here"}</p>
              <p className="mt-1 text-xs text-slate-500">{file ? `${fmtBytes(file.size)} · ${file.name.split(".").pop()?.toUpperCase()}` : "Up to 4 MB · 2,000 rows per file"}</p>
              <div className="mt-3 flex flex-wrap justify-center gap-2">
                <button onClick={() => inputRef.current?.click()} className="btn btn-ghost text-xs">{file ? "Choose another file" : "Choose file"}</button>
                {file && <button onClick={reset} className="btn btn-ghost text-xs text-rose-600">Remove</button>}
              </div>
              <input ref={inputRef} type="file" accept=".csv,.xlsx,.xls,.xlsm" hidden onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ""; }} />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 px-3 py-2">
              <label className="flex items-center gap-2 text-sm"><span className="text-slate-600">If a product already exists</span>
                <select className="field !w-auto !py-1.5 text-sm" value={mode} onChange={(e) => { setMode(e.target.value as any); setResult(null); }}>
                  <option value="create">Skip it (create new only)</option>
                  <option value="upsert">Update it (match SKU or barcode)</option>
                </select></label>
              <div className="flex gap-2"><button onClick={() => downloadTemplate("xlsx")} className="text-xs font-semibold text-navy-700 underline">Excel template</button><button onClick={() => downloadTemplate("csv")} className="text-xs font-semibold text-navy-700 underline">CSV template</button></div>
            </div>

            {error && <p className="flex items-start gap-2 rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700"><AlertTriangle size={16} className="mt-0.5 shrink-0" />{error}</p>}

            {stats}

            {result?.errors?.length > 0 && (
              <div className="overflow-hidden rounded-xl border border-amber-200">
                <p className="flex items-center gap-2 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900"><AlertTriangle size={14} />{result.errors.length} row{result.errors.length === 1 ? "" : "s"} need attention</p>
                <div className="max-h-40 overflow-auto divide-y divide-amber-100 bg-white text-xs">
                  {result.errors.slice(0, 50).map((e: any, i: number) => <div key={i} className="flex gap-2 px-3 py-1.5"><span className="w-14 shrink-0 font-mono text-slate-400">Row {e.row}</span><span className="text-slate-700">{e.message}</span></div>)}
                </div>
              </div>
            )}

            {result?.preview?.length > 0 && (
              <div className="overflow-hidden rounded-xl border border-slate-200">
                <p className="flex items-center gap-2 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700"><CheckCircle2 size={14} className="text-emerald-600" />Preview — first {result.preview.length} rows</p>
                <div className="max-h-56 overflow-auto"><table className="w-full min-w-[560px] text-xs"><thead className="sticky top-0 bg-white text-left text-slate-500"><tr><th className="px-3 py-1.5">Row</th><th className="px-3 py-1.5">Action</th><th className="px-3 py-1.5">Kind</th><th className="px-3 py-1.5">Brand</th><th className="px-3 py-1.5">Model</th><th className="px-3 py-1.5 text-right">Price</th></tr></thead>
                  <tbody className="divide-y divide-slate-100">{result.preview.map((p: any) => <tr key={p.row}><td className="px-3 py-1.5 font-mono text-slate-400">{p.row}</td><td className="px-3 py-1.5"><span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${p.action === "skip" ? "bg-rose-100 text-rose-700" : p.action === "update" ? "bg-blue-100 text-blue-700" : "bg-emerald-100 text-emerald-700"}`}>{p.action}</span></td><td className="px-3 py-1.5">{p.kind}</td><td className="px-3 py-1.5">{p.brand || "—"}</td><td className="px-3 py-1.5 font-medium text-navy-900">{p.model}</td><td className="px-3 py-1.5 text-right">{p.selling_price}</td></tr>)}</tbody></table></div>
              </div>
            )}

            {result?.ok && !result.errors?.length && <p className="rounded-xl bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800">{result.ok}</p>}

            <p className="text-xs text-slate-500">Required columns: <b>kind</b>, <b>model</b> and <b>selling_price</b>. Use the template for all optional fields (brand, SKU, barcode, cost, stock, website flags and display placement).</p>
          </>
        )}
      </div>
    </Modal>
  );
}
