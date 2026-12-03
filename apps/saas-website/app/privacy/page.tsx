import { LegalPage, COMPANY, SUPPORT_EMAIL } from "@/components/LegalPage";
export const metadata = { title: "Privacy Policy" };
export default function Page() {
  return (
    <LegalPage title="Privacy Policy" updated="30 November 2026">
      <p>This policy explains how {COMPANY} handles personal data on this website and in the Service. Template text — have privacy counsel confirm it against the Digital Personal Data Protection Act before launch.</p>
      <h2>Our two roles</h2>
      <ul><li><b>Website visitors and account owners:</b> we decide why and how your data is used (data fiduciary).</li>
      <li><b>Your customers' data inside the Service:</b> the optical business decides; we only process it on their instructions (processor).</li></ul>
      <h2>What we collect</h2><p>Name, email, phone, business details, billing details (card data is handled by our payment provider and never stored by us), usage and security logs, and messages you send us.</p>
      <h2>Why</h2><p>To create and run your account, take payment, provide support, keep the Service secure and meet legal duties. We ask for consent where the law requires it.</p>
      <h2>Sharing</h2><p>With service providers who help us run the Service (hosting, payments, email, optional AI reading of prescriptions when you switch it on). We do not sell personal data.</p>
      <h2>Health-related information</h2><p>Optical businesses may store prescriptions and eye-test records. These are visible only to authorised staff of that business. If an AI reading service is enabled by the business, a prescription image is sent to the chosen provider only after the customer agrees.</p>
      <h2>Retention</h2><p>We keep data while your account is active and for the period needed for legal, tax and security reasons afterwards, then delete or anonymise it.</p>
      <h2>Your rights</h2><p>You can ask to access, correct, export or erase your data, withdraw consent, or raise a grievance. Write to {SUPPORT_EMAIL}; we respond within 30 days. Customers of an optical business should contact that business first.</p>
      <h2>Security and breaches</h2><p>We use encryption in transit, access controls and audit logs, and will notify affected parties and the regulator as required if a breach occurs.</p>
      <h2>Cookies</h2><p>We use essential cookies only (sign-in and security).</p>
    </LegalPage>
  );
}
