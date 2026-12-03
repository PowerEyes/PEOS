import Link from "next/link";
import { HELP_CATEGORIES, searchHelp } from "@/lib/help-articles";
export const metadata = { title: "Help centre", description: "Guides for selling, stock, clinic, money and account security in PowerOS." };
export default function Page({ searchParams }: { searchParams: { q?: string } }) {
  const q = (searchParams.q ?? "").slice(0, 80);
  const hits = searchHelp(q);
  return (
    <div className="mx-auto max-w-3xl px-4 py-14">
      <h1 className="text-3xl font-bold">Help centre</h1>
      <form role="search" className="mt-4 flex gap-2"><input name="q" defaultValue={q} aria-label="Search help" placeholder="Search guides" className="w-full rounded-xl border px-3 py-2.5" /><button className="btn">Search</button></form>
      {hits.length === 0 && <p className="mt-8 text-slate-600">No guides match “{q}”. <Link className="underline" href="/contact">Contact us</Link>.</p>}
      {HELP_CATEGORIES.map((c) => { const list = hits.filter((a) => a.category === c); return list.length === 0 ? null : (
        <section key={c} className="mt-8"><h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-500">{c}</h2>
          <ul className="divide-y rounded-2xl border">{list.map((a) => <li key={a.slug}><Link href={`/help/${a.slug}`} className="block p-4 hover:bg-slate-50"><span className="font-medium">{a.title}</span><span className="block text-sm text-slate-600">{a.summary}</span></Link></li>)}</ul></section>); })}
    </div>
  );
}
