import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { serviceDb } from "@/lib/db";
export const dynamic = "force-dynamic";

/** Always answers the same way so the form cannot be used to discover which emails have accounts. */
export async function POST(req: Request) {
  const b = await req.json().catch(() => null);
  const email = typeof b?.email === "string" ? b.email.trim().toLowerCase().slice(0, 254) : "";
  const generic = NextResponse.json({ ok: true });
  if (!/^\S+@\S+\.\S+$/.test(email)) return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
  const db = serviceDb();
  for (const [key, limit] of [[`pwreset-ip:${ip}`, 10], [`pwreset:${email}`, 3]] as const) {
    const { data: allowed } = await db.rpc("rate_limit_hit", { p_key: key, p_limit: limit, p_window_secs: 3600 });
    if (allowed === false) return NextResponse.json({ error: "Too many requests. Please try again later." }, { status: 429 });
  }
  const site = (process.env.NEXT_PUBLIC_SITE_URL || new URL(req.url).origin).replace(/\/$/, "");
  await createClient().auth.resetPasswordForEmail(email, { redirectTo: `${site}/auth/reset-password` }).catch(() => null);
  return generic;
}
