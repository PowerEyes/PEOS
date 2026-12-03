import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const provider = body.provider === "google" ? "google" : "";
  if (!provider) return NextResponse.json({ error: "Unsupported provider" }, { status: 400 });

  const websiteUrl = (process.env.NEXT_PUBLIC_WEBSITE_URL || "http://localhost:3003").replace(/\/$/, "");
  const anon = createClient();
  const { data, error } = await anon.auth.signInWithOAuth({
    provider,
    options: { redirectTo: `${websiteUrl}/api/auth/callback` },
  });

  if (error || !data.url) {
    return NextResponse.json(
      { error: "Google sign-in is not enabled for this project yet." },
      { status: 400 }
    );
  }
  return NextResponse.json({ url: data.url });
}
