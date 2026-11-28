import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { getOrgId } from "@/lib/tenant";
import { getStorefrontConfig } from "@/lib/storefront-config";
import { rateLimited, tooMany } from "@/lib/ratelimit";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Server-side review intake: validation and org binding cannot be bypassed from the browser. */
export async function POST(request: Request) {
  if (await rateLimited(request, "review-create", 5, 600)) return tooMany();
  const body = await request.json().catch(() => null);
  if (!body || typeof body.product_id !== "string" || !UUID.test(body.product_id)) {
    return NextResponse.json({ error: "Invalid review." }, { status: 400 });
  }
  const clean = (value: unknown, max: number) =>
    typeof value === "string" ? value.replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, max) : "";
  const rating = Number(body.rating);
  const title = clean(body.title, 120);
  const text = clean(body.body, 2000);
  const name = clean(body.name, 80);
  const email = clean(body.email, 120);
  const storefront = await getStorefrontConfig();
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return NextResponse.json({ error: "Choose a star rating." }, { status: 400 });
  }
  if (text.length < storefront.reviewMinLength) {
    return NextResponse.json({ error: `Review must be at least ${storefront.reviewMinLength} characters.` }, { status: 400 });
  }

  const sb = supabaseServer();
  const orgId = await getOrgId();
  const { data: { user } } = await sb.auth.getUser();
  const { data: customer } = user
    ? await sb.from("customers").select("id").eq("auth_user_id", user.id).eq("org_id", orgId).maybeSingle()
    : { data: null };
  const reviewerName = name || user?.user_metadata?.full_name || "Customer";

  const { error } = await sb.from("product_reviews").insert({
    product_id: body.product_id,
    org_id: orgId,
    reviewer_name: String(reviewerName).slice(0, 80),
    reviewer_email: email || user?.email || null,
    customer_id: customer?.id ?? null,
    rating,
    title: title || null,
    body: text,
    verified_purchase: !!customer,
    status: "pending",
  });
  if (error) return NextResponse.json({ error: "Review could not be submitted." }, { status: 400 });
  return NextResponse.json({ ok: true });
}
