import { MarketingPage } from "@/components/MarketingPage";
export const metadata = { title: "Security", description: "How PowerOS protects your business and customer data." };
export default function Page() {
  return <MarketingPage title="Security & privacy" lead="Prescriptions and customer details are sensitive. These are the protections built into the product." cta={{ label: "Talk to us", href: "/contact" }}
    blocks={[
      { heading: "Tenant isolation", body: "Every business's data is separated by row-level security in the database, so one business cannot read another's." },
      { heading: "Access control", items: ["Role-based permissions per branch", "Two-step verification (authenticator app)", "Session list and sign-out of other devices"] },
      { heading: "Money integrity", items: ["Payment webhooks are verified and replay-safe", "Ledger entries are permanent; corrections are reversals", "Closed accounting periods cannot be changed"] },
      { heading: "Audit trail", body: "Sensitive actions — approvals, reversals, stock corrections and privacy decisions — are logged with who and when." },
      { heading: "Your data, your rights", body: "Customers can request access, correction or erasure; requests are tracked against a 30-day deadline. Backups can be exported." },
      { heading: "Payments", body: "Card and UPI payments are handled by Razorpay. We do not store card numbers." },
    ]} />;
}
