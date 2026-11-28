import { revalidatePath, revalidateTag } from "next/cache";
import { NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import { getOrgId } from "@/lib/tenant";

function authorized(request: Request): boolean {
  const expected = process.env.REVALIDATE_SECRET;
  if (!expected) return false;
  const supplied = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const a = Buffer.from(expected);
  const b = Buffer.from(supplied);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(request: Request) {
  if (!process.env.REVALIDATE_SECRET) {
    return NextResponse.json({ error: "Revalidation is not configured." }, { status: 503 });
  }
  if (!authorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  // Keep the legacy literal for older ERP writers, then emit the org-scoped
  // tags consumed by the settings/storefront read paths.
  revalidateTag("settings:storefront");
  const body = await request.json().catch(() => ({}));
  const requestedOrg = typeof body?.orgId === "string" && /^[0-9a-f-]{36}$/i.test(body.orgId) ? body.orgId : "";
  const orgId = requestedOrg || (await getOrgId().catch(() => ""));
  if (orgId) {
    revalidateTag(`settings:${orgId}`);
    revalidateTag(`storefront:${orgId}`);
  }
  revalidatePath("/", "layout");
  for (const path of ["/cart", "/checkout", "/offers", "/product/[id]"]) revalidatePath(path);
  return NextResponse.json({ ok: true, at: new Date().toISOString() });
}
