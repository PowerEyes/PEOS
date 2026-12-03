import LegalPage from "@/components/legal-page";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "Refund & Cancellation Policy",
  description: "PowerOS trial, cancellation, refund and credit-note policy.",
  path: "/legal/refund",
});

export default function RefundPage() {
  return <LegalPage title="Refund & Cancellation Policy" updated="29 November 2026" sections={[
    { heading: "Free trial", body: [
      "New workspaces can evaluate PowerOS during the trial period shown at signup. No payment is collected for the trial itself.",
      "If you do not choose a plan before the trial ends, the workspace is limited until a plan is activated."
    ]},
    { heading: "Cancellation", body: [
      "You can cancel auto-renewal at any time from Billing & subscriptions. Cancellation takes effect at the end of the current paid period.",
      "Access remains active until the period ends. We do not pro-rate unused time for self-serve monthly or annual plans."
    ]},
    { heading: "Refunds", body: [
      "If you believe a charge was incorrect or duplicated, contact us within 7 days of the charge with your invoice number.",
      "Refunds are reviewed case by case. Approved refunds are returned to the original payment method through Razorpay; bank posting times depend on your bank."
    ]},
    { heading: "Failed payments", body: [
      "If a payment fails, we retry as permitted by Razorpay and notify you. Your data is retained during the grace window so you can reactivate without loss.",
      "After the grace window, access is suspended until the account is paid or renewed."
    ]},
    { heading: "GST invoices and credits", body: [
      "GST tax invoices are issued after successful payment. Cancellation does not automatically void an issued invoice.",
      "Where a refund is approved, a credit note will be issued if required under applicable tax rules."
    ]}
  ]} />;
}
