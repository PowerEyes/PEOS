"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useToast } from "@poweros/ui";
import { ArrowLeft } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { ImageField } from "@/components/ImageField";
import { SeoFields } from "./seo-fields";

export function SeoManager({ site, pages, siteUrl }: { site: any; pages: any[]; siteUrl: string }) {
  const router = useRouter(); const toast = useToast();
  const [s, setS] = useState({ site_title: site?.site_title ?? "", site_description: site?.site_description ?? "", og_image: site?.og_image ?? "", noindex: !!site?.noindex });
  const [p, setP] = useState<Record<string, { t: string; d: string; img: string }>>(Object.fromEntries(pages.map((x) => [x.id, { t: x.seo_title ?? "", d: x.seo_description ?? "", img: x.og_image ?? "" }])));
  const [busy, setBusy] = useState(false);
  async function saveSite() {
    setBusy(true);
    const sb = supabaseBrowser();
    const { data: me } = await sb.from("profiles").select("org_id").eq("id", (await sb.auth.getUser()).data.user?.id ?? "").single();
    const { error } = await sb.from("site_seo").upsert({ org_id: me?.org_id, site_title: s.site_title.trim() || null, site_description: s.site_description.trim() || null, og_image: s.og_image || null, noindex: s.noindex, updated_at: new Date().toISOString() }, { onConflict: "org_id" });
    setBusy(false); if (error) return toast(error.message, "err"); toast("Site-wide SEO saved."); router.refresh();
  }
  async function savePage(id: string) {
    const v = p[id]; setBusy(true);
    const { error } = await supabaseBrowser().from("site_pages").update({ seo_title: v.t.trim() || null, seo_description: v.d.trim() || null, og_image: v.img || null }).eq("id", id);
    setBusy(false); if (error) return toast(error.message, "err"); toast("Page SEO saved."); router.refresh();
  }
  return (<div className="space-y-5">
    <div className="flex items-center gap-3"><Link href="/website" className="rounded-xl border border-slate-200 p-2 hover:bg-slate-50" aria-label="Back to Website"><ArrowLeft size={16} /></Link>
      <div><h1 className="text-xl font-bold">SEO</h1><p className="text-sm text-slate-500">How your website appears in Google and when shared on WhatsApp. Blog posts have their own SEO box in the post editor.</p></div></div>
    <section className="card space-y-3 p-4"><h2 className="font-semibold">Whole website</h2>
      <SeoFields title={s.site_title} description={s.site_description} fallbackTitle="Your store name" path={siteUrl || "yourstore.com"} onTitle={(v) => setS({ ...s, site_title: v })} onDescription={(v) => setS({ ...s, site_description: v })} />
      <ImageField value={s.og_image} onChange={(x) => setS({ ...s, og_image: x ?? "" })} label="Share image (1200×630 recommended)" aspect="aspect-[1200/630]" />
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={s.noindex} onChange={(e) => setS({ ...s, noindex: e.target.checked })} />Ask search engines not to list this website (use only while it is being set up)</label>
      {s.noindex && <p className="rounded bg-amber-50 p-2 text-xs text-amber-800">Your website will not appear in Google while this is on.</p>}
      <button className="btn btn-primary text-sm" disabled={busy} onClick={saveSite}>Save</button></section>
    <section className="space-y-3"><h2 className="font-semibold">Pages</h2>
      {pages.map((x) => (<details key={x.id} className="card p-4"><summary className="cursor-pointer font-medium">{x.title} <span className="text-xs font-normal text-slate-500">/{x.slug}{x.is_active ? "" : " · hidden"}{p[x.id].t || p[x.id].d ? " · custom SEO" : ""}</span></summary>
        <div className="mt-3 space-y-3"><SeoFields title={p[x.id].t} description={p[x.id].d} fallbackTitle={x.title} fallbackDescription={x.subtitle ?? ""} path={`/${x.slug}`} onTitle={(v) => setP({ ...p, [x.id]: { ...p[x.id], t: v } })} onDescription={(v) => setP({ ...p, [x.id]: { ...p[x.id], d: v } })} />
          <ImageField value={p[x.id].img} onChange={(v) => setP({ ...p, [x.id]: { ...p[x.id], img: v ?? "" } })} label="Share image (optional)" aspect="aspect-[1200/630]" />
          <button className="btn btn-primary text-sm" disabled={busy} onClick={() => savePage(x.id)}>Save</button></div></details>))}
    </section>
  </div>);
}
