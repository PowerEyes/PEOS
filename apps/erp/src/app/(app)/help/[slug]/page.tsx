import Link from "next/link";
import { notFound } from "next/navigation";
import { HELP_ARTICLES } from "@/lib/help-articles";
export default function Page({ params }: { params: { slug: string } }) {
  const a = HELP_ARTICLES.find((x) => x.slug === params.slug);
  if (!a) notFound();
  const more = HELP_ARTICLES.filter((x) => x.category === a.category && x.slug !== a.slug);
  return (
    <article className="mx-auto max-w-2xl space-y-4">
      <Link href="/help" className="text-sm text-navy-800 underline">← Help centre</Link>
      <h1 className="text-2xl font-bold text-navy-900">{a.title}</h1>
      <p className="text-slate-600">{a.summary}</p>
      {a.steps && <ol className="list-decimal space-y-1.5 rounded-2xl border bg-white p-5 pl-9 text-sm">{a.steps.map((s) => <li key={s}>{s}</li>)}</ol>}
      {a.body.map((p) => <p key={p} className="text-sm leading-relaxed text-slate-700">{p}</p>)}
      {more.length > 0 && <div className="border-t pt-3 text-sm"><p className="mb-1 font-semibold">Related</p><ul className="space-y-1">{more.map((m) => <li key={m.slug}><Link href={`/help/${m.slug}`} className="text-navy-800 underline">{m.title}</Link></li>)}</ul></div>}
    </article>
  );
}
