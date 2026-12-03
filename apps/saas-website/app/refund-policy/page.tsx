import { LegalPage, SUPPORT_EMAIL } from "@/components/LegalPage";
export const metadata = { title: "Refund & Cancellation Policy" };
export default function Page() {
  return (
    <LegalPage title="Refund & Cancellation Policy" updated="30 November 2026">
      <p>Template text — confirm the refund terms you actually offer, and keep this page consistent with your payment-provider settings.</p>
      <h2>Free trial</h2><p>No payment is taken during the trial. You can cancel any time before it ends at no cost.</p>
      <h2>Cancelling a paid plan</h2><p>Cancel from Subscription in your account. Your plan stays active until the end of the period you paid for; it then stops renewing.</p>
      <h2>Refunds</h2><p>Subscription fees are not refunded for partial periods. If you were charged twice or charged after cancelling, write to {SUPPORT_EMAIL} within 14 days and we will refund the incorrect amount to the original payment method.</p>
      <h2>Plan changes</h2><p>When you upgrade, the new price applies from the change date. Downgrades apply from the next renewal.</p>
      <h2>Data after cancellation</h2><p>You can export your data for 30 days after your plan ends.</p>
    </LegalPage>
  );
}
