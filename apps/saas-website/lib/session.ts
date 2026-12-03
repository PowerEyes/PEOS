import type { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getSiteTokens } from "@/lib/auth";
import {
  SITE_ACCESS_TOKEN_MAX_AGE,
  SITE_COOKIE_BASE as cookieBase,
  SITE_ORG_COOKIE,
  SITE_REFRESH_COOKIE,
  SITE_REFRESH_TOKEN_MAX_AGE,
  SITE_SESSION_COOKIE,
} from "@/lib/cookie-constants";

export function setSiteSessionCookies(response: NextResponse, session: {
  access_token: string;
  refresh_token?: string | null;
}) {
  response.cookies.set(SITE_SESSION_COOKIE, session.access_token, {
    ...cookieBase,
    maxAge: SITE_ACCESS_TOKEN_MAX_AGE,
  });
  if (session.refresh_token) {
    response.cookies.set(SITE_REFRESH_COOKIE, session.refresh_token, {
      ...cookieBase,
      maxAge: SITE_REFRESH_TOKEN_MAX_AGE,
    });
  }
  return response;
}

export function setActiveOrgCookie(response: NextResponse, orgId: string) {
  response.cookies.set(SITE_ORG_COOKIE, orgId, {
    ...cookieBase,
    maxAge: 60 * 60 * 24 * 30,
  });
  return response;
}

export function clearSiteSessionCookies(response: NextResponse) {
  response.cookies.set(SITE_SESSION_COOKIE, "", { ...cookieBase, maxAge: 0 });
  response.cookies.set(SITE_REFRESH_COOKIE, "", { ...cookieBase, maxAge: 0 });
  response.cookies.set(SITE_ORG_COOKIE, "", { ...cookieBase, maxAge: 0 });
  return response;
}

/** A Supabase client authenticated as the signed-in website user. */
export async function createAuthedClient() {
  const tokens = getSiteTokens();
  if (!tokens) return null;
  const anon = createClient();
  const { error } = await anon.auth.setSession({
    access_token: tokens.accessToken,
    refresh_token: tokens.refreshToken,
  });
  return error ? null : anon;
}
