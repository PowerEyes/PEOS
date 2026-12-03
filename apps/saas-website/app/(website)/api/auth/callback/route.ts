import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { setSiteSessionCookies } from "@/lib/session";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const websiteUrl = (process.env.NEXT_PUBLIC_WEBSITE_URL || "http://localhost:3003").replace(/\/$/, "");

  if (!code) {
    return NextResponse.redirect(`${websiteUrl}/auth/login?error=oauth_failed`);
  }

  const anon = createClient();
  const { data, error } = await anon.auth.exchangeCodeForSession(code);
  if (error || !data.session) {
    return NextResponse.redirect(`${websiteUrl}/auth/login?error=oauth_failed`);
  }

  const response = NextResponse.redirect(`${websiteUrl}/dashboard`);
  return setSiteSessionCookies(response, data.session);
}
