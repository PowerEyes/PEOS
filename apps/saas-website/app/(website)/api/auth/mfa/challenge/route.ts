import { NextResponse } from "next/server";
import { createAuthedClient } from "@/lib/session";

export async function POST(req: Request) {
  const anon = await createAuthedClient();
  if (!anon) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { factorId } = await req.json().catch(() => ({}));
  if (!factorId || typeof factorId !== "string") {
    return NextResponse.json({ error: "factorId is required" }, { status: 400 });
  }

  const { data, error } = await anon.auth.mfa.challenge({ factorId });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ challengeId: data.id });
}
