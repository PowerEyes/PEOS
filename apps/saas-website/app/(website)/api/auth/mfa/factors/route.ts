import { NextResponse } from "next/server";
import { createAuthedClient } from "@/lib/session";

export async function GET() {
  const anon = await createAuthedClient();
  if (!anon) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { data, error } = await anon.auth.mfa.listFactors();
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  let recoveryCodes: { total: number; remaining: number } | null = null;
  try {
    const { data: status } = await anon.auth.mfa.recoveryCodes.getStatus();
    if (status) {
      recoveryCodes = { total: status.total, remaining: status.remaining };
    }
  } catch {
    // Recovery codes are optional and may be disabled on the Auth server.
  }

  return NextResponse.json({
    factors: (data?.totp || []).map((factor) => ({
      id: factor.id,
      friendlyName: factor.friendly_name,
      status: factor.status,
    })),
    recoveryCodes,
  });
}
