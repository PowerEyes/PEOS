import { NextResponse } from "next/server";
import { getPlatformSession } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export async function POST(req: Request) {
  const session = await getPlatformSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const name = String(body.name || "").trim();
  if (name.length < 2) return NextResponse.json({ error: "Name is required" }, { status: 400 });

  const ownerEmail = String(body.owner_email || body.business_email || "").trim();
  if (!ownerEmail) return NextResponse.json({ error: "Owner email is required" }, { status: 400 });

  const admin = createAdminClient();
  // One server-side path: organisation + trial + first branch + owner invitation (atomic).
  const { data: orgId, error } = await admin.rpc("provision_org_for_owner", {
    p_name: name, p_owner_email: ownerEmail, p_legal_name: body.legal_name || null, p_phone: body.business_phone || null, p_actor: session.user.id,
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  // Best-effort invite email; the owner can also simply sign up with this address.
  try { await admin.auth.admin.inviteUserByEmail(ownerEmail); } catch { /* already registered */ }
  return NextResponse.json({ success: true, organisation: { id: orgId, name } });
}
