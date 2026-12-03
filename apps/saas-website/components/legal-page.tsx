import Link from "next/link";

export default function LegalPage({
  title,
  updated,
  sections,
}: {
  title: string;
  updated: string;
  sections: Array<{ heading: string; body: string[] }>;
}) {
  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <h1 className="text-3xl font-bold text-navy-900">{title}</h1>
      <p className="mt-1 text-sm text-slate-500">Last updated: {updated}</p>
      <div className="mt-8 space-y-8">
        {sections.map((section) => (
          <section key={section.heading}>
            <h2 className="text-xl font-semibold text-navy-900">{section.heading}</h2>
            {section.body.map((paragraph, index) => (
              <p key={index} className="mt-2 text-sm leading-6 text-slate-700">{paragraph}</p>
            ))}
          </section>
        ))}
      </div>
      <div className="mt-10 border-t pt-6 text-sm text-slate-600">
        Questions? <Link className="underline" href="/contact">Contact us</Link>.
      </div>
    </div>
  );
}
