import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { getSiteSession } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { vaultPaymentFromEntity } from "@/lib/razorpay-vault";

function safeEqual(a: string, b: string) {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const session = await getSiteSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const orderId = String(body.razorpay_order_id || "");
  const paymentId = String(body.razorpay_payment_id || "");
  const signature = String(body.razorpay_signature || "");
  const invoiceId = String(body.invoice_id || "");

  if (!orderId || !paymentId || !signature || !invoiceId) {
    return NextResponse.json({ error: "Missing checkout details" }, { status: 400 });
  }

  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) {
    return NextResponse.json({ error: "Razorpay is not configured on the server" }, { status: 503 });
  }

  const expected = createHmac("sha256", keySecret).update(`${orderId}|${paymentId}`).digest("hex");
  if (!safeEqual(expected, signature)) {
    return NextResponse.json({ error: "Invalid payment signature" }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: invoice } = await admin
    .from("subscription_invoices")
    .select("id,org_id,provider_order_id,amount_minor,tax_minor,status,checkout_signature,checkout_expires_at")
    .eq("id", invoiceId)
    .maybeSingle();

  if (
    !invoice ||
    invoice.org_id !== session.primaryOrganisationId ||
    invoice.provider_order_id !== orderId ||
    !invoice.checkout_signature ||
    !safeEqual(
      invoice.checkout_signature,
      createHmac("sha256", keySecret).update(`${orderId}|${invoiceId}`).digest("hex")
    )
  ) {
    return NextResponse.json({ error: "Checkout could not be matched" }, { status: 400 });
  }

  if (invoice.checkout_expires_at && new Date(invoice.checkout_expires_at).getTime() < Date.now()) {
    return NextResponse.json({ error: "Checkout expired. Please start again." }, { status: 400 });
  }

  // Verify with Razorpay that the payment was actually captured for this amount.
  const auth = Buffer.from(`${keyId}:${keySecret}`).toString("base64");
  const paymentRes = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`, {
    headers: { Authorization: `Basic ${auth}` },
    cache: "no-store",
  });
  if (!paymentRes.ok) {
    return NextResponse.json({ error: "Could not verify payment with Razorpay" }, { status: 502 });
  }
  const payment = await paymentRes.json();
  const expectedAmount = Number(invoice.amount_minor) + Number(invoice.tax_minor);
  if (payment.status !== "captured" || Number(payment.amount) !== expectedAmount) {
    return NextResponse.json({ error: "Payment was not captured for the invoiced amount" }, { status: 400 });
  }

  const { data: result, error } = await admin.rpc("settle_subscription_payment", {
    p_org_id: invoice.org_id,
    p_invoice_id: invoice.id,
    p_provider_order_id: orderId,
    p_provider_payment_id: paymentId,
    p_amount_minor: expectedAmount,
  });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const vault = await vaultPaymentFromEntity(admin, invoice.org_id, payment);

  return NextResponse.json({
    success: true,
    invoice_no: (result as any)?.invoice_no,
    payment_method_saved: vault.vaulted,
    recurring_method_saved: Boolean(vault.is_recurring),
  });
}
