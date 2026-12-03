import { NextResponse } from "next/server";
import { createAuthedClient } from "@/lib/session";
import { getAalState, recoveryCodeMessage } from "@/lib/mfa";

export const dynamic = "force-dynamic";

export async function GET() {
  const anon = await createAuthedClient();
  if (!anon) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const { data, error } = await anon.auth.mfa.recoveryCodes.getStatus();
    if (error) {
      return NextResponse.json({ status: null, message: recoveryCodeMessage(error.code) });
    }
    return NextResponse.json({
      status: data ? { total: data.total, remaining: data.remaining } : null,
    });
  } catch {
    return NextResponse.json({
      status: null,
      message: "Recovery codes are not available for this project.",
    });
  }
}

export async function POST(req: Request) {
  const anon = await createAuthedClient();
  if (!anon) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const aal = await getAalState(anon);
  if (!aal.verified) {
    return NextResponse.json(
      { error: "Verify your authenticator app before managing recovery codes." },
      { status: 403 },
    );
  }

  const body = await req.json().catch(() => ({}));
  const action = body.action === "regenerate" ? "regenerate" : "generate";

  try {
    const { data, error } = action === "regenerate"
      ? await anon.auth.mfa.recoveryCodes.regenerate()
      : await anon.auth.mfa.recoveryCodes.generate({ friendlyName: "Backup codes" });

    if (error) {
      const status = String(error.code || "").startsWith("mfa_recovery_codes_") ? 400 : 503;
      return NextResponse.json({ error: recoveryCodeMessage(error.code) }, { status });
    }

    const codes = data?.codes || [];
    return NextResponse.json({
      success: true,
      codes,
      total: data?.total ?? codes.length,
      message: "Store these codes somewhere safe. They will not be shown again.",
    });
  } catch {
    return NextResponse.json(
      { error: "Recovery codes are not available for this project." },
      { status: 503 },
    );
  }
}
