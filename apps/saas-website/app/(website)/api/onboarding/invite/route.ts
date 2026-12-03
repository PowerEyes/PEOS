import { NextResponse } from "next/server";
import { getSiteSession } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendEmail } from "@/lib/email";

export const dynamic = "force-dynamic";

const STAFF_ROLES = [
  "admin", "branch_manager", "staff", "optometrist", "sales_executive",
  "cashier", "inventory_manager", "lab_technician", "accountant", "receptionist",
];

export async function GET() {
  const session = await getSiteSession();
  if (!session) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  if (!session.primaryOrganisationId) return NextResponse.json({ invitations: [] });

  const admin = createAdminClient();
  const { data, error } = await admin.from("staff_invitations")
    .select("id,email,role_key,expires_at,created_at")
    .eq("org_id", session.primaryOrganisationId)
    .is("accepted_at", null)
    .is("revoked_at", null)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ invitations: data ?? [] });
}

export async function POST(req: Request) {
  const session = await getSiteSession();
  if (!session) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  if (!session.primaryOrganisationId) return NextResponse.json({ error: "Complete onboarding first" }, { status: 400 });

  const body = await req.json().catch(() => ({}));
  const email = String(body.email || "").trim().toLowerCase();
  const role = String(body.role || "staff");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 254) {
    return NextResponse.json({ error: "Enter a valid email address" }, { status: 400 });
  }
  if (!STAFF_ROLES.includes(role)) return NextResponse.json({ error: "Invalid staff role" }, { status: 400 });

  const admin = createAdminClient();
  const { data, error } = await admin.rpc("invite_org_staff", {
    p_org_id: session.primaryOrganisationId,
    p_email: email,
    p_role: role,
    p_invited_by: session.user.id,
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const invitation = (data as any[] | null)?.[0];
  if (!invitation) return NextResponse.json({ error: "Invitation could not be created" }, { status: 500 });

  const { data: org } = await admin.from("organizations")
    .select("name").eq("id", session.primaryOrganisationId).maybeSingle();
  const websiteUrl = (process.env.NEXT_PUBLIC_WEBSITE_URL || "http://localhost:3003").replace(/\/$/, "");
  const signupUrl = `${websiteUrl}/auth/signup?email=${encodeURIComponent(email)}&staff=1`;
  await sendEmail({
    to: email,
    subject: `You are invited to ${org?.name || "PowerOS"}`,
    text: `${session.user.fullName || session.user.email} invited you to join ${org?.name || "PowerOS"} as ${role}. Create your account: ${signupUrl}`,
    template: "staff_invitation",
    context: {
      fullName: email.split("@")[0],
      invitedBy: session.user.fullName || session.user.email,
      company: org?.name || "PowerOS",
      role,
      signupUrl,
      expiresAt: invitation.expires_at ? new Date(invitation.expires_at).toLocaleString("en-IN") : "in 14 days",
    },
    idempotencyKey: `staff-invite:${invitation.id}`,
  }).catch(() => undefined);

  return NextResponse.json({ ok: true, invitation });
}
