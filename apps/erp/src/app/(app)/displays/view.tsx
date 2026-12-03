"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@poweros/ui";
import {
  ArrowRightLeft, Camera, Check, Grid3X3, Layers3, MoveRight, Plus, QrCode,
  ScanBarcode, Trash2, Warehouse,
} from "lucide-react";
import { imgUrl } from "@/lib/image";
import { CameraScanner } from "@/components/CameraScanner";
import {
  batchPlaceDisplay, createDisplayNode, moveDisplayPlacement, placeDisplayUnit,
  quickFillDisplay, removeDisplayPlacement, saveDisplayLayout, scanDisplay, updateDisplaySlot,
} from "./actions";

const LEVELS = ["floor", "zone", "wall", "rack", "shelf", "slot"] as const;
const TYPES = ["men", "women", "kids", "sunglasses", "mixed"] as const;
const LABEL: Record<string, string> = {
  backroom: "Backroom", display: "Display", reserved: "Reserved",
  in_transit: "In transit", damaged: "Damaged", quarantine: "Quarantine",
};
const titleCase = (s: string) => s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

export function DisplaysView({ scope, currentUser, branches, nodes, slots, placements, variants, balances, locations, layouts, audits }: {
  scope: string | null; currentUser: string; branches: any[]; nodes: any[]; slots: any[];
  placements: any[]; variants: any[]; balances: any[]; locations: any[]; layouts: any[]; audits: any[];
}) {
  const router = useRouter(); const toast = useToast();
  const [branch, setBranch] = useState(scope ?? branches[0]?.id ?? "");
  const [cam, setCam] = useState(false); const [busy, setBusy] = useState(false);
  const [scanCode, setScanCode] = useState(""); const [scanResult, setScanResult] = useState<any>(null);

  const [node, setNode] = useState({ level: "floor" as (typeof LEVELS)[number], parent_id: "", code: "", label: "", display_type: "mixed" as (typeof TYPES)[number], capacity: "", width_mm: "", height_mm: "", depth_mm: "" });
  const [editSlot, setEditSlot] = useState<string | null>(null);
  const [slotForm, setSlotForm] = useState({ capacity: "", qr_token: "" });
  const [placeSlot, setPlaceSlot] = useState(""); const [placeVariant, setPlaceVariant] = useState(""); const [placeRef, setPlaceRef] = useState(""); const [placeNote, setPlaceNote] = useState("");
  const [moveFrom, setMoveFrom] = useState(""); const [moveTo, setMoveTo] = useState(""); const [moveNote, setMoveNote] = useState("");
  const [removeFrom, setRemoveFrom] = useState(""); const [disposition, setDisposition] = useState("backroom"); const [removeDoc, setRemoveDoc] = useState("");
  const [batchCodes, setBatchCodes] = useState(""); const [quickCount, setQuickCount] = useState("2");
  const [layoutText, setLayoutText] = useState<string | null>(null);

  const branchNodes = useMemo(() => nodes.filter((n) => !branch || n.branch_id === branch), [nodes, branch]);
  const branchSlots = useMemo(() => slots.filter((s) => !branch || s.branch_id === branch), [slots, branch]);
  const branchPlacements = useMemo(() => placements.filter((p) => !branch || p.branch_id === branch), [placements, branch]);
  const branchLocations = locations.filter((l) => !branch || l.branch_id === branch);
  const nodeLabel = (id: string) => nodes.find((n) => n.id === id)?.label ?? nodes.find((n) => n.id === id)?.code ?? id.slice(0, 8);
  const slotLabel = (s: any) => s.display_hierarchy?.label || s.code;
  const variantLabel = (v: any) => `${v.products?.brands?.name ?? v.brand ?? ""} ${v.model}${v.color ? ` · ${v.color}` : ""}${v.size ? ` · ${v.size}` : ""}`.trim();
  const variantOf = (id: string) => variants.find((v) => v.id === id);
  const occupancy = (slotId: string) => branchPlacements.filter((p) => p.slot_id === slotId).length;
  const parentOptions = branchNodes.filter((n) => LEVELS.indexOf(n.level) < LEVELS.indexOf(node.level));

  const summary = useMemo(() => variants.map((v) => {
    const rows = balances.filter((b: any) => b.variant_id === v.id && (!branch || b.branch_id === branch));
    const mine = branchPlacements.filter((p: any) => p.variant_id === v.id);
    const kind = (k: string) => rows.filter((b: any) => b.stock_locations?.kind === k).reduce((n: number, b: any) => n + (b.on_hand ?? 0), 0);
    const reserved = rows.filter((b: any) => b.stock_locations?.kind === "reserved").reduce((n: number, b: any) => n + (b.reserved ?? 0), 0);
    const oldest = mine.length ? mine.reduce((a, p) => (p.placed_at < a ? p.placed_at : a), mine[0].placed_at) : null;
    const age = oldest ? Math.floor((Date.now() - new Date(oldest).getTime()) / 86400000) : null;
    return { variant: v, displayed: mine.length, displayOnHand: kind("display"), backroom: kind("backroom"),
      reserved, damaged: kind("damaged"), quarantine: kind("quarantine"), mismatch: mine.length - kind("display"), age };
  }).filter((r) => r.displayed > 0 || r.displayOnHand > 0 || r.backroom > 0 || r.reserved > 0), [variants, balances, branchPlacements, branch]);

  const activeLayout = layouts.find((l) => l.branch_id === branch)?.layout;
  function chooseBranch(id: string) { setBranch(id); setPlaceSlot(""); setMoveFrom(""); setRemoveFrom(""); setEditSlot(null); setLayoutText(null); }

  async function run(fn: () => Promise<{ error?: string; ok?: string; data?: any }>, success?: (r: any) => void) {
    setBusy(true); const r = await fn(); setBusy(false);
    if (r.error) return toast(r.error, "err");
    toast(r.ok ?? "Saved"); success?.(r); router.refresh();
  }

  async function doScan(code: string, source: "manual" | "camera" | "barcode" = "manual") {
    if (!code.trim()) return;
    await run(() => scanDisplay(code.trim().toUpperCase(), source, branch || undefined), (r) => {
      setScanResult(r.data); setScanCode(code.trim().toUpperCase());
      if (r.data?.slot_id) setPlaceSlot(r.data.slot_id);
      if (r.data?.placement_id) setMoveFrom(r.data.placement_id);
      if (r.data?.variant_id && !r.data?.placement_id) { setPlaceVariant(r.data.variant_id); setPlaceRef(code.trim().toUpperCase()); }
    });
  }

  async function addNode(e: React.FormEvent) {
    e.preventDefault();
    await run(() => createDisplayNode({
      ...node, branch_id: branch, parent_id: node.parent_id || null,
      capacity: node.capacity === "" ? null : Number(node.capacity),
      width_mm: node.width_mm === "" ? null : Number(node.width_mm),
      height_mm: node.height_mm === "" ? null : Number(node.height_mm),
      depth_mm: node.depth_mm === "" ? null : Number(node.depth_mm),
    }), () => setNode({ ...node, code: "", label: "" }));
  }

  async function saveSlot(s: any) {
    await run(() => updateDisplaySlot({
      slot_id: s.id, capacity: Number(slotForm.capacity || s.capacity),
      qr_token: slotForm.qr_token || null,
    }), () => { setEditSlot(null); setSlotForm({ capacity: "", qr_token: "" }); });
  }

  async function place(e: React.FormEvent) {
    e.preventDefault();
    if (!placeSlot) return toast("Choose a slot.", "err");
    await run(() => placeDisplayUnit({
      branch_id: branch, slot_id: placeSlot, variant_id: placeVariant || undefined,
      physical_unit_ref: placeRef, note: placeNote || null,
    }), () => { setPlaceRef(""); setPlaceNote(""); });
  }

  async function move(e: React.FormEvent) {
    e.preventDefault();
    if (!moveFrom || !moveTo) return toast("Choose the current placement and a target slot.", "err");
    await run(() => moveDisplayPlacement({ branch_id: branch, placement_id: moveFrom, target_slot_id: moveTo, note: moveNote || null }),
      () => { setMoveFrom(""); setMoveTo(""); setMoveNote(""); });
  }

  async function remove(e: React.FormEvent) {
    e.preventDefault();
    if (!removeFrom) return toast("Choose a placement to remove.", "err");
    await run(() => removeDisplayPlacement({ branch_id: branch, placement_id: removeFrom, disposition, source_document: removeDoc || null }),
      () => { setRemoveFrom(""); setRemoveDoc(""); });
  }

  async function batch(e: React.FormEvent) {
    e.preventDefault();
    const codes = batchCodes.split(/[\n,]+/).map((c) => c.trim()).filter(Boolean);
    if (!codes.length || !placeSlot) return toast("Choose a slot and enter at least one frame code.", "err");
    await run(() => batchPlaceDisplay({ branch_id: branch, slot_id: placeSlot, variant_id: placeVariant || undefined, codes }),
      () => setBatchCodes(""));
  }

  async function fill(e: React.FormEvent) {
    e.preventDefault();
    if (!placeSlot || !placeVariant) return toast("Choose a slot and a variant to quick-fill.", "err");
    await run(() => quickFillDisplay({ branch_id: branch, slot_id: placeSlot, variant_id: placeVariant, count: Number(quickCount) }));
  }

  async function saveLayout(e: React.FormEvent) {
    e.preventDefault();
    let parsed: unknown;
    try { parsed = JSON.parse(layoutText || "{}"); } catch { return toast("Layout must be valid JSON.", "err"); }
    await run(() => saveDisplayLayout(branch, parsed));
  }

  return (<div className="mx-auto max-w-7xl space-y-5">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div><h1 className="font-display text-3xl font-semibold">Visual Display Management</h1>
        <p className="text-slate-500">Floor → zone → wall → rack → shelf → slot. Display is a stock location, never extra on-hand.</p></div>
      <select className="field w-56" value={branch} onChange={(e) => chooseBranch(e.target.value)} aria-label="Branch">
        {branches.map((b: any) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
    </div>
    {scope === null && <p className="text-xs text-amber-700">Showing one branch at a time. Switch the branch selector to manage another layout.</p>}

    <div className="grid gap-4 lg:grid-cols-3">
      <section className="card p-5 lg:col-span-2">
        <div className="mb-3 flex items-center justify-between"><h2 className="flex items-center gap-2 font-semibold"><Layers3 size={18} className="text-gold-600" />Hierarchy</h2>
          <span className="text-xs text-slate-400">{branchNodes.length} nodes · {branchSlots.length} slots</span></div>
        <form onSubmit={addNode} className="grid gap-2 sm:grid-cols-4">
          <select className="field" value={node.level} onChange={(e) => setNode({ ...node, level: e.target.value as any, parent_id: "" })}>
            {LEVELS.map((l) => <option key={l} value={l}>{titleCase(l)}</option>)}</select>
          <select className="field" value={node.parent_id} onChange={(e) => setNode({ ...node, parent_id: e.target.value })}>
            <option value="">{node.level === "floor" ? "No parent (root)" : "Choose parent…"}</option>
            {parentOptions.map((n) => <option key={n.id} value={n.id}>{titleCase(n.level)} · {n.label}</option>)}</select>
          <input className="field" required placeholder="Code" value={node.code} onChange={(e) => setNode({ ...node, code: e.target.value.toUpperCase() })} />
          <input className="field" required placeholder="Label" value={node.label} onChange={(e) => setNode({ ...node, label: e.target.value })} />
          <select className="field" value={node.display_type} onChange={(e) => setNode({ ...node, display_type: e.target.value as any })}>
            {TYPES.map((t) => <option key={t} value={t}>{titleCase(t)}</option>)}</select>
          <input className="field" type="number" min={0} placeholder="Capacity" value={node.capacity} onChange={(e) => setNode({ ...node, capacity: e.target.value })} />
          <input className="field" type="number" min={0} placeholder="W mm" value={node.width_mm} onChange={(e) => setNode({ ...node, width_mm: e.target.value })} />
          <input className="field" type="number" min={0} placeholder="H mm" value={node.height_mm} onChange={(e) => setNode({ ...node, height_mm: e.target.value })} />
          <div className="sm:col-span-4"><button disabled={busy} className="btn btn-primary"><Plus size={15} />Add {node.level === "slot" ? "slot" : "node"}</button></div>
        </form>
        <div className="mt-4 max-h-72 overflow-y-auto rounded-xl border border-slate-100">
          {branchNodes.length === 0 ? <p className="p-4 text-sm text-slate-500">No display nodes yet. Start with a floor, then add zones, walls, racks, shelves and slots.</p> :
            <table className="w-full text-sm"><tbody>{branchNodes.map((n) => (
              <tr key={n.id} className="border-b border-slate-50 last:border-0">
                <td className="px-3 py-2"><span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">{titleCase(n.level)}</span></td>
                <td className="px-3 py-2 font-medium">{n.label}</td><td className="px-3 py-2 text-xs text-slate-400">{n.code}{n.parent_id ? ` · under ${nodeLabel(n.parent_id)}` : ""}</td>
                <td className="px-3 py-2 text-xs text-slate-400">{titleCase(n.display_type)}</td>
              </tr>))}</tbody></table>}
        </div>
      </section>

      <section className="card p-5">
        <div className="mb-3 flex items-center justify-between"><h2 className="flex items-center gap-2 font-semibold"><QrCode size={18} className="text-gold-600" />Scan</h2>
          <button type="button" className="btn btn-ghost !py-1.5" onClick={() => setCam(true)}><Camera size={15} />Camera</button></div>
        <div className="flex gap-2"><input className="field" value={scanCode} onChange={(e) => setScanCode(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") doScan(scanCode, "barcode"); }} placeholder="Frame barcode or slot QR" />
          <button disabled={busy} className="btn btn-primary" onClick={() => doScan(scanCode, "barcode")}><ScanBarcode size={15} /></button></div>
        {scanResult && <div className="mt-3 rounded-xl bg-slate-50 p-3 text-xs">
          <p className="font-semibold">{titleCase(scanResult.kind ?? "unknown")} · {scanResult.code}</p>
          <p className="text-slate-500">{scanResult.slot_id ? `Slot: ${slotLabel(slots.find((s: any) => s.id === scanResult.slot_id) ?? { code: scanResult.slot_id })}` : "No slot matched"}</p>
          <p className="text-slate-500">{scanResult.variant_id ? `Variant: ${variantLabel(variantOf(scanResult.variant_id) ?? { model: scanResult.variant_id })}` : "No frame matched"}</p>
        </div>}
        <CameraScanner open={cam} onClose={() => setCam(false)} onResult={(code) => { setCam(false); doScan(code, "camera"); }} />
      </section>
    </div>

    <section className="card overflow-x-auto p-0">
      <div className="flex items-center justify-between px-5 py-4"><h2 className="flex items-center gap-2 font-semibold"><Grid3X3 size={18} className="text-gold-600" />Slots & planogram</h2>
        <span className="text-xs text-slate-400">Click a slot to edit capacity / QR label</span></div>
      {branchSlots.length === 0 ? <p className="px-5 pb-5 text-sm text-slate-500">Create a shelf node to generate slots.</p> :
        <table className="w-full min-w-[760px] text-sm"><thead><tr className="border-y border-slate-100 text-left text-xs uppercase tracking-wide text-slate-400">
          <th className="px-5 py-2">Slot</th><th className="px-5 py-2">Branch</th><th className="px-5 py-2">Type</th><th className="px-5 py-2">Occupancy</th><th className="px-5 py-2">QR</th></tr></thead>
          <tbody>{branchSlots.map((s: any) => { const occ = occupancy(s.id); return (<tr key={s.id} className="border-b border-slate-50 last:border-0">
            <td className="px-5 py-2.5"><button className="text-left font-medium hover:underline" onClick={() => { setEditSlot(s.id); setSlotForm({ capacity: String(s.capacity), qr_token: s.qr_token }); setPlaceSlot(s.id); }}>{slotLabel(s)} <span className="text-xs text-slate-400">{s.code}</span></button></td>
            <td className="px-5 py-2.5 text-xs text-slate-500">{branches.find((b: any) => b.id === s.branch_id)?.name ?? "—"}</td>
            <td className="px-5 py-2.5 text-xs">{titleCase(s.display_hierarchy?.display_type ?? "mixed")}</td>
            <td className="px-5 py-2.5"><div className="flex items-center gap-2"><div className="h-2 w-24 overflow-hidden rounded-full bg-slate-100"><div className={`h-full ${occ > s.capacity ? "bg-rose-500" : "bg-gold-500"}`} style={{ width: `${Math.min(100, (occ / Math.max(s.capacity, 1)) * 100)}%` }} /></div>
              <span className="text-xs text-slate-500">{occ} / {s.capacity}</span></div></td>
            <td className="px-5 py-2.5 font-mono text-[11px] text-slate-400">{s.qr_token}</td>
          </tr>); })}</tbody></table>}
      {editSlot && <div className="flex flex-wrap items-end gap-2 border-t border-slate-100 bg-amber-50/40 px-5 py-3">
        <label className="space-y-1"><span className="text-xs font-medium text-slate-500">Capacity</span><input className="field" type="number" min={1} value={slotForm.capacity} onChange={(e) => setSlotForm({ ...slotForm, capacity: e.target.value })} /></label>
        <label className="space-y-1"><span className="text-xs font-medium text-slate-500">QR token</span><input className="field" value={slotForm.qr_token} onChange={(e) => setSlotForm({ ...slotForm, qr_token: e.target.value })} /></label>
        <button disabled={busy} className="btn btn-primary !py-2" onClick={() => saveSlot(slots.find((s: any) => s.id === editSlot))}><Check size={15} />Save slot</button>
        <button className="text-xs text-slate-500 underline" onClick={() => setEditSlot(null)}>Cancel</button>
      </div>}
    </section>

    <div className="grid gap-4 lg:grid-cols-2">
      <section className="card p-5">
        <h2 className="mb-3 flex items-center gap-2 font-semibold"><Plus size={18} className="text-gold-600" />Place / quick-fill</h2>
        <form onSubmit={place} className="grid gap-2 sm:grid-cols-2">
          <select className="field" value={placeSlot} onChange={(e) => setPlaceSlot(e.target.value)}><option value="">Choose slot…</option>{branchSlots.map((s: any) => <option key={s.id} value={s.id}>{slotLabel(s)} · {s.code}</option>)}</select>
          <select className="field" value={placeVariant} onChange={(e) => setPlaceVariant(e.target.value)}><option value="">Scan variant or choose…</option>{variants.map((v: any) => <option key={v.id} value={v.id}>{variantLabel(v)} · {v.sku}</option>)}</select>
          <input className="field sm:col-span-2" placeholder="Physical frame barcode / unit ref" value={placeRef} onChange={(e) => setPlaceRef(e.target.value)} />
          <input className="field sm:col-span-2" placeholder="Note (optional)" value={placeNote} onChange={(e) => setPlaceNote(e.target.value)} />
          <button disabled={busy} className="btn btn-primary sm:col-span-2">Place one frame</button>
        </form>
        <div className="mt-4 grid gap-2 border-t border-slate-100 pt-4 sm:grid-cols-2">
          <form onSubmit={batch} className="space-y-2"><label className="text-xs font-medium text-slate-500">Batch scanned codes (one per line)</label>
            <textarea className="field" rows={3} value={batchCodes} onChange={(e) => setBatchCodes(e.target.value)} placeholder="FRM-0001&#10;FRM-0002" />
            <button disabled={busy} className="btn btn-ghost !py-2">Batch place</button></form>
          <form onSubmit={fill} className="space-y-2"><label className="text-xs font-medium text-slate-500">Quick-fill (auto unit refs)</label>
            <input className="field" type="number" min={1} max={50} value={quickCount} onChange={(e) => setQuickCount(e.target.value)} />
            <button disabled={busy} className="btn btn-ghost !py-2">Quick-fill slot</button></form>
        </div>
      </section>

      <section className="card p-5">
        <h2 className="mb-3 flex items-center justify-between font-semibold"><span className="flex items-center gap-2"><ArrowRightLeft size={18} className="text-gold-600" />Move & remove</span>
          <span className="text-xs font-normal text-slate-400">{branchPlacements.length} active placements</span></h2>
        <form onSubmit={move} className="grid gap-2 sm:grid-cols-2">
          <select className="field sm:col-span-2" value={moveFrom} onChange={(e) => setMoveFrom(e.target.value)}><option value="">Choose placed frame…</option>
            {branchPlacements.map((p: any) => <option key={p.id} value={p.id}>{p.physical_unit_ref} · {slotLabel(slots.find((s: any) => s.id === p.slot_id) ?? { code: "?" })}</option>)}</select>
          <select className="field" value={moveTo} onChange={(e) => setMoveTo(e.target.value)}><option value="">Target slot…</option>{branchSlots.map((s: any) => <option key={s.id} value={s.id}>{slotLabel(s)} · {s.code}</option>)}</select>
          <input className="field" placeholder="Note (optional)" value={moveNote} onChange={(e) => setMoveNote(e.target.value)} />
          <button disabled={busy} className="btn btn-primary sm:col-span-2"><MoveRight size={15} />Move frame</button>
        </form>
        <form onSubmit={remove} className="mt-4 grid gap-2 border-t border-slate-100 pt-4 sm:grid-cols-2">
          <select className="field sm:col-span-2" value={removeFrom} onChange={(e) => setRemoveFrom(e.target.value)}><option value="">Choose placed frame…</option>
            {branchPlacements.map((p: any) => <option key={p.id} value={p.id}>{p.physical_unit_ref} · {slotLabel(slots.find((s: any) => s.id === p.slot_id) ?? { code: "?" })}</option>)}</select>
          <select className="field" value={disposition} onChange={(e) => setDisposition(e.target.value)}>
            <option value="backroom">Return to backroom</option><option value="sale">Sold (decrement stock)</option><option value="damage">Move to damaged</option></select>
          <input className="field" placeholder="Source document (optional)" value={removeDoc} onChange={(e) => setRemoveDoc(e.target.value)} />
          <button disabled={busy} className="btn btn-ghost sm:col-span-2"><Trash2 size={15} />Remove from slot</button>
        </form>
        <div className="mt-4 max-h-56 overflow-y-auto rounded-xl border border-slate-100">
          {branchPlacements.length === 0 ? <p className="p-3 text-xs text-slate-500">No frames placed yet.</p> : branchPlacements.map((p: any) => {
            const v = variantOf(p.variant_id); const days = Math.floor((Date.now() - new Date(p.placed_at).getTime()) / 86400000);
            return (<div key={p.id} className="flex items-center gap-2 border-b border-slate-50 px-3 py-2 text-xs last:border-0">
              {v?.image ? <img src={imgUrl(v.image)} alt="" className="h-8 w-8 rounded object-contain" /> : <span className="grid h-8 w-8 place-items-center rounded bg-slate-100 text-slate-400"><Layers3 size={14} /></span>}
              <div className="min-w-0 flex-1"><p className="truncate font-medium">{v ? variantLabel(v) : p.variant_id}</p><p className="text-slate-400">{p.physical_unit_ref} · {slotLabel(slots.find((s: any) => s.id === p.slot_id) ?? { code: "?" })} · placed by {p.placed_by === currentUser ? "you" : p.placed_by?.slice(0, 8) ?? "—"}</p></div>
              <span className={days > 30 ? "font-medium text-rose-600" : "text-slate-400"}>{days}d</span>
            </div>); })}
        </div>
      </section>
    </div>

    <section className="card overflow-x-auto p-0">
      <div className="px-5 py-4"><h2 className="flex items-center gap-2 font-semibold"><Warehouse size={18} className="text-gold-600" />Displayed vs backroom vs reserved</h2>
        <p className="text-xs text-slate-500">Count mismatch compares active placements with display-location on-hand. Aging is the oldest active placement.</p></div>
      {summary.length === 0 ? <p className="px-5 pb-5 text-sm text-slate-500">No stock balances for this branch yet.</p> :
        <table className="w-full min-w-[900px] text-sm"><thead><tr className="border-y border-slate-100 text-left text-xs uppercase tracking-wide text-slate-400">
          <th className="px-5 py-2">Variant</th><th className="px-5 py-2">Displayed</th><th className="px-5 py-2">Display stock</th><th className="px-5 py-2">Backroom</th>
          <th className="px-5 py-2">Reserved</th><th className="px-5 py-2">Damaged / quarantine</th><th className="px-5 py-2">Mismatch</th><th className="px-5 py-2">Age</th></tr></thead>
          <tbody>{summary.map((r) => (<tr key={r.variant.id} className="border-b border-slate-50 last:border-0">
            <td className="px-5 py-2.5"><p className="font-medium">{variantLabel(r.variant)}</p><p className="text-xs text-slate-400">{r.variant.sku}</p></td>
            <td className="px-5 py-2.5 font-semibold">{r.displayed}</td><td className="px-5 py-2.5">{r.displayOnHand}</td>
            <td className="px-5 py-2.5">{r.backroom}</td><td className="px-5 py-2.5">{r.reserved}</td>
            <td className="px-5 py-2.5">{r.damaged} / {r.quarantine}</td>
            <td className="px-5 py-2.5">{r.mismatch === 0 ? <span className="text-emerald-600">OK</span> : <span className="font-medium text-rose-600">{r.mismatch > 0 ? "+" : ""}{r.mismatch}</span>}</td>
            <td className="px-5 py-2.5">{r.age === null ? "—" : `${r.age}d`}</td>
          </tr>))}</tbody></table>}
    </section>

    <div className="grid gap-4 lg:grid-cols-2">
      <section className="card p-5"><h2 className="mb-2 font-semibold">Branch layout (DISP-009)</h2>
        <form onSubmit={saveLayout} className="space-y-2"><textarea className="field" rows={6} value={layoutText ?? JSON.stringify(activeLayout ?? {}, null, 2)} onChange={(e) => setLayoutText(e.target.value)} />
          <button disabled={busy} className="btn btn-ghost !py-2">Save layout JSON</button></form>
        <p className="mt-2 text-xs text-slate-400">Reference layouts are examples, not global limits. This branch keeps its own configuration.</p></section>
      <section className="card p-5"><h2 className="mb-2 font-semibold">Move history</h2>
        <div className="max-h-64 space-y-1 overflow-y-auto text-xs">{audits.length === 0 ? <p className="text-slate-500">No display activity yet.</p> : audits.map((a: any) => (
          <div key={a.id} className="flex items-center gap-2 border-b border-slate-50 py-1.5 last:border-0">
            <span className="rounded-full bg-slate-100 px-2 py-0.5 font-medium">{titleCase(a.action)}</span>
            <span className="min-w-0 flex-1 truncate text-slate-500">{variantOf(a.variant_id)?.sku ?? a.variant_id?.slice(0, 8) ?? "—"} · {a.from_slot_id ? nodeLabel(a.from_slot_id) : "—"} → {a.to_slot_id ? nodeLabel(a.to_slot_id) : "—"}</span>
            <span className="text-slate-400">{new Date(a.at).toLocaleString()}</span></div>))}</div></section>
    </div>
  </div>);
}
