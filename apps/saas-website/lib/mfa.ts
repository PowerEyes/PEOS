import type { createClient } from "@/lib/supabase/server";

type SiteClient = ReturnType<typeof createClient>;

export type AalState = {
  currentLevel: string | null;
  nextLevel: string | null;
  verified: boolean;
  mfaRequired: boolean;
};

/**
 * True when the user has a verified authenticator factor but the current
 * session has not yet been promoted to aal2. Pass the session JWT in
 * middleware, where no Supabase client session is stored.
 */
export async function getAalState(client: SiteClient, jwt?: string): Promise<AalState> {
  const { data, error } = await client.auth.mfa.getAuthenticatorAssuranceLevel(jwt);
  if (error || !data) {
    return { currentLevel: null, nextLevel: null, verified: false, mfaRequired: false };
  }
  const currentLevel = data.currentLevel ?? null;
  const nextLevel = data.nextLevel ?? null;
  return {
    currentLevel,
    nextLevel,
    verified: currentLevel === "aal2",
    mfaRequired: nextLevel === "aal2" && currentLevel !== "aal2",
  };
}

export async function getVerifiedTotpFactor(client: SiteClient) {
  const { data, error } = await client.auth.mfa.listFactors();
  if (error) return null;
  return (data?.totp || []).find((factor) => factor.status === "verified") || null;
}

export function recoveryCodeMessage(code: string | undefined) {
  if (code === "mfa_recovery_codes_enroll_not_enabled") {
    return "Recovery codes are not enabled for this Supabase project.";
  }
  if (code === "mfa_recovery_codes_verify_not_enabled") {
    return "Recovery-code sign-in is not enabled for this Supabase project.";
  }
  if (code === "mfa_recovery_codes_locked") {
    return "Too many incorrect recovery codes. Wait a few minutes or use your authenticator app.";
  }
  if (code === "insufficient_aal") {
    return "Verify your authenticator app before managing recovery codes.";
  }
  if (code === "mfa_verification_failed") {
    return "That recovery code is invalid or has already been used.";
  }
  return "Could not use recovery codes right now. Please try again.";
}
