import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createAuthedClient } from "@/lib/session";
import { getSiteSession } from "@/lib/auth";
import { getAalState, getVerifiedTotpFactor } from "@/lib/mfa";
import { sendEmail } from "@/lib/email";

const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function linkFrom(result: any): string | null {
  return result?.data?.properties?.action_link || result?.data?.action_link || null;
}

function tokenFrom(result: any): string | null {
  return result?.data?.properties?.hashed_token || result?.data?.hashed_token || null;
}

export async function POST(req: Request) {
  const session = await getSiteSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const anon = await createAuthedClient();
  if (!anon) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const aal = await getAalState(anon);
  if (aal.mfaRequired) {
    return NextResponse.json(
      { error: "Complete multi-factor authentication first" },
      { status: 403 },
    );
  }
  const verifiedFactor = await getVerifiedTotpFactor(anon);
  if (verifiedFactor && !aal.verified) {
    return NextResponse.json(
      { error: "Verify your authenticator app before changing your email" },
      { status: 403 },
    );
  }

  const body = await req.json().catch(() => ({}));
  const currentPassword = String(body.current_password || "");
  const newEmail = String(body.new_email || "").trim().toLowerCase();
  if (!currentPassword) {
    return NextResponse.json({ error: "Enter your current password" }, { status: 400 });
  }
  if (!EMAIL_PATTERN.test(newEmail) || newEmail.length > 254) {
    return NextResponse.json({ error: "Enter a valid email address" }, { status: 400 });
  }
  if (newEmail === String(session.user.email || "").toLowerCase()) {
    return NextResponse.json({ error: "That is already your email address" }, { status: 400 });
  }

  const admin = createAdminClient();
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
  const [{ data: ipAllowed }, { data: userAllowed }] = await Promise.all([
    admin.rpc("rate_limit_hit", { p_key: `email-change:${ip}`, p_limit: 5, p_window_secs: 3600 }),
    admin.rpc("rate_limit_hit", {
      p_key: `email-change:user:${session.user.id}`,
      p_limit: 5,
      p_window_secs: 3600,
    }),
  ]);
  if (ipAllowed === false || userAllowed === false) {
    return NextResponse.json(
      { error: "Too many email-change requests. Please try again later." },
      { status: 429 },
    );
  }

  // Re-authenticate on a separate client so the MFA-promoted session used for
  // the actual change is never replaced by this password check.
  const verifier = createClient();
  const { error: verifyError } = await verifier.auth.signInWithPassword({
    email: session.user.email,
    password: currentPassword,
  });
  if (verifyError) {
    return NextResponse.json({ error: "Current password is incorrect" }, { status: 400 });
  }

  const websiteUrl = (process.env.NEXT_PUBLIC_WEBSITE_URL || "http://localhost:3003").replace(/\/$/, "");
  const redirectTo = `${websiteUrl}/auth/verify-email?flow=email-change`;
  const { error: updateError } = await anon.auth.updateUser(
    { email: newEmail },
    { emailRedirectTo: redirectTo },
  );
  if (updateError) {
    const message = /already registered|exists/i.test(updateError.message)
      ? "That email address is already in use"
      : updateError.message;
    return NextResponse.json({ error: message }, { status: 400 });
  }

  // Supabase Auth sends its own confirmation emails. Generate matching links
  // as well so the PowerOS outbox can deliver branded, tracked copies to both
  // addresses. Failure here never rolls back the valid Auth change.
  const currentEmail = String(session.user.email);
  const links = await Promise.allSettled([
    admin.auth.admin.generateLink({
      type: "email_change_current",
      email: currentEmail,
      newEmail,
      options: { redirectTo },
    }),
    admin.auth.admin.generateLink({
      type: "email_change_new",
      email: currentEmail,
      newEmail,
      options: { redirectTo },
    }),
  ]);

  const deliveries = [
    {
      address: currentEmail,
      kind: "current" as const,
      template: "email_change_current",
      result: links[0],
    },
    {
      address: newEmail,
      kind: "new" as const,
      template: "email_change_new",
      result: links[1],
    },
  ];

  for (const delivery of deliveries) {
    if (delivery.result.status !== "fulfilled") continue;
    const confirmLink = linkFrom(delivery.result.value);
    if (!confirmLink) continue;
    const keyToken = tokenFrom(delivery.result.value) || new Date().toISOString().slice(0, 13);
    try {
      await sendEmail({
        to: delivery.address,
        subject: delivery.kind === "current"
          ? "Confirm your PowerOS email change"
          : "Confirm your new PowerOS email address",
        text: `${delivery.kind === "current" ? "You asked to change your PowerOS email address" : "Confirm this address for your PowerOS account"}: ${confirmLink}`,
        template: delivery.template,
        context: {
          fullName: currentEmail.split("@")[0],
          currentEmail,
          newEmail,
          confirmLink,
          expiresIn: "30 minutes",
        },
        idempotencyKey: `email-change:${session.user.id}:${delivery.kind}:${keyToken.slice(0, 64)}`,
      });
    } catch {
      // Auth's own confirmation email remains the fallback.
    }
  }

  return NextResponse.json({
    success: true,
    message: "Check your inbox for the confirmation link.",
    pendingEmail: newEmail,
  });
}
