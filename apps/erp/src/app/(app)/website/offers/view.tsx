"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Modal, Pill, useToast } from "@poweros/ui";
import { ArrowLeft, Plus, Pencil, Trash2 } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { ImageField } from "@/components/ImageField";

const blank = { id: "", title: "", subtitle: "", description: "", image_url: "", badge: "", coupon_code: "", cta_label: "", cta_href: "", valid_from: "", valid_until: "", display_order: 0, is_active: true };
const today = () => new Date().toISOString().slice(0, 10);
function state(o: any) { if (!o.is_active) return ["Hidden", "grey"] as const; if (o.valid_until && o.valid_until < today()) return ["Expired", "red"] as const; if (o.valid_from && o.valid_from > today()) return ["Scheduled", "blue"] as const; return ["Live", "green"] as const; }

export function OffersManager({ rows }: { rows: any[] }) {
  const router = useRouter(); const toast = useToast();
  const [e, setE] = useState<any | null>(null); const [busy, setBusy] = useState(false);
  const set = (k: string, v: any) => setE((x: any) => ({ ...x, [k]: v }));
  const open = (r?: any) => setE(r ? Object.fromEntries(Object.keys(blank).map((k) => [k, r[k] ?? (blank as any)[k]])) : { ...blank, display_order: rows.length + 1 });
  async function save() {
    if (!e.title.trim()) return toast("Title is required", "err");
    if (e.valid_from && e.valid_until && e.valid_until < e.valid_from) return toast("End date is before the start date", "err");
    if (e.cta_href && !/^(\/|https?:\/\/)/.test(e.cta_href.trim())) return toast("Button link must start with / or https://", "err");
    const row = { title: e.title.trim(), subtitle: e.subtitle.trim() || null, description: e.description.trim() || null, image_url: e.image_url || null, badge: e.badge.trim() || null,
      coupon_code: e.coupon_code.trim().toUpperCase() || null, cta_label: e.cta_label.trim() || null, cta_href: e.cta_href.trim() || null,
      valid_from: e.valid_from || null, valid_until: e.valid_until || null, display_order: Number(e.display_order) || 0, is_active: !!e.is_active };
    setBusy(true); const sb = supabaseBrowser();
    const { error } = e.id ? await sb.from("offers").update(row).eq("id", e.id) : await sb.from("offers").insert(row);
    setBusy(false); if (error) return toast(error.message, "err"); toast("Offer saved."); setE(null); router.refresh();
  }
  async function toggle(r: any) { const { error } = await supabaseBrowser().from("offers").update({ is_active: !r.is_active }).eq("id", r.id); if (error) return toast(error.message, "err"); router.refresh(); }
  async function remove(r: any) { if (!window.confirm(`Delete offer "${r.title}"?`)) return; const { error } = await supabaseBrowser().from("offers").delete().eq("id", r.id); if (error) return toast(error.message, "err"); router.refresh(); }
  return (<div className="space-y-5">
    <div className="flex items-center gap-3"><Link href="/website" className="rounded-xl border border-slate-200 p-2 hover:bg-slate-50" aria-label="Back to Website"><ArrowLeft size={16} /></Link>
      <div><h1 className="text-xl font-bold">Offers</h1><p className="text-sm text-slate-500">Banners on the website's Offers page. Set dates to schedule them; expired offers stop showing by themselves. Coupon codes are created under Coupons.</p></div>
      <button onClick={() => open()} className="btn btn-primary ml-auto text-sm"><Plus size={14} className="mr-1 inline" />New offer</button></div>
    <div className="card divide-y">
      {rows.map((r) => { const [lbl, tone] = state(r); return (<div key={r.id} className="flex items-center gap-3 p-3">
        <div className="min-w-0 flex-1"><p className="truncate font-semibold">{r.title}</p><p className="truncate text-xs text-slate-500">{r.coupon_code ? `Code ${r.coupon_code} · ` : ""}{r.valid_from || "now"} → {r.valid_until || "no end"}</p></div>
        <Pill tone={tone as any}>{lbl}</Pill>
        <button onClick={() => toggle(r)} className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs">{r.is_active ? "Hide" : "Show"}</button>
        <button onClick={() => open(r)} aria-label="Edit" className="rounded-lg bg-slate-100 p-2"><Pencil size={14} /></button>
        <button onClick={() => remove(r)} aria-label="Delete" className="rounded-lg bg-slate-100 p-2 text-rose-600"><Trash2 size={14} /></button></div>); })}
      {!rows.length && <p className="p-6 text-center text-sm text-slate-500">No offers yet.</p>}
    </div>
    <Modal open={!!e} onClose={() => setE(null)} title={e?.id ? "Edit offer" : "New offer"}>
      {e && <div className="space-y-3">
        <input className="field" placeholder="Title (e.g. Diwali Sale)" value={e.title} onChange={(x) => set("title", x.target.value)} />
        <input className="field" placeholder="Subtitle" value={e.subtitle} onChange={(x) => set("subtitle", x.target.value)} />
        <textarea className="field" rows={3} placeholder="Details / terms" value={e.description} onChange={(x) => set("description", x.target.value)} />
        <ImageField value={e.image_url} onChange={(p) => set("image_url", p ?? "")} label="Banner image" aspect="aspect-[16/7]" />
        <div className="grid grid-cols-2 gap-2"><input className="field" placeholder="Badge (e.g. 20% OFF)" value={e.badge} onChange={(x) => set("badge", x.target.value)} /><input className="field uppercase" placeholder="Coupon code (optional)" value={e.coupon_code} onChange={(x) => set("coupon_code", x.target.value)} /></div>
        <div className="grid grid-cols-2 gap-2"><input className="field" placeholder="Button text" value={e.cta_label} onChange={(x) => set("cta_label", x.target.value)} /><input className="field" placeholder="Button link (/eyeglasses)" value={e.cta_href} onChange={(x) => set("cta_href", x.target.value)} /></div>
        <div className="grid grid-cols-3 gap-2 text-xs text-slate-500"><label>Starts<input type="date" className="field" value={e.valid_from} onChange={(x) => set("valid_from", x.target.value)} /></label><label>Ends<input type="date" className="field" value={e.valid_until} onChange={(x) => set("valid_until", x.target.value)} /></label><label>Order<input type="number" className="field" value={e.display_order} onChange={(x) => set("display_order", x.target.value)} /></label></div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={e.is_active} onChange={(x) => set("is_active", x.target.checked)} />Visible on website</label>
        <div className="flex justify-end gap-2"><button className="rounded-xl border px-4 py-2 text-sm" onClick={() => setE(null)}>Cancel</button><button className="rounded-xl bg-navy-800 px-5 py-2 text-sm font-semibold text-white" disabled={busy} onClick={save}>Save</button></div>
      </div>}
    </Modal>
  </div>);
}
