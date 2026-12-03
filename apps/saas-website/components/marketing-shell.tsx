import Link from "next/link";

export type MarketingCta = { label: string; href: string; kind?: "primary" | "secondary" };

export function MarketingShell({
  eyebrow,
  title,
  subtitle,
  children,
  ctas = [],
}: {
  eyebrow: string;
  title: string;
  subtitle: string;
  children: React.ReactNode;
  ctas?: MarketingCta[];
}) {
  return (
    <div className="bg-white text-slate-900">
      <section className="bg-navy-900 text-white">
        <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
          <p className="mb-3 text-xs font-semibold uppercase tracking-[0.2em] text-gold-400">{eyebrow}</p>
          <h1 className="max-w-4xl text-4xl font-bold tracking-tight sm:text-5xl">{title}</h1>
          <p className="mt-5 max-w-3xl text-lg text-navy-100">{subtitle}</p>
          {ctas.length > 0 && (
            <div className="mt-8 flex flex-wrap gap-3">
              {ctas.map((cta) => (
                <Link
                  key={cta.label}
                  href={cta.href}
                  className={
                    cta.kind === "secondary"
                      ? "rounded-lg border border-gold-400 px-5 py-3 text-sm font-semibold text-white hover:bg-white/10"
                      : "rounded-lg bg-gold-600 px-5 py-3 text-sm font-semibold text-white hover:bg-gold-700"
                  }
                >
                  {cta.label}
                </Link>
              ))}
            </div>
          )}
        </div>
      </section>
      <div className="mx-auto max-w-6xl space-y-14 px-4 py-14 sm:px-6 lg:px-8">{children}</div>
    </div>
  );
}

export function MarketingGrid({ items }: { items: Array<{ title: string; body: string; icon?: string }> }) {
  return (
    <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
      {items.map((item) => (
        <article key={item.title} className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          {item.icon && <p className="mb-3 text-2xl" aria-hidden="true">{item.icon}</p>}
          <h3 className="text-lg font-semibold text-navy-900">{item.title}</h3>
          <p className="mt-2 text-sm leading-6 text-slate-600">{item.body}</p>
        </article>
      ))}
    </div>
  );
}

export function MarketingSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="mb-5 text-2xl font-bold text-navy-900">{title}</h2>
      {children}
    </section>
  );
}
