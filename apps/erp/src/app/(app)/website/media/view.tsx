"use client";
import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useToast } from "@poweros/ui";
import { ArrowLeft, UploadCloud, Trash2, Copy } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { shrink } from "@/lib/image";
import { putImage } from "@/lib/upload";

const kb = (n: number) => (n > 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB");
export function MediaLibrary({ org, base, files, used }: { org: string; base: string; files: { name: string; size: number; created: string }[]; used: string[] }) {
  const router = useRouter(); const toast = useToast(); const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false); const [filter, setFilter] = useState<"all" | "unused">("all");
  const inUse = (n: string) => used.includes(`${org}/${n}`);
  const shown = files.filter((f) => filter === "all" || !inUse(f.name));
  const totalUnused = files.filter((f) => !inUse(f.name)).reduce((a, f) => a + f.size, 0);
  async function upload(list: FileList | null) {
    if (!list?.length) return; setBusy(true); let ok = 0;
    for (const f of Array.from(list)) {
      if (!f.type.startsWith("image/")) { toast(`${f.name}: not an image`, "err"); continue; }
      try { await putImage(await shrink(f, 1600)); ok++; } catch (e: any) { toast(`${f.name}: ${e?.message ?? "upload failed"}`, "err"); }
    }
    setBusy(false); if (input.current) input.current.value = ""; if (ok) { toast(`${ok} image${ok > 1 ? "s" : ""} uploaded.`); router.refresh(); }
  }
  async function remove(name: string) {
    if (!window.confirm(inUse(name) ? "This image is used on your website. Deleting it will leave a blank space there. Delete anyway?" : "Delete this image?")) return;
    const { error } = await supabaseBrowser().storage.from("site-images").remove([`${org}/${name}`]);
    if (error) return toast(error.message, "err"); toast("Deleted."); router.refresh();
  }
  return (<div className="space-y-5">
    <div className="flex items-center gap-3"><Link href="/website" className="rounded-xl border border-slate-200 p-2 hover:bg-slate-50" aria-label="Back to Website"><ArrowLeft size={16} /></Link>
      <div><h1 className="text-xl font-bold">Media library</h1><p className="text-sm text-slate-500">Images uploaded for your website. {files.length} files{totalUnused ? ` · ${kb(totalUnused)} unused` : ""}. Images are resized on upload.</p></div>
      <button className="btn btn-primary ml-auto text-sm" disabled={busy} onClick={() => input.current?.click()}><UploadCloud size={14} className="mr-1 inline" />{busy ? "Uploading…" : "Upload"}</button>
      <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => upload(e.target.files)} /></div>
    <div className="flex gap-2 text-sm">{(["all", "unused"] as const).map((f) => <button key={f} onClick={() => setFilter(f)} className={`rounded-lg px-3 py-1 ${filter === f ? "bg-navy-800 text-white" : "bg-slate-100"}`}>{f === "all" ? "All" : "Not used anywhere"}</button>)}</div>
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      {shown.map((f) => (<div key={f.name} className="card overflow-hidden">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`${base}/${org}/${f.name}`} alt="" className="aspect-square w-full object-cover" loading="lazy" />
        <div className="flex items-center gap-1 p-2 text-xs"><span className={inUse(f.name) ? "text-emerald-700" : "text-slate-500"}>{inUse(f.name) ? "In use" : "Unused"} · {kb(f.size)}</span>
          <button aria-label="Copy link" className="ml-auto rounded p-1.5 hover:bg-slate-100" onClick={() => { navigator.clipboard?.writeText(`${base}/${org}/${f.name}`); toast("Link copied."); }}><Copy size={13} /></button>
          <button aria-label="Delete" className="rounded p-1.5 text-rose-600 hover:bg-slate-100" onClick={() => remove(f.name)}><Trash2 size={13} /></button></div></div>))}
      {!shown.length && <p className="col-span-full p-6 text-center text-sm text-slate-500">Nothing here.</p>}
    </div></div>);
}
