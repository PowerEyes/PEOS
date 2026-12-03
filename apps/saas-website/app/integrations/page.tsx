import Link from "next/link";
import { MarketingGrid, MarketingSection, MarketingShell } from "@/components/marketing-shell";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "Integrations",
  description: "Payments, prescription OCR, store website and messaging integrations for PowerOS.",
  path: "/integrations",
});

const integrations = [
  { icon: "💳", title: "Razorpay", body: "Checkout, subscription invoices, payment verification and webhook-settled renewals." },
  { icon: "👓", title: "Prescription OCR", body: "Extract prescription fields into the workflow so staff verify rather than retype." },
  { icon: "🌐", title: "Store website", body: "A customer-facing site that shares catalogue and orders with the ERP." },
  { icon: "💬", title: "WhatsApp updates", body: "Order-ready and Rx reminders through configurable message templates." },
  { icon: "📧", title: "Transactional email", body: "Verification, invitations, receipts and trial reminders through a dedicated email service." },
  { icon: "🔑", title: "Google sign-in", body: "Optional Google OAuth for faster staff and customer access when enabled by the platform." },
];

export default function IntegrationsPage() {
  return (
    <MarketingShell
      eyebrow="Integrations"
      title="Connected where it matters"
      subtitle="PowerOS keeps the core workflow in one system and connects cleanly to the tools your business already uses."
      ctas={[{ label: "Discuss an integration", href: "/contact" }, { label: "Book a demo", href: "/demo", kind: "secondary" }]}
    >
      <MarketingSection title="Available connections">
        <MarketingGrid items={integrations} />
      </MarketingSection>

      <MarketingSection title="Integration principles">
        <div className="grid gap-5 md:grid-cols-3 text-sm leading-7 text-slate-600">
          <p><strong className="text-navy-900">Verify server-side.</strong> Payment and webhook signatures are checked before any subscription changes are made.</p>
          <p><strong className="text-navy-900">Idempotent by default.</strong> Replayed events do not create duplicate invoices or payments.</p>
          <p><strong className="text-navy-900">Configured per tenant.</strong> Credentials and preferences stay scoped to the organisation that owns them.</p>
        </div>
      </MarketingSection>

      <div className="rounded-xl bg-navy-900 p-8 text-white">
        <h2 className="text-2xl font-bold">Need something else?</h2>
        <p className="mt-2 text-navy-100">Tell us the tool and the workflow. We will confirm whether it fits the roadmap.</p>
        <Link href="/contact" className="mt-5 inline-block rounded-lg bg-gold-600 px-5 py-3 text-sm font-semibold hover:bg-gold-700">Contact us</Link>
      </div>
    </MarketingShell>
  );
}
