import { NextResponse } from "next/server";
import { getSiteSession } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { deleteRazorpayToken } from "@/lib/razorpay-vault";

export const dynamic = "force-dynamic";

function methodsFromRpc(data: unknown): any[] {
  const wrapped = (data as any)?.billing_list_payment_methods;
  return Array.isArray(wrapped) ? wrapped : Array.isArray(data) ? data : [];
}

function boolFromRpc(data: unknown, key: string): boolean {
  const wrapped = (data as any)?.[key];
  if (typeof wrapped === "boolean") return wrapped;
  return data === true;
}

export async function GET() {
  const session = await getSiteSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const orgId = session.primaryOrganisationId;
  if (!orgId) return NextResponse.json({ error: "No organisation found" }, { status: 400 });

  const admin = createAdminClient();
  const { data, error } = await admin.rpc("billing_list_payment_methods", { p_org_id: orgId });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ methods: methodsFromRpc(data) });
}

export async function POST(req: Request) {
  const session = await getSiteSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const orgId = session.primaryOrganisationId;
  if (!orgId) return NextResponse.json({ error: "No organisation found" }, { status: 400 });

  const body = await req.json().catch(() => ({}));
  const action = String(body.action || "");
  const methodId = String(body.method_id || "");
  if (!methodId || !["default", "remove"].includes(action)) {
    return NextResponse.json({ error: "Invalid payment method action" }, { status: 400 });
  }

  const admin = createAdminClient();
  if (action === "default") {
    const { data, error } = await admin.rpc("billing_set_default_payment_method", {
      p_org_id: orgId,
      p_method_id: methodId,
    });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    if (!boolFromRpc(data, "billing_set_default_payment_method")) {
      return NextResponse.json({ error: "Payment method not found" }, { status: 404 });
    }
    return NextResponse.json({ success: true });
  }

  const { data: ids } = await admin.rpc("billing_get_payment_method_provider_ids", {
    p_org_id: orgId,
    p_method_id: methodId,
  });
  const providerIds = (ids as any)?.billing_get_payment_method_provider_ids ?? ids ?? {};

  const { data, error } = await admin.rpc("billing_delete_payment_method", {
    p_org_id: orgId,
    p_method_id: methodId,
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!boolFromRpc(data, "billing_delete_payment_method")) {
    return NextResponse.json({ error: "Payment method not found" }, { status: 404 });
  }

  let warning: string | undefined;
  if (providerIds?.provider_customer_id && providerIds?.provider_token_id) {
    const removed = await deleteRazorpayToken(
      String(providerIds.provider_customer_id),
      String(providerIds.provider_token_id),
    );
    if (!removed) {
      warning = "Saved method removed here. It could not be deleted at Razorpay; contact support if it still appears.";
    }
  }

  return NextResponse.json({ success: true, warning });
}
