import { createHmac } from "node:crypto";
import { NextResponse } from "next/server";
import { getSiteSession } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { billingIdentity } from "@/lib/billing";
import { ensureRazorpayCustomer, recurringEnabled } from "@/lib/razorpay-vault";

export const dynamic = "force-dynamic";

function splitTax(inclusiveMinor: number, gstRateBp: number) {
  const tax = Math.round((inclusiveMinor * gstRateBp) / (10000 + gstRateBp));
  return { net: inclusiveMinor - tax, tax };
}

export async function POST(req: Request) {
  const session = await getSiteSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const orgId = session.primaryOrganisationId;
  if (!orgId) {
    return NextResponse.json({ error: "No organisation found for this account" }, { status: 400 });
  }

  const body = await req.json().catch(() => ({}));
  const planCode = String(body.plan_code || body.plan_id || "starter").replace(/_yearly$/, "");
  const interval = body.interval === "year" ? "year" : "month";
  const code = interval === "year" ? `${planCode}_yearly` : planCode;
  const changePlan = body.mode === "plan_change" || body.change_plan === true;
  const couponCode = typeof body.coupon_code === "string"
    ? body.coupon_code.trim().toUpperCase().slice(0, 64)
    : "";

  const admin = createAdminClient();
  const { data: plan } = await admin
    .from("billing_plans")
    .select("id,code,name,price_minor,currency,interval,plan_group,features,max_branches,max_employees,max_customers,storage_mb")
    .eq("code", code)
    .eq("active", true)
    .eq("is_public", true)
    .maybeSingle();

  if (!plan) return NextResponse.json({ error: "Unknown or inactive plan" }, { status: 400 });
  if (plan.price_minor == null) {
    return NextResponse.json({ error: "This plan is quote-based. Please contact sales." }, { status: 400 });
  }

  const { data: identity } = await admin.rpc("platform_billing_identity");
  const gstRateBp = billingIdentity(identity).gstRateBp;
  const currency = plan.currency || "INR";

  // Prices are GST-inclusive. For plan changes the database quotes the unused
  // credit and prorated charge; coupons then apply to the remaining amount.
  let subtotalInclusive = Number(plan.price_minor);
  let creditInclusive = 0;
  let prorationDays: number | null = null;
  let fromPlanId: string | null = null;
  let billingReason = "purchase";

  if (changePlan) {
    const { data: proration, error: prorationError } = await admin.rpc("calculate_plan_change", {
      p_org_id: orgId,
      p_new_plan_id: plan.id,
    });
    if (prorationError || !proration || !proration.valid) {
      return NextResponse.json(
        { error: proration?.reason || prorationError?.message || "Could not quote a plan change" },
        { status: 400 }
      );
    }
    if (proration.reason === "same_plan") {
      return NextResponse.json({ error: "This is already your current plan" }, { status: 400 });
    }
    subtotalInclusive = Number(proration.charge_minor ?? subtotalInclusive);
    creditInclusive = Number(proration.credit_minor ?? 0);
    prorationDays = Number(proration.remaining_days ?? 0) || null;
    fromPlanId = proration.from_plan_id ?? null;
    billingReason = "plan_change";
  }

  const couponAmountInclusive = Math.max(0, subtotalInclusive - creditInclusive);
  let couponPreview: any = null;
  if (couponCode) {
    const { data: preview, error: previewError } = await admin.rpc("preview_coupon", {
      p_code: couponCode,
      p_plan_id: plan.id,
      p_amount_inclusive_minor: couponAmountInclusive,
    });
    if (previewError || !preview || !preview.valid) {
      return NextResponse.json(
        { error: preview?.reason || previewError?.message || "Coupon is not valid" },
        { status: 400 }
      );
    }
    couponPreview = preview;
  }

  const couponInclusive = couponPreview ? Number(couponPreview.discount_minor) : 0;
  const totalMinor = Math.max(0, couponAmountInclusive - couponInclusive);
  if (totalMinor > 0 && totalMinor < 100) {
    return NextResponse.json(
      { error: "The amount is below the minimum checkout value. Please contact sales." },
      { status: 400 }
    );
  }

  const subtotalSplit = splitTax(subtotalInclusive, gstRateBp);
  const finalSplit = splitTax(totalMinor, gstRateBp);
  const creditNet = Math.round((creditInclusive * 10000) / (10000 + gstRateBp));
  const subtotalMinor = subtotalSplit.net;
  const discountMinor = Math.max(0, subtotalMinor - creditNet - finalSplit.net);
  const taxMinor = finalSplit.tax;
  const netMinor = finalSplit.net;

  const invoiceBase = {
    org_id: orgId,
    plan_id: plan.id,
    amount_minor: netMinor,
    tax_minor: taxMinor,
    currency,
    status: "issued",
    due_at: new Date(Date.now() + 15 * 60_000).toISOString(),
    billing_reason: billingReason,
    subtotal_minor: subtotalMinor,
    discount_minor: discountMinor,
    credit_minor: creditNet,
    coupon_code: couponCode || null,
    from_plan_id: fromPlanId,
    proration_days: prorationDays,
    billing_name: typeof body.billing_name === "string" ? body.billing_name.slice(0, 160) : null,
    billing_gstin: typeof body.billing_gstin === "string" ? body.billing_gstin.slice(0, 32) : null,
  };
  const pricing = {
    billing_reason: billingReason,
    subtotal_minor: subtotalMinor,
    credit_minor: creditNet,
    discount_minor: discountMinor,
    tax_minor: taxMinor,
    total_minor: totalMinor,
    coupon_code: couponCode || null,
    proration_days: prorationDays,
  };

  // A downgrade or full coupon can settle to zero; no payment gateway is needed.
  if (totalMinor === 0) {
    const { data: zeroInvoice, error: zeroError } = await admin
      .from("subscription_invoices")
      .insert(invoiceBase)
      .select("id,invoice_no,amount_minor,tax_minor,currency,status,billing_reason")
      .single();
    if (zeroError || !zeroInvoice) {
      return NextResponse.json({ error: zeroError?.message || "Could not create invoice" }, { status: 500 });
    }
    if (couponPreview) {
      const { data: redeemed, error: redeemError } = await admin.rpc("redeem_coupon", {
        p_code: couponCode,
        p_org_id: orgId,
        p_invoice_id: zeroInvoice.id,
        p_plan_id: plan.id,
        p_amount_inclusive_minor: couponAmountInclusive,
      });
      if (redeemError || !redeemed || !redeemed.valid) {
        await admin.from("subscription_invoices").update({ status: "void" }).eq("id", zeroInvoice.id);
        return NextResponse.json(
          { error: redeemed?.reason || redeemError?.message || "Coupon could not be redeemed" },
          { status: 409 }
        );
      }
    }
    const { data: settled, error: settleError } = await admin.rpc("settle_subscription_payment", {
      p_org_id: orgId,
      p_invoice_id: zeroInvoice.id,
      p_provider_order_id: null,
      p_provider_payment_id: `no_payment_${orgId}_${Date.now()}`,
      p_amount_minor: 0,
    });
    if (settleError || !settled?.ok) {
      return NextResponse.json(
        { error: settleError?.message || "Could not apply the plan change" },
        { status: 500 }
      );
    }
    return NextResponse.json({
      success: true,
      zero_amount: true,
      invoice: zeroInvoice,
      invoice_no: (settled as any)?.invoice_no,
      plan: { id: plan.id, code: plan.code, name: plan.name, interval: plan.interval, price_minor: plan.price_minor },
      pricing,
    });
  }

  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) {
    return NextResponse.json({ error: "Razorpay is not configured on the server" }, { status: 503 });
  }

  const auth = Buffer.from(`${keyId}:${keySecret}`).toString("base64");

  // Recurring payments are opt-in until test-mode keys and a webhook secret are
  // configured. When enabled, the order registers a mandate token so future
  // renewal invoices can be charged without asking the customer again.
  let customerId: string | null = null;
  if (recurringEnabled()) {
    const { data: org } = await admin
      .from("organizations")
      .select("name,business_email,business_phone")
      .eq("id", orgId)
      .maybeSingle();
    customerId = await ensureRazorpayCustomer(admin, orgId, {
      name: org?.name,
      email: org?.business_email || session.user.email,
      phone: org?.business_phone,
    });
  }

  const orderPayload: Record<string, unknown> = {
    amount: totalMinor,
    currency,
    receipt: `poweros_${orgId}_${Date.now()}`,
    notes: {
      org_id: orgId,
      plan_code: code,
      interval,
      billing_reason: billingReason,
      ...(couponCode ? { coupon_code: couponCode } : {}),
    },
  };
  if (customerId) {
    orderPayload.customer_id = customerId;
    orderPayload.token = {
      max_amount: Math.min(Math.max(totalMinor, 100), 100_000_000),
      expire_at: Math.floor(Date.now() / 1000) + (interval === "year" ? 400 : 45) * 86_400,
      frequency: interval === "year" ? "yearly" : "monthly",
    };
  }

  const razorpayResponse = await fetch("https://api.razorpay.com/v1/orders", {
    method: "POST",
    headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/json" },
    body: JSON.stringify(orderPayload),
  });

  if (!razorpayResponse.ok) {
    const detail = await razorpayResponse.text().catch(() => "");
    return NextResponse.json(
      { error: `Razorpay order creation failed: ${detail.slice(0, 300)}` },
      { status: 502 }
    );
  }

  const order = await razorpayResponse.json();

  // A new checkout supersedes any unfinished checkout for this organisation.
  await admin
    .from("subscription_invoices")
    .update({ status: "void" })
    .eq("org_id", orgId)
    .eq("status", "issued")
    .not("provider_order_id", "is", null);

  const { data: invoice, error } = await admin
    .from("subscription_invoices")
    .insert({ ...invoiceBase, provider_order_id: order.id })
    .select("id,invoice_no,amount_minor,tax_minor,currency,status,billing_reason")
    .single();

  if (error || !invoice) {
    return NextResponse.json({ error: error?.message || "Could not create invoice" }, { status: 500 });
  }

  if (couponPreview) {
    const { data: redeemed, error: redeemError } = await admin.rpc("redeem_coupon", {
      p_code: couponCode,
      p_org_id: orgId,
      p_invoice_id: invoice.id,
      p_plan_id: plan.id,
      p_amount_inclusive_minor: couponAmountInclusive,
    });
    if (redeemError || !redeemed || !redeemed.valid) {
      await admin.from("subscription_invoices").update({ status: "void" }).eq("id", invoice.id);
      return NextResponse.json(
        { error: redeemed?.reason || redeemError?.message || "Coupon could not be redeemed" },
        { status: 409 }
      );
    }
  }

  const checkoutSignature = createHmac("sha256", keySecret)
    .update(`${order.id}|${invoice.id}`)
    .digest("hex");
  await admin
    .from("subscription_invoices")
    .update({
      checkout_signature: checkoutSignature,
      checkout_expires_at: new Date(Date.now() + 15 * 60_000).toISOString(),
    })
    .eq("id", invoice.id);

  return NextResponse.json({
    success: true,
    invoice,
    order: { id: order.id, amount: order.amount, currency: order.currency, keyId },
    checkout: customerId ? { customerId, recurring: "preferred" } : null,
    plan: {
      id: plan.id,
      code: plan.code,
      name: plan.name,
      interval: plan.interval,
      price_minor: plan.price_minor,
    },
    pricing,
  });
}
