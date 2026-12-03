import { createClient } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import { getAalState } from "@/lib/mfa";
import {
  SITE_ACCESS_TOKEN_MAX_AGE,
  SITE_COOKIE_BASE,
  SITE_REFRESH_COOKIE,
  SITE_REFRESH_TOKEN_MAX_AGE,
  SITE_SESSION_COOKIE,
} from "@/lib/cookie-constants";

/**
 * Rotates the Supabase refresh token before each page/API request.
 *
 * The short-lived access token is kept in an httpOnly cookie, but the browser
 * cannot refresh it itself. Middleware is the only place that can both verify
 * the session and write the rotated tokens back to the response, so server
 * components and route handlers always see a usable access token.
 *
 * It also prevents a signed-in user with a verified MFA factor from reaching
 * protected pages or APIs at aal1; the second factor must be completed first.
 */
export async function middleware(request: NextRequest) {
  const accessToken = request.cookies.get(SITE_SESSION_COOKIE)?.value;
  const refreshToken = request.cookies.get(SITE_REFRESH_COOKIE)?.value;

  if (!accessToken || !refreshToken) return NextResponse.next();

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return NextResponse.next();

  const supabase = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await supabase.auth.setSession({
    access_token: accessToken,
    refresh_token: refreshToken,
  });

  if (error || !data.session) {
    const response = NextResponse.next();
    response.cookies.set(SITE_SESSION_COOKIE, "", { ...SITE_COOKIE_BASE, maxAge: 0 });
    response.cookies.set(SITE_REFRESH_COOKIE, "", { ...SITE_COOKIE_BASE, maxAge: 0 });
    return response;
  }

  const session = data.session;
  const rotated =
    session.access_token !== accessToken || session.refresh_token !== refreshToken;

  if (rotated) {
    // Make the rotated cookies visible to the route handler / server component
    // in this same request, not only to the browser's next request.
    request.cookies.set(SITE_SESSION_COOKIE, session.access_token);
    request.cookies.set(SITE_REFRESH_COOKIE, session.refresh_token);
  }

  const applySessionCookies = (response: NextResponse) => {
    if (rotated && session.refresh_token) {
      response.cookies.set(SITE_SESSION_COOKIE, session.access_token, {
        ...SITE_COOKIE_BASE,
        maxAge: SITE_ACCESS_TOKEN_MAX_AGE,
      });
      response.cookies.set(SITE_REFRESH_COOKIE, session.refresh_token, {
        ...SITE_COOKIE_BASE,
        maxAge: SITE_REFRESH_TOKEN_MAX_AGE,
      });
    }
    return response;
  };

  const pathname = request.nextUrl.pathname;
  const isAuthRoute =
    pathname === "/auth/mfa" ||
    pathname === "/auth/verify-email" ||
    pathname.startsWith("/api/auth") ||
    pathname.startsWith("/api/cron") ||
    pathname.startsWith("/webhooks");
  const publicPages = ["/", "/pricing", "/about", "/contact", "/help", "/status", "/legal"];
  const isPublicPage = publicPages.some(
    (page) => pathname === page || (page !== "/" && pathname.startsWith(`${page}/`)),
  );

  if (!isAuthRoute && !isPublicPage) {
    const aal = await getAalState(supabase, session.access_token);
    if (aal.mfaRequired) {
      if (pathname.startsWith("/api/")) {
        return applySessionCookies(
          NextResponse.json({ error: "Multi-factor authentication required" }, { status: 403 }),
        );
      }
      const target = request.nextUrl.clone();
      target.pathname = "/auth/mfa";
      const next = `${pathname}${request.nextUrl.search}`;
      target.search = next === "/" ? "" : `?next=${encodeURIComponent(next)}`;
      return applySessionCookies(NextResponse.redirect(target));
    }
  }

  return applySessionCookies(NextResponse.next({ request: { headers: request.headers } }));
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|sitemap.xml|robots.txt|api/auth|api/cron|webhooks).*)",
  ],
};
