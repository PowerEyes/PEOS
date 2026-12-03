"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@poweros/ui";
import { Layers3, PackagePlus, Search, SlidersHorizontal } from "lucide-react";
import { imgUrl } from "@/lib/image";
import { moveVariantStock, saveVariant } from "./actions";

type Form = {
  product_id: string; brand: string; model: string; color: string; color_code: string;
  size: string; eye: string; bridge: string; temple: string; sku: string; barcode: string;
  gtin: string; image: string; attributes: string;
};
const EMPTY: Form = {
  product_id: "", brand: "", model: "", color: "", color_code: "", size: "",
  eye: "", bridge: "", temple: "", sku: "", barcode: "", gtin: "", image: "", attributes: "{}",
};
const LABEL: Record<string, string> = {
  backroom: "Backroom", display: "Display", reserved: "Reserved",
  in_transit: "In transit", damaged: "Damaged", quarantine: "Quarantine",
};

export function VariantsView({ variants, balances, products, branches, locations }: {
  variants: any[]; balances: any[]; products: any[]; branches: any[]; locations: any[];
}) {
  const router = useRouter(); const toast = useToast();
  const [form, setForm] = useState<Form>(EMPTY);
  const [q, setQ] = useState(""); const [product, setProduct] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [branch, setBranch] = useState(branches[0]?.id ?? "");
  const [location, setLocation] = useState("");
  const [delta, setDelta] = useState("1");
  const [reason, setReason] = useState("purchase");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const set = (k: keyof Form, v: string) => setForm((f) => ({ ...f, [k]: v }));
  const bal = (id: string) => balances.filter((b: any) => b.variant_id === id);
  const sum = (rows: any[], kind: string) => rows
    .filter((b: any) => b.stock_locations?.kind === kind)
    .reduce((n: number, b: any) => n + (b.on_hand ?? 0), 0);

  const rows = useMemo(() => variants.filter((v: any) =>
    (!product || v.product_id === product) &&
    `${v.products?.brands?.name ?? v.brand ?? ""} ${v.model} ${v.color ?? ""} ${v.color_code ?? ""} ${v.size ?? ""} ${v.sku} ${v.barcode ?? ""}`
      .toLowerCase().includes(q.toLowerCase())), [variants, product, q]);

  const branchLocations = locations.filter((l: any) => !branch || l.branch_id === branch);
  const current = selected ? variants.find((v: any) => v.id === selected) : null;
  const currentBalances = selected ? bal(selected) : [];
  const locationLabel = (l: any) => `${l.code}${l.stock_locations?.kind ? ` · ${LABEL[l.stock_locations.kind] ?? l.stock_locations.kind}` : ""}`;
  const branchLabel = (id: string) => branches.find((b: any) => b.id === id)?.name ?? id.slice(0, 8);

  async function create(e: React.FormEvent) {
    e.preventDefault(); setBusy(true);
    let attributes: Record<string, unknown>;
    try {
      const parsed = JSON.parse(form.attributes || "{}");
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Attributes must be a JSON object.");
      attributes = parsed;
    } catch (err) { setBusy(false); return toast(err instanceof Error ? err.message : "Invalid attributes.", "err"); }
    const r = await saveVariant({ ...form, attributes });
    setBusy(false);
    if (r.error) return toast(r.error, "err");
    toast(r.ok ?? "Variant saved");
    setForm(EMPTY); router.refresh();
  }

  async function adjust(e: React.FormEvent) {
    e.preventDefault();
    if (!selected) return;
    const num = Number(delta);
    if (!Number.isInteger(num) || num === 0) return toast("Enter a whole quantity other than zero.", "err");
    const loc = location || branchLocations[0]?.id;
    if (!loc) return toast("Choose a stock location.", "err");
    setBusy(true);
    const r = await moveVariantStock({ variant_id: selected, branch_id: branch, location_id: loc, delta: num, reason, note: note || null });
    setBusy(false);
    if (r.error) return toast(r.error, "err");
    toast(r.ok ?? "Stock updated"); setNote(""); router.refresh();
  }

  return (<div className="space-y-4">
    <div className="card p-5">
      <div className="mb-4 flex items-center gap-2"><PackagePlus size={18} className="text-gold-600" /><h2 className="font-semibold">New sellable variant</h2></div>
      <form onSubmit={create} className="grid gap-3 md:grid-cols-4">
        <label className="space-y-1 md:col-span-2"><span className="text-xs font-medium text-slate-500">Parent product</span>
          <select className="field" required value={form.product_id} onChange={(e) => {
            const p = products.find((x: any) => x.id === e.target.value);
            setForm((f) => ({ ...f, product_id: e.target.value, model: p?.model ?? f.model, brand: p?.brands?.name ?? f.brand }));
          }}><option value="">Choose a product…</option>{products.map((p: any) => <option key={p.id} value={p.id}>{p.brands?.name ?? ""} {p.model} · {p.sku}</option>)}</select></label>
        <label className="space-y-1"><span className="text-xs font-medium text-slate-500">Brand</span><input className="field" value={form.brand} onChange={(e) => set("brand", e.target.value)} /></label>
        <label className="space-y-1"><span className="text-xs font-medium text-slate-500">Model</span><input className="field" required value={form.model} onChange={(e) => set("model", e.target.value)} /></label>
        <label className="space-y-1"><span className="text-xs font-medium text-slate-500">Colour</span><input className="field" value={form.color} onChange={(e) => set("color", e.target.value)} /></label>
        <label className="space-y-1"><span className="text-xs font-medium text-slate-500">Colour code</span><input className="field" value={form.color_code} onChange={(e) => set("color_code", e.target.value)} placeholder="e.g. BLK-01" /></label>
        <label className="space-y-1"><span className="text-xs font-medium text-slate-500">Size</span><input className="field" value={form.size} onChange={(e) => set("size", e.target.value)} /></label>
        <label className="space-y-1"><span className="text-xs font-medium text-slate-500">Eye / bridge / temple</span>
          <div className="grid grid-cols-3 gap-2">
            <input className="field" value={form.eye} onChange={(e) => set("eye", e.target.value)} placeholder="54" />
            <input className="field" value={form.bridge} onChange={(e) => set("bridge", e.target.value)} placeholder="18" />
            <input className="field" value={form.temple} onChange={(e) => set("temple", e.target.value)} placeholder="140" />
          </div></label>
        <label className="space-y-1"><span className="text-xs font-medium text-slate-500">Variant SKU</span><input className="field" required value={form.sku} onChange={(e) => set("sku", e.target.value)} /></label>
        <label className="space-y-1"><span className="text-xs font-medium text-slate-500">Barcode</span><input className="field" value={form.barcode} onChange={(e) => set("barcode", e.target.value)} /></label>
        <label className="space-y-1"><span className="text-xs font-medium text-slate-500">GTIN (optional)</span><input className="field" value={form.gtin} onChange={(e) => set("gtin", e.target.value)} /></label>
        <label className="space-y-1"><span className="text-xs font-medium text-slate-500">Image path</span><input className="field" value={form.image} onChange={(e) => set("image", e.target.value)} /></label>
        <label className="space-y-1 md:col-span-2"><span className="text-xs font-medium text-slate-500">Attributes (JSON, e.g. finish/vendor)</span>
          <textarea className="field" rows={2} value={form.attributes} onChange={(e) => set("attributes", e.target.value)} /></label>
        <div className="flex items-end md:col-span-2"><button disabled={busy} className="btn btn-primary disabled:opacity-50"><PackagePlus size={15} />{busy ? "Saving…" : "Create variant"}</button></div>
      </form>
    </div>

    <div className="flex flex-wrap items-center gap-2">
      <div className="relative w-full sm:w-72"><Search size={16} className="absolute left-3 top-3 text-slate-400" />
        <input className="field pl-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search SKU, colour, size, model…" /></div>
      <select className="field" value={product} onChange={(e) => setProduct(e.target.value)}><option value="">All products</option>{products.map((p: any) => <option key={p.id} value={p.id}>{p.brands?.name ?? ""} {p.model}</option>)}</select>
      <span className="ml-auto text-sm text-slate-500">{rows.length} variant{rows.length === 1 ? "" : "s"}</span>
    </div>

    {rows.length === 0 ? <div className="card p-10 text-center text-slate-500"><Layers3 className="mx-auto mb-2" />No variants yet. The existing catalogue is backfilled as one default variant per product.</div> :
      <div className="card overflow-x-auto p-0"><table className="w-full min-w-[980px] text-sm">
        <thead><tr className="border-b border-slate-100 text-left text-xs uppercase tracking-wide text-slate-400">
          <th className="px-4 py-3">Variant</th><th className="px-4 py-3">SKU / barcode</th><th className="px-4 py-3">Fit</th>
          <th className="px-4 py-3">Balances</th><th className="px-4 py-3">Total / available</th><th className="px-4 py-3" /></tr></thead>
        <tbody>{rows.map((v: any) => { const b = bal(v.id); const total = b.reduce((n: number, x: any) => n + (x.on_hand ?? 0), 0);
          const available = b.reduce((n: number, x: any) => n + (x.available ?? 0), 0);
          return (<tr key={v.id} className={`border-b border-slate-50 last:border-0 ${selected === v.id ? "bg-amber-50/50" : ""}`}>
            <td className="px-4 py-3"><div className="flex items-center gap-2">
              {v.image ? <img src={imgUrl(v.image)} alt="" className="h-9 w-9 rounded object-contain" /> : <span className="grid h-9 w-9 place-items-center rounded bg-slate-100 text-slate-400"><Layers3 size={16} /></span>}
              <div><p className="font-medium text-navy-900">{v.products?.brands?.name ?? v.brand ?? ""} {v.model}</p>
                <p className="text-xs text-slate-400">{[v.color, v.color_code, v.size].filter(Boolean).join(" · ") || "Default variant"}</p></div></div></td>
            <td className="px-4 py-3"><p className="font-mono text-xs">{v.sku}</p><p className="text-xs text-slate-400">{v.barcode || "—"}{v.gtin ? ` · GTIN ${v.gtin}` : ""}</p></td>
            <td className="px-4 py-3 text-xs text-slate-600">{[v.eye, v.bridge, v.temple].filter(Boolean).join(" – ") || "—"}</td>
            <td className="px-4 py-3"><div className="flex flex-wrap gap-1">{b.length === 0 ? <span className="text-xs text-slate-400">No stock recorded</span> : b.map((x: any) => (
              <span key={x.id} className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${x.stock_locations?.kind === "display" ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-600"}`}>
                {branchLabel(x.branch_id)} · {locationLabel(x)}: {x.on_hand}</span>))}</div></td>
            <td className="px-4 py-3"><p className="font-semibold">{total} on hand</p><p className="text-xs text-slate-400">{available} available</p></td>
            <td className="px-4 py-3 text-right"><button onClick={() => setSelected(v.id)} className="btn btn-ghost !py-1.5"><SlidersHorizontal size={14} />Adjust</button></td>
          </tr>); })}</tbody></table></div>}

    {current && <div className="card p-5">
      <div className="mb-3 flex items-center justify-between"><div><h3 className="font-semibold">Adjust {current.sku}</h3>
        <p className="text-xs text-slate-500">On hand by kind — display: {sum(currentBalances, "display")} · backroom: {sum(currentBalances, "backroom")} · reserved: {sum(currentBalances, "reserved")} · damaged: {sum(currentBalances, "damaged")} · quarantine: {sum(currentBalances, "quarantine")}</p></div>
        <button className="text-xs text-slate-400 underline" onClick={() => setSelected(null)}>Close</button></div>
      <form onSubmit={adjust} className="grid gap-2 sm:grid-cols-6">
        <select className="field" value={branch} onChange={(e) => { setBranch(e.target.value); setLocation(""); }}>{branches.map((b: any) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
        <select className="field" value={location || branchLocations[0]?.id || ""} onChange={(e) => setLocation(e.target.value)}>
          <option value="">Choose location…</option>{branchLocations.map((l: any) => <option key={l.id} value={l.id}>{l.code} · {LABEL[l.kind] ?? l.kind}</option>)}</select>
        <input className="field" type="number" value={delta} onChange={(e) => setDelta(e.target.value)} aria-label="Quantity" />
        <select className="field" value={reason} onChange={(e) => setReason(e.target.value)}>
          {["purchase", "opening", "sale", "return", "adjustment", "damage", "repair_consumption"].map((r) => <option key={r} value={r}>{r.replace(/_/g, " ")}</option>)}</select>
        <input className="field" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note / source" />
        <button disabled={busy} className="btn btn-primary disabled:opacity-50">Apply</button>
      </form>
      <p className="mt-2 text-xs text-slate-400">Positive quantities add to the chosen location; negative quantities consume from it. Display is a stock location, so this never creates extra on-hand stock.</p>
    </div>}
  </div>);
}
