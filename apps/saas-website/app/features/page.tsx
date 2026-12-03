import { MarketingPage } from "@/components/MarketingPage";
export const metadata = { title: "Features", description: "Billing, prescriptions, inventory, lab and finance for optical retail." };
export default function Page() {
  return <MarketingPage title="Everything an optical shop runs on" lead="One system for the counter, the clinic, the lab and the books — across every branch."
    blocks={[
      { heading: "Counter & billing", items: ["GST invoices, quotations and payments", "Cash sessions with end-of-day counting", "Orders tracked from payment to hand-over"] },
      { heading: "Clinic & prescriptions", items: ["Eye-test records and prescriptions", "Contact-lens fitting with optometrist approval", "Optical measurements: PD, heights, vertex"] },
      { heading: "Inventory", items: ["Frames, lenses and contact lenses per branch", "Exact-power lens stock reserved against lab orders", "Lots, expiry and first-expiry-first-out", "Purchase requests, orders and goods receipt"] },
      { heading: "Lab & repairs", items: ["Workshop board from lens purchase to delivery", "Quality sign-off before delivery", "Repair photos and customer estimate approval"] },
      { heading: "Finance", items: ["Ledger journals with locked periods", "Expenses, supplier payables, GST reports"] },
      { heading: "Customers", items: ["Customer portal with prescriptions and orders", "Reminders and consent-aware messaging", "Privacy requests handled within the legal deadline"] },
    ]} />;
}
