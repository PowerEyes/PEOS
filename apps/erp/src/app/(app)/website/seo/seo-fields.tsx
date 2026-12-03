"use client";
/** SEO title/description inputs with length guidance and a search-result preview. */
export function SeoFields({ title, description, fallbackTitle, fallbackDescription, path, onTitle, onDescription }: {
  title: string; description: string; fallbackTitle: string; fallbackDescription?: string; path: string;
  onTitle: (v: string) => void; onDescription: (v: string) => void;
}) {
  const t = title || fallbackTitle, d = description || fallbackDescription || "";
  const tl = title.length, dl = description.length;
  return (
    <div className="space-y-2 rounded-xl bg-slate-50 p-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Search engine listing</p>
      <div className="rounded-lg bg-white p-3 text-sm shadow-sm">
        <p className="truncate text-xs text-emerald-700">{path}</p>
        <p className="truncate text-base text-blue-700">{t.slice(0, 70) || "Page title"}</p>
        <p className="line-clamp-2 text-xs text-slate-600">{d.slice(0, 170) || "No description yet — search engines will pick text from the page."}</p>
      </div>
      <input className="field" placeholder="SEO title (blank = page title)" value={title} onChange={(e) => onTitle(e.target.value)} />
      <p className={`text-[11px] ${tl > 60 ? "text-amber-600" : "text-slate-500"}`}>{tl}/60 characters{tl > 60 ? " — may be cut off in results" : ""}</p>
      <textarea className="field" rows={2} placeholder="SEO description (blank = summary)" value={description} onChange={(e) => onDescription(e.target.value)} />
      <p className={`text-[11px] ${dl > 160 ? "text-amber-600" : "text-slate-500"}`}>{dl}/160 characters{dl > 160 ? " — may be cut off in results" : ""}</p>
    </div>
  );
}
