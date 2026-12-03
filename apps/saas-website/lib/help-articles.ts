/** Single source of truth for the Help Centre. `node scripts/sync-help.mjs` copies this file into the apps. */
export type HelpArticle = { slug: string; title: string; category: string; summary: string; steps?: string[]; body: string[] };

export const HELP_CATEGORIES = ["Getting started", "Selling", "Clinic", "Stock & purchasing", "Money", "Account & security", "Billing"] as const;

export const HELP_ARTICLES: HelpArticle[] = [
  { slug: "getting-started", title: "Getting started in an afternoon", category: "Getting started", summary: "The shortest path from sign-up to your first bill.",
    steps: ["Complete the setup wizard: business details, GSTIN and your first branch.", "Invite your team from Settings and give each person a role.", "Add products, or import them from a spreadsheet.", "Record opening stock for each branch.", "Add a customer and create your first order.", "Open a cash session at the counter before taking cash."],
    body: ["The Getting started card on your dashboard tracks these steps from your real data, so it ticks itself as you go."] },
  { slug: "create-an-order", title: "Create an order and take payment", category: "Selling", summary: "From customer to paid order.",
    steps: ["Open Sales and choose New order.", "Pick or add the customer.", "Add frames, lenses and accessories. Choose a lens package for glasses so a lab order is created.", "Take a payment. Part payment is allowed; the balance stays open.", "Save. A GST invoice is created automatically."],
    body: ["Discounts above your role's limit are refused. Ask a manager to approve larger discounts."] },
  { slug: "order-states", title: "Understanding payment, production and fulfilment", category: "Selling", summary: "Why an order can be paid but not ready, or ready but not paid.",
    body: ["Every order has three independent states. Payment shows unpaid, partial or paid. Production shows whether lab work is waiting for lenses, in the workshop, in quality check or done. Fulfilment shows whether items are handed over.", "An order can only be handed over when lab work is finished and it is paid in full. On the Order board you can hand over items in parts; the order is delivered when the last item goes."] },
  { slug: "eye-test-and-prescriptions", title: "Prescriptions and eye tests", category: "Clinic", summary: "Record a prescription and use it on an order.",
    steps: ["Open the customer and choose a new prescription.", "Enter sphere, cylinder, axis and add for each eye. A cylinder needs an axis.", "Save, then pick the prescription when creating an order."],
    body: ["Scanning a paper prescription with AI needs the customer's consent. You will be asked to confirm before the image is read."] },
  { slug: "contact-lens-prescriptions", title: "Contact-lens prescriptions", category: "Clinic", summary: "Fit assessment and optometrist approval.",
    steps: ["Open Contact-lens Rx and choose the customer.", "Enter power, base curve (7–10) and diameter (11–17) for each eye.", "Tick Fit assessed once a trial lens has been checked on the eye.", "An optometrist approves or rejects the prescription."],
    body: ["Contact lenses should only be dispensed against an approved prescription. Approved prescriptions cannot be edited; record a new one instead."] },
  { slug: "measurements", title: "Recording optical measurements", category: "Clinic", summary: "PD, heights and frame sizes.",
    body: ["Enter all values in millimetres. Right plus left PD must be within 1 mm of the total PD. Measurements that have been sent to the lab are locked; record a new measurement to change them."] },
  { slug: "stock-lots-expiry", title: "Lots and expiry for contact lenses", category: "Stock & purchasing", summary: "Track batches and never sell expired stock.",
    steps: ["Receive the stock first (purchase or adjustment).", "Open Lots & expiry and record each lot with its expiry date and quantity.", "Sales use the earliest-expiring lot first.", "Quarantine a lot with a reason if it is recalled or damaged."],
    body: ["Expired and quarantined lots can never be sold. Lot quantities cannot exceed what is in stock."] },
  { slug: "lens-power-stock", title: "Lens power stock", category: "Stock & purchasing", summary: "Exact-power stock lenses and how lab orders use them.",
    body: ["Record stock for each exact sphere, cylinder, axis and add. Powers go in 0.25 steps and a cylinder needs an axis.", "When a lab order is created, matching lenses are reserved automatically. If both eyes are covered the order skips straight to Received. Lenses leave stock when edging starts and are released if the order is cancelled.", "Orders with no matching stock stay in To buy. Recording new stock for the same power fills waiting orders, oldest first."] },
  { slug: "purchase-requests", title: "Purchase requests and orders", category: "Stock & purchasing", summary: "Request, approve, order and receive.",
    steps: ["Create a purchase request with the items you need.", "Submit it. A manager approves or rejects it; you cannot approve your own.", "An approved request becomes a draft purchase order.", "Approve the purchase order, then record goods received."],
    body: ["Goods receipt is all-or-nothing and safe to retry; receiving twice with the same entry does nothing. You cannot receive more than was ordered."] },
  { slug: "stock-ledger", title: "Correcting stock mistakes", category: "Stock & purchasing", summary: "Why you reverse instead of edit.",
    body: ["Every stock movement is permanent. To fix a mistake, open the Stock ledger and reverse the entry with a reason. This posts an equal and opposite movement and keeps the history honest. Each entry can be reversed once."] },
  { slug: "cash-sessions", title: "Opening and closing a cash session", category: "Money", summary: "Daily cash counting with variance control.",
    steps: ["Open a session with your starting float.", "Take payments through the day.", "At close, count the cash and enter it.", "If the difference is above the tolerance, give a reason; a manager approves it."],
    body: ["You cannot approve your own session. Closed sessions cannot be changed."] },
  { slug: "journals-period-lock", title: "Journals and locking a period", category: "Money", summary: "Manual accounting entries and period close.",
    body: ["Post a journal with a debit and credit account. Entries must balance. Posted journals are permanent; reverse one with a reason to correct it.", "Close an accounting period to lock it. Nothing can be posted into a closed period."] },
  { slug: "privacy-requests", title: "Handling a customer's privacy request", category: "Money", summary: "Access, correction, erasure and withdrawal of consent.",
    body: ["Log the request under Privacy requests. It has a 30-day deadline and is flagged when overdue. An owner or admin records the decision. Records the law requires you to keep, such as tax invoices, are retained for the legal period."] },
  { slug: "two-step-verification", title: "Turn on two-step verification", category: "Account & security", summary: "Protect your account with an authenticator app.",
    steps: ["Open Settings → Security.", "Choose Set up and scan the QR code with an authenticator app.", "Enter the 6-digit code to confirm."],
    body: ["From then on you enter a code at sign-in. You can sign out other devices from the same page."] },
  { slug: "reset-password", title: "Reset a forgotten password", category: "Account & security", summary: "Get back into your account.",
    steps: ["On the sign-in page choose Forgot password.", "Enter your email and open the link we send. It expires in about an hour.", "Choose a new password of at least 8 characters."],
    body: ["If no email arrives, check spam and make sure you used the email you signed up with."] },
  { slug: "subscription-and-invoices", title: "Plans, invoices and refunds", category: "Billing", summary: "Change plan, pay, download invoices.",
    steps: ["Open Subscription from the menu.", "Choose a plan and pay online. Enter a coupon code first if you have one.", "Find GST invoices under Invoices."],
    body: ["If a trial ends or a payment fails, your data stays safe and exportable and new entries pause until you pay. Reminders are emailed before that happens.", "For a refund or billing correction, contact support from the Support page."] },
];

export function searchHelp(q: string, list: HelpArticle[] = HELP_ARTICLES): HelpArticle[] {
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return list;
  const score = (a: HelpArticle) => { const t = a.title.toLowerCase(), h = `${a.summary} ${a.category} ${(a.steps ?? []).join(" ")} ${a.body.join(" ")}`.toLowerCase();
    return terms.reduce((s, w) => s === -1 ? -1 : t.includes(w) ? s + 3 : h.includes(w) ? s + 1 : -1, 0); };
  return list.map((a) => [a, score(a)] as const).filter(([, s]) => s > 0).sort((x, y) => y[1] - x[1]).map(([a]) => a);
}
