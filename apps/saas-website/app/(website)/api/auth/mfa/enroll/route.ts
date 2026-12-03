import { NextResponse } from "next/server";
import { createAuthedClient } from "@/lib/session";

export async function POST() {
  const anon = await createAuthedClient();
  if (!anon) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { data, error } = await anon.auth.mfa.enroll({
    factorType: "totp",
    issuer: "PowerOS",
    friendlyName: "PowerOS authenticator",
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  return NextResponse.json({
    factorId: data.id,
    secret: data.totp.secret,
    uri: data.totp.uri,
    qrCode: data.totp.qr_code,
  });
}
