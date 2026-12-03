
import { NextResponse } from "next/server";

/**
 * Guest order tracker: order code + phone number are the knowledge factors.
 * Uses the service role because `customers` RLS hides rows from anon (the
 * previous anon-client version could never resolve the phone lookup) and the
 * success screen /track-order page both depend on this returning real data.
 * Only status, timeline events and totals come back — no PII beyond what the
 * caller already supplied.
 */
import { rateLimited, tooMany } from "@/lib/ratelimit";
import { getOrgId, serviceDb } from "@/lib/tenant";

export async function GET(req: Request) {
  if (await rateLimited(req, "track-ip", 20, 600)) return tooMany();
  const { searchParams } = new URL(req.url);
  const code = searchParams.get("code")?.trim().toUpperCase();
  const phone = searchParams.get("phone")?.trim().replace(/\D/g, "").slice(-10);

  if (!code || !phone) return NextResponse.json({ error: "Order number and phone number are required." }, { status: 400 });
  if (phone.length !== 10) return NextResponse.json({ error: "Enter a valid 10-digit phone number." }, { status: 400 });

  // Per-order limiter stops distributed guessing of phone numbers for one order code.
  if (await rateLimited(req, "track-code", 8, 3600, code)) return tooMany();

  let orgId: string;
  try {
    orgId = await getOrgId();
  } catch {
    return NextResponse.json({ error: "Storefront is not configured." }, { status: 503 });
  }
  const sb = serviceDb();

  // Phone numbers are unique per organisation, so the storefront host must
  // scope the lookup or a same-number customer at another tenant can win.
  const { data: customer } = await sb
    .from("customers").select("id").eq("org_id", orgId).eq("phone", phone).limit(1).maybeSingle();

  if (!customer) return NextResponse.json({ error: "Order not found for these details. Please check the order number and phone, or contact us on WhatsApp." }, { status: 404 });

  // Look up order by code + customer
  const { data: order } = await sb
    .from("sales")
    .select("id,code,status,payment_status,grand_total,paid_total,needs_lab,created_at,sale_lines(description,qty,line_total,line_type)")
    .eq("code", code)
    .eq("org_id", orgId)
    .eq("customer_id", customer.id)
    .eq("kind", "order")
    .maybeSingle();

  if (!order) return NextResponse.json({ error: "Order not found for these details. Please check the order number and phone, or contact us on WhatsApp." }, { status: 404 });

  const { data: events } = await sb
    .from("sale_events")
    .select("id,from_status,to_status,note,at")
    .eq("sale_id", order.id)
    .order("at", { ascending: true });

  const { data: prog } = await sb.from("sale_order_states").select("payment_state,production_state,fulfilment_state").eq("sale_id", order.id).maybeSingle();
  return NextResponse.json({
    progress: prog ?? null,
    code: order.code,
    status: order.status,
    payment_status: order.payment_status,
    grand_total: order.grand_total,
    paid_total: order.paid_total,
    needs_lab: order.needs_lab,
    created_at: order.created_at,
    lines: order.sale_lines,
    events: events ?? [],
  });
}
