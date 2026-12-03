import LegalPage from "@/components/legal-page";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "Data Processing Addendum",
  description: "How PowerOS processes personal data on behalf of customer organisations.",
  path: "/legal/dpa",
});

export default function DpaPage() {
  return <LegalPage title="Data Processing Addendum" updated="29 November 2026" sections={[
    { heading: "Scope", body: [
      "This addendum applies where PowerOS processes personal data on behalf of a customer organisation through the ERP and related services.",
      "The customer is the data fiduciary/controller for business records entered into PowerOS. PowerOS acts as the processor/service provider."
    ]},
    { heading: "Processing instructions", body: [
      "We process personal data only to provide the contracted services, comply with law and protect the security of the platform.",
      "We do not use customer personal data for our own advertising or sell it to third parties."
    ]},
    { heading: "Sub-processors", body: [
      "Current sub-processors include Supabase (hosting and database), Razorpay (payments) and email delivery providers configured for your workspace.",
      "We require sub-processors to provide protections consistent with this addendum."
    ]},
    { heading: "Security and breach notification", body: [
      "We maintain administrative, technical and organisational safeguards appropriate to the nature of the data.",
      "We will notify affected customers without undue delay after becoming aware of a confirmed personal data breach, as required by applicable law."
    ]},
    { heading: "Data subject requests", body: [
      "We assist customers with access, correction, deletion and export requests, subject to identity verification and legal retention requirements.",
      "Requests should be sent through /contact with the subject 'DPA request'."
    ]},
    { heading: "Return and deletion", body: [
      "On termination, data remains available for the agreed transition period and is then deleted or anonymised in line with our retention policy.",
      "Customers may export their data before termination using the available export tools."
    ]}
  ]} />;
}
