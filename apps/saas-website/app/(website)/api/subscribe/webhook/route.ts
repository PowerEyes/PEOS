import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendEmail } from "@/lib/email";
import { vaultPaymentFromEntity } from "@/lib/razorpay-vault";

export const dynamic = "force-dynamic";

function safeEqual(a: string, b: string) {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

export async function POST(req: Request) {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret) {
    return NextResponse.json({ error: "Webhook secret is not configured" }, { status: 503 });
  }

  const raw = await req.text();
  const signature = req.headers.get("x-razorpay-signature") || "";
  const expected = createHmac("sha256", secret).update(raw).digest("hex");
  if (!signature || !safeEqual(expected, signature)) {
    return NextResponse.json({ error: "Invalid webhook signature" }, { status: 401 });
  }

  const event = JSON.parse(raw || "{}");
  const eventType = String(event.event || "");
  const eventId = String(event.id || "");
  const websiteUrl = (process.env.NEXT_PUBLIC_WEBSITE_URL || "http://localhost:3003").replace(/\/$/, "");
  const admin = createAdminClient();

  const payment = event?.payload?.payment?.entity || null;
  const order = event?.payload?.order?.entity || null;
  const orderId = String(payment?.order_id || order?.id || "");
  const paymentId = String(payment?.id || "");
  const amountMinor = Number(payment?.amount || 0);

  if (!orderId) {
    return NextResponse.json({ received: true, ignored: true });
  }

  const { data: invoice } = await admin
    .from("subscription_invoices")
    .select("id,org_id,invoice_no,amount_minor,tax_minor,status")
    .eq("provider_order_id", orderId)
    .maybeSingle();

  if (!invoice) {
    return NextResponse.json({ received: true, ignored: true });
  }

  // replay-safe event ledger
  const ledger = await admin.from("subscription_events").insert({
    org_id: invoice.org_id,
    event_type: `webhook.${eventType}`,
    payload: { order_id: orderId, payment_id: paymentId, amount_minor: amountMinor },
    provider_event_id: eventId || null,
  });
  if (ledger.error?.code === "23505") {
    return NextResponse.json({ received: true, duplicate: true });
  }

  if (eventType === "payment.captured" || eventType === "order.paid") {
    if (!paymentId) return NextResponse.json({ received: true, ignored: true });
    const { error } = await admin.rpc("settle_subscription_payment", {
      p_org_id: invoice.org_id,
      p_invoice_id: invoice.id,
      p_provider_order_id: orderId,
      p_provider_payment_id: paymentId,
      p_amount_minor: Number(invoice.amount_minor) + Number(invoice.tax_minor),
    });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    await vaultPaymentFromEntity(admin, invoice.org_id, payment);

    await sendEmail({
      to: process.env.PLATFORM_BILLING_EMAIL || "billing@poweros.in",
      subject: `Payment received — ${invoice.invoice_no || invoice.id}`,
      text: `Organisation ${invoice.org_id} paid ${amountMinor} paise for ${invoice.invoice_no || invoice.id}.`,
      template: "payment_receipt_internal",
      context: {
        invoice_id: invoice.id,
        invoice_no: invoice.invoice_no,
        payment_id: paymentId,
        amount_minor: amountMinor,
        org_id: invoice.org_id,
      },
      idempotencyKey: `payment:${eventId || paymentId}:receipt`,
    }).catch(() => undefined);

    return NextResponse.json({ received: true, settled: true });
  }

  if (eventType === "payment.failed") {
    // Razorpay reports UPI mandate registration as a failed dummy payment.
    // It is not a collection failure and must not trigger dunning.
    if (String(payment?.error_reason || "") === "upi_dummy_payment") {
      await vaultPaymentFromEntity(admin, invoice.org_id, payment);
      return NextResponse.json({ received: true, mandate_registered: true });
    }

    await admin.rpc("mark_subscription_payment_failed", {
      p_org_id: invoice.org_id,
      p_provider_order_id: orderId,
      p_provider_payment_id: paymentId || null,
    });
    const { data: org } = await admin.from("organizations")
      .select("name,business_email").eq("id", invoice.org_id).maybeSingle();
    if (org?.business_email) {
      await sendEmail({
        to: org.business_email,
        subject: `Payment could not be collected — ${invoice.invoice_no || invoice.id}`,
        text: `Hello ${org.name || "there"}, we could not collect the payment for invoice ${invoice.invoice_no || invoice.id}.`,
        template: "payment_failed",
        context: {
          company: org.name,
          invoice_no: invoice.invoice_no || invoice.id,
          amount_minor: amountMinor,
          billingUrl: `${websiteUrl}/billing`,
        },
        idempotencyKey: `payment:${eventId || paymentId}:failed`,
      }).catch(() => undefined);
    }
    return NextResponse.json({ received: true, dunning: true });
  }

  return NextResponse.json({ received: true, ignored: true });
}
