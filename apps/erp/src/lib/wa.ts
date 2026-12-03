export const waLink = (phone: string, text: string) => `https://wa.me/91${phone.replace(/\D/g, "").slice(-10)}?text=${encodeURIComponent(text)}`;

export type MessagePurpose = "transactional" | "reminder" | "marketing";
/** What a template is for. Drives the consent rule: transactional = always allowed, reminder = unless opted out, marketing = opt-in only. */
const MARKETING = new Set(["welcome_back", "referral", "birthday", "anniversary", "cart_recovery"]);
const REMINDER = new Set(["appointment_reminder", "balance_due", "reorder_reminder", "adjustment_reminder", "rx_expiry", "feedback", "post_purchase", "internal_followup"]);
export const purposeOf = (templateKey: string): MessagePurpose =>
  MARKETING.has(templateKey) ? "marketing" : REMINDER.has(templateKey) || templateKey === "" ? "reminder" : "transactional";   // custom free text counts as a reminder-level message
