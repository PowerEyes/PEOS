import Link from "next/link";
import { FaqList } from "@/components/faq-list";
import { MarketingSection, MarketingShell } from "@/components/marketing-shell";
import { FAQS } from "@/lib/faq";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "FAQ",
  description: "Answers about setup, billing, trials, security and support for PowerOS.",
  path: "/faq",
});

export default function FaqPage() {
  return (
    <MarketingShell
      eyebrow="FAQ"
      title="Questions, answered"
      subtitle="Search the common questions below. If you need a deeper answer, the help centre and our team are one click away."
      ctas={[{ label: "Visit help centre", href: "/help" }, { label: "Contact support", href: "/contact", kind: "secondary" }]}
    >
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "FAQPage",
            mainEntity: FAQS.map((faq) => ({
              "@type": "Question",
              name: faq.question,
              acceptedAnswer: { "@type": "Answer", text: faq.answer },
            })),
          }),
        }}
      />
      <MarketingSection title="Common questions">
        <FaqList faqs={FAQS} />
      </MarketingSection>
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-6 text-sm text-slate-700">
        Can’t find what you need? <Link href="/help" className="font-semibold underline">Browse guides</Link>, check {" "}
        <Link href="/status" className="font-semibold underline">system status</Link>, or {" "}
        <Link href="/contact" className="font-semibold underline">send us a message</Link>.
      </div>
    </MarketingShell>
  );
}
