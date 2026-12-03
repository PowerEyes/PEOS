import { DemoForm } from "./demo-form";
import { MarketingShell } from "@/components/marketing-shell";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "Book a demo",
  description: "See PowerOS with your own products, prescriptions and branch setup.",
  path: "/demo",
});

export default function DemoPage() {
  return (
    <MarketingShell
      eyebrow="Book a demo"
      title="See the workflow with your own business"
      subtitle="Tell us a little about your store and when you are free. We will tailor the walkthrough to your catalogue and counter process."
    >
      <div className="grid gap-8 lg:grid-cols-[1.4fr_1fr]">
        <DemoForm />
        <aside className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-6">
            <h2 className="font-semibold text-navy-900">What we will cover</h2>
            <ul className="mt-3 space-y-2 text-sm text-slate-600">
              <li>✓ Customer → prescription → lab → collection</li>
              <li>✓ GST billing and payment flow</li>
              <li>✓ Stock and branch questions</li>
              <li>✓ Roles, reports and next steps</li>
            </ul>
          </div>
          <div className="rounded-xl bg-navy-900 p-6 text-white">
            <h2 className="font-semibold">Prefer email first?</h2>
            <p className="mt-2 text-sm text-navy-100">Send your questions through the contact form and we will reply with options.</p>
            <a href="/contact" className="mt-4 inline-block text-sm font-semibold text-gold-400 underline">Contact us</a>
          </div>
        </aside>
      </div>
    </MarketingShell>
  );
}
