import Link from "next/link";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { Breadcrumb } from "@/components/Breadcrumb";
import { Faq } from "@/components/Faq";
import { getPage } from "@/lib/pages";
import { getSiteSettings, getStoreName } from "@/lib/site";
import { waHref } from "@/lib/wa";
import { siteImgUrl } from "@/lib/types";

export type InfoSection = { heading: string; body?: string; items?: string[] };

/**
 * Public information page with a CMS-first / safe-fallback pattern.
 *
 * The ERP page (ERP > Website > Pages & Guides) supplies the title, subtitle,
 * hero and sections when published. Until an operator publishes one, the page
 * still renders with careful, non-fabricated copy instead of a 404, and the
 * store name comes from the tenant rather than from a hardcoded brand.
 */
export async function CmsInfoPage({
  slug,
  fallbackTitle,
  fallbackSubtitle,
  fallbackSections,
  notice,
  children,
}: {
  slug: string;
  fallbackTitle: string;
  fallbackSubtitle: string;
  fallbackSections: InfoSection[];
  notice?: { title: string; body: string };
  children?: React.ReactNode;
}) {
  const [p, site, storeName] = await Promise.all([getPage(slug), getSiteSettings(), getStoreName()]);
  const b = (p?.body ?? {}) as any;
  const img = siteImgUrl(p?.hero_image ?? null);
  const wa = waHref(site.whatsappNumber);

  const rawSections = Array.isArray(b?.sections) ? b.sections : [];
  const cmsSections: InfoSection[] = rawSections
    .filter((s: any) => s && typeof s === "object" && (typeof s.heading === "string" || typeof s.body === "string"))
    .map((s: any) => ({
      heading: typeof s.heading === "string" ? s.heading : "",
      body: typeof s.body === "string" ? s.body : undefined,
      items: Array.isArray(s.items)
        ? s.items.filter((x: unknown): x is string => typeof x === "string")
        : undefined,
    }));
  const sections = cmsSections.length ? cmsSections : fallbackSections;

  // A published callout is additional operator content, never a replacement
  // for a safety notice (for example the preliminary-vision-check disclaimer).
  const cmsCallout = b?.callout && typeof b.callout.title === "string"
    ? { title: b.callout.title, body: typeof b.callout.text === "string" ? b.callout.text : "" }
    : null;
  const faq = Array.isArray(b?.faq)
    ? b.faq.filter((g: any) => g && typeof g?.title === "string" && Array.isArray(g.items))
    : [];

  return (
    <div className="min-h-screen bg-white">
      <Header />
      <Breadcrumb strip items={[{ label: p?.title || fallbackTitle }]} />
      <section className="relative overflow-hidden bg-gradient-to-br from-navy-900 via-navy-800 to-navy-700 px-4 py-12 text-center text-white sm:py-16">
        {img && <img src={img} alt="" className="absolute inset-0 h-full w-full object-cover opacity-25" />}
        <div className="relative mx-auto max-w-3xl">
          <h1 className="font-display text-3xl font-bold sm:text-4xl">{p?.title || fallbackTitle}</h1>
          {(p?.subtitle || fallbackSubtitle) && <p className="mt-2 text-slate-200">{p?.subtitle || fallbackSubtitle}</p>}
          <p className="mt-3 text-xs text-slate-400">Information published by {storeName}.</p>
        </div>
      </section>

      <div className="mx-auto max-w-3xl space-y-6 px-4 py-8 sm:px-6 sm:py-12">
        {notice && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5">
            <p className="font-bold text-amber-900">{notice.title}</p>
            <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-amber-800">{notice.body}</p>
          </div>
        )}
        {cmsCallout?.body && (
          <div className="rounded-2xl border border-emerald-100 bg-emerald-50 p-5 text-center">
            <p className="text-lg font-bold text-emerald-800">{cmsCallout.title}</p>
            <p className="mt-1 text-sm text-emerald-700">{cmsCallout.body}</p>
          </div>
        )}

        {sections.map((s, i) => (
          <article key={i} className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm sm:p-6">
            {s.heading && <h2 className="mb-3 font-display text-lg font-bold text-navy-900">{s.heading}</h2>}
            {s.body && <p className="whitespace-pre-line text-sm leading-relaxed text-slate-600">{s.body}</p>}
            {s.items?.length ? (
              <ul className="mt-3 space-y-2">
                {s.items.map((item, n) => (
                  <li key={n} className="flex items-start gap-2 text-sm text-slate-600">
                    <span className="mt-0.5 shrink-0 text-gold-500">•</span>{item}
                  </li>
                ))}
              </ul>
            ) : null}
          </article>
        ))}

        {children}
        {faq.length > 0 && <Faq groups={faq} />}

        <div className="rounded-2xl border border-navy-100 bg-navy-50 p-6 text-center">
          <p className="font-bold text-navy-900">Still have a question?</p>
          <p className="mt-1 text-sm text-slate-600">The store can confirm the terms that apply to you.</p>
          <div className="mt-4 flex flex-wrap justify-center gap-3">
            {wa && <a href={wa} target="_blank" rel="noopener noreferrer" className="rounded-full bg-emerald-600 px-5 py-2.5 text-sm font-bold text-white">💬 WhatsApp</a>}
            <Link href="/contact" className="rounded-full border border-slate-300 bg-white px-5 py-2.5 text-sm font-bold text-slate-700">Contact us</Link>
          </div>
        </div>
      </div>
      <Footer />
    </div>
  );
}
