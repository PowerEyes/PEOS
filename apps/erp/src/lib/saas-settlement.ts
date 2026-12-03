import { fetchRazorpayPayment, paymentMatches } from "@/lib/razorpay";

export type SettleResult = { status: "processed" | "ignored" | "failed"; error?: string; http: number };

/** Settles one SaaS subscription payment. Shared by the live webhook and the platform "replay" action. Idempotent (RPC). */
export async function settleSaasPayment(db: any, orderId?: string, paymentId?: string): Promise<SettleResult> {
  if (!orderId || !paymentId) return { status: "ignored", http: 200 };
  const { data: invoice } = await db.from("subscription_invoices").select("id, org_id, amount_minor, currency").eq("provider_order_id", orderId).maybeSingle();
  if (!invoice) return { status: "ignored", error: "no invoice for order (retail payment or unknown)", http: 200 };
  const gateway = await fetchRazorpayPayment(paymentId);
  if (!paymentMatches(gateway, { orderId, amountMinor: Number(invoice.amount_minor), currency: invoice.currency || "INR" }))
    return { status: "failed", error: "gateway payment does not match invoice", http: 422 };
  const { error } = await db.rpc("settle_subscription_payment", {
    p_org_id: invoice.org_id, p_invoice_id: invoice.id, p_provider_order_id: orderId,
    p_provider_payment_id: paymentId, p_amount_minor: invoice.amount_minor, p_provider: "razorpay",
  });
  if (error) return { status: "failed", error: error.message, http: 500 };
  return { status: "processed", http: 200 };
}
