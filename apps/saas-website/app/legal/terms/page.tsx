import LegalPage from "@/components/legal-page";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "Terms of Service",
  description: "The terms that govern use of PowerOS and its related services.",
  path: "/legal/terms",
});

export default function TermsPage() {
  return <LegalPage title="Terms of Service" updated="29 November 2026" sections={[
    { heading: "Agreement", body: [
      "By creating a PowerOS account, subscribing to a plan, or using the ERP, you agree to these terms on behalf of your organisation.",
      "You must be authorised to accept these terms for the organisation named during signup."
    ]},
    { heading: "Accounts and access", body: [
      "You are responsible for keeping your credentials secure and for all activity performed with your account.",
      "You may invite staff only within your own organisation. Sharing accounts across organisations is not permitted."
    ]},
    { heading: "Subscriptions and renewal", body: [
      "Paid plans renew automatically for the selected monthly or annual term unless renewal is cancelled in the billing portal.",
      "Prices are shown inclusive of GST. A GST tax invoice is issued after a successful payment."
    ]},
    { heading: "Acceptable use", body: [
      "Do not attempt to breach security, resell access without written permission, or upload unlawful content.",
      "We may suspend access where required by law or to protect other customers."
    ]},
    { heading: "Availability and support", body: [
      "We aim to keep the service available and will communicate planned maintenance in advance where practical.",
      "Support scope and response targets depend on your plan."
    ]},
    { heading: "Liability", body: [
      "PowerOS provides business software and is not a substitute for professional medical, legal or accounting advice.",
      "Our aggregate liability is limited to the fees paid by you in the twelve months preceding the claim."
    ]},
    { heading: "Changes", body: [
      "We may update these terms as the product evolves. Material changes will be notified in-product or by email."
    ]}
  ]} />;
}
