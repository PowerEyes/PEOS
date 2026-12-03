import { LegalPage, COMPANY, SUPPORT_EMAIL } from "@/components/LegalPage";
export const metadata = { title: "Terms of Service" };
export default function Page() {
  return (
    <LegalPage title="Terms of Service" updated="30 November 2026">
      <p>These terms govern your use of the {COMPANY} software service (the “Service”) by an optical business (“you”). By creating an account you agree to them. Template text — your counsel must review before launch.</p>
      <h2>1. The Service</h2><p>{COMPANY} provides cloud software for optical retail, optometry records, inventory, billing and an online storefront. Features depend on your plan.</p>
      <h2>2. Accounts and roles</h2><p>The person who signs up becomes the owner and is responsible for who they invite and which roles they approve. Keep credentials secret and turn on two-step verification.</p>
      <h2>3. Your data</h2><p>You own your business and customer data. You are the controller of your customers' personal data and we act as your processor under the Data Processing terms. You are responsible for lawful consent and notices to your customers.</p>
      <h2>4. Clinical and tax responsibility</h2><p>The Service supports, but does not replace, professional judgement. Prescriptions must be verified by a qualified optometrist; GST and accounting settings must be confirmed by your accountant. We do not give medical, legal or tax advice.</p>
      <h2>5. Plans, billing and renewal</h2><p>Paid plans renew each period until cancelled. Prices are shown before payment and exclude applicable taxes unless stated. Failed payments move the account to a grace period and then suspension; your data is retained during that time.</p>
      <h2>6. Acceptable use</h2><p>No unlawful use, no attempts to access another customer's data, no overloading or reverse engineering the Service.</p>
      <h2>7. Availability and support</h2><p>We work to keep the Service available but do not promise uninterrupted operation. Support is by email at {SUPPORT_EMAIL}.</p>
      <h2>8. Ending the agreement</h2><p>You may cancel at any time. After cancellation you can export your data for a limited period, after which it is deleted subject to legal retention duties (for example tax records).</p>
      <h2>9. Liability</h2><p>To the extent permitted by law, our total liability is limited to the fees you paid in the three months before the claim. Nothing limits liability that cannot be limited by law.</p>
      <h2>10. Governing law</h2><p>Indian law applies. Courts at the city of our registered office have jurisdiction.</p>
    </LegalPage>
  );
}
