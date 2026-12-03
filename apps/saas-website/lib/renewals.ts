import { createAdminClient } from "@/lib/supabase/admin";
import { billingIdentity } from "@/lib/billing";
import { razorpayConfigured, recurringEnabled } from "@/lib/razorpay-vault";

type AdminClient = ReturnType<typeof createAdminClient>;

function splitTax(inclusiveMinor: number, gstRateBp: number) {
  const tax = Math.round((inclusiveMinor * gstRateBp) / (10000 + gstRateBp));
  return { net: inclusiveMinor - tax, tax };
}

function unwrap<T>(data: unknown, key: string): T | null {
  const wrapped = (data as any)?.[key];
  return (wrapped ?? data ?? null) as T | null;
}

/**
 * Schedule Razorpay recurring debits before a period ends.
 *
 * Razorpay sends a pre-debit notification and then debits at `payment_after`.
 * The signed webhook settles the matching invoice, so no card data or token is
 * handled in this job. Nothing is scheduled unless recurring payments are
 * explicitly enabled with test-mode credentials.
 */
export async function scheduleRecurringRenewals(admin: AdminClient) {
  if (!recurringEnabled() || !razorpayConfigured()) {
    return { scheduled: 0, skipped: 0, errors: 0, disabled: true };
  }

  const keyId = process.env.RAZORPAY_KEY_ID!;
  const keySecret = process.env.RAZORPAY_KEY_SECRET!;
  const auth = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`;

  const { data: identity } = await admin.rpc("platform_billing_identity");
  const gstRateBp = billingIdentity(identity).gstRateBp;

  const now = Date.now();
  const from = new Date(now + 40 * 3_600_000).toISOString();
  const to = new Date(now + 96 * 3_600_000).toISOString();
  const { data: subscriptions, error } = await admin
    .from("org_subscriptions")
    .select("id,org_id,plan_id,current_period_end,auto_renew,status,billing_plans(id,code,name,price_minor,currency,interval),organizations(id,name,business_email,razorpay_customer_id)")
    .eq("status", "active")
    .eq("auto_renew", true)
    .gte("current_period_end", from)
    .lte("current_period_end", to);
  if (error) throw error;

  let scheduled = 0;
  let skipped = 0;
  let errors = 0;

  for (const sub of (subscriptions ?? []) as any[]) {
    try {
      const plan = Array.isArray(sub.billing_plans) ? sub.billing_plans[0] : sub.billing_plans;
      const priceMinor = Number(plan?.price_minor || 0);
      if (!plan || !priceMinor || !sub.current_period_end) {
        skipped += 1;
        continue;
      }

      const { data: methodData } = await admin.rpc("billing_get_default_payment_method", {
        p_org_id: sub.org_id,
      });
      const method = unwrap<any>(methodData, "billing_get_default_payment_method");
      const tokenId = String(method?.provider_token_id || "");
      if (!tokenId) {
        skipped += 1;
        continue;
      }

      const periodEndIso = new Date(sub.current_period_end).toISOString();
      const { data: existing } = await admin
        .from("subscription_invoices")
        .select("id")
        .eq("org_id", sub.org_id)
        .eq("billing_reason", "renewal")
        .eq("due_at", periodEndIso)
        .limit(1)
        .maybeSingle();
      if (existing) {
        skipped += 1;
        continue;
      }

      const currency = plan.currency || "INR";
      const split = splitTax(priceMinor, gstRateBp);
      const paymentAfter = Math.floor(new Date(periodEndIso).getTime() / 1000);
      const orderResponse = await fetch("https://api.razorpay.com/v1/orders", {
        method: "POST",
        headers: { Authorization: auth, "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: priceMinor,
          currency,
          receipt: `poweros_renew_${sub.id}_${paymentAfter}`,
          notification: { token_id: tokenId, payment_after: paymentAfter },
          notes: {
            org_id: sub.org_id,
            subscription_id: sub.id,
            plan_code: plan.code,
            billing_reason: "renewal",
          },
        }),
        cache: "no-store",
      });
      if (!orderResponse.ok) {
        errors += 1;
        continue;
      }
      const order = await orderResponse.json();
      const orderId = String(order?.id || "");
      if (!orderId) {
        errors += 1;
        continue;
      }

      const { error: invoiceError } = await admin
        .from("subscription_invoices")
        .insert({
          org_id: sub.org_id,
          plan_id: plan.id,
          provider_order_id: orderId,
          amount_minor: split.net,
          tax_minor: split.tax,
          currency,
          status: "issued",
          due_at: periodEndIso,
          billing_reason: "renewal",
          subtotal_minor: split.net,
          discount_minor: 0,
          credit_minor: 0,
        });
      if (invoiceError) {
        errors += 1;
        continue;
      }

      await admin.from("subscription_events").insert({
        org_id: sub.org_id,
        event_type: "subscription.renewal_scheduled",
        payload: {
          subscription_id: sub.id,
          order_id: orderId,
          plan_code: plan.code,
          period_end: periodEndIso,
          token_last_8: tokenId.slice(-8),
        },
      });
      scheduled += 1;
    } catch {
      errors += 1;
    }
  }

  return { scheduled, skipped, errors, disabled: false };
}
