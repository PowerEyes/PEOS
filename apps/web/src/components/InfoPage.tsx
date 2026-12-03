import Link from "next/link";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { Breadcrumb } from "@/components/Breadcrumb";

export type InfoSection = { heading: string; body?: string; items?: string[] };
/** Static informational page with the storefront chrome. */
export function InfoPage({ title, subtitle, sections, disclaimer, cta }: { title: string; subtitle: string; sections: InfoSection[]; disclaimer?: string; cta?: { label: string; href: string } }) {
  return (
    <div className="min-h-screen bg-slate-50"><Header /><Breadcrumb strip items={[{ label: title }]} />
      <section className="bg-gradient-to-br from-navy-900 via-navy-800 to-navy-700 px-4 py-12 text-center text-white sm:py-16">
        <div className="mx-auto max-w-2xl"><h1 className="font-display text-3xl font-bold sm:text-4xl">{title}</h1><p className="mt-2 text-slate-200">{subtitle}</p></div>
      </section>
      <div className="mx-auto max-w-3xl space-y-5 px-4 py-8 sm:px-6 sm:py-12">
        {disclaimer && <p role="note" className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">{disclaimer}</p>}
        {sections.map((s) => (
          <article key={s.heading} className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm sm:p-6">
            <h2 className="mb-3 font-display text-lg font-bold text-navy-900">{s.heading}</h2>
            {s.body && <p className="text-sm leading-relaxed text-slate-600">{s.body}</p>}
            {s.items && <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm text-slate-600">{s.items.map((t) => <li key={t}>{t}</li>)}</ul>}
          </article>))}
        {cta && <div className="text-center"><Link href={cta.href} className="inline-flex min-h-11 items-center rounded-xl bg-gold-600 px-6 text-sm font-semibold text-white hover:bg-gold-700">{cta.label}</Link></div>}
      </div>
      <Footer />
    </div>
  );
}
