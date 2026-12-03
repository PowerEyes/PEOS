"use client";
import Link from "next/link";
import { useState } from "react";
import { HELP_ARTICLES, HELP_CATEGORIES, searchHelp } from "@/lib/help-articles";

export function HelpSearch() {
  const [q, setQ] = useState("");
  const hits = searchHelp(q);
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div><h1 className="text-2xl font-bold text-navy-900">Help centre</h1><p className="text-sm text-slate-500">Guides for everyday tasks. Can't find it? <Link href="/support" className="font-medium text-navy-800 underline">Contact support</Link>.</p></div>
      <input aria-label="Search help" type="search" placeholder="Search, e.g. refund, lots, prescription" className="field w-full" value={q} onChange={(e) => setQ(e.target.value)} />
      {hits.length === 0 && <p className="card p-6 text-center text-sm text-slate-500">No guides match “{q}”.</p>}
      {HELP_CATEGORIES.map((c) => {
        const list = hits.filter((a) => a.category === c);
        return list.length === 0 ? null : (
          <section key={c} className="space-y-2"><h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">{c}</h2>
            <ul className="divide-y rounded-2xl border bg-white">{list.map((a) => <li key={a.slug}><Link href={`/help/${a.slug}`} className="block p-4 hover:bg-slate-50"><span className="font-medium text-navy-900">{a.title}</span><span className="block text-sm text-slate-500">{a.summary}</span></Link></li>)}</ul></section>);
      })}
      <p className="text-xs text-slate-400">{HELP_ARTICLES.length} guides</p>
    </div>
  );
}
