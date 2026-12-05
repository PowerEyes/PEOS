"use client";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Modal, useToast } from "@poweros/ui";
import { AlertTriangle, CheckCircle2, Copy, Loader2, Plus, RotateCcw, Save, Trash2 } from "lucide-react";
import { bulkSaveProducts } from "./products-actions";

type Row = {
  id: number;
  kind: string;
  brand: string;
  model: string;
  collection: string;
  gender: string;
  mrp: string;
  selling_price: string;
  tax_pct: string;
  barcode: string;
  opening_qty: string;
  reorder_level: string;
  cost_price: string;
};

const KINDS = ["frame", "sunglass", "contact_lens", "accessory"];
const DRAFT_KEY = "poweros_bulk_products_v1";
const blank = (id: number, kind = "frame"): Row => ({ id, kind, brand: "", model: "", collection: "", gender: "unisex", mrp: "", selling_price: "", tax_pct: "5", barcode: "", opening_qty: "", reorder_level: "", cost_price: "" });

const money = (v: string) => {
  const n = Number(String(v).replace(/[₹,\s]/g, ""));
  return Number.isFinite(n) ? n : 0;
};

export function BulkProductEntry({ open, onClose, brands, branches, defaultKind, canSeeCost }: {
  open: boolean; onClose: () => void; brands: { id: string; name: string }[]; branches: { id: string; name: string }[];
  defaultKind: string; canSeeCost?: boolean;
}) {
  const router = useRouter(), toast = useToast();
  const [rows, setRows] = useState<Row[]>(() => [blank(1)]);
  const [branch, setBranch] = useState(branches[0]?.id ?? "");
  const [saved, setSaved] = useState<any>(null);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const nextId = useRef(2);
  const tableRef = useRef<HTMLTableElement>(null);

  // Drafts are read after mount only, so server and first client render match.
  useEffect(() => {
    if (!open) return;
    setError(""); setSaved(null);
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      if (raw) {
        const d = JSON.parse(raw);
        if (Array.isArray(d?.rows) && d.rows.length) {
          const restored: Row[] = d.rows.slice(0, 100).map((r: any, i: number) => ({ ...blank(i + 1, defaultKind), ...r, id: i + 1 }));
          setRows(restored); nextId.current = restored.length + 1;
          if (d.branch && branches.some((b) => b.id === d.branch)) setBranch(d.branch);
          return;
        }
      }
    } catch { /* corrupt draft: start clean */ }
    setRows([blank(1, defaultKind)]); nextId.current = 2;
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  // Debounced draft autosave while the modal is open.
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => { try { localStorage.setItem(DRAFT_KEY, JSON.stringify({ rows, branch, at: Date.now() })); } catch { /* private mode */ } }, 500);
    return () => clearTimeout(t);
  }, [rows, branch, open]);

  // Keyboard: Ctrl/Cmd+Enter saves, Alt+N adds a row, Ctrl/Cmd+Z removes the last row.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); save(); }
      else if (e.altKey && (e.key === "n" || e.key === "N")) { e.preventDefault(); addRow(); }
      else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && (e.key === "z" || e.key === "Z")) {
        const el = document.activeElement as HTMLInputElement | null;
        if (el && (el.tagName === "INPUT" || el.tagName === "SELECT") && el.type !== "button") return;
        e.preventDefault(); undo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }); // re-bound each render so handlers see fresh state

  const set = (id: number, key: keyof Row, value: string) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, [key]: value } : r)));

  function addRow(copy?: Row) {
    const id = nextId.current++;
    const base = copy ? { ...copy, id, barcode: "" } : blank(id, defaultKind);
    setRows((rs) => [...rs, base]);
    requestAnimationFrame(() => {
      const input = tableRef.current?.querySelector<HTMLInputElement>(`input[data-row="${id}"]`);
      input?.focus();
    });
  }
  function copyLast() { const last = rows[rows.length - 1]; if (last) addRow(last); }
  function remove(id: number) { setRows((rs) => (rs.length > 1 ? rs.filter((r) => r.id !== id) : rs.map((r) => (r.id === id ? blank(id, defaultKind) : r)))); }
  function undo() { if (rows.length > 1) { setRows((rs) => rs.slice(0, -1)); toast("Last row removed"); } }

  const problems = useMemo(() => {
    const map = new Map<number, string>();
    const seen = new Map<string, number>();
    for (const r of rows) {
      if (!r.model.trim() && !r.brand && !r.selling_price) continue; // untouched blank row
      if (!r.model.trim()) { map.set(r.id, "Model is required"); continue; }
      if (money(r.selling_price) <= 0) { map.set(r.id, "Selling price is required"); continue; }
      if (r.opening_qty && (!Number.isInteger(Number(r.opening_qty)) || Number(r.opening_qty) < 0)) { map.set(r.id, "Opening qty must be a whole number"); continue; }
      const key = `${r.brand.trim().toLowerCase()}|${r.model.trim().toLowerCase()}`;
      if (seen.has(key)) map.set(r.id, `Duplicate of row ${seen.get(key)}`);
      else seen.set(key, rows.indexOf(r) + 1);
    }
    return map;
  }, [rows]);

  const filled = rows.filter((r) => r.model.trim() || r.brand.trim() || r.selling_price);
  const totalValue = filled.reduce((a, r) => a + money(r.selling_price), 0);

  function save() {
    if (!filled.length) { setError("Add at least one product."); return; }
    if (problems.size) { setError("Fix the highlighted rows before saving."); return; }
    setError("");
    start(async () => {
      const payload = filled.map((r) => ({
        kind: r.kind, brand: r.brand, model: r.model, collection: r.collection, gender: r.gender,
        mrp: r.mrp, selling_price: r.selling_price, tax_pct: r.tax_pct, barcode: r.barcode,
        opening_qty: r.opening_qty, opening_branch: branches.find((b) => b.id === branch)?.name ?? "",
        reorder_level: r.reorder_level, cost_price: r.cost_price,
      }));
      const res = await bulkSaveProducts({ rows: payload });
      if (res.error) { setError(res.error); setSaved(res); return; }
      setSaved(res);
      toast(res.ok ?? "Products saved");
      if ((res.created ?? 0) > 0) {
        try { localStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ }
        setRows([blank(nextId.current++, defaultKind)]);
        router.refresh();
      }
    });
  }

  const input = "w-full min-w-0 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm outline-none focus:border-gold-500 focus:ring-2 focus:ring-gold-200";

  return (
    <Modal open={open} onClose={onClose} title="Bulk product entry" subtitle="Type like a spreadsheet — one product per row. Drafts save automatically." wide
      footer={<div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-slate-500">{filled.length} row{filled.length === 1 ? "" : "s"} · {problems.size ? `${problems.size} to fix` : "ready"} · value {money(String(totalValue)).toLocaleString("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 })}</p>
        <div className="flex flex-wrap gap-2"><button onClick={onClose} className="btn btn-ghost">Close</button><button onClick={save} disabled={pending || !filled.length} className="btn btn-primary">{pending ? <><Loader2 size={15} className="animate-spin" />Saving…</> : <><Save size={15} />Save {filled.length || ""} product{filled.length === 1 ? "" : "s"}</>}</button></div>
      </div>}>
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-xs font-medium text-slate-600">Opening-stock branch
            <select className="field !w-auto !py-1.5 text-sm" value={branch} onChange={(e) => setBranch(e.target.value)}>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
          <span className="text-[11px] text-slate-400">Ctrl/⌘+Enter saves · Alt+N adds a row · Ctrl/⌘+Z removes the last row</span>
          <div className="ml-auto flex gap-1"><button onClick={() => addRow()} className="btn btn-ghost !py-1.5 text-xs"><Plus size={14} />Row</button><button onClick={copyLast} className="btn btn-ghost !py-1.5 text-xs"><Copy size={14} />Copy last</button><button onClick={undo} disabled={rows.length <= 1} className="btn btn-ghost !py-1.5 text-xs"><RotateCcw size={14} />Undo</button></div>
        </div>

        {error && <p className="flex items-start gap-2 rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700"><AlertTriangle size={16} className="mt-0.5 shrink-0" />{error}</p>}
        {saved?.ok && <p className="flex items-start gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800"><CheckCircle2 size={16} className="mt-0.5 shrink-0" />{saved.ok}</p>}

        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table ref={tableRef} className="w-full min-w-[980px] border-collapse text-sm">
            <thead className="bg-slate-50 text-left text-[11px] uppercase tracking-wide text-slate-500">
              <tr>{["#", "Kind", "Brand", "Model *", "Collection", "Gender", "MRP", "Selling *", "GST %", canSeeCost ? "Cost" : "", "Barcode", "Qty", "Reorder", ""].filter(Boolean).map((h) => <th key={h} className="whitespace-nowrap px-2 py-2 font-semibold">{h}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r, i) => {
                const bad = problems.get(r.id);
                return (
                  <tr key={r.id} className={bad ? "bg-rose-50/50" : ""}>
                    <td className="px-2 py-1 text-center text-xs text-slate-400">{i + 1}</td>
                    <td className="px-1 py-1"><select value={r.kind} onChange={(e) => set(r.id, "kind", e.target.value)} className={input}>{KINDS.map((k) => <option key={k} value={k}>{k.replace("_", " ")}</option>)}</select></td>
                    <td className="px-1 py-1"><input list="bulk-brands" value={r.brand} onChange={(e) => set(r.id, "brand", e.target.value)} placeholder="Brand" className={input} /></td>
                    <td className="px-1 py-1"><input data-row={r.id} value={r.model} onChange={(e) => set(r.id, "model", e.target.value)} placeholder={bad === "Model is required" ? "Required" : "Model"} className={`${input} ${bad === "Model is required" ? "border-rose-400" : ""}`} /></td>
                    <td className="px-1 py-1"><input value={r.collection} onChange={(e) => set(r.id, "collection", e.target.value)} className={input} /></td>
                    <td className="px-1 py-1"><select value={r.gender} onChange={(e) => set(r.id, "gender", e.target.value)} className={input}>{["men", "women", "unisex", "kids"].map((g) => <option key={g}>{g}</option>)}</select></td>
                    <td className="px-1 py-1"><input inputMode="decimal" value={r.mrp} onChange={(e) => set(r.id, "mrp", e.target.value)} className={input} /></td>
                    <td className="px-1 py-1"><input inputMode="decimal" value={r.selling_price} onChange={(e) => set(r.id, "selling_price", e.target.value)} placeholder="0" className={`${input} ${bad === "Selling price is required" ? "border-rose-400" : ""}`} /></td>
                    <td className="px-1 py-1"><select value={r.tax_pct} onChange={(e) => set(r.id, "tax_pct", e.target.value)} className={input}>{["0", "5", "12", "18", "28"].map((t) => <option key={t}>{t}</option>)}</select></td>
                    {canSeeCost && <td className="px-1 py-1"><input inputMode="decimal" value={r.cost_price} onChange={(e) => set(r.id, "cost_price", e.target.value)} className={input} /></td>}
                    <td className="px-1 py-1"><input value={r.barcode} onChange={(e) => set(r.id, "barcode", e.target.value)} placeholder="auto" className={input} /></td>
                    <td className="px-1 py-1"><input inputMode="numeric" value={r.opening_qty} onChange={(e) => set(r.id, "opening_qty", e.target.value)} placeholder="0" className={`${input} !w-16`} /></td>
                    <td className="px-1 py-1"><input inputMode="numeric" value={r.reorder_level} onChange={(e) => set(r.id, "reorder_level", e.target.value)} placeholder="0" className={`${input} !w-16`} /></td>
                    <td className="px-1 py-1"><button onClick={() => remove(r.id)} aria-label={`Remove row ${i + 1}`} className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"><Trash2 size={14} /></button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <datalist id="bulk-brands">{brands.map((b) => <option key={b.id} value={b.name} />)}</datalist>
        {badges(problems, rows)}
      </div>
    </Modal>
  );
}

function badges(problems: Map<number, string>, rows: Row[]) {
  const shown = rows.map((r, i) => ({ row: i + 1, message: problems.get(r.id) })).filter((x) => x.message);
  if (!shown.length) return <p className="text-xs text-slate-400">SKUs and barcodes are generated automatically. Leave barcode blank to reuse the SKU.</p>;
  return <div className="space-y-1 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">{shown.slice(0, 6).map((x) => <p key={x.row}><b>Row {x.row}:</b> {x.message}</p>)}{shown.length > 6 && <p>…and {shown.length - 6} more.</p>}</div>;
}
