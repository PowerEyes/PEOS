import Link from "next/link";
import { MarketingGrid, MarketingSection, MarketingShell } from "@/components/marketing-shell";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "Product",
  description: "POS, prescriptions, lab jobs, inventory, GST billing and reporting for optical stores.",
  path: "/product",
});

const modules = [
  { icon: "🧾", title: "Point of sale", body: "Fast billing with frames, lenses, GST, discounts, loyalty and multi-branch stock checks." },
  { icon: "👁️", title: "Prescriptions", body: "Capture prescriptions once and carry them through reception, lab, dispatch and follow-up." },
  { icon: "⚙️", title: "Lab workshop", body: "Track jobs by stage, operator and delivery date with clear queues and status changes." },
  { icon: "📦", title: "Inventory", body: "Frame and lens stock, reorder alerts, barcode search and branch-level transfers." },
  { icon: "💰", title: "Accounts", body: "GST invoices, payments, refunds and ledger views without a second accounting tool." },
  { icon: "📊", title: "Reports", body: "Sales, inventory, lab turnaround and customer insights for every branch." },
];

export default function ProductPage() {
  return (
    <MarketingShell
      eyebrow="Product"
      title="One system from eye test to invoice"
      subtitle="PowerOS connects the whole optical workflow so nothing is retyped, lost or reconciled at the end of the day."
      ctas={[
        { label: "Book a walkthrough", href: "/demo" },
        { label: "See pricing", href: "/pricing", kind: "secondary" },
      ]}
    >
      <MarketingSection title="Built for the way optical shops work">
        <MarketingGrid items={modules} />
      </MarketingSection>

      <MarketingSection title="A single customer record">
        <div className="rounded-xl border border-slate-200 bg-navy-50 p-6 text-sm leading-7 text-slate-700">
          Every order, remedy, prescription, payment and follow-up lives against one customer profile. Staff can see
          what was ordered, what is in the lab and what is ready for collection — without switching tools.
        </div>
      </MarketingSection>

      <MarketingSection title="Works the way your team does">
        <MarketingGrid items={[
          { icon: "🏬", title: "Single or multi-branch", body: "Start with one store. Add branches with their own stock, users and numbers when you are ready." },
          { icon: "🔐", title: "Role-based access", body: "Owners, managers, receptionists, optometrists and lab staff see only what they need." },
          { icon: "🔌", title: "Connected stack", body: "Connect payments, prescription OCR, WhatsApp updates and your store website." },
        ]} />
      </MarketingSection>

      <div className="rounded-xl bg-navy-900 p-8 text-white">
        <h2 className="text-2xl font-bold">See it with your own catalogue</h2>
        <p className="mt-2 text-navy-100">Bring a few frames and a sample prescription. We will show the full flow end to end.</p>
        <Link href="/demo" className="mt-5 inline-block rounded-lg bg-gold-600 px-5 py-3 text-sm font-semibold hover:bg-gold-700">Book a demo</Link>
      </div>
    </MarketingShell>
  );
}
