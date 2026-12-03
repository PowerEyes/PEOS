import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { HELP_ARTICLES } from "@/lib/help-articles";
export function generateStaticParams() { return HELP_ARTICLES.map((a) => ({ slug: a.slug })); }
export function generateMetadata({ params }: { params: { slug: string } }): Metadata {
  const a = HELP_ARTICLES.find((x) => x.slug === params.slug);
  return a ? { title: a.title, description: a.summary } : {};
}
export default function Page({ params }: { params: { slug: string } }) {
  const a = HELP_ARTICLES.find((x) => x.slug === params.slug);
  if (!a) notFound();
  return (
    <article className="mx-auto max-w-2xl space-y-4 px-4 py-14">
      <Link href="/help" className="text-sm underline">← Help centre</Link>
      <h1 className="text-3xl font-bold">{a.title}</h1>
      <p className="text-lg text-slate-600">{a.summary}</p>
      {a.steps && <ol className="list-decimal space-y-1.5 rounded-2xl border p-5 pl-9 text-sm">{a.steps.map((s) => <li key={s}>{s}</li>)}</ol>}
      {a.body.map((p) => <p key={p} className="leading-relaxed text-slate-700">{p}</p>)}
      <p className="border-t pt-4 text-sm text-slate-600">Still stuck? <Link href="/contact" className="underline">Contact us</Link>.</p>
    </article>
  );
}
