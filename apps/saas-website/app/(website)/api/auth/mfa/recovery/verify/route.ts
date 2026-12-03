import { NextResponse } from "next/server";
import { createAuthedClient, setSiteSessionCookies } from "@/lib/session";
import { recoveryCodeMessage } from "@/lib/mfa";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const anon = await createAuthedClient();
  if (!anon) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const code = String(body.code || "").trim();
  if (code.length < 6) {
    return NextResponse.json({ error: "Enter a recovery code" }, { status: 400 });
  }

  try {
    const { error } = await anon.auth.mfa.recoveryCodes.verify({ code });
    if (error) {
      const status = error.code === "mfa_recovery_codes_locked" ? 429 : 400;
      return NextResponse.json({ error: recoveryCodeMessage(error.code) }, { status });
    }
  } catch {
    return NextResponse.json(
      { error: "Recovery codes are not available for this project." },
      { status: 503 },
    );
  }

  const { data } = await anon.auth.getSession();
  const response = NextResponse.json({
    success: true,
    message: "Signed in with a recovery code.",
  });
  if (data.session) return setSiteSessionCookies(response, data.session);
  return response;
}
