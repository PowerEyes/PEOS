import { createServerClient, type CookieOptions } from "@supabase/ssr";
import type { User } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { routeAllowed } from "@/lib/rbac";

type CookieToSet = { name: string; value: string; options: CookieOptions };

export async function middleware(req: NextRequest) {
  // Customer document links: /d/<token> and /print/*?dt=<token> are validated server-side (HMAC + expiry + revocation).
  const pth = req.nextUrl.pathname;
  // Password reset routes must stay reachable without an ERP session.
  const publicAuth =
    pth === "/forgot-password" ||
    pth === "/reset-password" ||
    pth === "/auth/reset" ||
    pth.startsWith("/api/auth/") ||
    pth === "/api/razorpay/webhook"; // signed server-to-server webhook, verified by HMAC in the route
  if (publicAuth) return NextResponse.next();
  if (pth.startsWith("/d/") || (pth.startsWith("/print/") && req.nextUrl.searchParams.has("dt"))) return NextResponse.next();
  let res = NextResponse.next({ request: req });
  const sb = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: { getAll: () => req.cookies.getAll(),
      setAll: (list: CookieToSet[]) => { list.forEach(({ name, value }) => req.cookies.set(name, value));
        res = NextResponse.next({ request: req }); list.forEach(({ name, value, options }) => res.cookies.set(name, value, options)); } } });
  const onLogin = pth.startsWith("/login");
  // Stale cookies (e.g. a deleted E2E user) or a transient auth fetch failure
  // must resolve to anonymous instead of logging on every request. The local
  // signOut clears the auth cookies through the setAll handler above.
  let user: User | null = null;
  try {
    const { data, error } = await sb.auth.getUser();
    if (!error) user = data.user;
  } catch {
    // Network failure during auth is treated as anonymous.
  }
  if (!user) {
    try { await sb.auth.signOut({ scope: "local" }); } catch {}
    for (const c of req.cookies.getAll()) {
      if (/^sb-.*-auth-token$/.test(c.name)) {
        res.cookies.set({ name: c.name, value: "", maxAge: 0, path: "/" });
      }
    }
    return onLogin ? res : NextResponse.redirect(new URL("/login", req.url));
  }
  // MFA: a user who enrolled an authenticator must complete the second factor before reaching any ERP page or API.
  if (pth !== "/mfa-verify") {
    try {
      const { data: aal } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
      if (aal && aal.nextLevel === "aal2" && aal.currentLevel !== "aal2") {
        return pth.startsWith("/api/") ? NextResponse.json({ error: "Second factor required" }, { status: 401 }) : NextResponse.redirect(new URL("/mfa-verify", req.url));
      }
    } catch { /* AAL is advisory here; the session itself was already validated by getUser() */ }
  }
  // Platform staff are a separate scope: their pages and actions enforce platform_users, IP allowlist and 2FA themselves.
  if (pth === "/platform" || pth.startsWith("/platform/") || pth === "/platform-2fa") return res;
  // Deactivation / role changes take effect on the very next request (not at JWT expiry).
  const { data: p } = await sb.from("profiles").select("role_key, is_approved, deactivated").eq("id", user.id).maybeSingle();
  const active = !!p && p.is_approved && !p.deactivated;
  if (onLogin) return NextResponse.redirect(new URL("/", req.url));

  const open = pth === "/" || pth.startsWith("/onboarding"); // the layout shows the pending / onboarding screens
  if (!active) return open ? res : NextResponse.redirect(new URL("/", req.url));
  const { data: perms } = await sb.rpc("my_permissions");
  // Platform Super Admin is a separate authorization scope; the /platform layout
  // enforces platform_users. Do not apply tenant RBAC route rules there.
  if (pth === "/platform" || pth.startsWith("/platform/")) return res;
  if (!routeAllowed(p!.role_key, pth, (perms as string[]) ?? [])) return NextResponse.redirect(new URL("/?denied=1", req.url));
  return res;
}
export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico|sw.js|manifest.json|icon-192.png|icon-512.png).*)"] };
