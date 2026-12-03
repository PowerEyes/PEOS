import Link from "next/link";
import { MarketingSection, MarketingShell } from "@/components/marketing-shell";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "About",
  description: "The team and principles behind PowerOS for optical retail.",
  path: "/about",
});

export default function AboutPage() {
  return (
    <MarketingShell
      eyebrow="About"
      title="Software built with opticians, not for them"
      subtitle="PowerOS exists because optical retail has too many handoffs, too much paper and too many systems that do not talk to each other."
      ctas={[{ label: "Talk to our team", href: "/contact" }, { label: "Book a demo", href: "/demo", kind: "secondary" }]}
    >
      <MarketingSection title="What we believe">
        <div className="grid gap-5 md:grid-cols-2">
          {[
            ["The counter comes first", "If a busy receptionist cannot finish a sale quickly, the feature is not done."],
            ["Data belongs to the business", "Clear export paths, tenant isolation and explicit roles are non-negotiable."],
            ["Small changes compound", "Reducing one duplicated entry or one missed follow-up matters."],
            ["Honest status", "When something is degraded, customers should hear it from us first."],
          ].map(([title, body]) => (
            <div key={title} className="rounded-xl border border-slate-200 p-6">
              <h3 className="font-semibold text-navy-900">{title}</h3>
              <p className="mt-2 text-sm leading-6 text-slate-600">{body}</p>
            </div>
          ))}
        </div>
      </MarketingSection>

      <MarketingSection title="How we work with customers">
        <p className="max-w-3xl text-sm leading-7 text-slate-600">
          Implementation is a conversation about your counters, branches and lab — not a generic training deck. We map
          your current process, configure roles and catalogue, and stay available while your team moves onto PowerOS.
        </p>
      </MarketingSection>

      <div className="flex flex-wrap gap-3">
        <Link href="/security" className="rounded-lg border border-slate-300 px-4 py-2 text-sm">Security &amp; trust</Link>
        <Link href="/status" className="rounded-lg border border-slate-300 px-4 py-2 text-sm">System status</Link>
        <Link href="/legal/dpa" className="rounded-lg border border-slate-300 px-4 py-2 text-sm">Data processing terms</Link>
      </div>
    </MarketingShell>
  );
}
