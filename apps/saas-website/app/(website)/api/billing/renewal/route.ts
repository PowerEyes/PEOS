import { NextResponse } from "next/server";
import { getSiteSession } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const session = await getSiteSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const orgId = session.primaryOrganisationId;
  if (!orgId) return NextResponse.json({ error: "No organisation found" }, { status: 400 });

  const body = await req.json().catch(() => ({}));
  const cancel = body.cancel === true;

  const admin = createAdminClient();
  const { data, error } = await admin.rpc("set_subscription_renewal", {
    p_org_id: orgId,
    p_cancel: cancel,
  });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ success: true, result: data });
}
