import { NextResponse } from "next/server";
import { createAuthedClient, setSiteSessionCookies } from "@/lib/session";

export async function POST(req: Request) {
  const anon = await createAuthedClient();
  if (!anon) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const factorId = String(body.factorId || "");
  const challengeId = String(body.challengeId || "");
  const code = String(body.code || "");
  if (!factorId || !challengeId || !/^\d{6}$/.test(code)) {
    return NextResponse.json({ error: "Enter the 6-digit code from your authenticator" }, { status: 400 });
  }

  const { error } = await anon.auth.mfa.verify({ factorId, challengeId, code });
  if (error) return NextResponse.json({ error: "Invalid or expired code" }, { status: 400 });

  const { data } = await anon.auth.getSession();
  const response = NextResponse.json({ success: true, message: "Two-factor authentication enabled." });
  if (data.session) return setSiteSessionCookies(response, data.session);
  return response;
}
