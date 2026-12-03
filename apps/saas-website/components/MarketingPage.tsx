import Link from "next/link";
export type Block = { heading: string; body?: string; items?: string[] };
export function MarketingPage({ title, lead, blocks, cta = { label: "Start free trial", href: "/auth/signup" } }: { title: string; lead: string; blocks: Block[]; cta?: { label: string; href: string } }) {
  return (
    <div className="mx-auto max-w-4xl px-4 py-14">
      <h1 className="text-3xl font-bold sm:text-4xl">{title}</h1>
      <p className="mt-3 max-w-2xl text-lg text-slate-600">{lead}</p>
      <div className="mt-10 grid gap-5 sm:grid-cols-2">
        {blocks.map((b) => (
          <section key={b.heading} className="rounded-2xl border p-5">
            <h2 className="text-lg font-semibold">{b.heading}</h2>
            {b.body && <p className="mt-2 text-sm text-slate-600">{b.body}</p>}
            {b.items && <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-600">{b.items.map((i) => <li key={i}>{i}</li>)}</ul>}
          </section>))}
      </div>
      <div className="mt-10 flex flex-wrap gap-3"><Link href={cta.href} className="btn">{cta.label}</Link><Link href="/pricing" className="rounded-xl border px-5 py-2.5 text-sm font-medium">See pricing</Link></div>
    </div>
  );
}
