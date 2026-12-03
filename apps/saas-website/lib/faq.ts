export type Faq = { question: string; answer: string; category: string };

export const FAQS: Faq[] = [
  {
    category: "Getting started",
    question: "How long does setup take?",
    answer: "Most single-store teams are live the same day. Add your business details, import frames and lenses, then start billing. Multi-branch rollouts are staged branch by branch.",
  },
  {
    category: "Getting started",
    question: "Can I try PowerOS before paying?",
    answer: "Yes. Self-serve signup starts a trial. You will see the trial end date in the customer portal and receive reminder emails before it expires.",
  },
  {
    category: "Billing",
    question: "Which payment methods do you support?",
    answer: "Razorpay handles card, UPI and netbanking payments in India. Invoices and payment receipts are available in the billing portal.",
  },
  {
    category: "Billing",
    question: "What happens if a payment fails?",
    answer: "The account enters a grace period. We email the billing contact, retry the payment and only suspend write access if the grace window expires. You can reactivate from the platform console.",
  },
  {
    category: "Product",
    question: "Does PowerOS handle lab jobs and prescriptions?",
    answer: "Yes. Prescriptions move from reception to the lab workshop with job tracking, lens/frame selection and delivery status.",
  },
  {
    category: "Product",
    question: "Can I run multiple branches?",
    answer: "Yes. Branch-scoped inventory, pricing, users and reports are available on multi-branch plans.",
  },
  {
    category: "Security",
    question: "Is my customer data private?",
    answer: "Tenant data is isolated by organisation. Access is role-based, and platform operators require separate platform-user accounts with optional MFA and IP allowlists.",
  },
  {
    category: "Support",
    question: "How do I get help?",
    answer: "Use the help centre for guides, check system status for incidents, or contact support from the customer portal.",
  },
];
