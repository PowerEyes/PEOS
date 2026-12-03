"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Modal, Pill, useToast } from "@poweros/ui";
import { ArrowLeft, Plus, Pencil, Trash2, ExternalLink } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { ImageField } from "@/components/ImageField";
import { SeoFields } from "../seo/seo-fields";

const slugify = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
const blank = { id: "", title: "", slug: "", excerpt: "", body: "", cover_image: "", tags: "", author: "", status: "draft", seo_title: "", seo_description: "", published_at: null as string | null };

export function BlogManager({ rows, siteUrl }: { rows: any[]; siteUrl: string }) {
  const router = useRouter(); const toast = useToast();
  const [e, setE] = useState<any | null>(null); const [busy, setBusy] = useState(false);
  const set = (k: string, v: any) => setE((x: any) => ({ ...x, [k]: v }));
  const open = (r?: any) => setE(r ? { ...blank, ...r, tags: (r.tags ?? []).join(", "), excerpt: r.excerpt ?? "", body: r.body ?? "", cover_image: r.cover_image ?? "", author: r.author ?? "", seo_title: r.seo_title ?? "", seo_description: r.seo_description ?? "" } : { ...blank });
  async function save(status: "draft" | "published") {
    if (!e.title.trim()) return toast("Title is required", "err");
    const slug = slugify(e.slug || e.title); if (!slug) return toast("Enter a valid web address", "err");
    const row: any = { title: e.title.trim(), slug, excerpt: e.excerpt.trim() || null, body: e.body, cover_image: e.cover_image || null,
      tags: e.tags.split(",").map((t: string) => t.trim()).filter(Boolean), author: e.author.trim() || null, status,
      seo_title: e.seo_title.trim() || null, seo_description: e.seo_description.trim() || null,
      published_at: status === "published" ? (e.published_at ?? new Date().toISOString()) : null };
    setBusy(true);
    const sb = supabaseBrowser();
    const { error } = e.id ? await sb.from("blog_posts").update(row).eq("id", e.id) : await sb.from("blog_posts").insert(row);
    setBusy(false);
    if (error) return toast(error.code === "23505" ? `Another post already uses /blog/${slug}` : error.message, "err");
    toast(status === "published" ? "Published." : "Saved as draft."); setE(null); router.refresh();
  }
  async function remove(r: any) {
    if (!window.confirm(`Delete "${r.title}" permanently?`)) return;
    const { error } = await supabaseBrowser().from("blog_posts").delete().eq("id", r.id);
    if (error) return toast(error.message, "err"); toast("Deleted."); router.refresh();
  }
  return (<div className="space-y-5">
    <div className="flex items-center gap-3"><Link href="/website" className="rounded-xl border border-slate-200 p-2 hover:bg-slate-50" aria-label="Back to Website"><ArrowLeft size={16} /></Link>
      <div><h1 className="text-xl font-bold">Blog</h1><p className="text-sm text-slate-500">Articles shown at /blog. Drafts stay private until published.</p></div>
      <button onClick={() => open()} className="btn btn-primary ml-auto text-sm"><Plus size={14} className="mr-1 inline" />New post</button></div>
    <div className="card divide-y">
      {rows.map((r) => (<div key={r.id} className="flex items-center gap-3 p-3">
        <div className="min-w-0 flex-1"><p className="truncate font-semibold">{r.title}</p><p className="truncate text-xs text-slate-500">/blog/{r.slug}{r.published_at ? ` · ${new Date(r.published_at).toLocaleDateString("en-IN")}` : ""}</p></div>
        <Pill tone={r.status === "published" ? "green" : "grey"}>{r.status}</Pill>
        {siteUrl && r.status === "published" && <a href={`${siteUrl.replace(/\/+$/, "")}/blog/${r.slug}`} target="_blank" rel="noreferrer" aria-label="Open on website" className="rounded-lg bg-slate-100 p-2"><ExternalLink size={14} /></a>}
        <button onClick={() => open(r)} aria-label="Edit" className="rounded-lg bg-slate-100 p-2"><Pencil size={14} /></button>
        <button onClick={() => remove(r)} aria-label="Delete" className="rounded-lg bg-slate-100 p-2 text-rose-600"><Trash2 size={14} /></button></div>))}
      {!rows.length && <p className="p-6 text-center text-sm text-slate-500">No posts yet.</p>}
    </div>
    <Modal open={!!e} onClose={() => setE(null)} title={e?.id ? "Edit post" : "New post"}>
      {e && <div className="space-y-3">
        <input className="field" placeholder="Title" value={e.title} onChange={(x) => set("title", x.target.value)} />
        <input className="field" placeholder={`Web address (blank = ${slugify(e.title) || "from title"})`} value={e.slug} onChange={(x) => set("slug", x.target.value)} />
        <textarea className="field" rows={2} placeholder="Short summary (shown in lists)" value={e.excerpt} onChange={(x) => set("excerpt", x.target.value)} />
        <ImageField value={e.cover_image} onChange={(p) => set("cover_image", p ?? "")} label="Cover image" aspect="aspect-[16/9]" />
        <textarea className="field font-mono text-xs" rows={10} placeholder="Article (simple HTML: <h2>, <p>, <ul>, <strong>, <a>)" value={e.body} onChange={(x) => set("body", x.target.value)} />
        <div className="grid grid-cols-2 gap-2"><input className="field" placeholder="Tags (comma separated)" value={e.tags} onChange={(x) => set("tags", x.target.value)} /><input className="field" placeholder="Author" value={e.author} onChange={(x) => set("author", x.target.value)} /></div>
        <SeoFields title={e.seo_title} description={e.seo_description} fallbackTitle={e.title} fallbackDescription={e.excerpt} path={`/blog/${slugify(e.slug || e.title)}`} onTitle={(v) => set("seo_title", v)} onDescription={(v) => set("seo_description", v)} />
        <div className="flex justify-end gap-2 pt-1"><button className="rounded-xl border px-4 py-2 text-sm" onClick={() => setE(null)}>Cancel</button>
          <button className="rounded-xl border border-navy-800 px-4 py-2 text-sm font-semibold text-navy-800" disabled={busy} onClick={() => save("draft")}>Save draft</button>
          <button className="rounded-xl bg-navy-800 px-5 py-2 text-sm font-semibold text-white" disabled={busy} onClick={() => save("published")}>{e.status === "published" ? "Update" : "Publish"}</button></div>
      </div>}
    </Modal>
  </div>);
}
