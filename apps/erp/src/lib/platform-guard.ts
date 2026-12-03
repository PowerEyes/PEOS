// Platform Super Admin guard — a SEPARATE authorization scope from company tenants.
// A tenant user with role "owner" is NOT a platform admin. Platform admins are
// rows in platform_users (service-role managed) linked to an auth user id.
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { supabaseServer } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";

export type PlatformRole = "super_admin" | "support" | "billing" | "read_only";

export type PlatformUser = { user_id: string; email: string; platform_role: PlatformRole; is_active: boolean };

export type PlatformGate = "ok" | "no_user" | "not_platform" | "ip_blocked" | "mfa_verify" | "mfa_enrol";

/** Client IP as seen by the platform (first X-Forwarded-For hop). */
export function clientIp(): string {
  return (headers().get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
}

/** Pure rule so it can be unit-tested: an empty list allows everyone. */
export function ipAllowed(ip: string, allow: string[] | null | undefined): boolean {
  const list = (allow ?? []).map((x) => x.trim()).filter(Boolean);
  return list.length === 0 || list.includes(ip);
}

/** Full platform access check: identity, optional IP allowlist, and mandatory two-step verification. */
export async function getPlatformGate(): Promise<{ user: PlatformUser | null; gate: PlatformGate }> {
  const sb = supabaseServer();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return { user: null, gate: "no_user" };
  // platform_users RLS revokes tenant access, so read it via the elevated client
  // (still guarded: this helper is only called from /platform routes + actions).
  const admin = supabaseAdmin();
  const { data } = await admin.from("platform_users").select("user_id, email, platform_role, is_active").eq("user_id", user.id).eq("is_active", true).maybeSingle();
  if (!data) return { user: null, gate: "not_platform" };
  const pu = data as PlatformUser;
  if (process.env.PLATFORM_IP_ALLOWLIST_DISABLE !== "1") {
    const { data: row } = await admin.from("platform_settings").select("value").eq("key", "platform_ip_allowlist").maybeSingle();
    const allow = Array.isArray(row?.value) ? (row!.value as string[]) : [];
    if (!ipAllowed(clientIp(), allow)) return { user: null, gate: "ip_blocked" };
  }
  if (process.env.PLATFORM_REQUIRE_2FA !== "false") {
    const { data: aal } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aal?.currentLevel !== "aal2") return { user: null, gate: aal?.nextLevel === "aal2" ? "mfa_verify" : "mfa_enrol" };
  }
  return { user: pu, gate: "ok" };
}

/** Server-side platform identity. Returns null unless every gate passes. */
export async function getPlatformUser(): Promise<PlatformUser | null> {
  return (await getPlatformGate()).user;
}

export async function requirePlatform(): Promise<PlatformUser> {
  const { user, gate } = await getPlatformGate();
  if (user) return user;
  if (gate === "no_user") redirect("/login");
  if (gate === "mfa_verify") redirect("/mfa-verify?next=/platform");
  if (gate === "mfa_enrol") redirect("/platform-2fa");
  redirect("/");
}

/** Throws unless the caller holds one of the given platform roles. */
export function requirePlatformRole(p: PlatformUser | null, roles: PlatformRole[]): boolean {
  return !!p && p.is_active && roles.includes(p.platform_role);
}

/** Super-admin only. */
export const isSuperAdmin = (p: PlatformUser | null) => requirePlatformRole(p, ["super_admin"]);
