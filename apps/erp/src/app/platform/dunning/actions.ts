"use server";
// Dunning operations for the canonical billing tables. Only finance/billing
// staff (or a super admin) can act; every mutation writes both a subscription
// event and a platform audit entry.
import { revalidatePath } from "next/cache";
import { platformClientIp, requirePlatform, type PlatformRole } from "@/lib/platform-guard";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { sendPlatformEmail } from "@/lib/email";

type R = { error?: string; ok?: string };
const OPS: PlatformRole[] = ["super_admin", "finance", "billing"];

async function ctx(): Promise<R & { admin: any; actor: string }> {
  const pu = await requirePlatform(platformClientIp());
  if (!OPS.includes(pu.platform_role)) return { error: "Your platform role cannot manage dunning.", admin: null, actor: "" };
  return { admin: supabaseAdmin(), actor: pu.user_id };
}

function refresh() {
  revalidatePath("/platform/dunning");
  revalidatePath("/platform/subscriptions");
  revalidatePath("/platform/billing");
}

async function logEvent(admin: any, orgId: string, type: string, actor: string, payload: Record<string, unknown> = {}) {
  await admin.from("subscription_events").insert({ org_id: orgId, event_type: type, actor_id: actor, payload });
}

async function audit(admin: any, actor: string, action: string, targetId: string, metadata: Record<string, unknown> = {}) {
  await admin.from("platform_audit_logs").insert({ actor_id: actor, action, target_type: "organization", target_id: targetId, metadata });
}

/** Suspend every past_due subscription whose grace window has expired. */
export async function runDunningSweep(): Promise<R> {
  const c = await ctx();
  if (c.error || !c.admin) return { error: c.error };
  const { data, error } = await c.admin.rpc("process_expired_dunning");
  if (error) return { error: error.message };
  await audit(c.admin, c.actor, "dunning.sweep", "dunning", data ?? {});
  refresh();
  const count = Number(data?.suspended ?? 0);
  return { ok: count ? `Suspended ${count} expired subscription${count === 1 ? "" : "s"}.` : "No expired grace windows found." };
}

/** Send a payment reminder to the company's billing email and record it. */
export async function sendDunningReminder(orgId: string): Promise<R> {
  const c = await ctx();
  if (c.error || !c.admin) return { error: c.error };
  const admin = c.admin;
  const { data: org } = await admin.from("organizations").select("id, name, business_email").eq("id", orgId).maybeSingle();
  if (!org) return { error: "Company not found." };
  if (!org.business_email) return { error: "This company has no billing email. Add one on the company page first." };
  const { data: sub } = await admin.from("org_subscriptions")
    .select("id, status, dunning_reminders_sent").eq("org_id", orgId).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (!sub) return { error: "No subscription exists for this company." };

  const website = (process.env.NEXT_PUBLIC_WEBSITE_URL || "http://localhost:3003").replace(/\/$/, "");
  const now = new Date().toISOString();
  try {
    await sendPlatformEmail({
      to: org.business_email,
      subject: `Payment action required for ${org.name}`,
      template: "dunning-reminder",
      context: {
        company: org.name,
        billing_url: `${website}/billing`,
        status: sub.status,
      },
      text: `Hello ${org.name},\n\nYour PowerOS subscription needs attention (status: ${sub.status}).\nReview and update your payment method here: ${website}/billing\n\nIf you have already paid, you can ignore this reminder.\n\nPowerOS`,
      idempotencyKey: `dunning:${org.id}:reminder:${Number(sub.dunning_reminders_sent || 0) + 1}`,
    });
  } catch (e: any) {
    return { error: `Reminder could not be sent: ${e?.message || "email service unavailable"}` };
  }

  const { error } = await admin.from("org_subscriptions").update({
    dunning_stage: "reminder",
    dunning_reminders_sent: Number(sub.dunning_reminders_sent || 0) + 1,
    dunning_last_reminder_at: now,
    dunning_next_attempt_at: new Date(Date.now() + 86400000).toISOString(),
  }).eq("id", sub.id);
  if (error) return { error: error.message };

  await logEvent(admin, orgId, "dunning.reminder_sent", c.actor, { subscription_id: sub.id, to: org.business_email });
  await audit(c.admin, c.actor, "dunning.reminder_sent", orgId, { to: org.business_email });
  refresh();
  return { ok: `Reminder sent to ${org.business_email}.` };
}

/** Manually suspend a subscription after failed payment recovery. */
export async function suspendSubscription(orgId: string): Promise<R> {
  const c = await ctx();
  if (c.error || !c.admin) return { error: c.error };
  const { error } = await c.admin.from("org_subscriptions").update({
    status: "suspended", dunning_stage: "suspended", suspended_at: new Date().toISOString(), updated_at: new Date().toISOString(),
  }).eq("org_id", orgId);
  if (error) return { error: error.message };
  await logEvent(c.admin, orgId, "subscription.dunning_suspended", c.actor, { reason: "manual" });
  await audit(c.admin, c.actor, "dunning.suspend", orgId, { reason: "manual" });
  refresh();
  return { ok: "Subscription suspended." };
}

/** Clear dunning state after payment has been recovered. */
export async function reactivateSubscription(orgId: string): Promise<R> {
  const c = await ctx();
  if (c.error || !c.admin) return { error: c.error };
  const now = new Date().toISOString();
  const { error } = await c.admin.from("org_subscriptions").update({
    status: "active", dunning_stage: "none", failed_payment_count: 0,
    suspended_at: null, dunning_next_attempt_at: null, dunning_last_reminder_at: null,
    dunning_reminders_sent: 0, grace_ends_at: null, reactivated_at: now, updated_at: now,
  }).eq("org_id", orgId);
  if (error) return { error: error.message };
  await logEvent(c.admin, orgId, "subscription.reactivated", c.actor, { reason: "dunning_recovered" });
  await audit(c.admin, c.actor, "dunning.reactivate", orgId, {});
  refresh();
  return { ok: "Subscription reactivated and dunning cleared." };
}

/** Issue a credit note/refund against an existing invoice. */
export async function issueCreditNote(invoiceId: string, amountMinor: number, reason: string): Promise<R> {
  const c = await ctx();
  if (c.error || !c.admin) return { error: c.error };
  const admin = c.admin;
  const amount = Math.round(Number(amountMinor));
  const why = reason.trim();
  if (!Number.isFinite(amount) || amount <= 0) return { error: "Credit amount must be greater than zero." };
  if (why.length < 5) return { error: "Give a short reason (at least 5 characters)." };

  const { data: invoice } = await admin.from("subscription_invoices")
    .select("id, org_id, amount_minor, status").eq("id", invoiceId).maybeSingle();
  if (!invoice) return { error: "Invoice not found." };
  if (amount > Number(invoice.amount_minor)) return { error: "Credit cannot exceed the invoice amount." };
  if (invoice.status === "credited" || invoice.status === "void") return { error: "This invoice is already credited or void." };

  const { error: invoiceError } = await admin.from("subscription_invoices")
    .update({ status: "credited" }).eq("id", invoiceId);
  if (invoiceError) return { error: invoiceError.message };

  const { error: paymentError } = await admin.from("subscription_payments").insert({
    invoice_id: invoiceId, org_id: invoice.org_id, status: "refunded", amount_minor: amount,
    provider_payment_id: `manual_credit_${invoiceId.slice(0, 8)}_${Date.now()}`,
  });
  if (paymentError) return { error: paymentError.message };

  await logEvent(admin, invoice.org_id, "billing.credit_note_issued", c.actor, { invoice_id: invoiceId, amount_minor: amount, reason: why });
  await audit(admin, c.actor, "billing.credit_note", invoice.org_id, { invoice_id: invoiceId, amount_minor: amount, reason: why });
  refresh();
  return { ok: `Credit note of ₹${(amount / 100).toFixed(2)} recorded.` };
}
