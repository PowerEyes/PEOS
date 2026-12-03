import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { supabaseBilling } from "@/lib/supabase/admin";
import { verifyWebhookSignature } from "@/lib/razorpay";
import { settleSaasPayment } from "@/lib/saas-settlement";

export const dynamic = "force-dynamic";

/**
 * Razorpay → PowerOS SaaS subscription webhook (separate from the storefront's retail-payment webhook).
 * Raw-body HMAC, replay ledger, gateway re-fetch (amount/currency/order must match the invoice), idempotent settlement.
 * Configure in Razorpay: URL  https://<erp-host>/api/razorpay/webhook , event payment.captured , secret = RAZORPAY_WEBHOOK_SECRET.
 */
export async function POST(req: Request) {
  const raw = await req.text();
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET ?? "";
  if (!verifyWebhookSignature(raw, req.headers.get("x-razorpay-signature"), secret)) return NextResponse.json({ error: "Invalid signature" }, { status: 400 });

  let event: any;
  try { event = JSON.parse(raw); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }

  const db = supabaseBilling();
  const sha = createHash("sha256").update(raw).digest("hex");
  const evId = req.headers.get("x-razorpay-event-id") || sha;
  const { data: first, error: ledgerErr } = await db.rpc("record_webhook_event", { p_provider: "razorpay_saas", p_event_id: evId, p_type: String(event?.event ?? ""), p_sha: sha });
  if (ledgerErr) return NextResponse.json({ error: "Ledger unavailable" }, { status: 503 });
  if (first === false) return NextResponse.json({ ok: true, duplicate: true });

  const finish = (status: string, error?: string) => db.rpc("finish_webhook_event", { p_provider: "razorpay_saas", p_event_id: evId, p_status: status, p_error: error ?? null });
  try {
    if (event.event !== "payment.captured") { await finish("ignored"); return NextResponse.json({ ok: true }); }
    const pay = event.payload?.payment?.entity;
    // Keep only the two ids needed to replay a failed settlement (no card/customer data).
    if (pay?.order_id && pay?.id) await db.rpc("set_webhook_event_ref", { p_provider: "razorpay_saas", p_event_id: evId, p_ref: { order_id: pay.order_id, payment_id: pay.id } });
    const r = await settleSaasPayment(db, pay?.order_id, pay?.id);
    await finish(r.status, r.error);
    if (r.status === "failed") return NextResponse.json({ error: r.http === 422 ? "Payment mismatch" : "Settlement failed" }, { status: r.http });
    return NextResponse.json(r.status === "ignored" && r.error ? { ok: true, ignored: "unknown_order" } : { ok: true });
  } catch (e: any) {
    await finish("failed", String(e?.message ?? e).slice(0, 300));
    return NextResponse.json({ error: "Processing failed" }, { status: 500 });
  }
}
