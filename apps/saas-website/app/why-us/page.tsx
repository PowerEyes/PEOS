import Link from "next/link";
import { MarketingGrid, MarketingSection, MarketingShell } from "@/components/marketing-shell";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "Why PowerOS",
  description: "Why optical retailers choose a purpose-built system over generic ERP tools.",
  path: "/why-us",
});

export default function WhyUsPage() {
  return (
    <MarketingShell
      eyebrow="Why PowerOS"
      title="Generic ERP does not understand prescriptions"
      subtitle="PowerOS is built around the optical journey — frame, lens, power, lab job and collection — not a generic sales order."
      ctas={[{ label: "See the product", href: "/product" }, { label: "Compare plans", href: "/pricing", kind: "secondary" }]}
    >
      <MarketingSection title="The difference is in the details">
        <MarketingGrid items={[
          { icon: "🎯", title: "Purpose-built", body: "Optical fields, workflows and reports are first-class, not custom fields bolted onto a generic invoice." },
          { icon: "⚡", title: "Fast to learn", body: "Counter staff follow a short, familiar path from customer to bill to dispatch." },
          { icon: "🧱", title: "Modular growth", body: "Start with billing and prescriptions, then add lab, branches, loyalty and website tools." },
          { icon: "🛡️", title: "Clear boundaries", body: "Tenant and role isolation keep one company's data away from another's users." },
          { icon: "📈", title: "Actionable reports", body: "See slow jobs, fast-moving frames and branch performance without spreadsheet exports." },
          { icon: "🤝", title: "Real support", body: "Guides, status updates and a support path inside the customer portal." },
        ]} />
      </MarketingSection>

      <MarketingSection title="A fair switching story">
        <p className="max-w-3xl text-sm leading-7 text-slate-600">
          You do not need to replace every tool on day one. Most teams start with new orders and prescriptions, then
          migrate opening stock and pending lab jobs with help from our team. Your existing customers stay reachable
          because their history follows them into PowerOS.
        </p>
      </MarketingSection>

      <div className="rounded-xl bg-navy-900 p-8 text-white">
        <h2 className="text-2xl font-bold">Judge it on your own workflow</h2>
        <p className="mt-2 text-navy-100">Bring a real order and a pending lab job to the walkthrough.</p>
        <Link href="/demo" className="mt-5 inline-block rounded-lg bg-gold-600 px-5 py-3 text-sm font-semibold hover:bg-gold-700">Book a demo</Link>
      </div>
    </MarketingShell>
  );
}
