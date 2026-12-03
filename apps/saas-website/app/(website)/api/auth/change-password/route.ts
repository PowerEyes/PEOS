import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createAuthedClient } from "@/lib/session";
import { getSiteSession } from "@/lib/auth";
import { getAalState } from "@/lib/mfa";

export async function POST(req: Request) {
  const session = await getSiteSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const anonSession = await createAuthedClient();
  if (!anonSession) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const aal = await getAalState(anonSession);
  if (aal.mfaRequired) {
    return NextResponse.json(
      { error: "Complete multi-factor authentication first" },
      { status: 403 },
    );
  }

  const body = await req.json().catch(() => ({}));
  const currentPassword = String(body.current_password || "");
  const newPassword = String(body.new_password || "");
  if (!currentPassword || newPassword.length < 8) {
    return NextResponse.json(
      { error: "Enter your current password and a new password of at least 8 characters" },
      { status: 400 }
    );
  }

  const anon = createClient();
  const { error: verifyError } = await anon.auth.signInWithPassword({
    email: session.user.email,
    password: currentPassword,
  });
  if (verifyError) {
    return NextResponse.json({ error: "Current password is incorrect" }, { status: 400 });
  }

  const admin = createAdminClient();
  const { error } = await admin.auth.admin.updateUserById(session.user.id, {
    password: newPassword,
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({ success: true, message: "Password changed." });
}
