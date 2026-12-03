import Link from "next/link";
import { MarketingSection, MarketingShell } from "@/components/marketing-shell";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "Solutions",
  description: "PowerOS for independent opticians, multi-branch chains and optical labs.",
  path: "/solutions",
});

const segments = [
  {
    title: "Independent optical stores",
    body: "Run reception, billing and prescriptions from one counter. Reduce paperwork and give customers a faster collection experience.",
    points: ["Quick billing with GST", "Prescription history", "Frame and lens stock", "Simple staff roles"],
  },
  {
    title: "Growing multi-branch groups",
    body: "Standardise processes while giving each branch the autonomy to serve its own customers and manage local stock.",
    points: ["Branch-scoped inventory", "Central pricing controls", "Group-level reports", "Role-based managers"],
  },
  {
    title: "Optical labs and workshops",
    body: "Keep every job moving with clear queues, operator ownership and expected delivery dates.",
    points: ["Job stage tracking", "Rework notes", "Delivery alerts", "Turnaround reporting"],
  },
];

export default function SolutionsPage() {
  return (
    <MarketingShell
      eyebrow="Solutions"
      title="Built around optical retail, not generic billing"
      subtitle="Whether you run one counter or many branches, PowerOS fits the way your team already works."
      ctas={[{ label: "Talk to us", href: "/contact" }, { label: "Book a demo", href: "/demo", kind: "secondary" }]}
    >
      <MarketingSection title="Where PowerOS fits">
        <div className="grid gap-5 lg:grid-cols-3">
          {segments.map((segment) => (
            <article key={segment.title} className="rounded-xl border border-slate-200 p-6">
              <h3 className="text-lg font-semibold text-navy-900">{segment.title}</h3>
              <p className="mt-2 text-sm leading-6 text-slate-600">{segment.body}</p>
              <ul className="mt-4 space-y-2 text-sm text-slate-700">
                {segment.points.map((point) => (
                  <li key={point}>✓ {point}</li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      </MarketingSection>

      <MarketingSection title="Proof, without the fluff">
        <div className="grid gap-5 md:grid-cols-3">
          {[
            ["One record", "Customer, prescription and order stay linked."],
            ["One workflow", "Reception → lab → collection → follow-up."],
            ["One source of truth", "Stock, invoices and reports agree."],
          ].map(([title, body]) => (
            <div key={title} className="rounded-xl bg-slate-50 p-6">
              <p className="font-semibold text-navy-900">{title}</p>
              <p className="mt-1 text-sm text-slate-600">{body}</p>
            </div>
          ))}
        </div>
      </MarketingSection>

      <div className="rounded-xl border border-gold-300 bg-gold-50 p-6 text-sm text-slate-800">
        Need a rollout plan for multiple branches? <Link href="/demo" className="font-semibold underline">Book a scoped walkthrough</Link> and we will map your counters, roles and stock flow.
      </div>
    </MarketingShell>
  );
}
