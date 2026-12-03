import LegalPage from "@/components/legal-page";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "Privacy Policy",
  description: "What PowerOS collects, why, and how customer data is protected.",
  path: "/legal/privacy",
});

export default function PrivacyPage() {
  return <LegalPage title="Privacy Policy" updated="29 November 2026" sections={[
    { heading: "What we collect", body: [
      "We collect account details (name, email), organisation details, business records you enter such as customers, prescriptions, inventory and sales, and billing information required to issue GST invoices.",
      "Payment card details are handled by Razorpay and are not stored on PowerOS servers."
    ]},
    { heading: "Why we use it", body: [
      "To provide the ERP and website features you subscribe to, secure accounts, process payments, issue invoices, provide support and meet legal obligations.",
      "We do not sell personal data."
    ]},
    { heading: "Legal basis and consent", body: [
      "We rely on contract performance, legal obligation and, where required, your consent. You can withdraw consent for optional communications at any time.",
      "Where required, we record acceptance of terms and cookie choices."
    ]},
    { heading: "Sharing", body: [
      "We share data only with infrastructure and service providers needed to run the product, such as Supabase (hosting/database), Razorpay (payments) and email delivery providers.",
      "We may disclose information where required by law or to protect the rights of customers and the public."
    ]},
    { heading: "Retention and your rights", body: [
      "We retain business records for the period required by applicable tax and accounting rules, then delete or anonymise them.",
      "Subject to identity verification, you may request access, correction, export or deletion of your personal data. Some records must be retained by law."
    ]},
    { heading: "Security", body: [
      "We use row-level access controls, encrypted transport and role-based permissions. No system is perfectly secure; please report suspected issues to us."
    ]},
    { heading: "Grievance", body: [
      "For privacy questions or grievances under the Digital Personal Data Protection Act, contact us through /contact with the subject 'Privacy'."
    ]}
  ]} />;
}
